import { EC2 } from '@aws-sdk/client-ec2';
import {
  ElastiCache,
  type CacheCluster,
  type CreateCacheClusterCommandInput,
  type ModifyCacheClusterCommandInput,
  type ReplicationGroup,
} from '@aws-sdk/client-elasticache';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EnvError, expect, type Ctx } from '../../support/check';
import { emulatorDir, readEmulatorFiles } from '../../support/emulator';
import { waitFor } from '../../support/wait';

export const token = () => randomBytes(20).toString('hex');
export const tags = [
  { Key: 'team', Value: 'local' },
  { Key: 'stage', Value: 'dev' },
];
export const nodeIds = (c: CacheCluster) => c.CacheNodes!.map((n) => n.CacheNodeId!);
export const marked = (c: CacheCluster) => c.CacheParameterGroup?.CacheNodeIdsToReboot ?? [];
export const zones = (c: CacheCluster) => c.CacheNodes!.map((n) => n.CustomerAvailabilityZone);
export const nodeType = 'cache.t3.small';

// Query can give a wire code different from the SDK exception class name.
function serviceCode(error: Error) {
  return 'Code' in error && typeof error.Code === 'string' && error.Code ? error.Code : error.name;
}

export async function failure(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    if (error instanceof Error && '$metadata' in error) {
      const status = (error.$metadata as { httpStatusCode: number }).httpStatusCode;
      if (status >= 400) return { status, code: serviceCode(error), message: error.message };
    }
    throw error;
  }
  throw new Error('Expected refusal');
}

export async function collect<T>(read: (Marker?: string) => Promise<[T[] | undefined, string | undefined]>) {
  const all: T[] = [];
  let marker: string | undefined;
  do {
    const [rows, next] = await read(marker);
    all.push(...(rows ?? []));
    marker = next;
  } while (marker);
  return all;
}

export function given(ctx: Ctx, port = ctx.emulatorPort) {
  const dir = emulatorDir(ctx.home, port);
  const keys = readEmulatorFiles(dir);
  if (!keys) throw new EnvError('Missing emulator credentials');
  const config = {
    endpoint: 'https://127.0.0.1:' + port,
    region: 'us-east-1',
    credentials: { accessKeyId: keys.accessKeyId, secretAccessKey: keys.secretAccessKey },
    disableHostPrefix: true,
    maxAttempts: 1,
    requestHandler: { httpsAgent: { ca: readFileSync(path.join(dir, 'ca.pem')) } },
  };
  const client = new ElastiCache(config);
  const ec2 = new EC2(config);
  ctx.own({
    dispose: async () => {
      client.destroy();
      ec2.destroy();
    },
  });
  const id =
    'ef' +
    createHash('sha256')
      .update(ctx.runId + ':' + ctx.id)
      .digest('hex')
      .slice(0, 16);
  const removed = new Set<string>();
  const describe = async (CacheClusterId = id) =>
    (await client.describeCacheClusters({ CacheClusterId, ShowCacheNodeInfo: true })).CacheClusters![0]!;
  async function ready(name = id) {
    const held = await waitFor(30000, async () => {
      const row = await describe(name);
      return row.CacheClusterStatus === 'available' ? row : undefined;
    });
    if (!held) throw new Error('Cluster did not become available: ' + name);
    return held;
  }
  async function absent(name = id) {
    const missing = await failure(describe(id + '-unused'));
    const gone = await waitFor(30000, async () => {
      try {
        await describe(name);
        return undefined;
      } catch (error) {
        if (!(error instanceof Error) || serviceCode(error) !== missing.code) throw error;
        return true;
      }
    });
    expect(gone).toBe(true);
    removed.add(name);
  }
  async function retire(name = id) {
    await client.deleteCacheCluster({ CacheClusterId: name });
    await absent(name);
  }
  function track(name = id) {
    ctx.own({
      dispose: async () => {
        if (!removed.has(name)) {
          await ready(name);
          await retire(name);
        }
      },
    });
    return name;
  }
  async function create(options: Partial<CreateCacheClusterCommandInput> = {}, name = id) {
    await client.createCacheCluster({
      Engine: 'memcached',
      CacheNodeType: nodeType,
      NumCacheNodes: 1,
      ...options,
      CacheClusterId: track(name),
    });
    return ready(name);
  }
  async function change(options: Partial<ModifyCacheClusterCommandInput>, name = id) {
    await client.modifyCacheCluster({ CacheClusterId: name, ApplyImmediately: true, ...options });
    return ready(name);
  }
  const readTags = async (ResourceName: string) => (await client.listTagsForResource({ ResourceName })).TagList ?? [];
  const versions = (Engine?: string) =>
    collect<import('@aws-sdk/client-elasticache').CacheEngineVersion>(async (Marker) => {
      const r = await client.describeCacheEngineVersions({ Engine, Marker });
      return [r.CacheEngineVersions, r.Marker];
    });
  async function latest(engine = 'memcached') {
    const rows = await versions(engine);
    return rows.sort((a, b) => b.EngineVersion!.localeCompare(a.EngineVersion!, 'en', { numeric: true }))[0]!;
  }
  async function parameter(CacheParameterGroupFamily: string, name = id + '-pg') {
    const key = { CacheParameterGroupName: name };
    ctx.own({
      dispose: async () => {
        await client.deleteCacheParameterGroup(key);
      },
    });
    await client.createCacheParameterGroup({ ...key, CacheParameterGroupFamily, Description: id });
    return name;
  }
  const groupKey = { ReplicationGroupId: id + '-rg' };
  const readGroup = async () => (await client.describeReplicationGroups(groupKey)).ReplicationGroups![0]!;
  async function group() {
    ctx.own({
      dispose: async () => {
        await client.deleteReplicationGroup(groupKey);
        const gone = await waitFor(30000, async () => {
          const groups = await collect<ReplicationGroup>(async (Marker) => {
            const page = await client.describeReplicationGroups({ Marker });
            return [page.ReplicationGroups, page.Marker];
          });
          return groups.some((r) => r.ReplicationGroupId === groupKey.ReplicationGroupId) ? undefined : true;
        });
        expect(gone).toBe(true);
      },
    });
    await client.createReplicationGroup({
      ...groupKey,
      ReplicationGroupDescription: id,
      Engine: 'redis',
      NumCacheClusters: 2,
      CacheNodeType: nodeType,
    });
    const held = await waitFor(30000, async () => {
      const r = await readGroup();
      return r.Status === 'available' ? r : undefined;
    });
    if (!held || (held.MemberClusters?.length ?? 0) < 2) throw new Error('Missing group members');
    for (const name of held.MemberClusters!) await ready(name);
    return held;
  }
  async function subnet() {
    const subnets = (await ec2.describeSubnets({})).Subnets!.filter((s) => s.DefaultForAz).slice(0, 2);
    const key = { CacheSubnetGroupName: id + '-net' };
    ctx.own({
      dispose: async () => {
        await client.deleteCacheSubnetGroup(key);
      },
    });
    await client.createCacheSubnetGroup({
      ...key,
      CacheSubnetGroupDescription: id,
      SubnetIds: subnets.map((s) => s.SubnetId!),
    });
    return (await client.describeCacheSubnetGroups(key)).CacheSubnetGroups![0]!;
  }
  async function security(VpcId: string, suffix = 'sg') {
    let GroupId: string | undefined;
    ctx.own({
      dispose: async () => {
        if (GroupId) await ec2.deleteSecurityGroup({ GroupId });
      },
    });
    GroupId = (await ec2.createSecurityGroup({ VpcId, GroupName: id + '-' + suffix, Description: id })).GroupId!;
    return GroupId;
  }
  async function otherVpc() {
    let VpcId: string | undefined;
    ctx.own({
      dispose: async () => {
        if (VpcId) await ec2.deleteVpc({ VpcId });
      },
    });
    VpcId = (
      await ec2.createVpc({
        CidrBlock: '10.50.0.0/16',
        TagSpecifications: [{ ResourceType: 'vpc', Tags: [{ Key: 'Name', Value: id }] }],
      })
    ).Vpc!.VpcId!;
    return VpcId;
  }
  const zoneList = async () => (await ec2.describeAvailabilityZones({})).AvailabilityZones!;
  return {
    id,
    client,
    ec2,
    removed,
    describe,
    ready,
    absent,
    retire,
    track,
    create,
    change,
    readTags,
    versions,
    latest,
    parameter,
    group,
    readGroup,
    subnet,
    security,
    otherVpc,
    zoneList,
  };
}
export type Given = ReturnType<typeof given>;
