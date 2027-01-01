import { test, expect, type StudioCode } from './support/request-check';
import {
  Recovery,
  load,
  need,
  pages,
  pairs,
  queryWrite,
  refused,
  snapshot,
  value,
  date,
  texts,
  tagInput,
} from './services/rds/recovery';
import { reportsNoInstance, restingInstance, reportsNoCluster } from './services/rds/rds';
import { seedSnapshot, ownSnapshot } from './services/rds/cluster-actions';
import { first } from './services/rds/rds-requests';

async function sources(g: Recovery) {
  const db = await g.instance(),
    member = await g.member();
  const manual = await g.take(db),
    other = await g.take(member, g.prefix + '-other');
  const auto = await g.ready(await g.auto(db));
  return { db, member, manual, other, auto };
}
test('studio.rds-request-db-snapshot-pages', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch0x');
  const source = await g.instance();
  await g.auto(source);
  for (let n = 0; n < 21; n++) await g.take(source, g.prefix + (n === 0 ? '-A' : n === 1 ? '-a' : '-n' + n));
  await pages(
    g,
    'first',
    (m) => api.listDbSnapshots(e, m, s),
    'DescribeDBSnapshots',
    'DBSnapshots',
    (rows) => rows.map(snapshot),
  );
});
test('studio.rds-request-db-snapshot-pages-next', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch1x');
  const source = await g.instance();
  await g.auto(source);
  for (let n = 0; n < 21; n++) await g.take(source, g.prefix + (n === 0 ? '-A' : n === 1 ? '-a' : '-n' + n));
  await pages(
    g,
    'next',
    (m) => api.listDbSnapshots(e, m, s),
    'DescribeDBSnapshots',
    'DBSnapshots',
    (rows) => rows.map(snapshot),
  );
});
test('studio.rds-request-db-snapshot-source', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch2x');
  const { manual, auto, other } = await sources(g);
  for (const row of [manual, auto, other]) expect(await api.getDbSnapshot(e, row.id, s)).toEqual(row);
  await g.call('DeleteDBSnapshot', { DBSnapshotIdentifier: manual.id });
  await refused(api.getDbSnapshot(e, manual.id, s));
});
test('studio.rds-request-db-snapshot-take', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch3x');
  for (const source of [await g.instance(), await g.member()]) {
    const id = source + '-new';
    g.ownSnapshot(id);
    const tags = [] as typeof pairs;
    const take = () => api.createDbSnapshot(e, source, id, tags, s);
    expect(await queryWrite('CreateDBSnapshot', { DBInstanceIdentifier: source, DBSnapshotIdentifier: id }, take)).toBe(
      id,
    );
    const row = await g.ready(id);
    expect(row).toMatchObject({ id, sourceId: source });
    expect(await g.tags(need(row.arn))).toEqual(tags);
    await refused(take());
    expect(await g.ready(id)).toEqual(row);
    expect(await g.tags(need(row.arn))).toEqual(tags);
  }
});
test('studio.rds-request-db-snapshot-take-tags', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch4x');
  for (const source of [await g.instance(), await g.member()]) {
    const id = source + '-new';
    g.ownSnapshot(id);
    const tags = pairs;
    const take = () => api.createDbSnapshot(e, source, id, tags, s);
    expect(await take()).toBe(id);
    const row = await g.ready(id);
    expect(row).toMatchObject({ id, sourceId: source });
    expect(await g.tags(need(row.arn))).toEqual(tags);
    await refused(take());
    expect(await g.ready(id)).toEqual(row);
    expect(await g.tags(need(row.arn))).toEqual(tags);
  }
});
test('studio.rds-request-db-snapshot-delete', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/db-snapshot-api');
  const g = new Recovery(ctx, 'batch5x');
  const { manual, auto, other } = await sources(g);
  for (const row of [manual, auto]) {
    await api.deleteDbSnapshot(e, row.id, s);
    const remaining = await g.snapshots();
    expect(remaining.map((x) => x.id)).not.toContain(row.id);
    expect(remaining).toContainEqual(other);
    await refused(api.deleteDbSnapshot(e, row.id, s));
    expect(await g.snapshots()).toEqual(remaining);
  }
});
test('studio.rds-request-db-final-snapshot', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/api');
  const g = new Recovery(ctx, 'batch6x');
  const { db, member, manual, other } = await sources(g);
  for (const [source, taken] of [
    [db, manual],
    [member, other],
  ] as const) {
    await refused(api.actOnInstance(e, 'delete', source, s, taken.id));
    expect(await restingInstance(ctx, g.port, source)).toMatchObject({ id: source });
    expect(await g.ready(taken.id)).toEqual(taken);
    const id = source + '-final';
    g.ownSnapshot(id);
    await queryWrite('DeleteDBInstance', { DBInstanceIdentifier: source, FinalDBSnapshotIdentifier: id }, () =>
      api.actOnInstance(e, 'delete', source, s, id),
    );
    expect(await reportsNoInstance(ctx, g.port, source)).toBe(true);
    const row = await g.ready(id);
    expect(row).toMatchObject({ id, sourceId: source, type: taken.type });
    expect(
      (await g.all('DescribeDBSnapshots', 'DBSnapshots', { DBInstanceIdentifier: source })).map(snapshot),
    ).toContainEqual(row);
  }
});
async function tagged(g: Recovery) {
  const db = await g.instance(),
    cluster = await g.cluster();
  const manual = await g.take(db),
    auto = await g.ready(await g.auto(db));
  const cs = g.prefix + '-cs';
  ownSnapshot(g.ctx, g.port, cs);
  const created = await g.call('CreateDBClusterSnapshot', {
    DBClusterIdentifier: cluster,
    DBClusterSnapshotIdentifier: cs,
    ...tagInput,
  });
  const arns = [
    value(await g.database(db), 'DBInstanceArn'),
    first(await g.call('DescribeDBClusters', { DBClusterIdentifier: cluster }), 'DBClusterArn')?.text,
    manual.arn,
    auto.arn,
    first(created, 'DBClusterSnapshotArn')?.text,
  ].map((a) => need(a));
  return { arns, manual };
}
test('studio.rds-request-resource-tags', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/resource-tag-api');
  const g = new Recovery(ctx, 'batch70x');
  const { arns, manual } = await tagged(g);
  for (const arn of arns) {
    const check = async () => {
      const direct = await g.tags(arn);
      const tags = await api.listResourceTags(e, arn, s);
      expect(tags).toEqual(direct);
      for (const k of [...direct.map((x) => x.key), 'Origin', 'absent'])
        expect(api.holdsTagKey(tags, k)).toBe(direct.some((x) => x.key === k));
    };
    await check();
    await g.call('AddTagsToResource', {
      ResourceName: arn,
      'Tags.Tag.1.Key': 'empty',
      'Tags.Tag.1.Value': '',
      'Tags.Tag.2.Key': 'missing',
      'Tags.Tag.3.Key': 'literal',
      'Tags.Tag.3.Value': 'a+b /:=@',
    });
    const keys = await g.tags(arn);
    expect(keys).toEqual(
      expect.arrayContaining([
        { key: 'empty', value: '' },
        { key: 'missing', value: undefined },
        { key: 'literal', value: 'a+b /:=@' },
      ]),
    );
    await check();
    await g.call('RemoveTagsFromResource', {
      ResourceName: arn,
      ...Object.fromEntries(keys.map((x, i) => ['TagKeys.member.' + (i + 1), x.key])),
    });
    expect(await g.tags(arn)).toEqual([]);
    await check();
  }
  await g.call('DeleteDBSnapshot', { DBSnapshotIdentifier: manual.id });
  await refused(api.listResourceTags(e, need(manual.arn), s));
});
test('studio.rds-request-save-resource-tag', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/resource-tag-api');
  const g = new Recovery(ctx, 'batch71x');
  const { arns } = await tagged(g);
  for (const arn of arns) {
    const before = await g.tags(arn);
    for (const v of ['a+b /:=@', '']) {
      const tag = { key: 'new', value: v };
      await api.saveResourceTag(e, arn, tag, s);
      const after = await g.tags(arn);
      expect(after).toHaveLength(before.length + 1);
      expect(after).toEqual(expect.arrayContaining([...before, tag]));
    }
    const saved = await g.tags(arn);
    await refused(api.saveResourceTag(e, arn, { key: 'rds:no', value: 'test' }, s));
    expect(await g.tags(arn)).toEqual(saved);
  }
});
test('studio.rds-request-remove-resource-tag', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/resource-tag-api');
  const g = new Recovery(ctx, 'batch72x');
  const { arns, manual } = await tagged(g);
  for (const arn of arns) {
    await g.call('AddTagsToResource', {
      ResourceName: arn,
      'Tags.Tag.1.Key': 'chosen',
      'Tags.Tag.1.Value': 'x',
      'Tags.Tag.2.Key': 'keep',
      'Tags.Tag.2.Value': 'y',
    });
    const keys = (await g.tags(arn)).map((t) => t.key);
    expect(keys).toContain('chosen');
    if (arn === manual.arn) expect(keys).toContain('seed');
    for (const key of keys.includes('seed') ? ['chosen', 'seed'] : ['chosen']) {
      const before = await g.tags(arn);
      await api.removeResourceTag(e, arn, key, s);
      expect(await g.tags(arn)).toEqual(before.filter((t) => t.key !== key));
    }
  }
  await g.withStackInstance(async (name, arn) => {
    const key = 'aws:cloudformation:stack-name';
    const before = await g.tags(arn);
    expect(before).toContainEqual({ key, value: name });
    await api.removeResourceTag(e, arn, key, s);
    expect(await g.tags(arn)).toEqual(before.filter((t) => t.key !== key));
  });
  await g.call('DeleteDBSnapshot', { DBSnapshotIdentifier: manual.id });
  await refused(api.removeResourceTag(e, need(manual.arn), 'keep', s));
});
async function history(g: Recovery, studio: StudioCode, type: 'db-instance' | 'db-cluster', mode: 'first' | 'next') {
  const { ctx } = g;
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/source-event-api');
  test.setTimeout(300000);
  const id = await g.instance(),
    unrelated = await g.instance(g.prefix + '-other');
  await g.cluster(id);
  expect(await api.listSourceEvents(e, { type, id: id + '-unused' }, undefined, s)).toEqual({ items: [] });
  for (let n = 0; n < 24; n++) {
    await Promise.all(
      [id, unrelated].map(async (name) => {
        await g.call('RebootDBInstance', { DBInstanceIdentifier: name });
        expect(await restingInstance(ctx, g.port, name)).not.toBeNull();
      }),
    );
    await g.call('DeleteDBCluster', { DBClusterIdentifier: id, SkipFinalSnapshot: 'true' });
    expect(await reportsNoCluster(ctx, g.port, id)).toBe(true);
    await g.cluster(id);
  }
  const scope = { SourceType: type, SourceIdentifier: id };
  const full = await g.all('DescribeEvents', 'Events', { ...scope, MaxRecords: '100' });
  for (const row of full) {
    expect(value(row, 'SourceType')).toBe(type);
    expect(value(row, 'SourceIdentifier')).toBe(id);
  }
  const events = full.map((row) => ({
    date: date(value(row, 'Date')),
    message: value(row, 'Message'),
    categories: texts(row, 'EventCategories'),
  }));
  const seen = await pages(
    g,
    mode,
    (m) => api.listSourceEvents(e, { type, id }, m, s),
    'DescribeEvents',
    'Events',
    (rows) =>
      rows.map((row) => ({
        date: date(value(row, 'Date')),
        message: value(row, 'Message'),
        categories: texts(row, 'EventCategories'),
      })),
    scope,
  );
  expect(seen).toEqual(mode === 'first' ? events.slice(0, 20) : events);
  expect(await api.readSourceEvents(e, { type, id }, s)).toEqual(
    events.sort((a, b) => need(b.date).getTime() - need(a.date).getTime()),
  );
}
test('studio.rds-request-db-instance-events', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch73x');
  await history(g, studio, 'db-instance', 'first');
});
test('studio.rds-request-db-instance-events-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch74x');
  await history(g, studio, 'db-instance', 'next');
});
test('studio.rds-request-db-cluster-events', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch75x');
  await history(g, studio, 'db-cluster', 'first');
});
test('studio.rds-request-db-cluster-events-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch76x');
  await history(g, studio, 'db-cluster', 'next');
});
test('studio.rds-request-cluster-snapshot-arns', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/cluster-snapshot-api');
  const g = new Recovery(ctx, 'batch77x');
  const cluster = await g.cluster();
  for (let n = 0; n < 21; n++) await seedSnapshot(ctx, g.port, cluster, g.prefix + '-snap' + n);
  await pages(
    g,
    'first',
    (m) => api.listClusterSnapshots(e, m, s),
    'DescribeDBClusterSnapshots',
    'DBClusterSnapshots',
    (rows) =>
      rows.map((row) => ({
        id: value(row, 'DBClusterSnapshotIdentifier'),
        arn: need(value(row, 'DBClusterSnapshotArn')),
        status: value(row, 'Status'),
        sourceId: value(row, 'DBClusterIdentifier'),
        engine: value(row, 'Engine'),
      })),
    { SnapshotType: 'manual' },
  );
});
test('studio.rds-request-cluster-snapshot-arns-next', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/cluster-snapshot-api');
  const g = new Recovery(ctx, 'batch78x');
  const cluster = await g.cluster();
  for (let n = 0; n < 21; n++) await seedSnapshot(ctx, g.port, cluster, g.prefix + '-snap' + n);
  await pages(
    g,
    'next',
    (m) => api.listClusterSnapshots(e, m, s),
    'DescribeDBClusterSnapshots',
    'DBClusterSnapshots',
    (rows) =>
      rows.map((row) => ({
        id: value(row, 'DBClusterSnapshotIdentifier'),
        arn: need(value(row, 'DBClusterSnapshotArn')),
        status: value(row, 'Status'),
        sourceId: value(row, 'DBClusterIdentifier'),
        engine: value(row, 'Engine'),
      })),
    { SnapshotType: 'manual' },
  );
});
