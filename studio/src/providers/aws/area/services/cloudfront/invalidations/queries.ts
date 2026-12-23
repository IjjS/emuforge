import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { failureOf, noEndpoint, useTokenListing } from '../../../components/use-token-listing';
import { isDistributionMissing } from '../api';
import { useRetireDistributionReads } from '../detail/delete-queries';
import { CLOUDFRONT_KEY } from '../queries';
import { INVALIDATION_OPERATIONS, listInvalidations, readInvalidation } from './api';

export const invalidationsKey = (id: string) => [...CLOUDFRONT_KEY, INVALIDATION_OPERATIONS.list, id] as const;
export const invalidationKey = (id: string, batch: string) =>
  [...CLOUDFRONT_KEY, INVALIDATION_OPERATIONS.read, id, batch] as const;

function parentIsMissing(failure: RequestFailure | undefined) {
  return failure !== undefined && isDistributionMissing(new RequestError(failure));
}

export function useInvalidationListing(endpoint: string, id: string) {
  const listing = useTokenListing({
    key: invalidationsKey(id),
    endpoint,
    operation: INVALIDATION_OPERATIONS.list,
    read: (origin, marker, signal) => listInvalidations(origin, id, marker, signal),
  });
  return { ...listing, parentMissing: parentIsMissing(listing.failure) };
}

let mounts = 0;

export function useInvalidation(endpoint: string | undefined, id: string, batch: string) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const enabled = endpoint !== undefined && id !== '' && batch !== '';
  const query = useQuery({
    queryKey: [...invalidationKey(id, batch), endpoint, mount, visit],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : readInvalidation(endpoint, id, batch, signal)),
    enabled,
    gcTime: 0,
    retry: false,
  });
  const settled = enabled && query.fetchStatus === 'idle';
  const failure = settled && query.isError ? failureOf(query.error, INVALIDATION_OPERATIONS.read) : undefined;
  return {
    value: settled && query.isSuccess ? query.data : undefined,
    failure,
    parentMissing: parentIsMissing(failure),
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useRetireInvalidationReads() {
  const client = useQueryClient();
  const retireDistribution = useRetireDistributionReads();
  return (id: string, batch: string) => {
    retireDistribution(id);
    for (const queryKey of [invalidationsKey(id), invalidationKey(id, batch)]) {
      void client.cancelQueries({ queryKey });
      void client.invalidateQueries({ queryKey, refetchType: 'none' });
    }
  };
}
