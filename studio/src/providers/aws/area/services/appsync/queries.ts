import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { getGraphqlApi, listGraphqlApis, OPERATIONS } from './api';

const APPSYNC_KEY = ['aws', 'appsync'] as const;

export const graphqlApisKey = () => [...APPSYNC_KEY, OPERATIONS.listGraphqlApis] as const;
export const graphqlApiKey = (id: string | undefined) => [...APPSYNC_KEY, OPERATIONS.getGraphqlApi, id] as const;

export function useGraphqlApiListing(endpoint: string | undefined) {
  const [history, setHistory] = useState(0);
  const listing = useTokenListing({
    key: [...graphqlApisKey(), history],
    endpoint,
    operation: OPERATIONS.listGraphqlApis,
    read: listGraphqlApis,
  });
  return { ...listing, refreshFromStart: () => setHistory((current) => current + 1) };
}

let mounts = 0;

export function useFreshRead<T>(
  key: readonly unknown[],
  endpoint: string | undefined,
  identity: string | undefined,
  operation: string,
  read: (endpoint: string, identity: string, signal: AbortSignal) => Promise<T>,
) {
  const [mount] = useState(() => (mounts += 1));
  const [visit, setVisit] = useState(0);
  const enabled = endpoint !== undefined && identity !== undefined;
  const query = useQuery({
    queryKey: [...key, endpoint, mount, visit],
    queryFn: ({ signal }) =>
      endpoint === undefined || identity === undefined ? noEndpoint() : read(endpoint, identity, signal),
    enabled,
    gcTime: 0,
    retry: false,
  });
  const settled = enabled && query.fetchStatus === 'idle';
  const fresh = settled && query.isSuccess;
  return {
    value: fresh ? query.data : undefined,
    fresh,
    failure: settled && query.isError ? failureOf(query.error, operation) : undefined,
    loading: identity !== undefined && (!settled || query.isPending),
    refresh: () => setVisit((current) => current + 1),
  };
}

export function useGraphqlApi(endpoint: string | undefined, id: string | undefined) {
  return useFreshRead(graphqlApiKey(id), endpoint, id, OPERATIONS.getGraphqlApi, getGraphqlApi);
}
