import type {
  CacheCluster,
  CacheEngineVersion,
  CacheParameterGroup,
  CacheSubnetGroup,
  CreateCacheClusterCommandInput,
  ModifyCacheClusterCommandInput,
  ReplicationGroup,
  Tag,
} from '@aws-sdk/client-elasticache';
import { expect, type StudioCode } from '../../support/request-check';
import { failure, type Given } from './direct';

type Call<A extends unknown[], T = unknown> = (endpoint: string, ...args: [...A, AbortSignal]) => Promise<T>;
type Page<T> = { items: T[]; next?: string };
type Read<T> = (marker?: string) => Promise<Page<T>>;
type Listing<T> = Call<[string | undefined], Page<T>>;
type Security = { id: string; vpcId?: string; name?: string; description?: string };
type Edit = Partial<ModifyCacheClusterCommandInput>;
type Result = { CacheCluster?: CacheCluster };
const area = 'providers/aws/area/';
const base = area + 'services/elasticache/';
export const reads = (s: StudioCode) =>
  s.load<{
    listClusters: Listing<CacheCluster>;
    readCluster: Call<[string], { found: boolean; cluster?: CacheCluster }>;
    listTags: Call<[string], Tag[]>;
    isClusterAvailable: (c: CacheCluster) => boolean;
  }>(base + 'api.ts');
export const choices = (s: StudioCode) =>
  s.load<{
    listEngines: Call<[], CacheEngineVersion[]>;
    listVersions: Call<[string, string | undefined], Page<CacheEngineVersion>>;
    listParameterGroups: Listing<CacheParameterGroup>;
    checkParameterGroup: Call<[string], boolean>;
    listSubnetGroups: Listing<CacheSubnetGroup>;
    listReplicationGroups: Listing<ReplicationGroup>;
    findChoice: <T>(read: Read<T>, matches: (row: T) => boolean) => Promise<T | undefined>;
    isMemcached: (engine: string) => boolean;
    needsClusterModeCheck: (engine: string) => boolean;
    matchListedVersion: (current: string | undefined, versions: CacheEngineVersion[]) => CacheEngineVersion | undefined;
    isCompatibleParameterGroup: (group: CacheParameterGroup, family: string | undefined, creating: boolean) => boolean;
    networkTypesFor: (group: CacheSubnetGroup) => string[];
    isZoneInSubnet: (zone: string, group: CacheSubnetGroup) => boolean;
    securityGroupsShareVpc: (groups: Security[]) => boolean;
    isSecurityGroupInVpc: (group: Security, vpcId: string) => boolean;
  }>(base + 'choice-api.ts');
export const availability = (s: StudioCode) =>
  s.load<{ listAvailabilityZoneDetails: Call<[], { name: string; id?: string; state?: string }[]> }>(
    area + 'lib/ec2-availability-zones.ts',
  );
export const security = (s: StudioCode) =>
  s.load<{
    listSecurityGroupChoices: Call<
      [{ vpcId?: string }, string | undefined],
      { choices: Security[]; nextToken?: string }
    >;
  }>(area + 'components/security-group-choices.ts');
export const actions = (s: StudioCode) =>
  s.load<{
    rebootCluster: Call<[string, string[]], Result>;
    deleteCluster: Call<[string], Result>;
    saveTag: Call<[string, { key: string; value: string }]>;
    removeTag: Call<[string, string]>;
    hasTagKey: (tags: Tag[], key: string) => boolean;
  }>(base + 'actions-api.ts');
export const creation = (s: StudioCode) =>
  s.load<{ createCluster: Call<[CreateCacheClusterCommandInput], string> }>(base + 'create-api.ts');
export const edits = (s: StudioCode) =>
  s.load<{
    listNodeTypes: Call<[string], { type: string; directions: string[] }[]>;
    modifyCluster: Call<[ModifyCacheClusterCommandInput], string>;
    currentClusterSettings: (c: CacheCluster) => Edit;
    clusterChanges: (c: CacheCluster, edits: Edit, listed?: string) => Edit;
  }>(base + 'modify-api.ts');

export async function pages<T>(
  read: Read<T>,
  direct: (marker?: string) => Promise<[T[] | undefined, string | undefined]>,
) {
  const rows: T[] = [];
  let token: string | undefined;
  do {
    const page = await read(token);
    const [items, next] = await direct(token);
    expect(page.items).toEqual(items ?? []);
    expect(page.next).toBe(next);
    rows.push(...page.items);
    token = page.next;
  } while (token);
  return rows;
}
export async function refused(operation: string, direct: Promise<unknown>, send: () => Promise<unknown>) {
  const { code, message } = await failure(direct);
  expect(message).toBeTruthy();
  await expect(send()).rejects.toMatchObject({ failure: { kind: 'other', operation, code, message } });
}
export async function checkState(s: StudioCode, c: CacheCluster) {
  const api = await reads(s);
  expect(api.isClusterAvailable(c)).toBe(c.CacheClusterStatus === 'available');
}
export async function accepted(g: Given, s: StudioCode, target: string | undefined) {
  expect(target).toBe(g.id);
  await checkState(s, await g.describe());
  const held = await g.ready();
  expect(held.CacheClusterId).toBe(target);
  await checkState(s, held);
  return held;
}
export async function create(g: Given, s: StudioCode, options: Partial<CreateCacheClusterCommandInput>) {
  const api = await creation(s);
  const target = await api.createCluster(s.endpoint, { ...options, CacheClusterId: g.track() }, s.signal);
  const c = await accepted(g, s, target);
  expect(c.Engine).toBe(options.Engine);
  expect(c.CacheNodeType).toBe(options.CacheNodeType);
  expect(c.NumCacheNodes).toBe(options.NumCacheNodes);
  expect(c.CacheNodes).toHaveLength(options.NumCacheNodes!);
  const versions = await g.versions(options.Engine);
  expect((await choices(s)).matchListedVersion(c.EngineVersion, versions)?.EngineVersion).toBe(options.EngineVersion);
  return c;
}
export async function modify(g: Given, s: StudioCode, options: Edit) {
  const api = await edits(s);
  const before = await g.ready();
  const target = await api.modifyCluster(
    s.endpoint,
    { CacheClusterId: g.id, ApplyImmediately: true, ...options },
    s.signal,
  );
  const c = await accepted(g, s, target);
  for (const key of [
    'Engine',
    'EngineVersion',
    'CacheNodeType',
    'NumCacheNodes',
    'IpDiscovery',
    'SecurityGroups',
    'NetworkType',
    'CacheSubnetGroupName',
    'ARN',
  ] as const) {
    if (!(key in options) && !(key === 'SecurityGroups' && options.SecurityGroupIds))
      expect(c[key]).toEqual(before[key]);
  }
  if (!options.CacheParameterGroupName)
    expect(c.CacheParameterGroup?.CacheParameterGroupName).toBe(before.CacheParameterGroup?.CacheParameterGroupName);
  return c;
}
