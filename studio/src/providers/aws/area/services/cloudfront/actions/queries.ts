import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import {
  CLOUDFRONT_KEY,
  DISTRIBUTIONS_KEY,
  distributionConfigKey,
  distributionKey,
  useInvalidateDistributionReads,
} from '../queries';
import { DETAIL_OPERATIONS, readMonitoring, readTags } from './api';

export const tagsKey = (arn: string | undefined) => [...CLOUDFRONT_KEY, DETAIL_OPERATIONS.readTags, arn] as const;
export const monitoringKey = (id: string | undefined) =>
  [...CLOUDFRONT_KEY, DETAIL_OPERATIONS.readMonitoring, id] as const;

let mounts = 0;

function useAuxiliaryRead<T>(
  endpoint: string | undefined,
  resource: string | undefined,
  key: readonly (string | undefined)[],
  operation: string,
  read: (endpoint: string, resource: string, signal: AbortSignal) => Promise<T>,
) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const enabled = endpoint !== undefined && Boolean(resource);
  const query = useQuery({
    queryKey: [...key, endpoint, mount, visit],
    queryFn: ({ signal }) => (endpoint === undefined || !resource ? noEndpoint() : read(endpoint, resource, signal)),
    enabled,
    gcTime: 0,
    retry: false,
  });
  const settled = enabled && query.fetchStatus === 'idle';

  return {
    value: settled && query.isSuccess ? query.data : undefined,
    failure: settled && query.isError ? failureOf(query.error, operation) : undefined,
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useDistributionTags(endpoint: string | undefined, arn: string | undefined) {
  return useAuxiliaryRead(endpoint, arn, tagsKey(arn), DETAIL_OPERATIONS.readTags, readTags);
}

export function useDistributionMonitoring(endpoint: string | undefined, id: string | undefined) {
  return useAuxiliaryRead(endpoint, id, monitoringKey(id), DETAIL_OPERATIONS.readMonitoring, readMonitoring);
}

export type ChangedSection = 'tags' | 'monitoring' | 'aliases';

export function useRetireActionReads() {
  const client = useQueryClient();
  const invalidate = useInvalidateDistributionReads();

  return (id: string, arn: string | undefined, section: ChangedSection) => {
    for (const queryKey of [DISTRIBUTIONS_KEY, distributionKey(id), distributionConfigKey(id)]) {
      void client.cancelQueries({ queryKey });
    }
    void invalidate(id);
    if (section !== 'aliases') {
      const queryKey = section === 'tags' ? tagsKey(arn) : monitoringKey(id);
      void client.cancelQueries({ queryKey });
      void client.invalidateQueries({ queryKey, refetchType: 'none' });
    }
  };
}
