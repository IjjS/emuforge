import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { listClusters, listTags, OPERATIONS, readCluster } from './api';

const ELASTICACHE_KEY = ['aws', 'elasticache'] as const;

export const clustersKey = () => [...ELASTICACHE_KEY, 'clusters'] as const;
export const clusterKey = (id: string | undefined) => [...ELASTICACHE_KEY, 'cluster', id] as const;
export const clusterTagsKey = (arn: string | undefined) => [...ELASTICACHE_KEY, 'tags', arn] as const;

export function useClusterListing(endpoint: string | undefined) {
  const [history, setHistory] = useState(0);
  const listing = useTokenListing({
    key: [...clustersKey(), history],
    endpoint,
    operation: OPERATIONS.describeCacheClusters,
    read: listClusters,
  });
  return { ...listing, refreshFromStart: () => setHistory((current) => current + 1) };
}

let mounts = 0;

function useFreshRead<T>(
  key: readonly unknown[],
  endpoint: string | undefined,
  identity: string | undefined,
  operation: string,
  read: (endpoint: string, identity: string, signal: AbortSignal) => Promise<T>,
) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const query = useQuery({
    queryKey: [...key, endpoint, mount, visit],
    queryFn: ({ signal }) =>
      endpoint === undefined || identity === undefined ? noEndpoint() : read(endpoint, identity, signal),
    enabled: endpoint !== undefined && identity !== undefined,
    gcTime: 0,
    retry: false,
  });

  // Availability is a property of the resource. Freshness is a property of this read.
  const fresh = identity !== undefined && endpoint !== undefined && query.isSuccess && query.fetchStatus === 'idle';
  return {
    value: fresh ? query.data : undefined,
    fresh,
    failure: query.isError && query.fetchStatus === 'idle' ? failureOf(query.error, operation) : undefined,
    loading: identity !== undefined && (query.isPending || query.fetchStatus !== 'idle'),
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useCluster(endpoint: string | undefined, id: string | undefined) {
  return useFreshRead(clusterKey(id), endpoint, id, OPERATIONS.describeCacheClusters, readCluster);
}

export function useClusterTags(endpoint: string | undefined, arn: string | undefined) {
  return useFreshRead(clusterTagsKey(arn), endpoint, arn, OPERATIONS.listTagsForResource, listTags);
}
