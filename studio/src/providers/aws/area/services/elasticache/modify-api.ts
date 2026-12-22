import {
  ListAllowedNodeTypeModificationsCommand,
  ModifyCacheClusterCommand,
  type ModifyCacheClusterCommandInput,
} from '@aws-sdk/client-elasticache';

import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import { elasticacheClient, type CacheCluster } from './api';
import { redactTokenFailure } from './create-api';

export const MODIFY_CLUSTER = 'ModifyCacheCluster';
export const LIST_NODE_TYPES = 'ListAllowedNodeTypeModifications';

export interface NodeTypeChoice {
  type: string;
  directions: string[];
}

export async function listNodeTypes(endpoint: string, id: string, signal: AbortSignal): Promise<NodeTypeChoice[]> {
  const result = await sendRequest(
    LIST_NODE_TYPES,
    (abortSignal) =>
      elasticacheClient(endpoint).send(new ListAllowedNodeTypeModificationsCommand({ CacheClusterId: id }), {
        abortSignal,
      }),
    signal,
  );
  const types = new Map<string, NodeTypeChoice>();
  for (const [direction, values] of [
    ['Scale up', result.ScaleUpModifications],
    ['Scale down', result.ScaleDownModifications],
  ] as const) {
    for (const type of new Set(values ?? [])) {
      if (!type) continue;
      const choice = types.get(type) ?? { type, directions: [] };
      choice.directions.push(direction);
      types.set(type, choice);
    }
  }
  return [...types.values()];
}

export async function modifyCluster(endpoint: string, input: ModifyCacheClusterCommandInput, signal: AbortSignal) {
  const command = new ModifyCacheClusterCommand(input);
  try {
    const result = await sendRequest(
      MODIFY_CLUSTER,
      (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    const id = result.CacheCluster?.CacheClusterId;
    if (!id || id !== input.CacheClusterId) {
      throw new RequestError({ kind: 'other', operation: MODIFY_CLUSTER, code: 'Unexpected cluster ID' });
    }
    return id;
  } catch (error) {
    throw redactTokenFailure(error, input.AuthToken);
  }
}

export type ClusterEdits = Pick<
  ModifyCacheClusterCommandInput,
  | 'Engine'
  | 'EngineVersion'
  | 'CacheNodeType'
  | 'NumCacheNodes'
  | 'CacheParameterGroupName'
  | 'SecurityGroupIds'
  | 'IpDiscovery'
  | 'AZMode'
  | 'NewAvailabilityZones'
  | 'CacheNodeIdsToRemove'
  | 'AuthTokenUpdateStrategy'
>;

export function clusterSecurityIds(cluster: CacheCluster): string[] {
  return (cluster.SecurityGroups ?? []).flatMap(({ SecurityGroupId }) => (SecurityGroupId ? [SecurityGroupId] : []));
}

export function sameIds(left: readonly string[], right: readonly string[]): boolean {
  const set = new Set(left);
  return set.size === new Set(right).size && right.every((id) => set.has(id));
}

export function currentClusterSettings(cluster: CacheCluster) {
  return {
    Engine: cluster.Engine,
    EngineVersion: cluster.EngineVersion,
    CacheNodeType: cluster.CacheNodeType,
    NumCacheNodes: cluster.NumCacheNodes,
    CacheParameterGroupName: cluster.CacheParameterGroup?.CacheParameterGroupName,
    SecurityGroupIds: clusterSecurityIds(cluster),
    IpDiscovery: cluster.IpDiscovery,
  };
}

/** Compare to the returned current setting, even when the proposed edit equals a pending setting. */
export function clusterChanges(
  cluster: CacheCluster,
  edits: ClusterEdits,
  listedCurrentVersion?: string,
): ClusterEdits {
  const current = currentClusterSettings(cluster);
  const changes: ClusterEdits = {};
  const engineChanged = edits.Engine !== undefined && edits.Engine !== current.Engine;
  if (engineChanged) changes.Engine = edits.Engine;
  if (
    edits.EngineVersion !== undefined &&
    (engineChanged || (edits.EngineVersion !== current.EngineVersion && edits.EngineVersion !== listedCurrentVersion))
  ) {
    changes.EngineVersion = edits.EngineVersion;
  }
  if (
    edits.CacheParameterGroupName !== undefined &&
    (engineChanged || edits.CacheParameterGroupName !== current.CacheParameterGroupName)
  ) {
    changes.CacheParameterGroupName = edits.CacheParameterGroupName;
  }
  if (edits.CacheNodeType !== undefined && edits.CacheNodeType !== current.CacheNodeType) {
    changes.CacheNodeType = edits.CacheNodeType;
  }
  if (edits.IpDiscovery !== undefined && edits.IpDiscovery !== current.IpDiscovery) {
    changes.IpDiscovery = edits.IpDiscovery;
  }
  if (edits.SecurityGroupIds?.length && !sameIds(edits.SecurityGroupIds, current.SecurityGroupIds)) {
    changes.SecurityGroupIds = edits.SecurityGroupIds;
  }
  if (!engineChanged && edits.NumCacheNodes !== undefined && edits.NumCacheNodes !== current.NumCacheNodes) {
    changes.NumCacheNodes = edits.NumCacheNodes;
    if (current.NumCacheNodes !== undefined && edits.NumCacheNodes > current.NumCacheNodes) {
      if (edits.AZMode !== undefined) changes.AZMode = edits.AZMode;
      if (edits.NewAvailabilityZones?.length) changes.NewAvailabilityZones = edits.NewAvailabilityZones;
    } else if (edits.CacheNodeIdsToRemove?.length) {
      changes.CacheNodeIdsToRemove = edits.CacheNodeIdsToRemove;
    }
  }
  if (edits.AuthTokenUpdateStrategy !== undefined) changes.AuthTokenUpdateStrategy = edits.AuthTokenUpdateStrategy;
  return changes;
}

export function modifyRequest(
  cluster: CacheCluster,
  changes: ClusterEdits,
  token: string,
): ModifyCacheClusterCommandInput {
  const strategy = changes.AuthTokenUpdateStrategy;
  return {
    CacheClusterId: cluster.CacheClusterId,
    ApplyImmediately: true,
    ...changes,
    ...(strategy === 'SET' || strategy === 'ROTATE' ? { AuthToken: token } : {}),
  };
}

/** An open form can still be used after a node refresh if the settings it started from still hold. */
export function sameModifyBaseline(start: CacheCluster, latest: CacheCluster): boolean {
  const { SecurityGroupIds: startIds, ...previous } = currentClusterSettings(start);
  const { SecurityGroupIds: latestIds, ...current } = currentClusterSettings(latest);
  return (
    start.CacheClusterId === latest.CacheClusterId &&
    start.CacheClusterCreateTime?.getTime() === latest.CacheClusterCreateTime?.getTime() &&
    start.ARN === latest.ARN &&
    start.ReplicationGroupId === latest.ReplicationGroupId &&
    start.CacheSubnetGroupName === latest.CacheSubnetGroupName &&
    start.NetworkType === latest.NetworkType &&
    start.AuthTokenEnabled === latest.AuthTokenEnabled &&
    start.AuthTokenLastModifiedDate?.getTime() === latest.AuthTokenLastModifiedDate?.getTime() &&
    JSON.stringify(previous) === JSON.stringify(current) &&
    sameIds(startIds, latestIds)
  );
}

export function destructiveChanges(cluster: CacheCluster, changes: ClusterEdits) {
  return {
    nodes: changes.CacheNodeIdsToRemove ?? [],
    token:
      changes.AuthTokenUpdateStrategy === 'DELETE'
        ? 'remove'
        : changes.AuthTokenUpdateStrategy === 'SET' && cluster.AuthTokenEnabled === true
          ? 'replace'
          : undefined,
  } as const;
}
