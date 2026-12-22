import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';

import { failureOf, noEndpoint } from '../../components/use-token-listing';

export function useChoiceCheck<T>(
  endpoint: string | undefined,
  operation: string,
  key: readonly unknown[],
  required: boolean,
  check: (endpoint: string, signal: AbortSignal) => Promise<T>,
) {
  const mount = useId();
  const query = useQuery({
    queryKey: ['aws', 'elasticache', 'choice-check', mount, endpoint, ...key],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : check(endpoint, signal)),
    enabled: required && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });
  return {
    data: required && query.isSuccess && !query.isFetching ? query.data : undefined,
    checking: required && (query.isPending || query.isFetching),
    failure: required && query.isError && !query.isFetching ? failureOf(query.error, operation) : undefined,
    retry: () => {
      void query.refetch();
    },
  };
}
