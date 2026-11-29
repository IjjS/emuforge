import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { filterExpression, type UserFilter } from './user-filter';
import { createUser, deleteUser, LIST_USERS, listUsers, type NewUser, type UserRow } from './users-api';

// The TanStack Query hooks of a pool's users (issue 134, design tasks 2 and 3). Every read is a request of its own on
// every mount, "Refresh" and "Retry"; a change reads the pool's user lists again.

/** The roots of the users' keys: a change invalidates by them. */
export const USER_KEYS = {
  list: (poolId: string) => ['cognito', 'users', poolId] as const,
};

/** S5's listing: the pool's users a page at a time on the API's tokens, under the filter (a changed one starts at the first page). */
export function useUserListing(
  endpoint: string | undefined,
  poolId: string,
  filter: UserFilter | undefined,
): TokenListing<UserRow> {
  return useTokenListing({
    key: [...USER_KEYS.list(poolId), filterExpression(filter) ?? null],
    endpoint,
    operation: LIST_USERS,
    read: (at, token, signal) => listUsers(at, poolId, filter, token, signal),
  });
}

/** "Delete" of a user. Once it succeeds the pool's user lists are read again. */
export function useDeleteUser(
  endpoint: string | undefined,
): (poolId: string, username: string, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (poolId: string, username: string, signal: AbortSignal) => {
      if (endpoint === undefined) noEndpoint();
      await deleteUser(endpoint, poolId, username, signal);
      // A read already out began before the delete: it is ended, not joined, so the list's read again is a request
      // sent after the delete and an earlier answer never shows the user again.
      await client.cancelQueries({ queryKey: USER_KEYS.list(poolId) });
      void client.invalidateQueries({ queryKey: USER_KEYS.list(poolId) });
    },
    [endpoint, client],
  );
}

/** "Create user": gives the new user's `Username`. Once it succeeds the pool's user lists are read again. */
export function useCreateUser(
  endpoint: string | undefined,
): (poolId: string, user: NewUser, signal: AbortSignal) => Promise<string> {
  const client = useQueryClient();
  return useCallback(
    async (poolId: string, user: NewUser, signal: AbortSignal) => {
      if (endpoint === undefined) noEndpoint();
      const username = await createUser(endpoint, poolId, user, signal);
      await client.cancelQueries({ queryKey: USER_KEYS.list(poolId) });
      void client.invalidateQueries({ queryKey: USER_KEYS.list(poolId) });
      return username;
    },
    [endpoint, client],
  );
}
