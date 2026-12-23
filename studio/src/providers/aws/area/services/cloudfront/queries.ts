import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { listDistributions, OPERATIONS, readDistribution } from './api';

export const CLOUDFRONT_KEY = ['aws', 'cloudfront'] as const;
export const DISTRIBUTIONS_KEY = [...CLOUDFRONT_KEY, OPERATIONS.listDistributions] as const;
export const distributionKey = (id: string | undefined) =>
  [...CLOUDFRONT_KEY, OPERATIONS.readDistribution, id] as const;
export const distributionConfigKey = (id: string | undefined) =>
  [...CLOUDFRONT_KEY, 'GetDistributionConfig', id] as const;

export function useDistributionListing(endpoint: string | undefined) {
  const [history, setHistory] = useState(0);
  const listing = useTokenListing({
    key: [...DISTRIBUTIONS_KEY, history],
    endpoint,
    operation: OPERATIONS.listDistributions,
    read: listDistributions,
  });
  return { ...listing, refreshFromStart: () => setHistory((current) => current + 1) };
}

let mounts = 0;

export function useDistribution(endpoint: string | undefined, id: string | undefined) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const hasId = id !== undefined && id !== '';
  const enabled = endpoint !== undefined && hasId;
  const query = useQuery({
    queryKey: [...distributionKey(id), endpoint, mount, visit],
    queryFn: ({ signal }) =>
      endpoint === undefined || id === undefined ? noEndpoint() : readDistribution(endpoint, id, signal),
    enabled,
    gcTime: 0,
    retry: false,
  });
  const settled = enabled && query.fetchStatus === 'idle';

  return {
    value: settled && query.isSuccess ? query.data : undefined,
    failure: settled && query.isError ? failureOf(query.error, OPERATIONS.readDistribution) : undefined,
    loading: hasId && (!settled || query.isPending),
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useInvalidateDistributionReads() {
  const client = useQueryClient();
  return (id: string) =>
    Promise.all([
      client.invalidateQueries({ queryKey: DISTRIBUTIONS_KEY, refetchType: 'none' }),
      client.invalidateQueries({ queryKey: distributionKey(id), refetchType: 'none' }),
      client.invalidateQueries({ queryKey: distributionConfigKey(id), refetchType: 'none' }),
    ]);
}
