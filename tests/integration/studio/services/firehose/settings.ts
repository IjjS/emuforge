import { randomUUID } from 'node:crypto';
import { append, type Data, type World } from './direct';
import { cluster, collections, database, domain, redshift, services, table, topic } from './resources';
export const owned = { KeyType: 'AWS_OWNED_CMK' };
export const customer = (KeyARN: string) => ({ KeyType: 'CUSTOMER_MANAGED_CMK', KeyARN });
const buffer = (SizeInMBs: number, IntervalInSeconds: number) => ({ SizeInMBs, IntervalInSeconds });
function processor(Type: string, params: Data) {
  return {
    Type,
    Parameters: Object.entries(params).map(([ParameterName, ParameterValue]) => ({ ParameterName, ParameterValue })),
  };
}
const extraction = processor('CloudWatchLogProcessing', { DataMessageExtraction: 'true' });
const chain = { Enabled: true, Processors: [processor('Decompression', { CompressionFormat: 'GZIP' }), extraction] };
const families: Record<string, string> = {
  redshift: 'Redshift',
  elasticsearch: 'Elasticsearch',
  opensearch: 'Amazonopensearchservice',
  serverless: 'AmazonOpenSearchServerless',
  splunk: 'Splunk',
  http: 'HttpEndpoint',
  snowflake: 'Snowflake',
  iceberg: 'Iceberg',
  database: 'Iceberg',
  basic: 'S3',
};
export function familyOf(slug: string) {
  return families[slug.split('-')[0]] ?? 'ExtendedS3';
}
export function kindOf(family: string) {
  return (
    (
      {
        ExtendedS3: 'S3',
        Amazonopensearchservice: 'OpenSearch',
        AmazonOpenSearchServerless: 'OpenSearchServerless',
      } as Data
    )[family] ?? family
  );
}
export function variants(slug: string) {
  if (slug === 'processors-parameters') return ['metadata', 'aggregate', 'extract'];
  if (slug === 'database') return ['MySQL', 'PostgreSQL'];
  if (slug.startsWith('msk')) return ['PUBLIC', 'PRIVATE'];
  if (slug === 'iceberg') return ['existing', 'new'];
  if (slug.startsWith('http-replace')) return ['Url', 'Name'];
  if (slug === 'http-options-backup') return ['AllData', 'FailedDataOnly'];
  return [''];
}
export async function settings(w: World, slug: string, variant = '', editing = false) {
  const { name } = w,
    base = await w.base(),
    { RoleARN } = base;
  const family = familyOf(slug),
    dest = family + 'Destination';
  const input: Data = { DeliveryStreamName: name, DeliveryStreamType: 'DirectPut' };
  const config: Data = {},
    delta: Data = {};
  input[dest + 'Configuration'] = config;
  const update = { [dest + 'Update']: delta };
  const secret = async (id = '', role = RoleARN) => ({ Enabled: true, SecretARN: await w.secret(id), RoleARN: role });
  const backup = async () => ({
    RoleARN,
    BucketARN: (await w.bucket('backup')).BucketARN,
    Prefix: 'backup/',
    CompressionFormat: 'GZIP',
  });
  const alternate = async () => ({ RoleARN: await w.role('alt'), BucketARN: (await w.bucket('alt')).BucketARN });
  const catalog = async () => (await w.glue.getCatalogs({ IncludeRoot: true })).CatalogList![0];
  if (slug.startsWith('kinesis')) {
    input.DeliveryStreamType = 'KinesisStreamAsSource';
    input.KinesisStreamSourceConfiguration = { RoleARN, KinesisStreamARN: await w.kinesis() };
    if (slug.endsWith('encrypted')) input.DeliveryStreamEncryptionConfigurationInput = owned;
  }
  if (slug.startsWith('msk')) {
    const MSKClusterARN = await cluster(w);
    input.DeliveryStreamType = 'MSKAsSource';
    input.MSKSourceConfiguration = {
      MSKClusterARN,
      TopicName: await topic(w, MSKClusterARN),
      AuthenticationConfiguration: { RoleARN, Connectivity: variant },
      ...(slug.endsWith('timestamp') && { ReadFromTimestamp: new Date('2026-01-01T00:00:00Z') }),
    };
    input.DeliveryStreamEncryptionConfigurationInput = owned;
  }
  if (family === 'ExtendedS3' || family === 'S3') {
    Object.assign(
      config,
      base,
      editing ? { Prefix: 'original/', FileExtension: '.json', CompressionFormat: 'UNCOMPRESSED' } : {},
    );
    if (slug === 's3') Object.assign(delta, { Prefix: '', FileExtension: '' });
    if (slug === 's3-settings' || slug === 's3-options') {
      const key = await w.key();
      const extra = {
        ErrorOutputPrefix: 'errors/',
        CustomTimeZone: 'Asia/Seoul',
        BufferingHints: buffer(8, 90),
        CompressionFormat: 'GZIP',
        EncryptionConfiguration: { KMSEncryptionConfig: { AWSKMSKeyARN: key.alias } },
        CloudWatchLoggingOptions: await w.logging(),
      };
      if (editing) Object.assign(delta, extra, await alternate());
      else {
        input.DirectPutSourceConfiguration = { ThroughputHintInMBs: 5 };
        input.DeliveryStreamEncryptionConfigurationInput = customer(key.arn);
        input.Tags = [
          { Key: 'z', Value: 'last' },
          { Key: 'a', Value: '' },
        ];
        Object.assign(config, extra, {
          Prefix: 'data/',
          FileExtension: '.json.gz',
          ProcessingConfiguration: append,
          S3BackupMode: 'Enabled',
          S3BackupConfiguration: await backup(),
        });
      }
    }
    if (slug === 'backup') Object.assign(delta, { S3BackupMode: 'Enabled', S3BackupUpdate: await backup() });
    if (slug === 'backup-member') {
      Object.assign(config, { S3BackupMode: 'Enabled', S3BackupConfiguration: await backup() });
      delta.S3BackupUpdate = { Prefix: 'changed/' };
    }
    if (slug === 'partition') {
      config.Prefix = 'data/!{partitionKeyFromQuery:customer}/';
      config.ErrorOutputPrefix = 'errors/!{firehose:error-output-type}/';
      config.BufferingHints = buffer(64, 60);
      config.DynamicPartitioningConfiguration = { Enabled: true, RetryOptions: { DurationInSeconds: 500 } };
      delta.DynamicPartitioningConfiguration = { Enabled: true, RetryOptions: { DurationInSeconds: 60 } };
    }
    if (['parquet', 'orc'].includes(slug) || slug.startsWith('conversion')) {
      const db = await database(w),
        cat = await catalog();
      async function conversion(id: string) {
        const t = await table(w, db.Name, id);
        const versions = await w.glue.getTableVersions({ DatabaseName: db.Name, TableName: t.Name });
        const SchemaConfiguration = {
          RoleARN,
          CatalogId: cat.CatalogId,
          Region: 'us-east-1',
          DatabaseName: db.Name,
          TableName: t.Name,
          VersionId: versions.TableVersions![0].VersionId,
        };
        const orc = slug.endsWith('orc');
        const Deserializer = orc
          ? { HiveJsonSerDe: { TimestampFormats: [id ? 'yyyy-MM' : 'yyyy-MM-dd', 'millis'] } }
          : {
              OpenXJsonSerDe: {
                ConvertDotsInJsonKeysToUnderscores: true,
                CaseInsensitive: !!id,
                ColumnToJsonKeyMappings: { id: id ? 'other' : 'identifier' },
              },
            };
        const Serializer = orc
          ? {
              OrcSerDe: {
                StripeSizeBytes: 16777216,
                BlockSizeBytes: 134217728,
                RowIndexStride: id ? 6000 : 5000,
                EnablePadding: true,
                PaddingTolerance: 0.1,
                Compression: 'ZLIB',
                BloomFilterColumns: ['id'],
                BloomFilterFalsePositiveProbability: 0.1,
                DictionaryKeyThreshold: 0.5,
                FormatVersion: 'V0_11',
              },
            }
          : {
              ParquetSerDe: {
                BlockSizeBytes: 134217728,
                PageSizeBytes: 131072,
                Compression: id ? 'SNAPPY' : 'GZIP',
                EnableDictionaryCompression: true,
                MaxPaddingBytes: 8,
                WriterVersion: 'V2',
              },
            };
        return {
          Enabled: true,
          SchemaConfiguration,
          InputFormatConfiguration: { Deserializer },
          OutputFormatConfiguration: { Serializer },
        };
      }
      Object.assign(config, {
        CompressionFormat: 'UNCOMPRESSED',
        BufferingHints: buffer(64, 60),
        DataFormatConversionConfiguration: await conversion(''),
      });
      if (editing)
        delta.DataFormatConversionConfiguration = slug.endsWith('disable')
          ? { Enabled: false }
          : await conversion('alt');
    }
    if (slug === 'delimiter') config.ProcessingConfiguration = append;
    if (slug === 'processors') config.ProcessingConfiguration = chain;
    if (slug === 'processors-lambda')
      config.ProcessingConfiguration = {
        Enabled: true,
        Processors: [processor('Lambda', { LambdaArn: await w.fn(), NumberOfRetries: '5', RoleArn: RoleARN })],
      };
    if (slug === 'processors-parameters')
      config.ProcessingConfiguration = {
        Enabled: true,
        Processors: [
          variant === 'metadata'
            ? processor('MetadataExtraction', {
                MetadataExtractionQuery: '{customer:.customer}',
                JsonParsingEngine: 'JQ-1.6',
              })
            : variant === 'aggregate'
              ? processor('RecordDeAggregation', { SubRecordType: 'JSON' })
              : extraction,
        ],
      };
    if (slug.startsWith('processing')) {
      config.ProcessingConfiguration = append;
      delta.ProcessingConfiguration = slug.endsWith('disable') ? { ...append, Enabled: false } : chain;
    }
    return { input, update, family };
  }
  const splunk = family === 'Splunk',
    rs = family === 'Redshift',
    ice = family === 'Iceberg';
  const hasSecret = ['Redshift', 'Splunk', 'HttpEndpoint', 'Snowflake'].includes(family);
  function common(changed: boolean) {
    return {
      ...(!rs && {
        BufferingHints: splunk
          ? buffer(changed ? 4 : 3, changed ? 45 : 30)
          : buffer(changed ? 10 : 9, changed ? 120 : 90),
      }),
      RetryOptions: { DurationInSeconds: changed ? 120 : 90 },
      ProcessingConfiguration: changed ? chain : append,
    };
  }
  Object.assign(config, common(false), {
    S3Configuration: { ...base, Prefix: 'stage/', CloudWatchLoggingOptions: await w.logging('s3') },
    CloudWatchLoggingOptions: await w.logging('dest'),
  });
  if (!splunk) config.RoleARN = RoleARN;
  if (hasSecret && !(splunk && slug === 'splunk') && slug !== 'http')
    config.SecretsManagerConfiguration = await secret();
  if (slug.endsWith('common')) {
    const next = await alternate();
    Object.assign(
      delta,
      common(true),
      { CloudWatchLoggingOptions: await w.logging('new') },
      ice
        ? { S3Configuration: { ...config.S3Configuration, ...next, Prefix: 'changed/' } }
        : { S3Update: { Prefix: 'changed/' } },
    );
    if (!splunk) delta.RoleARN = next.RoleARN;
    if (hasSecret) delta.SecretsManagerConfiguration = await secret('new', next.RoleARN);
  }
  if (rs) {
    const copy = (DataTableName: string) => ({ DataTableName, DataTableColumns: 'id,day', CopyOptions: "json 'auto'" });
    Object.assign(config, { ClusterJDBCURL: await redshift(w), Username: 'user', CopyCommand: copy('orders') });
    if (slug === 'redshift-backup') Object.assign(delta, { S3BackupMode: 'Enabled', S3BackupUpdate: await backup() });
    else Object.assign(config, { S3BackupMode: 'Enabled', S3BackupConfiguration: await backup() });
    if (slug === 'redshift-backup-member') delta.S3BackupUpdate = { Prefix: 'different/' };
    if (editing && slug === 'redshift')
      Object.assign(delta, {
        ClusterJDBCURL: await redshift(w, 'alt'),
        Username: 'writer',
        CopyCommand: copy('sales'),
        S3Update: { Prefix: 'sales/' },
      });
  } else if (family === 'AmazonOpenSearchServerless') {
    const create = await collections(w);
    Object.assign(config, {
      IndexName: 'events',
      CollectionEndpoint: (await create('a')).endpoint,
      S3BackupMode: 'AllDocuments',
    });
    if (editing && slug === 'serverless')
      Object.assign(delta, { IndexName: 'other', CollectionEndpoint: (await create('b')).endpoint });
  } else if (['Elasticsearch', 'Amazonopensearchservice'].includes(family)) {
    const es = family === 'Elasticsearch',
      d = await domain(w, es);
    Object.assign(config, {
      IndexName: 'events',
      TypeName: 'doc',
      IndexRotationPeriod: 'OneWeek',
      DocumentIdOptions: { DefaultDocumentIdFormat: 'NO_DOCUMENT_ID' },
      S3BackupMode: 'AllDocuments',
    });
    if (!slug.endsWith('endpoint')) config.DomainARN = d.DomainARN;
    if (editing || slug.endsWith('endpoint') || slug.endsWith('both')) config.ClusterEndpoint = d.ClusterEndpoint;
    if (editing && !slug.endsWith('common')) {
      const { DomainARN, ClusterEndpoint } = await domain(w, es, 'alt');
      Object.assign(delta, {
        DomainARN,
        ClusterEndpoint,
        IndexName: 'updated',
        TypeName: 'entry',
        IndexRotationPeriod: 'OneDay',
        DocumentIdOptions: { DefaultDocumentIdFormat: 'FIREHOSE_DEFAULT' },
      });
    }
  } else if (splunk) {
    Object.assign(config, {
      HECEndpoint: 'https://splunk.invalid:8088',
      HECEndpointType: 'Raw',
      HECAcknowledgmentTimeoutInSeconds: 400,
      S3BackupMode: 'FailedEventsOnly',
    });
    if (slug === 'splunk') config.HECToken = randomUUID();
    if (editing && slug === 'splunk')
      Object.assign(delta, {
        HECEndpoint: 'https://other.invalid:8088',
        HECEndpointType: 'Event',
        HECToken: randomUUID(),
        HECAcknowledgmentTimeoutInSeconds: 300,
        S3BackupMode: 'AllEvents',
      });
  } else if (family === 'HttpEndpoint') {
    config.EndpointConfiguration = { Url: 'https://example.invalid/path' };
    if (slug !== 'http') {
      Object.assign(config.EndpointConfiguration, { Name: 'local', AccessKey: randomUUID() });
      config.RequestConfiguration = {
        ContentEncoding: 'GZIP',
        CommonAttributes: [{ AttributeName: 'env', AttributeValue: 'local' }],
      };
      config.S3BackupMode = slug === 'http-options-backup' ? variant : 'AllData';
    }
    if (slug === 'http-options') delta.BufferingHints = buffer(10, 120);
    if (slug === 'http-options-attributes')
      delta.RequestConfiguration = {
        ContentEncoding: 'NONE',
        CommonAttributes: [{ AttributeName: 'env', AttributeValue: 'test' }],
      };
    if (slug === 'http-options-backup') delta.S3BackupMode = variant === 'AllData' ? 'FailedDataOnly' : 'AllData';
    if (slug.startsWith('http-replace')) {
      const { Url, Name } = config.EndpointConfiguration;
      delta.EndpointConfiguration = {
        Url,
        Name,
        [variant]: variant === 'Url' ? 'https://other.invalid/path' : 'other',
        ...(!slug.endsWith('omit') && { AccessKey: randomUUID() }),
      };
    }
  } else if (family === 'Snowflake') {
    const snow = (s: string) => ({
      AccountUrl: 'https://' + s + '.snowflakecomputing.com',
      User: 'u' + s,
      Database: 'd' + s,
      Schema: 's' + s,
      Table: 't' + s,
      SnowflakeRoleConfiguration: { Enabled: true, SnowflakeRole: 'role' + s },
      DataLoadingOption: s === 'one' ? 'VARIANT_CONTENT_AND_METADATA_MAPPING' : 'VARIANT_CONTENT_MAPPING',
      MetaDataColumnName: 'm' + s,
      ContentColumnName: 'c' + s,
    });
    Object.assign(config, snow('one'), {
      SnowflakeVpcConfiguration: { PrivateLinkVpceId: await services(w) },
      S3BackupMode: 'FailedDataOnly',
    });
    if (editing && slug === 'snowflake') Object.assign(delta, snow('two'), { S3BackupMode: 'AllData' });
  } else if (ice) {
    const cat = await catalog(),
      db = await database(w);
    const iceberg = async (id: string) => {
      const DestinationTableName = variant === 'new' && !id ? name + 'new' : (await table(w, db.Name, id)).Name;
      return {
        CatalogConfiguration: { CatalogARN: cat.ResourceArn, WarehouseLocation: 's3://' + name + '/wh' + id },
        SchemaEvolutionConfiguration: { Enabled: !id },
        TableCreationConfiguration: { Enabled: !id },
        DestinationTableConfigurationList: [
          {
            DestinationDatabaseName: db.Name,
            DestinationTableName,
            UniqueKeys: ['id'],
            PartitionSpec: { Identity: [{ SourceName: 'day' }] },
            S3ErrorOutputPrefix: 'error' + id + '/',
          },
        ],
      };
    };
    Object.assign(config, await iceberg(''), { AppendOnly: true });
    if (editing) delta.AppendOnly = config.AppendOnly;
    if (slug === 'database') {
      input.DeliveryStreamType = 'DatabaseAsSource';
      input.DeliveryStreamEncryptionConfigurationInput = owned;
      input.DatabaseSourceConfiguration = {
        Type: variant,
        Endpoint: 'db.invalid',
        Port: variant === 'MySQL' ? 3306 : 5432,
        SSLMode: 'Enabled',
        Databases: { Include: ['app'], Exclude: ['sys'] },
        Tables: { Include: ['app.orders'] },
        Columns: { Exclude: ['app.orders.note'] },
        SurrogateKeys: ['id'],
        SnapshotWatermarkTable: 'app.watermark',
        DatabaseSourceAuthenticationConfiguration: { SecretsManagerConfiguration: await secret() },
        DatabaseSourceVPCConfiguration: { VpcEndpointServiceName: await services(w) },
      };
    }
    if (editing && slug === 'iceberg')
      Object.assign(delta, await iceberg('alt'), {
        S3Configuration: {
          ...config.S3Configuration,
          ...(await alternate()),
          Prefix: 'new/',
          CompressionFormat: 'GZIP',
        },
      });
    if (slug === 'iceberg-logs') {
      delta.CloudWatchLoggingOptions = config.CloudWatchLoggingOptions;
      config.CloudWatchLoggingOptions = { Enabled: false };
    }
    if (slug === 'iceberg-logs-disable')
      delta.CloudWatchLoggingOptions = { ...config.CloudWatchLoggingOptions, Enabled: false };
  }
  return { input, update, family };
}
