import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { GET_REGISTRY_SCANNING, readScanning } from './registry-scanning-api';

const scanningKey = (endpoint: string | undefined) => ['ecr', GET_REGISTRY_SCANNING, endpoint] as const;

export function useRegistryScanning(endpoint: string | undefined) {
  const mount = useId();
  const [visit, setVisit] = useState(0);
  const query = useQuery({
    queryKey: [...scanningKey(endpoint), mount, visit],
    queryFn: ({ signal }) => readScanning(endpoint ?? noEndpoint(), signal),
    enabled: endpoint !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  return {
    data: query.isSuccess ? query.data : undefined,
    failure: query.isError ? failureOf(query.error, GET_REGISTRY_SCANNING) : undefined,
    refresh: () => setVisit((current) => current + 1),
  };
}

export async function invalidateScanning(queryClient: QueryClient, endpoint: string) {
  const queryKey = scanningKey(endpoint);
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
}
