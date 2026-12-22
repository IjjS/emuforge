import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { DESCRIBE_LIMITS, describeLimits } from './limits-api';
import { KINESIS_KEY } from './queries';

let visits = 0;

export function useAccountLimits(endpoint: string | undefined, enabled = true) {
  const [visit] = useState(() => (visits += 1));
  const [generation, setGeneration] = useState(0);
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'account-limits', endpoint, visit, generation],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : describeLimits(endpoint, signal)),
    enabled: enabled && endpoint !== undefined,
    gcTime: 0,
    retry: false,
  });
  const refresh = useCallback(() => setGeneration((current) => current + 1), []);
  return {
    value: query.data,
    failure: query.isError ? failureOf(query.error, DESCRIBE_LIMITS) : undefined,
    loading: query.isPending || query.isFetching,
    refresh,
  };
}

export type AccountLimitsRead = ReturnType<typeof useAccountLimits>;
