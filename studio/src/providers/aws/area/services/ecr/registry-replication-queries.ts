import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { DESCRIBE_REGISTRY, readReplication } from './registry-replication-api';

const replicationKey = (endpoint: string | undefined) => ['ecr', DESCRIBE_REGISTRY, endpoint] as const;

export function useReplication(endpoint: string | undefined) {
  const visit = useId();
  const [generation, setGeneration] = useState(0);
  const query = useQuery({
    queryKey: [...replicationKey(endpoint), visit, generation],
    queryFn: ({ signal }) => readReplication(endpoint ?? noEndpoint(), signal),
    enabled: endpoint !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return {
    data: query.data,
    failure: query.isError ? failureOf(query.error, DESCRIBE_REGISTRY) : undefined,
    refresh: () => setGeneration((current) => current + 1),
  };
}

export async function invalidateReplication(queryClient: QueryClient, endpoint: string) {
  const queryKey = replicationKey(endpoint);
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
}
