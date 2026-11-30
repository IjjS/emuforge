// What RDS's request checks share (issue 740, design "The request checks"): the loader of Studio's own RDS modules,
// typed by what the checks call of them, and what the `rds-*.requests.spec.ts` files arrange their Given with and
// compare with that `rds.ts` and `choices.ts` do not have. Nothing here takes a `page`: a request check has no
// browser.
//
// A value of the emulator's that a check compares (a status, a version, a class, a limit) is read through the direct
// calls in the run; this file holds none, and a wait ends when Studio's own `isInProgress` is false for the status a
// direct answer reports ("at rest"). It never imports a module of `studio/src` statically
// (`support/request-check.ts`).

import { EnvError, type Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { waitFor } from '../../support/wait';
import { RdsNetwork } from './choices';
import {
  clusterDirect,
  instanceDirect,
  rds,
  rdsPrefix,
  RdsSeeded,
  STATUS_BOUND_MS,
  type DirectCluster,
  type DirectInstance,
  type Xml,
} from './rds';

const RDS = 'providers/aws/area/services/rds';

// ---------------------------------------------------------------------------------------------------------------
// Studio's modules, as the checks call them.
// ---------------------------------------------------------------------------------------------------------------

export interface StudioTag {
  key: string;
  value: string;
}

export interface StudioInstance {
  id: string;
  status: string;
  engine?: string;
  engineVersion?: string;
  instanceClass?: string;
  clusterId?: string;
  address?: string;
  port?: number;
  createdAt?: Date;
  masterUsername?: string;
  dbName?: string;
  allocatedStorage?: number;
  storageType?: string;
  zone?: string;
  subnetGroup?: { name: string; vpcId?: string; subnets: string[] };
  securityGroups: { id: string; status?: string }[];
  deletionProtection: boolean;
  tags: StudioTag[];
}

export interface StudioCluster {
  id: string;
  status: string;
  engine?: string;
  engineVersion?: string;
  port?: number;
  endpoint?: string;
  readerEndpoint?: string;
  masterUsername?: string;
  databaseName?: string;
  subnetGroup?: string;
  storageType?: string;
  securityGroups: string[];
  members: { id: string; writer: boolean }[];
  deletionProtection: boolean;
  tags: StudioTag[];
}

export interface StudioUpgradeTarget {
  version: string;
  major: boolean;
}

/** A row of `DescribeOrderableDBInstanceOptions` as the SDK gives it: what `readOrderableRows` returns. */
export interface StudioOrderableRow {
  DBInstanceClass?: string;
  StorageType?: string;
  MinStorageSize?: number;
  MaxStorageSize?: number;
  MinIopsPerDbInstance?: number;
  MaxIopsPerDbInstance?: number;
}

export interface StudioStorageType {
  type: string;
  minSize?: number;
  maxSize?: number;
  minIops?: number;
  maxIops?: number;
}

export interface StudioSubnetGroup {
  name: string;
  description?: string;
  vpcId?: string;
  zones?: readonly string[];
}

export type StudioAvailability = { available: true } | { available: false; reason: string };
export type InstanceAction = 'start' | 'stop' | 'reboot' | 'delete';
type StatusKind = 'success' | 'stopped' | 'in-progress';

export interface ClusterChanges {
  newIdentifier?: string;
  version?: StudioUpgradeTarget;
  securityGroupIds?: readonly string[];
  storageType?: string;
  deletionProtection?: boolean;
}

export type ClusterOperation =
  { kind: 'stop' | 'start' } | { kind: 'modify'; changes: ClusterChanges } | { kind: 'failover'; target: string };

interface Optional {
  engineVersion?: string;
  subnetGroupName?: string;
  securityGroupIds?: readonly string[];
  storageType?: string;
  deletionProtection?: boolean;
  tags?: readonly StudioTag[];
}

/** The request modules of RDS's screens and the functions of theirs that read an answer. */
export interface Api {
  INSTANCES_PAGE_SIZE: number;
  CLUSTER_REASONS: { members: string };
  listInstances(
    e: string,
    marker: string | undefined,
    s: AbortSignal,
  ): Promise<{ instances: StudioInstance[]; marker?: string }>;
  describeInstances(
    e: string,
    options: { size: number; marker?: string },
    s: AbortSignal,
  ): Promise<{ instances: StudioInstance[]; marker?: string }>;
  getInstance(
    e: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ found: true; instance: StudioInstance } | { found: false }>;
  getClusterSignIn(e: string, id: string, s: AbortSignal): Promise<{ masterUsername?: string; databaseName?: string }>;
  actOnInstance(e: string, action: InstanceAction, id: string, s: AbortSignal): Promise<unknown>;
  readDefaultVersion(e: string, engine: string, s: AbortSignal): Promise<string | undefined>;
  readUpgradeTargets(e: string, engine: string, version: string, s: AbortSignal): Promise<StudioUpgradeTarget[]>;
  readOrderableRows(
    e: string,
    engine: string,
    version: string | undefined,
    s: AbortSignal,
  ): Promise<StudioOrderableRow[]>;
  listEngineVersionChoices(
    e: string,
    engine: string,
    marker: string | undefined,
    s: AbortSignal,
  ): Promise<{ choices: { version: string }[]; marker?: string }>;
  listSubnetGroupChoices(
    e: string,
    marker: string | undefined,
    s: AbortSignal,
  ): Promise<{ choices: StudioSubnetGroup[]; marker?: string }>;
  findSubnetGroup(e: string, name: string, s: AbortSignal): Promise<StudioSubnetGroup | undefined>;
  readDefaultVpcId(e: string, s: AbortSignal): Promise<string | undefined>;
  createInstance(
    e: string,
    values: Optional & {
      identifier: string;
      engine: string;
      instanceClass: string;
      allocatedStorage: number;
      masterUsername: string;
      masterPassword: string;
    },
    s: AbortSignal,
  ): Promise<string>;
  createCluster(
    e: string,
    values: Optional & { identifier: string; engine: string; masterUsername: string; masterPassword: string },
    s: AbortSignal,
  ): Promise<string>;
  modifyInstance(
    e: string,
    id: string,
    changes: {
      identifier?: string;
      instanceClass?: string;
      engineVersion?: StudioUpgradeTarget;
      allocatedStorage?: number;
      storageType?: string;
      deletionProtection?: boolean;
    },
    s: AbortSignal,
  ): Promise<string>;
  listClusters(
    e: string,
    marker: string | undefined,
    s: AbortSignal,
  ): Promise<{ clusters: StudioCluster[]; marker?: string }>;
  getCluster(
    e: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ found: true; cluster: StudioCluster } | { found: false }>;
  listMembers(e: string, clusterId: string, s: AbortSignal): Promise<StudioInstance[]>;
  deleteCluster(e: string, id: string, s: AbortSignal): Promise<void>;
  addInstance(
    e: string,
    member: {
      id: string;
      clusterId: string;
      engine: string | undefined;
      engineVersion: string | undefined;
      instanceClass: string;
    },
    s: AbortSignal,
  ): Promise<string>;
  operateCluster(e: string, id: string, action: ClusterOperation, s: AbortSignal): Promise<string>;
  readFailoverTargets(e: string, id: string, s: AbortSignal): Promise<{ id: string; description?: string }[]>;
  listClusterSnapshots(
    e: string,
    marker: string | undefined,
    s: AbortSignal,
  ): Promise<{ items: { id: string; sourceId?: string; engine?: string; status: string }[]; next?: string }>;
  createClusterSnapshot(
    e: string,
    sourceId: string,
    id: string,
    s: AbortSignal,
    tags?: readonly StudioTag[],
  ): Promise<string>;
  restoreClusterSnapshot(
    e: string,
    snapshotId: string,
    engine: string,
    values: {
      identifier: string;
      subnetGroupName?: string;
      securityGroupIds?: readonly string[];
      deletionProtection?: boolean;
      tags?: readonly StudioTag[];
    },
    s: AbortSignal,
  ): Promise<string>;
  deleteClusterSnapshot(e: string, id: string, s: AbortSignal): Promise<void>;
  statusKind(status: string): StatusKind | undefined;
  isInProgress(status: string): boolean;
  isAurora(engine: string | undefined): boolean;
  availability(
    action: InstanceAction,
    subject: { status: string; engine?: string | undefined; deletionProtection: boolean },
  ): StudioAvailability;
  clusterActionReason(action: ClusterOperation['kind'], cluster: StudioCluster): string | undefined;
  clusterDeleteAvailability(
    cluster: { status: string; memberCount: number; deletionProtection: boolean } | undefined,
  ): StudioAvailability;
  deleteTarget(cluster: StudioCluster): {
    id: string;
    status: string;
    memberCount: number;
    deletionProtection: boolean;
  };
  storageTypes(rows: readonly StudioOrderableRow[]): StudioStorageType[];
  impliedStorageType(choices: readonly StudioStorageType[] | undefined): StudioStorageType | undefined;
  storageError(value: string, choice?: StudioStorageType, implied?: StudioStorageType): string | undefined;
  requiresIops(type: string | undefined): boolean;
}

const MODULES = [
  'api',
  'choices-api',
  'create-api',
  'modify-api',
  'cluster-api',
  'cluster-queries',
  'cluster-snapshot-api',
  'cluster-operations',
  'cluster-delete',
  'status',
  'form',
  'orderable',
];

/** Studio's RDS modules, loaded and read as one. */
export async function rdsApi(studio: StudioCode): Promise<Api> {
  const modules = await Promise.all(MODULES.map((name) => studio.load<object>(`${RDS}/${name}.ts`)));
  return Object.assign({}, ...modules) as Api;
}

/** The area's security group choices (`components/security-group-choices.ts`), as RDS's forms read them. */
export interface GroupChoices {
  listSecurityGroupChoices(
    e: string,
    filters: { vpcId?: string; name?: string },
    token: string | undefined,
    s: AbortSignal,
  ): Promise<{ choices: { id: string; name?: string; vpcId?: string }[]; nextToken?: string }>;
}

export function groupChoices(studio: StudioCode): Promise<GroupChoices> {
  return studio.load<GroupChoices>('providers/aws/area/components/security-group-choices.ts');
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes and asks directly.
// ---------------------------------------------------------------------------------------------------------------

/** The check's prefix and what it makes under it on the run's emulator. */
export function seeded(ctx: Ctx, tag: string): { port: number; prefix: string; seed: RdsSeeded } {
  const prefix = rdsPrefix(ctx, tag);
  return { port: ctx.emulatorPort, prefix, seed: new RdsSeeded(ctx, ctx.emulatorPort, prefix) };
}

/**
 * The same with the network of `choices.ts` (a VPC, two subnets, a DB subnet group, a security group), made before
 * the `RdsSeeded` so that it is removed after the databases that use it. `third` is the VPC's block, one per check.
 */
export async function seededInNetwork(
  ctx: Ctx,
  tag: string,
  third: number,
): Promise<{ port: number; prefix: string; seed: RdsSeeded; net: RdsNetwork }> {
  const prefix = rdsPrefix(ctx, tag);
  const net = await RdsNetwork.make(ctx, ctx.emulatorPort, prefix, third);
  return { port: ctx.emulatorPort, prefix, seed: new RdsSeeded(ctx, ctx.emulatorPort, prefix), net };
}

/** The first element named `name` anywhere below `node`, depth first. */
export function first(node: Xml | undefined, name: string): Xml | undefined {
  for (const each of node?.children ?? []) {
    if (each.name === name) return each;
    const deeper = first(each, name);
    if (deeper !== undefined) return deeper;
  }
  return undefined;
}

/** Every element named `name` below `node`, in document order. */
export function every(node: Xml | undefined, name: string, into: Xml[] = []): Xml[] {
  for (const each of node?.children ?? []) {
    if (each.name === name) into.push(each);
    every(each, name, into);
  }
  return into;
}

function own(node: Xml, name: string): string | undefined {
  const text = node.children.find((each) => each.name === name)?.text;
  return text === undefined || text === '' ? undefined : text;
}

/** An RDS action that must answer 200, directly; an `EnvError` otherwise (a Given that does not hold). */
export async function direct(ctx: Ctx, port: number, action: string, params: Record<string, string>): Promise<Xml> {
  const answer = await rds(ctx, port, action, params);
  if (answer.status !== 200) {
    throw new EnvError(
      `direct ${action} answered ${String(answer.status)} ${answer.code ?? ''} ${answer.message ?? ''}`,
    );
  }
  return answer.root;
}

/** The first page of `DescribeDBInstances` asked with `size`: its identifiers in the emulator's order, and whether a marker came. */
export async function instancePageDirect(
  ctx: Ctx,
  port: number,
  size: number,
): Promise<{ ids: string[]; marker: boolean }> {
  const root = await direct(ctx, port, 'DescribeDBInstances', { MaxRecords: String(size) });
  return {
    ids: every(root, 'DBInstance').flatMap((each) => own(each, 'DBInstanceIdentifier') ?? []),
    marker: first(root, 'Marker') !== undefined && first(root, 'Marker')?.text !== '',
  };
}

/** An orderable row as the emulator gives it, its limits as numbers. */
export interface DirectOrderable {
  instanceClass: string | undefined;
  storageType: string | undefined;
  minSize: number | undefined;
  maxSize: number | undefined;
  minIops: number | undefined;
  maxIops: number | undefined;
}

const numberOf = (text: string | undefined) => (text === undefined ? undefined : Number(text));

/** `DescribeOrderableDBInstanceOptions` of `engine` and `version`, every page, in the emulator's order. */
export async function orderableDirect(
  ctx: Ctx,
  port: number,
  engine: string,
  version: string,
): Promise<DirectOrderable[]> {
  const rows: DirectOrderable[] = [];
  let marker: string | undefined;
  for (let page = 0; page < 50; page++) {
    const root = await direct(ctx, port, 'DescribeOrderableDBInstanceOptions', {
      Engine: engine,
      EngineVersion: version,
      MaxRecords: '100',
      ...(marker === undefined ? {} : { Marker: marker }),
    });
    for (const row of every(root, 'OrderableDBInstanceOption')) {
      rows.push({
        instanceClass: own(row, 'DBInstanceClass'),
        storageType: own(row, 'StorageType'),
        minSize: numberOf(own(row, 'MinStorageSize')),
        maxSize: numberOf(own(row, 'MaxStorageSize')),
        minIops: numberOf(own(row, 'MinIopsPerDbInstance')),
        maxIops: numberOf(own(row, 'MaxIopsPerDbInstance')),
      });
    }
    marker = first(root, 'Marker')?.text;
    if (marker === undefined || marker === '') break;
  }
  return rows;
}

/** The upgrade targets the emulator gives `version` of `engine`, in its order. */
export async function upgradeTargetsDirect(
  ctx: Ctx,
  port: number,
  engine: string,
  version: string,
): Promise<StudioUpgradeTarget[]> {
  const root = await direct(ctx, port, 'DescribeDBEngineVersions', { Engine: engine, EngineVersion: version });
  const row = every(root, 'DBEngineVersion').find((each) => own(each, 'EngineVersion') === version);
  return every(
    row?.children.find((each) => each.name === 'ValidUpgradeTarget'),
    'UpgradeTarget',
  ).flatMap((target) => {
    const to = own(target, 'EngineVersion');
    return to === undefined ? [] : [{ version: to, major: own(target, 'IsMajorVersionUpgrade') === 'true' }];
  });
}

/** The DB subnet group `name` as the emulator reports it: its VPC and the zones of its subnets, sorted, once each. */
export async function subnetGroupDirect(
  ctx: Ctx,
  port: number,
  name: string,
): Promise<{ vpcId: string | undefined; zones: string[] }> {
  const root = await direct(ctx, port, 'DescribeDBSubnetGroups', { DBSubnetGroupName: name });
  const group = every(root, 'DBSubnetGroup').find((each) => own(each, 'DBSubnetGroupName') === name);
  if (group === undefined) throw new EnvError(`a direct DescribeDBSubnetGroups gives no group ${name}`);
  const zones = every(group, 'SubnetAvailabilityZone').flatMap((zone) => own(zone, 'Name') ?? []);
  return { vpcId: own(group, 'VpcId'), zones: [...new Set(zones)].sort() };
}

/** A manual DB cluster snapshot as the emulator reports it; `null` when it holds none of the identifier. */
export async function snapshotDirect(
  ctx: Ctx,
  port: number,
  id: string,
): Promise<{
  sourceId: string | undefined;
  engine: string | undefined;
  status: string;
  tags: Record<string, string>;
} | null> {
  const answer = await rds(ctx, port, 'DescribeDBClusterSnapshots', { DBClusterSnapshotIdentifier: id });
  if (answer.status !== 200) return null;
  const row = every(answer.root, 'DBClusterSnapshot').find((each) => own(each, 'DBClusterSnapshotIdentifier') === id);
  if (row === undefined) return null;
  const tags: Record<string, string> = {};
  for (const tag of row.children.find((each) => each.name === 'TagList')?.children ?? []) {
    tags[own(tag, 'Key') ?? ''] = own(tag, 'Value') ?? '';
  }
  return {
    sourceId: own(row, 'DBClusterIdentifier'),
    engine: own(row, 'Engine'),
    status: own(row, 'Status') ?? '',
    tags,
  };
}

/** The storage type the emulator reports for the DB cluster `id`. */
export async function clusterStorageDirect(ctx: Ctx, port: number, id: string): Promise<string | undefined> {
  const root = await direct(ctx, port, 'DescribeDBClusters', { DBClusterIdentifier: id });
  const row = every(root, 'DBCluster').find((each) => own(each, 'DBClusterIdentifier') === id);
  return row === undefined ? undefined : own(row, 'StorageType');
}

/** Removes, when the check ends, the DB cluster snapshots under `prefix`. Called after `seeded`, so it runs first. */
export function ownSnapshots(ctx: Ctx, port: number, prefix: string): void {
  ctx.own({
    dispose: async () => {
      try {
        const answer = await rds(ctx, port, 'DescribeDBClusterSnapshots', { MaxRecords: '100' });
        for (const row of every(answer.root, 'DBClusterSnapshot')) {
          const id = own(row, 'DBClusterSnapshotIdentifier');
          if (id?.startsWith(prefix))
            await rds(ctx, port, 'DeleteDBClusterSnapshot', { DBClusterSnapshotIdentifier: id });
        }
      } catch (e) {
        ctx.log(`cleanup of the DB cluster snapshots ${prefix}* failed: ${(e as Error).message}`);
      }
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Waits: "at rest" is Studio's own `isInProgress` being false for the status a direct answer reports.
// ---------------------------------------------------------------------------------------------------------------

/**
 * The DB instance `id` once the emulator reports it at rest, and, when `otherThan` is given, with another status than
 * that one (the status before an action that moves it). An `Error` when the bound passes: the action did not take.
 */
export async function instanceAtRest(
  ctx: Ctx,
  port: number,
  api: Pick<Api, 'isInProgress'>,
  id: string,
  otherThan?: string,
): Promise<DirectInstance> {
  const found = await waitFor(STATUS_BOUND_MS, async () => {
    const instance = await instanceDirect(ctx, port, id);
    return instance !== null && !api.isInProgress(instance.status) && instance.status !== otherThan
      ? instance
      : undefined;
  });
  if (found === undefined) {
    throw new Error(
      `the DB instance ${id} did not come to rest${otherThan === undefined ? '' : ' with another status'}`,
    );
  }
  return found;
}

/** The same for the DB cluster `id`; `holds` may ask more of the answer (a writer, a member count). */
export async function clusterAtRest(
  ctx: Ctx,
  port: number,
  api: Pick<Api, 'isInProgress'>,
  id: string,
  otherThan?: string,
  holds: (cluster: DirectCluster) => boolean = () => true,
): Promise<DirectCluster> {
  const found = await waitFor(STATUS_BOUND_MS, async () => {
    const cluster = await clusterDirect(ctx, port, id);
    return cluster !== null && !api.isInProgress(cluster.status) && cluster.status !== otherThan && holds(cluster)
      ? cluster
      : undefined;
  });
  if (found === undefined) {
    throw new Error(
      `the DB cluster ${id} did not come to rest${otherThan === undefined ? '' : ' with another status'}`,
    );
  }
  return found;
}

/**
 * A read of Studio's made between two direct reads that gave the same answer, so the two can be compared though
 * other checks of the run make and remove databases on the same emulator.
 */
export async function readBetween<D, S>(
  what: string,
  directRead: () => Promise<D>,
  read: () => Promise<S>,
): Promise<{ direct: D; studio: S }> {
  const settled = await waitFor(STATUS_BOUND_MS, async () => {
    const before = await directRead();
    const studio = await read();
    const after = await directRead();
    return JSON.stringify(before) === JSON.stringify(after) ? { direct: after, studio } : undefined;
  });
  if (settled === undefined) throw new EnvError(`${what}: the emulator's answer kept changing`);
  return settled;
}

/** A list of Studio's tags as a record, to compare with a direct answer's. */
export function tagRecord(tags: readonly StudioTag[]): Record<string, string> {
  return Object.fromEntries(tags.map(({ key, value }) => [key, value]));
}
