import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../components/use-token-listing';
import { DESCRIBE_USER_POOL, describeUserPool, type PoolRead } from './pool-api';
import { isPoolId } from './paths';
import { COGNITO_KEYS } from './pool-queries';

// The pool above (issue 134, design "The pool above"): every screen below a pool reads it with this one hook and one
// query key, keyed by the engine's address and the id, and reads it again from the emulator each time such a screen
// opens: nothing of an earlier visit is kept.

export interface PoolReading {
  /** What the read gave; `undefined` while it is out or when it failed. An id of no form is "not found" at once. */
  read: PoolRead | undefined;
  failure: RequestFailure | undefined;
  /** No answer is there yet to show: the engine's address is not known, or the first read is out. */
  loading: boolean;
  /** A read is out, the first or a later one. */
  fetching: boolean;
  refresh: () => void;
}

/** The query key of a pool's read at an engine: under `COGNITO_KEYS.pool(poolId)`, which a change invalidates. */
export function poolReadKey(endpoint: string | undefined, poolId: string) {
  return [...COGNITO_KEYS.pool(poolId), endpoint] as const;
}

const NOT_FOUND: PoolRead = { kind: 'not-found' };

let mounts = 0;

/** Reads the pool `poolId` once `endpoint` is known; an id that is not of the form of an id sends nothing. */
export function usePool(endpoint: string | undefined, poolId: string): PoolReading {
  const valid = isPoolId(poolId);
  // One query of its own for each screen that opens, so a read from an earlier screen is never shown as this one's.
  const [mount] = useState(() => (mounts += 1));
  const query = useQuery({
    queryKey: [...poolReadKey(endpoint, poolId), mount],
    queryFn: ({ signal }) => describeUserPool(endpoint ?? noEndpoint(), poolId, signal),
    enabled: valid && endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  if (!valid) {
    return { read: NOT_FOUND, failure: undefined, loading: false, fetching: false, refresh: () => undefined };
  }
  return {
    read: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, DESCRIBE_USER_POOL) : undefined,
    loading: endpoint === undefined || query.isPending,
    fetching: query.isFetching,
    refresh: () => void query.refetch(),
  };
}
