import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import type { PoolSaveInput } from './pool-save';
import { deleteUserPool, LIST_USER_POOLS, listUserPools, type PoolRow } from './pools-api';
import { updateUserPool } from './update-pool-api';

// The TanStack Query hooks of the user pools (issue 134, design section 1), and the roots of their keys, so a change
// reads again, by a root, what a screen shows. Every read is a request of its own on every mount, "Refresh" and
// "Retry"; nothing of an earlier visit is shown.

export const COGNITO_KEYS = {
  all: ['cognito'] as const,
  pools: () => ['cognito', 'user-pools'] as const,
  pool: (poolId: string) => ['cognito', 'user-pool', poolId] as const,
};

/** S1's listing: the pools a page at a time on the API's tokens. */
export function useUserPoolListing(endpoint: string | undefined): TokenListing<PoolRow> {
  return useTokenListing({
    key: COGNITO_KEYS.pools(),
    endpoint,
    operation: LIST_USER_POOLS,
    read: (at, token, signal) => listUserPools(at, token, signal),
  });
}

/** "Delete" of a pool. Once it succeeds the pools' list and that pool's reads are read again. */
export function useDeleteUserPool(
  endpoint: string | undefined,
): (poolId: string, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (poolId: string, signal: AbortSignal) => {
      if (endpoint === undefined) noEndpoint();
      await deleteUserPool(endpoint, poolId, signal);
      // A read of the list already out began before the delete: it is ended, not joined, so the list's read again
      // is a request sent after the delete and an earlier answer never shows the pool again.
      await client.cancelQueries({ queryKey: COGNITO_KEYS.pools() });
      void client.invalidateQueries({ queryKey: COGNITO_KEYS.pools() });
      // The pool's own read is marked old, not sent again: the pool is gone, and S3 leaves for S1 without one.
      void client.invalidateQueries({ queryKey: COGNITO_KEYS.pool(poolId), refetchType: 'none' });
    },
    [endpoint, client],
  );
}

/** "Save changes" of S4. Once `UpdateUserPool` succeeds the pools' list and that pool's reads are read again. */
export function useUpdateUserPool(
  endpoint: string | undefined,
): (poolId: string, input: PoolSaveInput, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (poolId: string, input: PoolSaveInput, signal: AbortSignal) => {
      if (endpoint === undefined) noEndpoint();
      await updateUserPool(endpoint, poolId, input, signal);
      await client.cancelQueries({ queryKey: COGNITO_KEYS.pools() });
      void client.invalidateQueries({ queryKey: COGNITO_KEYS.pools() });
      // The edit form's own read of the pool is marked old, not sent again: the save leaves for S3, which reads anew.
      void client.invalidateQueries({ queryKey: COGNITO_KEYS.pool(poolId), refetchType: 'none' });
    },
    [endpoint, client],
  );
}
