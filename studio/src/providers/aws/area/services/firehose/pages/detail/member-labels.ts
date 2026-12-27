import type { ValueKind } from '../../../../components/value-text';
import { sourceLabel } from '../list/labels';

// How a member of a description reads on the page. A member without an entry here still shows, with its name split
// into words, so a setting the emulator adds later is not lost.

const LABELS: ReadonlyMap<string, string> = new Map([
  ['AWSKMSKeyARN', 'KMS key ARN'],
  ['AuthenticationConfiguration', 'Authentication'],
  ['CatalogConfiguration', 'Catalog'],
  ['CloudWatchLoggingOptions', 'CloudWatch logging'],
  ['ClusterJDBCURL', 'Cluster JDBC URL'],
  ['CommonAttributes', 'Request attributes'],
  ['CopyCommand', 'COPY command'],
  ['CopyOptions', 'COPY options'],
  ['DataFormatConversionConfiguration', 'Format conversion'],
  ['DatabaseSourceAuthenticationConfiguration', 'Database authentication'],
  ['DatabaseSourceVPCConfiguration', 'Database network'],
  ['DeliveryStartTimestamp', 'Delivery started'],
  ['DeliveryStreamType', 'Source type'],
  ['DestinationTableConfigurationList', 'Tables'],
  ['DurationInSeconds', 'Duration (seconds)'],
  ['DynamicPartitioningConfiguration', 'Dynamic partitioning'],
  ['EncryptionConfiguration', 'Encryption'],
  ['EndpointConfiguration', 'Endpoint'],
  ['FailureDescription', 'Failure'],
  ['HECAcknowledgmentTimeoutInSeconds', 'HEC acknowledgment timeout (seconds)'],
  ['HiveJsonSerDe', 'Hive JSON SerDe'],
  ['Identity', 'Identity partition fields'],
  ['InputFormatConfiguration', 'Input format'],
  ['IntervalInSeconds', 'Interval (seconds)'],
  ['KMSEncryptionConfig', 'KMS encryption'],
  ['MetaDataColumnName', 'Metadata column name'],
  ['NoEncryptionConfig', 'Encryption setting'],
  ['OpenXJsonSerDe', 'OpenX JSON SerDe'],
  ['OrcSerDe', 'ORC SerDe'],
  ['OutputFormatConfiguration', 'Output format'],
  ['ParquetSerDe', 'Parquet SerDe'],
  ['PartitionSpec', 'Partitioning'],
  ['ProcessingConfiguration', 'Record processing'],
  ['ReadFromTimestamp', 'Read from'],
  ['RequestConfiguration', 'Request'],
  ['RequestTimestamp', 'Requested'],
  ['S3BackupDescription', 'S3 backup location'],
  ['S3DestinationDescription', 'S3 location'],
  ['SchemaConfiguration', 'Schema'],
  ['SchemaEvolutionConfiguration', 'Schema evolution'],
  ['SecretsManagerConfiguration', 'Secrets Manager'],
  ['SizeInMBs', 'Size (MB)'],
  ['SnapshotInfo', 'Snapshots'],
  ['SnowflakeRoleConfiguration', 'Snowflake role settings'],
  ['SnowflakeVpcConfiguration', 'Snowflake network'],
  ['TableCreationConfiguration', 'Table creation'],
  ['ThroughputHintInMBs', 'Throughput hint (MB per second)'],
  ['VpcConfigurationDescription', 'VPC'],
]);

const WORDS: ReadonlyMap<string, string> = new Map([
  ['Arn', 'ARN'],
  ['Id', 'ID'],
  ['Ids', 'IDs'],
  ['Json', 'JSON'],
  ['Url', 'URL'],
  ['Vpc', 'VPC'],
  ['Kinesis', 'Kinesis'],
  ['Snowflake', 'Snowflake'],
]);

export function memberLabel(member: string): string {
  return (
    LABELS.get(member) ??
    member
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(' ')
      .map((word, at) => WORDS.get(word) ?? (at === 0 || word === word.toUpperCase() ? word : word.toLowerCase()))
      .join(' ')
  );
}

/** The title of one entry in a list of settings. */
const ENTRY_TITLES: ReadonlyMap<string, string> = new Map([
  ['DestinationTableConfigurationList', 'Table'],
  ['Identity', 'Field'],
  ['Processors', 'Processor'],
  ['SnapshotInfo', 'Snapshot'],
]);

export function entryTitle(member: string, at: number): string {
  return `${ENTRY_TITLES.get(member) ?? memberLabel(member)} ${String(at + 1)}`;
}

/** The members whose value is one word of a fixed set. */
const FIXED: ReadonlySet<string> = new Set([
  'Compression',
  'CompressionFormat',
  'Connectivity',
  'ContentEncoding',
  'DataLoadingOption',
  'DefaultDocumentIdFormat',
  'DeliveryStreamType',
  'FormatVersion',
  'HECEndpointType',
  'IndexRotationPeriod',
  'KeyType',
  'NoEncryptionConfig',
  'Region',
  'RequestedBy',
  'S3BackupMode',
  'SSLMode',
  'Status',
  'Type',
  'WriterVersion',
]);

/** What a returned value is called in the list and the forms; `undefined` when they give it no other name. */
export function memberWords(member: string, value: unknown): string | undefined {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (member === 'NoEncryptionConfig' && value === 'NoEncryption') return 'No encryption';
  if (member !== 'DeliveryStreamType' || typeof value !== 'string') return undefined;
  const label = sourceLabel(value);
  return label === value ? undefined : label;
}

/** How a text value of `member` breaks, and whether it is one to take to another tool. */
export function memberText(member: string): { kind: ValueKind; copy: boolean } {
  if (/(?:ARN|Arn|URL|Url|Endpoint|WarehouseLocation)$/.test(member)) return { kind: 'address', copy: true };
  if (/Ids?$/.test(member)) return { kind: 'name', copy: true };
  if (member === 'Details') return { kind: 'text', copy: false };
  // A name keeps every space of a value that a user typed.
  return { kind: FIXED.has(member) ? 'fixed' : 'name', copy: false };
}
