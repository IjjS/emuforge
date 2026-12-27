import { expect, type StudioCode } from '../../support/request-check';
import { sentBodies } from '../../support/sent-bodies';
import { until, type Data, type World } from './direct';
import { database, table, services, domain, cluster, topic, redshift, collections } from './resources';
import { root } from './requests';

async function refusal(direct: () => Promise<unknown>, read: () => Promise<unknown>) {
  const raw = await direct().then(
    () => undefined,
    (e) => e,
  );
  expect(raw?.$metadata?.httpStatusCode).toBeGreaterThanOrEqual(400);
  const error = await read().then(
    () => undefined,
    (e) => e,
  );
  expect(error?.failure?.message).toBe(raw.message);
  expect(error.failure.code).toBe(raw.name);
}
export async function choices(w: World, studio: StudioCode, slug: string) {
  const { endpoint: e, signal: s } = studio;
  const load = (file: string) => studio.load<Data>(root + 'choices/' + file + '.ts');
  const next = slug.endsWith('-next'),
    key = slug.replace(/-next$/, ''),
    filter = key.endsWith('-filtered') ? w.name + 'match' : '';
  const cursor = (value?: string) => {
    if (next) expect(value).toBeTruthy();
    return value;
  };
  const common = await load('common/sources');
  async function source(fn: string, token?: string, group?: string) {
    const src = common[fn](e, group);
    const page = await src.read(e, filter, cursor(token), s);
    return { ...page, options: page.items.map(src.optionOf) };
  }
  const count = (size: number) => (next ? size + 1 : 2);
  if (key === 'roles') {
    await w.role('other', 'lambda');
    for (let i = 0; i < count(50); i++) await w.role('trust' + i);
    const Marker = next ? (await w.iam.listRoles({ MaxItems: 50 })).Marker : undefined;
    const raw = await w.iam.listRoles({ MaxItems: 50, Marker });
    const page = await source('firehoseRoleChoices', Marker);
    const held = raw.Roles!.filter((r) =>
      JSON.parse(decodeURIComponent(r.AssumeRolePolicyDocument!)).Statement.some(
        (v: Data) => v.Effect === 'Allow' && v.Principal.Service === 'firehose.amazonaws.com',
      ),
    );
    expect(page.options).toEqual(held.map((r) => ({ value: r.Arn, label: r.RoleName, description: r.Arn })));
    expect(page.next).toBe(raw.Marker);
    return;
  }
  if (key === 'buckets') {
    for (let i = 0; i < count(100); i++) await w.bucket(String(i));
    const ContinuationToken = next ? (await w.s3.listBuckets({ MaxBuckets: 100 })).ContinuationToken : undefined;
    const raw = await w.s3.listBuckets({ MaxBuckets: 100, ContinuationToken });
    for (const fn of ['bucketArnChoices', 'warehouseBucketChoices']) {
      const page = await source(fn, ContinuationToken);
      expect(page.options).toEqual(
        raw.Buckets!.map((b) => ({
          value: fn === 'bucketArnChoices' ? b.BucketArn : b.Name,
          label: b.Name,
          description: [b.BucketArn, b.BucketRegion].filter(Boolean).join(' · '),
        })),
      );
      expect(page.next).toBe(raw.ContinuationToken);
    }
    return;
  }
  if (key.startsWith('keys')) {
    await w.key('a');
    await w.key('b');
    const Marker = next ? (await w.kms.listKeys({ Limit: 1 })).NextMarker : undefined;
    const raw = await w.kms.listKeys({ Marker });
    const aliases = (await w.kms.listAliases({})).Aliases!;
    const rows = [];
    for (const { KeyId } of raw.Keys!) {
      const m = (await w.kms.describeKey({ KeyId })).KeyMetadata!;
      const related = aliases.filter((a) => a.TargetKeyId === KeyId);
      const base = {
        id: KeyId,
        arn: m.Arn,
        state: m.KeyState,
        usage: m.KeyUsage,
        spec: m.KeySpec,
        description: m.Description,
        aliases: related.map((a) => a.AliasName),
      };
      rows.push(base);
      if (key === 'keys-s3')
        for (const a of related) rows.push({ ...base, aliasArn: a.AliasArn, aliases: [a.AliasName] });
    }
    const page = await source(key === 'keys' ? 'streamKeyChoices' : 's3KeyChoices', Marker);
    expect(page.items).toEqual(rows);
    expect(page.options.map((o: Data) => o.value)).toEqual(rows.map((r) => ('aliasArn' in r ? r.aliasArn : r.arn)));
    expect(page.next).toBe(raw.NextMarker);
    return;
  }
  if (key === 'functions') {
    await w.fn('a');
    await w.fn('b');
    const Marker = next ? (await w.lambda.listFunctions({ MaxItems: 1 })).NextMarker : undefined;
    const raw = await w.lambda.listFunctions({ Marker }),
      page = await source('processorFunctionChoices', Marker);
    expect(page.options.map(({ value, label }: Data) => [value, label])).toEqual(
      raw.Functions!.map((f) => [f.FunctionArn, f.FunctionName]),
    );
    expect(page.next).toBe(raw.NextMarker);
    return;
  }
  if (key === 'streams') {
    await w.kinesis('a');
    await w.kinesis('b');
    const NextToken = next ? (await w.kin.listStreams({ Limit: 1 })).NextToken : undefined;
    const raw = await w.kin.listStreams({ NextToken }),
      page = await source('sourceStreamChoices', NextToken);
    expect(page.items).toEqual(
      raw.StreamSummaries!.map((d) => ({
        value: d.StreamARN,
        label: d.StreamName,
        description: [d.StreamStatus, d.StreamModeDetails?.StreamMode].filter(Boolean).join(' · '),
      })),
    );
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  if (key.startsWith('groups')) {
    await w.group('outside');
    for (let i = 0; i < count(25); i++) await w.group('match' + i);
    const input = { limit: 25, logGroupNamePattern: filter || undefined };
    const nextToken = next ? (await w.logs.describeLogGroups(input)).nextToken : undefined;
    const raw = await w.logs.describeLogGroups({ ...input, nextToken }),
      page = await source('deliveryLogGroupChoices', nextToken);
    expect(page.items).toEqual(raw.logGroups!.map((g) => ({ name: g.logGroupName, arn: g.logGroupArn ?? g.arn })));
    expect(page.next).toBe(raw.nextToken);
    return;
  }
  if (key.startsWith('log-streams')) {
    await w.logging('other');
    const logGroupName = await w.group();
    for (let i = 0; i <= count(25); i++)
      await w.logs.createLogStream({ logGroupName, logStreamName: w.name + (i ? 'match' + i : 'outside') });
    const input = {
      limit: 25,
      logGroupName,
      ...(filter ? { logStreamNamePrefix: filter } : { orderBy: 'LastEventTime' as const, descending: true }),
    };
    const nextToken = next ? (await w.logs.describeLogStreams(input)).nextToken : undefined;
    const raw = await w.logs.describeLogStreams({ ...input, nextToken }),
      page = await source('deliveryLogStreamChoices', nextToken, logGroupName);
    expect(page.items).toEqual(raw.logStreams!.map((d) => ({ name: d.logStreamName, arn: d.arn })));
    expect(page.next).toBe(raw.nextToken);
    return;
  }
  if (key === 'secrets') {
    for (let i = 0; i < count(50); i++) await w.secret((i % 2 ? 'a' : 'b') + i);
    const NextToken = next ? (await w.sm.listSecrets({ MaxResults: 50 })).NextToken : undefined;
    const raw = await w.sm.listSecrets({ MaxResults: 50, NextToken }),
      page = await source('secretChoices', NextToken);
    expect(page.items).toEqual(raw.SecretList!.map((d) => ({ name: d.Name, arn: d.ARN })));
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  if (key === 'regions') {
    const raw = await w.ec2.describeRegions({ AllRegions: true });
    expect((await source('schemaRegionChoices')).items).toEqual(
      raw.Regions!.map((r) => ({ name: r.RegionName, optInStatus: r.OptInStatus })),
    );
    return;
  }
  if (key === 'services') {
    const MaxResults = next ? 5 : 50;
    await services(w, count(MaxResults));
    const NextToken = cursor(
      next ? (await w.ec2.describeVpcEndpointServiceConfigurations({ MaxResults })).NextToken : undefined,
    );
    const raw = await w.ec2.describeVpcEndpointServiceConfigurations({ MaxResults, NextToken });
    const api = await load('common/endpoint-services');
    const page = await api.describeVpcEndpointServiceConfigurations(e, NextToken, s, MaxResults);
    expect(page.items).toEqual(
      raw.ServiceConfigurations!.map((d) => ({ name: d.ServiceName, id: d.ServiceId, state: d.ServiceState })),
    );
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  if (/^(catalog|database|table|version)/.test(key)) {
    const api = await load('catalog/glue'),
      g = w.glue;
    const catalogs = await g.getCatalogs({ IncludeRoot: true, MaxResults: 50 });
    if (key === 'catalogs') {
      const page = await api.getCatalogs(e, undefined, s);
      expect(page.items).toEqual(
        catalogs.CatalogList!.map((c) => ({
          id: c.CatalogId,
          arn: c.ResourceArn,
          description: c.Description || undefined,
        })),
      );
      expect(page.next).toBe(catalogs.NextToken);
      return;
    }
    const CatalogId = key.endsWith('catalog') ? catalogs.CatalogList![0].CatalogId : undefined;
    if (key.endsWith('catalog')) expect(CatalogId).toBeTruthy();
    const sent = sentBodies(w.ctx);
    function checkCatalog(operation: string) {
      const request = sent.at(-1)!;
      expect(request.target).toContain('.' + operation);
      const body = JSON.parse(request.text);
      if (key.endsWith('catalog')) expect(body.CatalogId).toBe(CatalogId);
      else expect(Object.hasOwn(body, 'CatalogId')).toBe(false);
    }
    const db = await database(w),
      DatabaseName = db.Name;
    const scope = { ...(CatalogId && { catalogId: CatalogId }) };
    const MaxResults = next ? 1 : 50;
    if (key.startsWith('databases')) {
      await database(w, 'more');
      const NextToken = cursor(next ? (await g.getDatabases({ CatalogId, MaxResults })).NextToken : undefined);
      const raw = await g.getDatabases({ CatalogId, MaxResults, NextToken });
      const page = await api.getDatabases(e, scope, NextToken, s, MaxResults);
      checkCatalog('GetDatabases');
      expect(page.items).toEqual(
        raw.DatabaseList!.map((d) => ({ name: d.Name, description: d.Description || undefined })),
      );
      expect(page.next).toBe(raw.NextToken);
      return;
    }
    const tableScope = { ...scope, database: DatabaseName };
    if (key === 'table-gone') {
      await db.remove();
      return refusal(
        () => g.getTables({ DatabaseName, MaxResults }),
        () => api.getTables(e, tableScope, undefined, s),
      );
    }
    const t = await table(w, DatabaseName);
    if (key.startsWith('tables')) {
      await table(w, DatabaseName, 'more');
      await table(w, (await database(w, 'other')).Name, 'outside');
      const input = { CatalogId, DatabaseName, MaxResults };
      const NextToken = cursor(next ? (await g.getTables(input)).NextToken : undefined);
      const raw = await g.getTables({ ...input, NextToken }),
        page = await api.getTables(e, tableScope, NextToken, s, MaxResults);
      checkCatalog('GetTables');
      expect(page.items).toEqual(
        raw.TableList!.map((d) => ({
          name: d.Name,
          type: d.TableType,
          location: d.StorageDescriptor!.Location,
          columns: d.StorageDescriptor!.Columns!.map((c) => ({ name: c.Name, type: c.Type })),
        })),
      );
      expect(page.next).toBe(raw.NextToken);
      return;
    }
    const input = { CatalogId, DatabaseName, TableName: t.Name, MaxResults };
    const versionScope = { ...tableScope, table: t.Name };
    if (key === 'version-gone') {
      await t.remove();
      return refusal(
        () => g.getTableVersions(input),
        () => api.getTableVersions(e, versionScope, undefined, s),
      );
    }
    await g.updateTable({ DatabaseName, TableInput: { ...t.TableInput, Description: 'new' } });
    const NextToken = cursor(next ? (await g.getTableVersions(input)).NextToken : undefined);
    const raw = await g.getTableVersions({ ...input, NextToken }),
      page = await api.getTableVersions(e, versionScope, NextToken, s, MaxResults);
    checkCatalog('GetTableVersions');
    expect(page.items).toEqual(raw.TableVersions!.map((d) => ({ id: d.VersionId, table: d.Table!.Name })));
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  const api = await load('catalog/clusters');
  if (key === 'clusters') {
    await cluster(w);
    await cluster(w, true);
    const NextToken = cursor(next ? (await w.kafka.listClustersV2({ MaxResults: 1 })).NextToken : undefined);
    const raw = await w.kafka.listClustersV2({ MaxResults: 50, NextToken }),
      page = await api.listClustersV2(e, NextToken, s);
    expect(page.items).toEqual(
      raw.ClusterInfoList!.map((c) => ({
        name: c.ClusterName,
        arn: c.ClusterArn,
        state: c.State,
        type: c.ClusterType,
      })),
    );
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  if (key.startsWith('topics')) {
    const ClusterArn = await cluster(w, key === 'topics-refused'),
      MaxResults = next ? 1 : 50;
    if (key === 'topics-refused')
      return refusal(
        () => w.kafka.listTopics({ ClusterArn, MaxResults }),
        () => api.listTopics(e, ClusterArn, undefined, s),
      );
    await topic(w, ClusterArn, 'a');
    await topic(w, ClusterArn, 'b');
    const NextToken = cursor(next ? (await w.kafka.listTopics({ ClusterArn, MaxResults })).NextToken : undefined);
    const raw = await w.kafka.listTopics({ ClusterArn, MaxResults, NextToken }),
      page = await api.listTopics(e, ClusterArn, NextToken, s, MaxResults);
    expect(page.items).toEqual(
      raw.Topics!.map((t) => ({ name: t.TopicName, arn: t.TopicArn, partitions: t.PartitionCount })),
    );
    expect(page.next).toBe(raw.NextToken);
    return;
  }
  if (key === 'redshift') {
    await redshift(w);
    await redshift(w, 'other');
    const raw = await w.rs.describeClusters({ MaxRecords: 50 }),
      page = await api.describeClusters(e, undefined, s);
    expect(page.items).toEqual(
      raw.Clusters!.map((c) => ({
        identifier: c.ClusterIdentifier,
        status: c.ClusterStatus,
        database: c.DBName,
        jdbcUrl: 'jdbc:redshift://' + c.Endpoint!.Address + ':' + c.Endpoint!.Port + '/' + c.DBName,
      })),
    );
    expect(page.next).toBe(raw.Marker);
    return;
  }
  const search = await load('catalog/search');
  if (key.startsWith('collection')) {
    const create = await collections(w),
      a = await create('a'),
      b = await create('b');
    const NextToken = cursor(next ? (await w.aoss.listCollections({ maxResults: 1 })).nextToken : undefined);
    const raw = await w.aoss.listCollections({ maxResults: 50, nextToken: NextToken });
    if (key === 'collections') {
      const page = await search.listCollections(e, NextToken, s);
      expect(page.items).toEqual(raw.collectionSummaries!.map((d) => ({ id: d.id, name: d.name, status: d.status })));
      expect(page.next).toBe(raw.nextToken);
      return;
    }
    const ids = raw.collectionSummaries!.map((c) => c.id!);
    expect(ids).toEqual(expect.arrayContaining([a.id, b.id]));
    await b.remove();
    // DeleteCollection returns while the endpoint still resolves.
    await until(async () => {
      const page = await w.aoss.listCollections({ maxResults: 50 });
      const remaining = page.collectionSummaries?.map((item) => item.id);
      return remaining?.includes(a.id) && !remaining.includes(b.id) && !page.nextToken ? true : undefined;
    });
    const held = await w.aoss.batchGetCollection({ ids }),
      result = await search.batchGetCollection(e, ids, s);
    expect(result.endpoints).toEqual(new Map(held.collectionDetails!.map((c) => [c.id, c.collectionEndpoint])));
    expect(result.refusals).toEqual(
      new Map(
        held.collectionErrorDetails!.map((d) => [d.id, [d.errorCode, d.errorMessage].filter(Boolean).join(': ')]),
      ),
    );
    expect(result.endpoints.get(a.id)).toBe(a.endpoint);
    expect(result.refusals.get(b.id)).toBeTruthy();
    return;
  }
  const es = key.startsWith('es-'),
    d = await domain(w, es);
  if (key.endsWith('-list')) {
    await domain(w, !es);
    const raw = es ? await w.es.listDomainNames({}) : await w.os.listDomainNames({ EngineType: 'OpenSearch' });
    const names = await search[es ? 'listElasticsearchDomainNames' : 'listOpenSearchDomainNames'](e, s);
    expect(names).toEqual(
      raw.DomainNames!.filter((v) => v.EngineType === (es ? 'Elasticsearch' : 'OpenSearch')).map((v) => v.DomainName),
    );
    expect(names).toContain(d.DomainName);
    return;
  }
  const read = () => search[es ? 'describeElasticsearchDomain' : 'describeDomain'](e, d.DomainName, s);
  if (key.endsWith('-gone')) {
    await d.remove();
    return refusal(d.read, read);
  }
  expect(await read()).toEqual({ name: d.DomainName, arn: d.DomainARN, endpoint: d.ClusterEndpoint });
}
