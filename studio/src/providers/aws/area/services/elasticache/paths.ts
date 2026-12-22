import { nameFromSegment, nameSegment } from '../../components/name-segment';

export const ELASTICACHE_PATH = '/aws/elasticache';
export const CLUSTERS_PATH = `${ELASTICACHE_PATH}/cache-clusters`;
export const CREATE_CLUSTER_PATH = `${CLUSTERS_PATH}/create`;
export const CREATE_CLUSTER_TITLE = 'Create cache cluster';
const CLUSTER_PREFIX = `${CLUSTERS_PATH}/cluster`;
export const CLUSTER_PATH = `${CLUSTER_PREFIX}/{cluster_id}`;
export const MODIFY_CLUSTER_PATH = `${CLUSTER_PATH}/modify`;
export const MODIFY_CLUSTER_TITLE = 'Modify cache cluster';

export function clusterPath(id: string): string {
  // Escape a literal asterisk before applying the area's special-name encoding.
  const segment = id.startsWith('*') ? `**${encodeURIComponent(encodeURIComponent(id))}` : nameSegment(id);
  return `${CLUSTER_PREFIX}/${segment}`;
}

export function modifyClusterPath(id: string): string {
  return `${clusterPath(id)}/modify`;
}

/** The area has already percent-decoded the parameter once. */
export function clusterIdFromParam(segment: string | undefined): string | undefined {
  return segment === undefined ? undefined : nameFromSegment(segment);
}
