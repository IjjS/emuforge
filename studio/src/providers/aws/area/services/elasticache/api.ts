import {
  DescribeCacheClustersCommand,
  ElastiCacheClient,
  ListTagsForResourceCommand,
  type CacheCluster as SdkCacheCluster,
  type DescribeCacheClustersCommandInput,
  type Tag,
} from '@aws-sdk/client-elasticache';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';

export type CacheCluster = SdkCacheCluster & { CacheClusterId: string };
export type ClusterRead = { found: true; cluster: CacheCluster } | { found: false };

export const OPERATIONS = {
  describeCacheClusters: 'DescribeCacheClusters',
  listTagsForResource: 'ListTagsForResource',
} as const;

const clients = new Map<string, ElastiCacheClient>();

export function elasticacheClient(endpoint: string): ElastiCacheClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(ElastiCacheClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

export function isClusterAvailable(cluster: CacheCluster | undefined): boolean {
  return cluster?.CacheClusterStatus === 'available';
}

export function isClusterMissing(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true &&
    ['CacheClusterNotFound', 'CacheClusterNotFoundFault'].includes(error.failure.code)
  );
}

function hasClusterId(cluster: SdkCacheCluster): cluster is CacheCluster {
  return cluster.CacheClusterId !== undefined && cluster.CacheClusterId !== '';
}

function describeClusters(endpoint: string, input: DescribeCacheClustersCommandInput, signal: AbortSignal) {
  const command = new DescribeCacheClustersCommand(input);
  return sendRequest(
    OPERATIONS.describeCacheClusters,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function listClusters(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<CacheCluster>> {
  const answer = await describeClusters(
    endpoint,
    { MaxRecords: 20, ...(marker === undefined ? {} : { Marker: marker }) },
    signal,
  );
  return {
    items: (answer.CacheClusters ?? []).filter(hasClusterId),
    ...(answer.Marker ? { next: answer.Marker } : {}),
  };
}

export async function readCluster(endpoint: string, id: string, signal: AbortSignal): Promise<ClusterRead> {
  try {
    const answer = await describeClusters(endpoint, { CacheClusterId: id, ShowCacheNodeInfo: true }, signal);
    const rows = answer.CacheClusters ?? [];
    const cluster = rows.find(
      (row): row is CacheCluster => hasClusterId(row) && row.CacheClusterId.toLowerCase() === id.toLowerCase(),
    );
    if (cluster !== undefined) return { found: true, cluster };
    if (rows.length === 0) return { found: false };
    throw new RequestError({
      kind: 'other',
      operation: OPERATIONS.describeCacheClusters,
      code: 'Unexpected cluster ID',
    });
  } catch (error) {
    if (isClusterMissing(error)) return { found: false };
    throw error;
  }
}

export async function listTags(endpoint: string, arn: string, signal: AbortSignal): Promise<Tag[]> {
  const command = new ListTagsForResourceCommand({ ResourceName: arn });
  const answer = await sendRequest(
    OPERATIONS.listTagsForResource,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return answer.TagList ?? [];
}
