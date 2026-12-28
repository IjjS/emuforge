import { test, expect, type StudioCode } from './support/request-check';
import { Recovery, load, need, pages, pairs, refused, value, type PageMode } from './services/rds/recovery';
import {
  db,
  cluster,
  opposite,
  detail,
  family,
  groupPages,
  inventory,
  makeGroup,
  makeSubnet,
  parameters,
  parameterPages,
  subnet,
  subnetPages,
  type Kind,
} from './services/rds/groups';
import { RdsNetwork } from './services/rds/choices';
import { rdsPrefix, type Xml } from './services/rds/rds';
import { first } from './services/rds/rds-requests';

async function createGroup(g: Recovery, studio: StudioCode, kind: Kind, tags: typeof pairs) {
  const api = await load(studio, 'services/rds/parameter-group-api');
  const create = kind === db ? api.createDbParameterGroup : api.createClusterParameterGroup;
  const versions = await g.all('DescribeDBEngineVersions', 'DBEngineVersions', {
    Engine: kind === db ? 'postgres' : 'aurora-postgresql',
  });
  const f = need(versions.map((x) => value(x, 'DBParameterGroupFamily')).find((x) => x === family(kind)));
  const name = g.prefix + '-test',
    description = 'My group';
  g.ownGroup(kind, name);
  const send = (description: string) =>
    create(studio.endpoint, { name: name.toUpperCase(), description, family: f, tags }, studio.signal);
  expect(await send(description)).toBe(name);
  const made = await detail(g, kind, name);
  expect(made).toMatchObject({ name, description, family: f });
  expect(await g.tags(made.arn)).toEqual(tags);
  await refused(send('Duplicate'));
  expect(await detail(g, kind, name)).toEqual(made);
  expect(await g.tags(made.arn)).toEqual(tags);
}
async function both(g: Recovery, kind: Kind) {
  const name = g.prefix + '-same';
  await makeGroup(g, kind, name);
  await makeGroup(g, opposite(kind), name);
  const defaults = need(
    (await inventory(g, kind)).find((x) => x.family === family(kind) && x.name.startsWith('default.')),
  );
  return { name, defaults };
}
async function edit(g: Recovery, studio: StudioCode, kind: Kind) {
  const { name } = await both(g, kind);
  const api = await load(studio, 'services/rds/parameter-group-api');
  const modify = kind === db ? api.modifyDbParameterGroup : api.modifyClusterParameterGroup;
  const other = await parameters(g, opposite(kind), name);
  const read = () => parameters(g, kind, name);
  const original = await read();
  const range = (type: string) =>
    need(
      original.find(
        (p) =>
          p.modifiable &&
          p.dataType === 'integer' &&
          p.applyType === type &&
          /^\d+-\d+$/.test(p.allowedValues ?? '') &&
          Number(p.allowedValues!.split('-')[1]) - Number(p.allowedValues!.split('-')[0]) > 4,
      ),
    );
  const dynamic = range('dynamic'),
    fixed = range('static');
  function inputs(p: typeof dynamic) {
    const min = Number(p.allowedValues!.split('-')[0]);
    return [min, min + 1, min + 2].map(String).filter((x) => x !== p.value);
  }
  const [a, b] = inputs(dynamic);
  const send = (key: string, v: string, method: 'immediate' | 'pending-reboot') =>
    modify(studio.endpoint, name, { name: key, value: v, method }, studio.signal);
  for (const [key, v, method] of [
    [dynamic.name, a!, 'immediate'],
    [dynamic.name, b!, 'pending-reboot'],
    [dynamic.name, b!, 'immediate'],
    [fixed.name, inputs(fixed)[0]!, 'pending-reboot'],
  ] as const) {
    const before = await read();
    expect(await send(key, v, method)).toBe(name);
    const after = await read();
    const changed = need(after.find((x) => x.name === key));
    expect(changed).toMatchObject({ value: v, applyMethod: method });
    expect(await parameters(g, kind, name, 'user')).toContainEqual(changed);
    expect(changed.source).not.toBe(original.find((x) => x.name === key)?.source);
    expect(after.filter((x) => x.name !== key)).toEqual(before.filter((x) => x.name !== key));
    expect(await parameters(g, opposite(kind), name)).toEqual(other);
  }
  const before = await read();
  await refused(send(dynamic.name, String(Number(dynamic.allowedValues!.split('-')[0]) - 1), 'immediate'));
  expect(await read()).toEqual(before);
  expect(await parameters(g, opposite(kind), name)).toEqual(other);
}
async function families(g: Recovery, studio: StudioCode, mode: PageMode) {
  const api = await load(studio, 'services/rds/parameter-group-api');
  function distinct(rows: Xml[]) {
    const seen = new Set<string>();
    return rows.flatMap((x) => {
      const family = value(x, 'DBParameterGroupFamily');
      if (!family || seen.has(family)) return [];
      seen.add(family);
      return [{ family, engine: value(x, 'Engine'), version: value(x, 'EngineVersion') }];
    });
  }
  await pages(
    g,
    mode,
    (m) => api.listParameterFamilies(studio.endpoint, m, studio.signal),
    'DescribeDBEngineVersions',
    'DBEngineVersions',
    distinct,
    {},
    100,
  );
  expect(await api.readParameterFamilies(studio.endpoint, studio.signal)).toEqual(
    distinct(await g.all('DescribeDBEngineVersions', 'DBEngineVersions')),
  );
}
async function createSubnet(g: Recovery, net: RdsNetwork, studio: StudioCode, tags: typeof pairs) {
  const api = await load(studio, 'services/rds/subnet-group-api');
  const name = g.prefix + '-new',
    description = 'Two zones';
  g.ownGroup('DBSubnetGroup', name);
  const send = (description: string) =>
    api.createSubnetGroup(
      studio.endpoint,
      { name: name.toUpperCase(), description, subnetIds: net.subnets, tags },
      studio.signal,
    );
  expect(await send(description)).toBe(name);
  const read = async () =>
    subnet(need(first(await g.call('DescribeDBSubnetGroups', { DBSubnetGroupName: name }), 'DBSubnetGroup')));
  const made = await read();
  expect(made).toMatchObject({ name, description, vpcId: net.vpcId });
  expect(made.subnets.map((x) => x.id).sort()).toEqual([...net.subnets].sort());
  expect(await g.tags(need(made.arn))).toEqual(tags);
  await refused(send('Changed'));
  expect(await read()).toEqual(made);
  expect(await g.tags(need(made.arn))).toEqual(tags);
}
test('studio.rds-request-db-restore-subnets', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network32x'), 132);
  const g = new Recovery(ctx, 'batch32x');
  await subnetPages(g, net, studio, 'first', true);
});
test('studio.rds-request-db-restore-subnets-next', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network33x'), 133);
  const g = new Recovery(ctx, 'batch33x');
  await subnetPages(g, net, studio, 'next', true);
});
test('studio.rds-request-subnet-group-pages', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network45x'), 145);
  const g = new Recovery(ctx, 'batch45x');
  await subnetPages(g, net, studio, 'first', false);
});
test('studio.rds-request-subnet-group-pages-next', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network46x'), 146);
  const g = new Recovery(ctx, 'batch46x');
  await subnetPages(g, net, studio, 'next', false);
});
test('studio.rds-request-subnet-group-create', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network47x'), 147);
  const g = new Recovery(ctx, 'batch47x');
  await createSubnet(g, net, studio, []);
});
test('studio.rds-request-subnet-group-create-tags', async ({ ctx, studio }) => {
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network48x'), 148);
  const g = new Recovery(ctx, 'batch48x');
  await createSubnet(g, net, studio, pairs);
});
test('studio.rds-request-subnet-group-delete', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/subnet-group-api');
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network49x'), 149);
  const second = await RdsNetwork.make(ctx, ctx.emulatorPort, rdsPrefix(ctx, 'network49y'), 150);
  const g = new Recovery(ctx, 'batch49x');
  const free = g.prefix + '-free';
  await makeSubnet(g, second, free);
  await g.instance(g.prefix + '-placed', net.subnetGroup);
  const read = async () => (await g.all('DescribeDBSubnetGroups', 'DBSubnetGroups')).map(subnet);
  await api.deleteSubnetGroup(e, free, s);
  const left = await read();
  expect(left.map((x) => x.name)).not.toContain(free);
  await refused(api.deleteSubnetGroup(e, net.subnetGroup, s));
  expect(await read()).toEqual(left);
  expect(left.map((x) => x.name)).toContain(net.subnetGroup);
});
test('studio.rds-request-parameter-families', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch50x');
  await families(g, studio, 'first');
});
test('studio.rds-request-parameter-families-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch51x');
  await families(g, studio, 'next');
});
test('studio.rds-request-db-restore-parameters', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch34x');
  await groupPages(g, studio, db, 'first', true);
});
test('studio.rds-request-db-restore-parameters-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch35x');
  await groupPages(g, studio, db, 'next', true);
});
test('studio.rds-request-db-group-reads', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch54x');
  await groupPages(g, studio, db, 'first', false);
});
test('studio.rds-request-db-group-reads-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch55x');
  await groupPages(g, studio, db, 'next', false);
});
test('studio.rds-request-cluster-group-reads', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch63x');
  await groupPages(g, studio, cluster, 'first', false);
});
test('studio.rds-request-cluster-group-reads-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch64x');
  await groupPages(g, studio, cluster, 'next', false);
});
test('studio.rds-request-db-group-create', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch52x');
  await createGroup(g, studio, db, []);
});
test('studio.rds-request-db-group-create-tags', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch53x');
  await createGroup(g, studio, db, pairs);
});
test('studio.rds-request-db-group-detail', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/parameter-group-api');
  const g = new Recovery(ctx, 'batch56x');
  const { name, defaults } = await both(g, db);
  for (const id of [name, defaults.name])
    expect(await api.getDbParameterGroup(e, id, s)).toEqual(await detail(g, db, id));
  await refused(api.getDbParameterGroup(e, g.prefix + '-missing', s));
});
test('studio.rds-request-db-parameters', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch57x');
  await parameterPages(g, studio, db, 'first');
});
test('studio.rds-request-db-parameters-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch58x');
  await parameterPages(g, studio, db, 'next');
});
test('studio.rds-request-db-group-edit', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch59x');
  await edit(g, studio, db);
});
test('studio.rds-request-db-group-delete', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/parameter-group-api');
  const g = new Recovery(ctx, 'batch60x');
  const { name, defaults } = await both(g, db);
  const other = await detail(g, opposite(db), name);
  await api.deleteDbParameterGroup(e, name, s);
  expect((await inventory(g, db)).map((x) => x.name)).not.toContain(name);
  expect(await detail(g, opposite(db), name)).toEqual(other);
  await refused(api.deleteDbParameterGroup(e, defaults.name, s));
  expect(await detail(g, db, defaults.name)).toEqual(defaults);
});
test('studio.rds-request-cluster-group-create', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch61x');
  await createGroup(g, studio, cluster, []);
});
test('studio.rds-request-cluster-group-create-tags', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch62x');
  await createGroup(g, studio, cluster, pairs);
});
test('studio.rds-request-cluster-group-detail', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/parameter-group-api');
  const g = new Recovery(ctx, 'batch65x');
  const { name, defaults } = await both(g, cluster);
  for (const id of [name, defaults.name])
    expect(await api.getClusterParameterGroup(e, id, s)).toEqual(await detail(g, cluster, id));
  await refused(api.getClusterParameterGroup(e, g.prefix + '-missing', s));
});
test('studio.rds-request-cluster-parameters', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch66x');
  await parameterPages(g, studio, cluster, 'first');
});
test('studio.rds-request-cluster-parameters-next', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch67x');
  await parameterPages(g, studio, cluster, 'next');
});
test('studio.rds-request-cluster-group-edit', async ({ ctx, studio }) => {
  const g = new Recovery(ctx, 'batch68x');
  await edit(g, studio, cluster);
});
test('studio.rds-request-cluster-group-delete', async ({ ctx, studio }) => {
  const { endpoint: e, signal: s } = studio;
  const api = await load(studio, 'services/rds/parameter-group-api');
  const g = new Recovery(ctx, 'batch69x');
  const { name, defaults } = await both(g, cluster);
  const other = await detail(g, opposite(cluster), name);
  await api.deleteClusterParameterGroup(e, name, s);
  expect((await inventory(g, cluster)).map((x) => x.name)).not.toContain(name);
  expect(await detail(g, opposite(cluster), name)).toEqual(other);
  await refused(api.deleteClusterParameterGroup(e, defaults.name, s));
  expect(await detail(g, cluster, defaults.name)).toEqual(defaults);
});
