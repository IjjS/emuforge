import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { saveAttributes, type AttributePlan, type AttributeSave } from './user-attributes';
import {
  ADMIN_GET_USER,
  confirmUser,
  disableUser,
  enableUser,
  getUser,
  setUserPassword,
  type UserRead,
} from './user-api';
import { filterExpression, type UserFilter } from './user-filter';
import { createUser, deleteUser, LIST_USERS, listUsers, type NewUser, type UserRow } from './users-api';

// The TanStack Query hooks of a pool's users (issue 134, design tasks 2 and 3). Every read is a request of its own on
// every mount, "Refresh" and "Retry"; a change reads the pool's user lists again.

/** The roots of the users' keys: a change invalidates by them. */
export const USER_KEYS = {
  list: (poolId: string) => ['cognito', 'users', poolId] as const,
  /** One user's read: not under `list`, so a delete's invalidation never reads the deleted user again. */
  item: (poolId: string, username: string) => ['cognito', 'user', poolId, username] as const,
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

/** What S7's read of a user gives its page. */
export interface UserReading {
  /** What the read gave; `undefined` while it is out or when it failed. No username in the address is "not found". */
  read: UserRead | undefined;
  failure: RequestFailure | undefined;
  /** Nothing is there yet to show: the engine's address is not known, or the first read is out. */
  loading: boolean;
  /** A read is out, the first or a later one. */
  fetching: boolean;
  /** Reads the user again; a read already out is ended, so an earlier answer never replaces this one's. */
  refresh: () => void;
}

const NOT_FOUND: UserRead = { kind: 'not-found' };
let mounts = 0;

/** Reads the user `username` of `poolId` once `endpoint` is known, from the emulator each time S7 opens. */
export function useUser(endpoint: string | undefined, poolId: string, username: string | undefined): UserReading {
  const [mount] = useState(() => (mounts += 1));
  const named = username !== undefined && username !== '';
  const query = useQuery({
    queryKey: [...USER_KEYS.item(poolId, username ?? ''), endpoint, mount],
    queryFn: ({ signal }) => getUser(endpoint ?? noEndpoint(), poolId, username ?? '', signal),
    enabled: named && endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  if (!named) return { read: NOT_FOUND, failure: undefined, loading: false, fetching: false, refresh: () => undefined };
  return {
    read: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, ADMIN_GET_USER) : undefined,
    loading: endpoint === undefined || query.isPending,
    fetching: query.isFetching,
    refresh: () => void query.refetch(),
  };
}

/** The changes S7 makes to a user. Each one, once it succeeds, has the pool's user lists read again. */
export interface UserActions {
  setPassword: (
    poolId: string,
    username: string,
    password: string,
    permanent: boolean,
    signal: AbortSignal,
  ) => Promise<void>;
  confirm: (poolId: string, username: string, signal: AbortSignal) => Promise<void>;
  disable: (poolId: string, username: string, signal: AbortSignal) => Promise<void>;
  enable: (poolId: string, username: string, signal: AbortSignal) => Promise<void>;
  saveAttributes: (
    poolId: string,
    username: string,
    plan: AttributePlan,
    signal: AbortSignal,
  ) => Promise<AttributeSave>;
}

export function useUserActions(endpoint: string | undefined): UserActions {
  const client = useQueryClient();
  return useMemo(() => {
    const at = () => endpoint ?? noEndpoint();
    const changed = (poolId: string) => void client.invalidateQueries({ queryKey: USER_KEYS.list(poolId) });
    return {
      setPassword: async (poolId, username, password, permanent, signal) => {
        await setUserPassword(at(), poolId, username, password, permanent, signal);
        changed(poolId);
      },
      confirm: async (poolId, username, signal) => {
        await confirmUser(at(), poolId, username, signal);
        changed(poolId);
      },
      disable: async (poolId, username, signal) => {
        await disableUser(at(), poolId, username, signal);
        changed(poolId);
      },
      enable: async (poolId, username, signal) => {
        await enableUser(at(), poolId, username, signal);
        changed(poolId);
      },
      saveAttributes: async (poolId, username, plan, signal) => {
        const outcome = await saveAttributes(at(), poolId, username, plan, signal);
        if (outcome.kind === 'saved' || outcome.removed) changed(poolId);
        return outcome;
      },
    };
  }, [endpoint, client]);
}
