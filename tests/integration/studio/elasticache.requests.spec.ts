import type { CacheCluster, CacheEngineVersion, Parameter } from '@aws-sdk/client-elasticache';
import { expect, test, type StudioCode } from './support/request-check';
import type { Ctx } from './support/check';
import {
  collect,
  failure,
  given,
  marked,
  nodeIds,
  nodeType,
  tags,
  token,
  zones,
  type Given,
} from './services/elasticache/direct';
import {
  accepted,
  actions,
  availability,
  checkState,
  choices,
  create,
  creation,
  edits,
  modify,
  pages,
  reads,
  refused,
  security,
} from './services/elasticache/requests';

type Fixtures = { ctx: Ctx; studio: StudioCode };
test('studio.elasticache-request-page', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const group = await g.group();
  const names = Array.from({ length: 20 }, (_, i) => g.track(g.id + '-' + i));
  for (const CacheClusterId of names)
    await g.client.createCacheCluster({
      CacheClusterId,
      Engine: 'memcached',
      CacheNodeType: nodeType,
      NumCacheNodes: 1,
    });
  for (const name of names) await g.ready(name);
  const api = await reads(s);
  let count = 0;
  const rows = await pages(
    (marker) => api.listClusters(s.endpoint, marker, s.signal),
    async (Marker) => {
      count++;
      const r = await g.client.describeCacheClusters({ MaxRecords: 20, Marker });
      return [r.CacheClusters, r.Marker];
    },
  );
  expect(count).toBeGreaterThan(1);
  expect(rows.map((r) => r.CacheClusterId)).toEqual(expect.arrayContaining(names));
  for (const name of group.MemberClusters!)
    expect(rows).toContainEqual(
      expect.objectContaining({ CacheClusterId: name, ReplicationGroupId: group.ReplicationGroupId }),
    );
  for (const row of rows) expect(api.isClusterAvailable(row)).toBe(row.CacheClusterStatus === 'available');
});

async function detail(g: Given, s: StudioCode, name = g.id) {
  const direct = await g.ready(name);
  const result = await (await reads(s)).readCluster(s.endpoint, name, s.signal);
  expect(result).toEqual({ found: true, cluster: direct });
  await checkState(s, result.cluster!);
  return result.cluster!;
}

test('studio.elasticache-request-detail', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const net = await g.subnet();
  const sg = await g.security(net.VpcId!);
  await g.create({
    Tags: tags,
    NumCacheNodes: 2,
    CacheSubnetGroupName: net.CacheSubnetGroupName,
    SecurityGroupIds: [sg],
    NetworkType: 'ipv4',
    IpDiscovery: 'ipv4',
    TransitEncryptionEnabled: true,
    AuthToken: token(),
  });
  await g.change({ NumCacheNodes: 3, ApplyImmediately: false });
  const c = await detail(g, s);
  expect(c.PendingModifiedValues?.NumCacheNodes).toBe(3);
  const api = await edits(s);
  const current = api.currentClusterSettings(c);
  expect(current).toEqual({
    Engine: c.Engine,
    EngineVersion: c.EngineVersion,
    CacheNodeType: c.CacheNodeType,
    NumCacheNodes: 2,
    CacheParameterGroupName: c.CacheParameterGroup?.CacheParameterGroupName,
    SecurityGroupIds: [sg],
    IpDiscovery: c.IpDiscovery,
  });
  expect(api.clusterChanges(c, current)).toEqual({});
  expect(api.clusterChanges(c, { ...current, NumCacheNodes: c.PendingModifiedValues!.NumCacheNodes })).toEqual({
    NumCacheNodes: 3,
  });
});
test('studio.elasticache-request-member', async ({ ctx, studio }) => {
  const g = given(ctx);
  const group = await g.group();
  const c = await detail(g, studio, group.MemberClusters![1]!);
  expect(c.ReplicationGroupId).toBe(group.ReplicationGroupId);
  expect(c.CacheNodes!.length).toBeGreaterThan(0);
});
test('studio.elasticache-request-missing', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  await g.absent();
  expect(await (await reads(s)).readCluster(s.endpoint, g.id, s.signal)).toEqual({ found: false });
});
test('studio.elasticache-request-tags', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const c = await g.create({ Tags: [...tags, { Key: 'team', Value: '' }] });
  const rows = await (await reads(s)).listTags(s.endpoint, c.ARN!, s.signal);
  expect(rows).toEqual(await g.readTags(c.ARN!));
  expect(rows.filter((t) => t.Key === 'team')).toHaveLength(2);
  expect(rows.some((t) => t.Value === '')).toBe(true);
  const api = await actions(s);
  expect(api.hasTagKey(rows, 'team')).toBe(true);
  expect(api.hasTagKey(rows, 'new')).toBe(false);
});
test('studio.elasticache-request-engines', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await choices(s);
  const direct = await g.versions();
  const engines = await api.listEngines(s.endpoint, s.signal);
  expect(engines).toEqual(
    [...new Set(direct.map((r) => r.Engine))].map((Engine) => ({
      Engine,
      CacheEngineDescription: direct.find((r) => r.Engine === Engine)!.CacheEngineDescription,
    })),
  );
  expect(engines.length).toBeGreaterThan(1);
  for (const { Engine } of engines) {
    expect(api.isMemcached(Engine!)).toBe(Engine === 'memcached');
    expect(api.needsClusterModeCheck(Engine!)).toBe(Engine === 'redis' || Engine === 'valkey');
  }
});
test('studio.elasticache-request-versions', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const selected = await g.latest('redis');
  const c = await g.create({ Engine: 'redis', EngineVersion: selected.EngineVersion });
  const api = await choices(s);
  const rows = await pages(
    (marker) => api.listVersions(s.endpoint, c.Engine!, marker, s.signal),
    async (Marker) => {
      const r = await g.client.describeCacheEngineVersions({ Engine: c.Engine, Marker });
      return [r.CacheEngineVersions, r.Marker];
    },
  );
  const match = api.matchListedVersion(c.EngineVersion, rows);
  expect(match).toEqual(selected);
  expect((await edits(s)).clusterChanges(c, { EngineVersion: match!.EngineVersion }, match!.EngineVersion)).toEqual({});
});
test('studio.elasticache-request-parameters', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const api = await choices(s);
  const family = (await g.latest('redis')).CacheParameterGroupFamily!;
  const yes = await g.parameter(family);
  const no = await g.parameter((await g.latest()).CacheParameterGroupFamily!, g.id + '-other');
  const rows = await pages(
    (marker) => api.listParameterGroups(s.endpoint, marker, s.signal),
    async (Marker) => {
      const r = await g.client.describeCacheParameterGroups({ Marker });
      return [r.CacheParameterGroups, r.Marker];
    },
  );
  expect(rows.map((r) => r.CacheParameterGroupName)).toEqual(expect.arrayContaining([yes, no]));
  expect(
    rows.some((r) => r.CacheParameterGroupFamily === family && r.CacheParameterGroupName!.endsWith('.cluster.on')),
  ).toBe(true);
  for (const row of rows) {
    const compatible = row.CacheParameterGroupFamily === family;
    expect(api.isCompatibleParameterGroup(row, family, false)).toBe(compatible);
    expect(api.isCompatibleParameterGroup(row, family, true)).toBe(
      compatible && !/^default\..*\.cluster\.on$/.test(row.CacheParameterGroupName!),
    );
  }
});
async function enable(g: Given, CacheParameterGroupName: string) {
  await g.client.modifyCacheParameterGroup({
    CacheParameterGroupName,
    ParameterNameValues: [{ ParameterName: 'cluster-enabled', ParameterValue: 'yes' }],
  });
}
test('studio.elasticache-request-mode', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const CacheParameterGroupName = await g.parameter((await g.latest('redis')).CacheParameterGroupFamily!);
  const api = await choices(s);
  for (const enabled of [false, true]) {
    if (enabled) await enable(g, CacheParameterGroupName);
    const rows = await collect<Parameter>(async (Marker) => {
      const r = await g.client.describeCacheParameters({ CacheParameterGroupName, Marker });
      return [r.Parameters, r.Marker];
    });
    const mode = rows.find((row) => row.ParameterName === 'cluster-enabled')!;
    expect(mode.ParameterValue === 'yes').toBe(enabled);
    expect(await api.checkParameterGroup(s.endpoint, CacheParameterGroupName, s.signal)).toBe(
      mode.ParameterValue !== 'yes',
    );
  }
});
test('studio.elasticache-request-subnets', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const net = await g.subnet();
  const api = await choices(s);
  const read = (marker?: string) => api.listSubnetGroups(s.endpoint, marker, s.signal);
  await pages(read, async (Marker) => {
    const r = await g.client.describeCacheSubnetGroups({ Marker });
    return [r.CacheSubnetGroups, r.Marker];
  });
  const found = await api.findChoice(read, (r) => r.CacheSubnetGroupName === net.CacheSubnetGroupName);
  expect(found).toEqual(net);
  expect(api.networkTypesFor(found!)).toEqual(net.SupportedNetworkTypes);
});
test('studio.elasticache-request-groups', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const group = await g.group();
  const api = await choices(s);
  const read = (marker?: string) => api.listReplicationGroups(s.endpoint, marker, s.signal);
  await pages(read, async (Marker) => {
    const r = await g.client.describeReplicationGroups({ Marker });
    return [r.ReplicationGroups, r.Marker];
  });
  expect(await api.findChoice(read, (r) => r.ReplicationGroupId === group.ReplicationGroupId)).toEqual(group);
});
test('studio.elasticache-request-zones', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const net = await g.subnet();
  const api = await choices(s);
  const rows = await (await availability(s)).listAvailabilityZoneDetails(s.endpoint, s.signal);
  expect(rows).toEqual((await g.zoneList()).map((r) => ({ name: r.ZoneName, id: r.ZoneId, state: r.State })));
  const allowed = net.Subnets!.map((r) => r.SubnetAvailabilityZone!.Name);
  expect(rows.length).toBeGreaterThan(allowed.length);
  expect(
    rows
      .filter((r) => api.isZoneInSubnet(r.name, net))
      .map((r) => r.name)
      .sort(),
  ).toEqual(allowed.sort());
});
function securityCase(filtered: boolean) {
  return async ({ ctx, studio: s }: Fixtures) => {
    const g = given(ctx);
    const net = await g.subnet();
    const vpc = net.VpcId!;
    const a = await g.security(vpc);
    const b = await g.security(vpc, 'second');
    const other = await g.otherVpc();
    const outside = await g.security(other, 'outside');
    const api = await choices(s);
    const source = await security(s);
    const read = async (vpcId?: string) =>
      pages(
        async (token) => {
          const r = await source.listSecurityGroupChoices(s.endpoint, vpcId ? { vpcId } : {}, token, s.signal);
          return { items: r.choices, next: r.nextToken };
        },
        async (NextToken) => {
          const r = await g.ec2.describeSecurityGroups({
            MaxResults: 50,
            NextToken,
            ...(vpcId ? { Filters: [{ Name: 'vpc-id', Values: [vpcId] }] } : {}),
          });
          return [
            r.SecurityGroups!.map((row) => ({
              id: row.GroupId!,
              name: row.GroupName,
              vpcId: row.VpcId,
              description: row.Description,
            })),
            r.NextToken,
          ];
        },
      );
    const all = await read();
    const byId = (id: string) => all.find((r) => r.id === id)!;
    expect(byId(a).vpcId).toBe(vpc);
    expect(byId(b).vpcId).toBe(vpc);
    expect(byId(outside).vpcId).toBe(other);
    expect(other).not.toBe(vpc);
    if (filtered) {
      const restricted = await read(vpc);
      expect(restricted).toContainEqual(byId(a));
      expect(restricted.map((r) => r.id)).not.toContain(outside);
      expect([byId(a), byId(outside)].filter((r) => api.isSecurityGroupInVpc(r, vpc))).toEqual([byId(a)]);
    } else {
      expect(api.securityGroupsShareVpc([byId(a), byId(b)])).toBe(true);
      expect(api.securityGroupsShareVpc([byId(a), byId(outside)])).toBe(false);
    }
  };
}
test('studio.elasticache-request-security', securityCase(false));
test('studio.elasticache-request-security-vpc', securityCase(true));
test('studio.elasticache-request-types', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const c = await g.create();
  const direct = await g.client.listAllowedNodeTypeModifications({ CacheClusterId: g.id });
  const up = direct.ScaleUpModifications!,
    down = direct.ScaleDownModifications!;
  expect(up.length).toBeGreaterThan(0);
  expect(down.length).toBeGreaterThan(0);
  const rows = await (await edits(s)).listNodeTypes(s.endpoint, g.id, s.signal);
  expect(rows).toEqual(
    [...new Set([...up, ...down])].map((type) => ({
      type,
      directions: [...(up.includes(type) ? ['Scale up'] : []), ...(down.includes(type) ? ['Scale down'] : [])],
    })),
  );
  expect(rows.some((r) => r.type === c.CacheNodeType)).toBe(false);
});

function standalone(v: CacheEngineVersion, NumCacheNodes = 1) {
  return { Engine: v.Engine!, EngineVersion: v.EngineVersion!, NumCacheNodes, CacheNodeType: nodeType };
}
test('studio.elasticache-request-minimal', async ({ ctx, studio }) => {
  const g = given(ctx);
  await create(g, studio, standalone(await g.latest(), 2));
});
test('studio.elasticache-request-single', async ({ ctx, studio }) => {
  const g = given(ctx);
  const zone = (await g.zoneList())[1]!.ZoneName!;
  const c = await create(g, studio, {
    ...standalone(await g.latest('redis')),
    PreferredAvailabilityZone: zone,
    TransitEncryptionEnabled: false,
  });
  expect(zones(c)).toEqual([zone]);
  expect(c.TransitEncryptionEnabled).toBe(false);
});
test('studio.elasticache-request-valkey', async ({ ctx, studio }) => {
  const g = given(ctx);
  const v = await g.latest('valkey');
  const pg = await g.parameter(v.CacheParameterGroupFamily!);
  const c = await create(g, studio, {
    ...standalone(v),
    CacheParameterGroupName: pg,
    NetworkType: 'dual_stack',
    IpDiscovery: 'ipv6',
    TransitEncryptionEnabled: true,
    AuthToken: token(),
  });
  expect(c).toMatchObject({
    NetworkType: 'dual_stack',
    IpDiscovery: 'ipv6',
    TransitEncryptionEnabled: true,
    AuthTokenEnabled: true,
    CacheParameterGroup: { CacheParameterGroupName: pg },
  });
  expect(c.AuthTokenLastModifiedDate).toBeInstanceOf(Date);
});
test('studio.elasticache-request-placed', async ({ ctx, studio }) => {
  const g = given(ctx);
  const v = await g.latest();
  const pg = await g.parameter(v.CacheParameterGroupFamily!);
  const net = await g.subnet();
  const sg = await g.security(net.VpcId!);
  const order = net.Subnets!.map((r) => r.SubnetAvailabilityZone!.Name!).reverse();
  expect(new Set(order).size).toBe(2);
  const Tags = [...tags, { Key: 'note', Value: '' }];
  const send = globalThis.fetch;
  let requestedPort: string | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === 'POST') {
      const params = new URLSearchParams(await request.clone().text());
      if (params.get('Action') === 'CreateCacheCluster' && params.get('CacheClusterId') === g.id)
        requestedPort = params.get('Port');
    }
    return send(request);
  }) as typeof fetch;
  let c: CacheCluster;
  try {
    c = await create(g, studio, {
      ...standalone(v, 2),
      AZMode: 'cross-az',
      PreferredAvailabilityZones: order,
      CacheParameterGroupName: pg,
      CacheSubnetGroupName: net.CacheSubnetGroupName,
      SecurityGroupIds: [sg],
      Port: 11222,
      NetworkType: 'ipv4',
      IpDiscovery: 'ipv4',
      TransitEncryptionEnabled: true,
      Tags,
    });
  } finally {
    globalThis.fetch = send;
  }
  expect(requestedPort).toBe('11222');
  expect(zones(c)).toEqual(order);
  const configPort = c.ConfigurationEndpoint!.Port;
  for (const port of [configPort, ...c.CacheNodes!.map((node) => node.Endpoint!.Port)]) {
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThanOrEqual(1);
    expect(port).toBeLessThanOrEqual(65535);
  }
  const result = await (await reads(studio)).readCluster(studio.endpoint, c.CacheClusterId!, studio.signal);
  expect(result.found).toBe(true);
  const cluster = result.cluster!;
  expect(cluster.ConfigurationEndpoint!.Port).toBe(configPort);
  const ports = (value: CacheCluster) => {
    const nodes = value.CacheNodes!;
    expect(nodes).toHaveLength(2);
    for (const node of nodes) expect(node.CacheNodeId).toBeTruthy();
    const byId = new Map(nodes.map((node) => [node.CacheNodeId, node.Endpoint!.Port]));
    expect(byId.size).toBe(2);
    return byId;
  };
  expect(ports(cluster)).toEqual(ports(c));
  expect(c).toMatchObject({
    CacheParameterGroup: { CacheParameterGroupName: pg },
    CacheSubnetGroupName: net.CacheSubnetGroupName,
    SecurityGroups: [{ SecurityGroupId: sg }],
    NetworkType: 'ipv4',
    IpDiscovery: 'ipv4',
    TransitEncryptionEnabled: true,
  });
  expect(await g.readTags(c.ARN!)).toEqual(Tags);
});
test('studio.elasticache-request-membership', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const group = await g.group();
  const input = { CacheClusterId: g.track(), ReplicationGroupId: group.ReplicationGroupId };
  const api = await creation(s);
  expect((await failure(g.client.createCacheCluster(input))).status).toBe(501);
  await expect(api.createCluster(s.endpoint, input, s.signal)).rejects.toMatchObject({
    failure: { kind: 'not-implemented', operation: 'CreateCacheCluster' },
  });
  expect((await g.readGroup()).MemberClusters).toEqual(group.MemberClusters);
  await g.absent();
});
test('studio.elasticache-request-duplicate', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const before = await g.create();
  const input = { CacheClusterId: g.id, ...standalone(await g.latest(), 2) };
  const api = await creation(s);
  await refused('CreateCacheCluster', g.client.createCacheCluster(input), () =>
    api.createCluster(s.endpoint, input, s.signal),
  );
  expect(await g.describe()).toEqual(before);
});
test('studio.elasticache-request-type', async ({ ctx, studio }) => {
  const g = given(ctx);
  await g.create();
  const types = await g.client.listAllowedNodeTypeModifications({ CacheClusterId: g.id });
  const CacheNodeType = types.ScaleDownModifications![0]!;
  expect((await modify(g, studio, { CacheNodeType })).CacheNodeType).toBe(CacheNodeType);
});
async function assertVersion(g: Given, s: StudioCode, c: CacheCluster, v: CacheEngineVersion) {
  expect(c.Engine).toBe(v.Engine);
  expect((await choices(s)).matchListedVersion(c.EngineVersion, await g.versions(c.Engine))?.EngineVersion).toBe(
    v.EngineVersion,
  );
}
test('studio.elasticache-request-version', async ({ ctx, studio }) => {
  const g = given(ctx);
  const v = await g.latest('redis');
  const prior = (await g.versions('redis')).find(
    (r) => r.CacheParameterGroupFamily === v.CacheParameterGroupFamily && r.EngineVersion !== v.EngineVersion,
  )!;
  const original = await g.create(standalone(prior));
  const pending = await g.change({ EngineVersion: v.EngineVersion, ApplyImmediately: false });
  expect(pending.PendingModifiedValues?.EngineVersion).toBe(v.EngineVersion);
  await assertVersion(g, studio, pending, prior);
  const c = await modify(g, studio, { EngineVersion: v.EngineVersion });
  await assertVersion(g, studio, c, v);
  expect(c.EngineVersion).not.toBe(original.EngineVersion);
  expect(c.PendingModifiedValues?.EngineVersion).toBeUndefined();
});
function switchVersion(engine: boolean) {
  return async ({ ctx, studio }: Fixtures) => {
    const g = given(ctx);
    const v = await g.latest(engine ? 'valkey' : 'redis');
    const start = (await g.versions('redis'))
      .filter((r) => r.CacheParameterGroupFamily !== v.CacheParameterGroupFamily)
      .at(-1)!;
    const pg = await g.parameter(v.CacheParameterGroupFamily!);
    await g.create(standalone(start));
    const c = await modify(g, studio, {
      ...(engine ? { Engine: v.Engine } : {}),
      EngineVersion: v.EngineVersion,
      CacheParameterGroupName: pg,
    });
    await assertVersion(g, studio, c, v);
    expect(c.CacheParameterGroup?.CacheParameterGroupName).toBe(pg);
    expect(marked(c)).toEqual(nodeIds(c));
  };
}
test('studio.elasticache-request-family', switchVersion(false));
test('studio.elasticache-request-engine', switchVersion(true));
test('studio.elasticache-request-parameter', async ({ ctx, studio }) => {
  const g = given(ctx);
  const v = await g.latest('redis');
  const pg = await g.parameter(v.CacheParameterGroupFamily!);
  await enable(g, pg);
  const before = await g.create(standalone(v));
  const c = await modify(g, studio, { CacheParameterGroupName: pg });
  expect(c.CacheParameterGroup?.CacheParameterGroupName).toBe(pg);
  expect(marked(c)).toEqual(nodeIds(before));
  expect(c.CacheParameterGroup?.ParameterApplyStatus).not.toBe(before.CacheParameterGroup?.ParameterApplyStatus);
  expect(c.CacheNodes![0]!.ParameterGroupStatus).toBe(c.CacheParameterGroup!.ParameterApplyStatus);
});
function grow(mode: boolean, placed: boolean) {
  return async ({ ctx, studio }: Fixtures) => {
    const g = given(ctx);
    const before = await g.create();
    const order = placed
      ? (await g.zoneList())
          .slice(1, 3)
          .map((r) => r.ZoneName!)
          .reverse()
      : undefined;
    const input = {
      NumCacheNodes: 3,
      ...(mode ? { AZMode: 'cross-az' as const } : {}),
      ...(order ? { NewAvailabilityZones: order } : {}),
    };
    const c = await modify(g, studio, input);
    expect(c.NumCacheNodes).toBe(3);
    expect(c.CacheNodes).toHaveLength(3);
    expect(nodeIds(c)).toEqual(expect.arrayContaining(nodeIds(before)));
    if (order) expect(zones(c).slice(1)).toEqual(order);
    if (mode && !placed) {
      const name = g.id + '-direct';
      await g.create({}, name);
      const control = await g.change(input, name);
      expect(zones(c)).toEqual(zones(control));
      expect(c.PreferredAvailabilityZone).toBe(control.PreferredAvailabilityZone);
    }
  };
}
test('studio.elasticache-request-grow', grow(false, false));
test('studio.elasticache-request-grow-mode', grow(true, false));
test('studio.elasticache-request-grow-zones', grow(false, true));
test('studio.elasticache-request-grow-placed', grow(true, true));
test('studio.elasticache-request-shrink', async ({ ctx, studio }) => {
  const g = given(ctx);
  const ids = nodeIds(await g.create({ NumCacheNodes: 3 }));
  const c = await modify(g, studio, { NumCacheNodes: 1, CacheNodeIdsToRemove: [ids[0]!, ids[2]!] });
  expect(c.NumCacheNodes).toBe(1);
  expect(nodeIds(c)).toEqual([ids[1]]);
});
function secret(AuthTokenUpdateStrategy: 'SET' | 'ROTATE' | 'DELETE') {
  return async ({ ctx, studio }: Fixtures) => {
    const g = given(ctx);
    const enabled = AuthTokenUpdateStrategy !== 'SET';
    const before = await g.create(enabled ? { AuthToken: token() } : {});
    expect(before.AuthTokenEnabled).toBe(enabled);
    const c = await modify(g, studio, {
      AuthTokenUpdateStrategy,
      ...(AuthTokenUpdateStrategy === 'DELETE' ? {} : { AuthToken: token() }),
    });
    expect(c.AuthTokenEnabled).toBe(AuthTokenUpdateStrategy !== 'DELETE');
    expect(c.AuthTokenLastModifiedDate).toBeInstanceOf(Date);
  };
}
test('studio.elasticache-request-set', secret('SET'));
test('studio.elasticache-request-rotate', secret('ROTATE'));
test('studio.elasticache-request-unset', secret('DELETE'));

function staleNode(reboot: boolean) {
  return async ({ ctx, studio: s }: Fixtures) => {
    const g = given(ctx);
    const stale = nodeIds(await g.create({ NumCacheNodes: 2 }))[0]!;
    const smaller = await g.change({ NumCacheNodes: 1, CacheNodeIdsToRemove: [stale] });
    const before = reboot ? smaller : await g.change({ NumCacheNodes: 2 });
    expect(nodeIds(before)).not.toContain(stale);
    if (reboot) {
      const api = await actions(s);
      await refused(
        'RebootCacheCluster',
        g.client.rebootCacheCluster({ CacheClusterId: g.id, CacheNodeIdsToReboot: [stale] }),
        () => api.rebootCluster(s.endpoint, g.id, [stale], s.signal),
      );
    } else {
      const input = { CacheClusterId: g.id, NumCacheNodes: 1, ApplyImmediately: true, CacheNodeIdsToRemove: [stale] };
      const api = await edits(s);
      await refused('ModifyCacheCluster', g.client.modifyCacheCluster(input), () =>
        api.modifyCluster(s.endpoint, input, s.signal),
      );
    }
    expect(await g.describe()).toEqual(before);
  };
}
test('studio.elasticache-request-stale-node', staleNode(false));
test('studio.elasticache-request-reboot-stale', staleNode(true));
test('studio.elasticache-request-reboot', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const pg = await g.parameter((await g.latest()).CacheParameterGroupFamily!);
  await g.create({ NumCacheNodes: 3 });
  const before = await g.change({ CacheParameterGroupName: pg });
  const ids = marked(before);
  expect(ids).toHaveLength(3);
  const result = await (await actions(s)).rebootCluster(s.endpoint, g.id, ids.slice(0, 2), s.signal);
  await checkState(s, result.CacheCluster!);
  const c = await accepted(g, s, result.CacheCluster?.CacheClusterId);
  expect(marked(c)).toEqual(ids.slice(2));
  expect(nodeIds(c)).toEqual(nodeIds(before));
});
test('studio.elasticache-request-retire', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const c = await g.create();
  const result = await (await actions(s)).deleteCluster(s.endpoint, g.id, s.signal);
  expect(result.CacheCluster?.CacheClusterId).toBe(c.CacheClusterId);
  await checkState(s, result.CacheCluster!);
  await g.absent();
});
test('studio.elasticache-request-primary', async ({ ctx, studio: s }) => {
  const g = given(ctx);
  const group = await g.group();
  const id = group.NodeGroups![0]!.NodeGroupMembers!.find((m) => m.CurrentRole === 'primary')!.CacheClusterId!;
  const api = await actions(s);
  await refused('DeleteCacheCluster', g.client.deleteCacheCluster({ CacheClusterId: id }), () =>
    api.deleteCluster(s.endpoint, id, s.signal),
  );
  expect((await g.readGroup()).MemberClusters).toEqual(group.MemberClusters);
  expect((await g.describe(id)).ReplicationGroupId).toBe(group.ReplicationGroupId);
});
function tagCase(kind: 'new' | 'overwrite' | 'remove' | 'gone' | 'stale') {
  return async ({ ctx, studio: s }: Fixtures) => {
    const g = given(ctx);
    const arn = (await g.create({ Tags: tags })).ARN!;
    const api = await actions(s);
    const before = await g.readTags(arn);
    expect(before).toEqual(tags);
    const key = kind === 'new' ? 'extra' : 'team';
    const value = kind === 'new' ? '' : 'changed';
    const save = () => api.saveTag(s.endpoint, arn, { key, value }, s.signal);
    const remove = () => api.removeTag(s.endpoint, arn, key, s.signal);
    const rest = before.filter((t) => t.Key !== key);
    if (kind === 'stale') {
      await g.retire();
      await refused(
        'AddTagsToResource',
        g.client.addTagsToResource({ ResourceName: arn, Tags: [{ Key: key, Value: value }] }),
        save,
      );
      await g.absent();
      return;
    }
    if (kind === 'gone') {
      const input = { ResourceName: arn, TagKeys: [key] };
      await g.client.removeTagsFromResource(input);
      expect(await g.readTags(arn)).toEqual(rest);
      await refused('RemoveTagsFromResource', g.client.removeTagsFromResource(input), remove);
    } else if (kind === 'remove') await remove();
    else {
      await save();
      rest.push({ Key: key, Value: value });
    }
    const byKey = (a: { Key?: string }, b: { Key?: string }) => a.Key!.localeCompare(b.Key!);
    expect((await g.readTags(arn)).sort(byKey)).toEqual(rest.sort(byKey));
  };
}
test('studio.elasticache-request-save-tag', tagCase('new'));
test('studio.elasticache-request-overwrite', tagCase('overwrite'));
test('studio.elasticache-request-remove-tag', tagCase('remove'));
test('studio.elasticache-request-gone-tag', tagCase('gone'));
test('studio.elasticache-request-tag-stale', tagCase('stale'));
test('studio.elasticache-request-security-change', async ({ ctx, studio }) => {
  const g = given(ctx);
  const net = await g.subnet();
  const first = await g.security(net.VpcId!);
  const second = await g.security(net.VpcId!, 'other');
  const before = await g.create({ CacheSubnetGroupName: net.CacheSubnetGroupName, SecurityGroupIds: [first] });
  expect(before.SecurityGroups?.map((r) => r.SecurityGroupId)).toEqual([first]);
  const c = await modify(g, studio, { SecurityGroupIds: [second] });
  expect(c.SecurityGroups?.map((r) => r.SecurityGroupId)).toEqual([second]);
});
test('studio.elasticache-request-discovery', async ({ ctx, studio }) => {
  const g = given(ctx);
  const before = await g.create({ NetworkType: 'dual_stack', IpDiscovery: 'ipv4' });
  expect(before.IpDiscovery).toBe('ipv4');
  const c = await modify(g, studio, { IpDiscovery: 'ipv6' });
  expect(c.IpDiscovery).toBe('ipv6');
  expect(c.SecurityGroups).toEqual(before.SecurityGroups);
});
