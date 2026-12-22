import {
  DescribeCacheEngineVersionsCommand,
  DescribeCacheParameterGroupsCommand,
  DescribeCacheParametersCommand,
  DescribeCacheSubnetGroupsCommand,
  DescribeReplicationGroupsCommand,
  type CacheEngineVersion,
  type CacheParameterGroup,
  type CacheSubnetGroup,
  type NetworkType,
  type ReplicationGroup,
} from '@aws-sdk/client-elasticache';

import { sendRequest } from '../../../../../lib/aws/request';
import type { SecurityGroupChoice } from '../../components/security-group-choices';
import type { TokenPage } from '../../components/use-token-listing';
import { elasticacheClient } from './api';

export const CHOICE_OPERATIONS = {
  engines: 'DescribeCacheEngineVersions',
  parameters: 'DescribeCacheParameterGroups',
  parameterMode: 'DescribeCacheParameters',
  subnets: 'DescribeCacheSubnetGroups',
  replication: 'DescribeReplicationGroups',
} as const;

export type EngineChoice = Pick<CacheEngineVersion, 'CacheEngineDescription'> & { Engine: string };
export type VersionChoice = CacheEngineVersion & { EngineVersion: string };
export type ParameterGroupChoice = CacheParameterGroup & { CacheParameterGroupName: string };
export type SubnetGroupChoice = CacheSubnetGroup & { CacheSubnetGroupName: string };
export type ReplicationGroupChoice = ReplicationGroup & { ReplicationGroupId: string };

function by<T, K extends keyof T>(key: K) {
  return (row: T): row is T & Record<K, string> => typeof row[key] === 'string' && row[key] !== '';
}

function page<T>(items: T[], marker: string | undefined): TokenPage<T> {
  return marker ? { items, next: marker } : { items };
}

/** Follow the service's continuation even when there are no matching rows on this page. */
export async function findChoice<T>(
  read: (marker: string | undefined) => Promise<TokenPage<T>>,
  matches: (row: T) => boolean,
): Promise<T | undefined> {
  let marker: string | undefined;
  do {
    const answer = await read(marker);
    const found = answer.items.find(matches);
    if (found !== undefined) return found;
    marker = answer.next;
  } while (marker !== undefined);
  return undefined;
}

function describeVersions(
  endpoint: string,
  engine: string | undefined,
  marker: string | undefined,
  signal: AbortSignal,
) {
  const command = new DescribeCacheEngineVersionsCommand({
    ...(engine === undefined ? {} : { Engine: engine }),
    ...(marker === undefined ? {} : { Marker: marker }),
  });
  return sendRequest(
    CHOICE_OPERATIONS.engines,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function listEngines(endpoint: string, signal: AbortSignal): Promise<EngineChoice[]> {
  const engines = new Map<string, EngineChoice>();
  let marker: string | undefined;
  do {
    const answer = await describeVersions(endpoint, undefined, marker, signal);
    for (const row of (answer.CacheEngineVersions ?? []).filter(by<CacheEngineVersion, 'Engine'>('Engine'))) {
      if (!engines.has(row.Engine) || engines.get(row.Engine)?.CacheEngineDescription === undefined) {
        engines.set(row.Engine, { Engine: row.Engine, CacheEngineDescription: row.CacheEngineDescription });
      }
    }
    marker = answer.Marker || undefined;
  } while (marker !== undefined);
  return [...engines.values()];
}

export async function listVersions(endpoint: string, engine: string, marker: string | undefined, signal: AbortSignal) {
  const answer = await describeVersions(endpoint, engine, marker, signal);
  const versions = (answer.CacheEngineVersions ?? [])
    .filter(by<CacheEngineVersion, 'EngineVersion'>('EngineVersion'))
    .filter((row) => row.Engine === undefined || row.Engine === engine);
  return page(versions, answer.Marker);
}

export async function listParameterGroups(endpoint: string, marker: string | undefined, signal: AbortSignal) {
  const command = new DescribeCacheParameterGroupsCommand(marker === undefined ? {} : { Marker: marker });
  const answer = await sendRequest(
    CHOICE_OPERATIONS.parameters,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return page(
    (answer.CacheParameterGroups ?? []).filter(
      by<CacheParameterGroup, 'CacheParameterGroupName'>('CacheParameterGroupName'),
    ),
    answer.Marker,
  );
}

/** True when no parameter page reports cluster-enabled=yes. */
export async function checkParameterGroup(endpoint: string, name: string, signal: AbortSignal): Promise<boolean> {
  const enabled = await findChoice(
    async (marker) => {
      const command = new DescribeCacheParametersCommand({
        CacheParameterGroupName: name,
        ...(marker === undefined ? {} : { Marker: marker }),
      });
      const answer = await sendRequest(
        CHOICE_OPERATIONS.parameterMode,
        (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
        signal,
      );
      return page(answer.Parameters ?? [], answer.Marker);
    },
    (parameter) => parameter.ParameterName === 'cluster-enabled' && parameter.ParameterValue === 'yes',
  );
  return enabled === undefined;
}

export async function listSubnetGroups(endpoint: string, marker: string | undefined, signal: AbortSignal) {
  const command = new DescribeCacheSubnetGroupsCommand(marker === undefined ? {} : { Marker: marker });
  const answer = await sendRequest(
    CHOICE_OPERATIONS.subnets,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return page(
    (answer.CacheSubnetGroups ?? []).filter(by<CacheSubnetGroup, 'CacheSubnetGroupName'>('CacheSubnetGroupName')),
    answer.Marker,
  );
}

export async function listReplicationGroups(endpoint: string, marker: string | undefined, signal: AbortSignal) {
  const command = new DescribeReplicationGroupsCommand(marker === undefined ? {} : { Marker: marker });
  const answer = await sendRequest(
    CHOICE_OPERATIONS.replication,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return page(
    (answer.ReplicationGroups ?? []).filter(by<ReplicationGroup, 'ReplicationGroupId'>('ReplicationGroupId')),
    answer.Marker,
  );
}

export function isMemcached(engine: string | undefined): boolean {
  return engine === 'memcached';
}

export function needsClusterModeCheck(engine: string | undefined): boolean {
  return engine === 'redis' || engine === 'valkey';
}

export function matchListedVersion(
  current: string | undefined,
  versions: readonly VersionChoice[],
): VersionChoice | undefined {
  const exact = versions.find((version) => version.EngineVersion === current);
  if (exact !== undefined || current === undefined) return exact;
  const prefix = /^\d+\.\d+(?=\.\d+$)/.exec(current)?.[0];
  const matches = versions.filter((version) => version.EngineVersion === prefix);
  return matches.length === 1 ? matches[0] : undefined;
}

export function isCompatibleParameterGroup(
  group: ParameterGroupChoice,
  family: string | undefined,
  creating: boolean,
): boolean {
  return (
    family !== undefined &&
    group.CacheParameterGroupFamily === family &&
    (!creating ||
      !group.CacheParameterGroupName.startsWith('default.') ||
      !group.CacheParameterGroupName.endsWith('.cluster.on'))
  );
}

const NETWORK_TYPES: readonly NetworkType[] = ['ipv4', 'ipv6', 'dual_stack'];

export function networkTypesFor(subnet: SubnetGroupChoice | undefined): readonly NetworkType[] {
  const supported = subnet?.SupportedNetworkTypes;
  return supported === undefined ? NETWORK_TYPES : NETWORK_TYPES.filter((network) => supported.includes(network));
}

export function discoveryTypesFor(
  network: NetworkType | undefined,
  subnet?: SubnetGroupChoice,
): readonly ('ipv4' | 'ipv6')[] {
  const supported = network === undefined ? networkTypesFor(subnet) : [network];
  return (['ipv4', 'ipv6'] as const).filter((family) => supported.includes(family) || supported.includes('dual_stack'));
}

export function isZoneInSubnet(zone: string, subnet: SubnetGroupChoice | undefined): boolean {
  return (
    subnet === undefined ||
    subnet.Subnets?.some(({ SubnetAvailabilityZone }) => SubnetAvailabilityZone?.Name === zone) === true
  );
}

export function securityGroupsShareVpc(groups: readonly SecurityGroupChoice[]): boolean {
  const [first] = groups;
  return groups.length <= 1 || (first?.vpcId !== undefined && groups.every((group) => group.vpcId === first.vpcId));
}

export function isSecurityGroupInVpc(group: SecurityGroupChoice, vpcId: string | undefined): boolean {
  return vpcId === undefined || group.vpcId === vpcId;
}
