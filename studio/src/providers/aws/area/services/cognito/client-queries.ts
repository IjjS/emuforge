import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import type { ClientForm } from './client-form';
import type { ClientSaveInput } from './client-save';
import {
  createUserPoolClient,
  DESCRIBE_USER_POOL_CLIENT,
  deleteUserPoolClient,
  describeUserPoolClient,
  LIST_USER_POOL_CLIENTS,
  listUserPoolClients,
  type ClientRead,
  type ClientRow,
} from './clients-api';
import { isClientId, isPoolId } from './paths';
import { updateUserPoolClient } from './update-client-api';

// The TanStack Query hooks of the user pool clients (issue 134, design section 1). Every read is a request of its own
// on every mount, "Refresh" and "Retry"; nothing of an earlier visit is shown. No key holds a client's secret: a key
// holds the endpoint, the ids and the token.

export const CLIENT_KEYS = {
  list: (poolId: string) => ['cognito', 'user-pool-clients', poolId] as const,
  client: (poolId: string, clientId: string) => ['cognito', 'user-pool-client', poolId, clientId] as const,
};

/** S8's listing: the pool's clients a page at a time on the API's tokens. */
export function useClientListing(endpoint: string | undefined, poolId: string): TokenListing<ClientRow> {
  return useTokenListing({
    key: CLIENT_KEYS.list(poolId),
    endpoint,
    enabled: isPoolId(poolId),
    operation: LIST_USER_POOL_CLIENTS,
    read: (at, token, signal) => listUserPoolClients(at, poolId, token, signal),
  });
}

export interface ClientReading {
  /** What the read gave; `undefined` while it is out or when it failed. An id of no form is "not found" at once. */
  read: ClientRead | undefined;
  failure: RequestFailure | undefined;
  loading: boolean;
  fetching: boolean;
  refresh: () => void;
}

const NOT_FOUND: ClientRead = { kind: 'not-found' };
let mounts = 0;

/** The query key of a client's read at an engine. */
export function clientReadKey(endpoint: string | undefined, poolId: string, clientId: string) {
  return [...CLIENT_KEYS.client(poolId, clientId), endpoint] as const;
}

/** Reads the client `clientId` of the pool once `endpoint` is known; an id of no form sends nothing. */
export function useClient(endpoint: string | undefined, poolId: string, clientId: string): ClientReading {
  const valid = isClientId(clientId) && isPoolId(poolId);
  // One query of its own for each screen that opens, so a read from an earlier screen is never shown as this one's.
  const [mount] = useState(() => (mounts += 1));
  const query = useQuery({
    queryKey: [...clientReadKey(endpoint, poolId, clientId), mount],
    queryFn: ({ signal }) => describeUserPoolClient(endpoint ?? noEndpoint(), poolId, clientId, signal),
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
    failure: query.isError ? failureOf(query.error, DESCRIBE_USER_POOL_CLIENT) : undefined,
    loading: endpoint === undefined || query.isPending,
    fetching: query.isFetching,
    refresh: () => void query.refetch(),
  };
}

/** "Create user pool client". Once it succeeds the pool's client lists are read again; gives the new client's id. */
export function useCreateClient(
  endpoint: string | undefined,
): (poolId: string, form: ClientForm, signal: AbortSignal) => Promise<string> {
  const client = useQueryClient();
  return useCallback(
    async (poolId, form, signal) => {
      if (endpoint === undefined) noEndpoint();
      const id = await createUserPoolClient(endpoint, poolId, form, signal);
      await client.cancelQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      void client.invalidateQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      return id;
    },
    [endpoint, client],
  );
}

/** "Delete" of a client. Once it succeeds the pool's client lists are read again and the client's own read dropped. */
export function useDeleteClient(
  endpoint: string | undefined,
): (poolId: string, clientId: string, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (poolId, clientId, signal) => {
      if (endpoint === undefined) noEndpoint();
      await deleteUserPoolClient(endpoint, poolId, clientId, signal);
      // A read of the list already out began before the delete: it is ended, not joined, so the list's read again is
      // a request sent after the delete and an earlier answer never shows the client again.
      await client.cancelQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      void client.invalidateQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      // The client's own read is marked old, not sent again: the client is gone, and S10 leaves for S8 without one.
      void client.invalidateQueries({ queryKey: CLIENT_KEYS.client(poolId, clientId), refetchType: 'none' });
    },
    [endpoint, client],
  );
}

/** "Save changes" of S11. Once `UpdateUserPoolClient` succeeds the pool's client lists and the client's reads are old. */
export function useUpdateClient(
  endpoint: string | undefined,
): (poolId: string, clientId: string, input: ClientSaveInput, signal: AbortSignal) => Promise<void> {
  const client = useQueryClient();
  return useCallback(
    async (poolId, clientId, input, signal) => {
      if (endpoint === undefined) noEndpoint();
      await updateUserPoolClient(endpoint, poolId, clientId, input, signal);
      await client.cancelQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      void client.invalidateQueries({ queryKey: CLIENT_KEYS.list(poolId) });
      // The edit form's own read of the client is marked old, not sent again: the save leaves for S10, which reads anew.
      void client.invalidateQueries({ queryKey: CLIENT_KEYS.client(poolId, clientId), refetchType: 'none' });
    },
    [endpoint, client],
  );
}
