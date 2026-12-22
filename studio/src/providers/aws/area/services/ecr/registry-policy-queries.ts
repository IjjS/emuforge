import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { noEndpoint } from '../../components/use-token-listing';
import { GET_REGISTRY_POLICY, readRegistryPolicy } from './registry-policy-api';

export function useRegistryPolicy(endpoint: string | undefined) {
  const client = useQueryClient();
  const mount = useId();
  const [visit, setVisit] = useState(0);
  const queryKey = ['ecr', GET_REGISTRY_POLICY, endpoint, mount] as const;
  const read = useQuery({
    queryKey: [...queryKey, visit],
    queryFn: ({ signal }) => readRegistryPolicy(endpoint ?? noEndpoint(), signal),
    enabled: endpoint !== undefined,
    gcTime: 0,
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });

  function refresh() {
    setVisit((current) => current + 1);
  }

  async function refreshAfterWrite() {
    await client.cancelQueries({ queryKey });
    await client.invalidateQueries({ queryKey, refetchType: 'none' });
    refresh();
  }

  return { read, refresh, refreshAfterWrite };
}
