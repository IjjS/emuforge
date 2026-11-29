import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import {
  CLIENT_KEYS,
  clientReadKey,
  useClient,
  useClientListing,
  useCreateClient,
  useDeleteClient,
  useUpdateClient,
} from './client-queries';
import { initialClientForm } from './client-form';
import {
  createUserPoolClient,
  deleteUserPoolClient,
  describeUserPoolClient,
  listUserPoolClients,
  type ClientRead,
} from './clients-api';
import { updateUserPoolClient } from './update-client-api';

vi.mock('./clients-api', async (load) => ({
  ...(await load<typeof import('./clients-api')>()),
  listUserPoolClients: vi.fn(),
  describeUserPoolClient: vi.fn(),
  createUserPoolClient: vi.fn(),
  deleteUserPoolClient: vi.fn(),
}));
vi.mock('./update-client-api', async (load) => ({
  ...(await load<typeof import('./update-client-api')>()),
  updateUserPoolClient: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8431';
const POOL = 'us-east-1_abc123';
const list = vi.mocked(listUserPoolClients);
const describe_ = vi.mocked(describeUserPoolClient);
const create = vi.mocked(createUserPoolClient);
const remove = vi.mocked(deleteUserPoolClient);
const update = vi.mocked(updateUserPoolClient);
const found: ClientRead = {
  kind: 'found',
  client: {
    id: 'a1',
    secret: 'top-secret',
    flows: [],
    units: {},
    callbackUrls: [],
    logoutUrls: [],
    oauthFlows: [],
    oauthScopes: [],
    identityProviders: [],
  },
};
let client: QueryClient;

beforeEach(() => {
  list.mockReset().mockResolvedValue({ items: [{ id: 'a1' }] });
  describe_.mockReset().mockResolvedValue(found);
  create.mockReset().mockResolvedValue('new1');
  remove.mockReset().mockResolvedValue(undefined);
  update.mockReset().mockResolvedValue(undefined);
  client = new QueryClient();
});

afterEach(() => client.clear());

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('reads a page keyed by the endpoint, the pool and the token, and reads again each time the page is opened', async () => {
  list.mockResolvedValueOnce({ items: [{ id: 'a1' }], next: 'tok' });
  const first = renderHook(() => useClientListing(ENDPOINT, POOL), { wrapper });
  await waitFor(() => expect(first.result.current.items).toEqual([{ id: 'a1' }]));
  expect(list).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, undefined, expect.any(AbortSignal));
  act(() => first.result.current.goToPage(2));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(list).toHaveBeenLastCalledWith(ENDPOINT, POOL, 'tok', expect.any(AbortSignal));
  const keys = client
    .getQueryCache()
    .getAll()
    .map(({ queryKey }) => queryKey);
  expect(keys.every((key) => key.includes(ENDPOINT) && key.includes(POOL))).toBe(true);
  expect(keys.some((key) => key.includes('tok'))).toBe(true);
  first.unmount();
  const second = renderHook(() => useClientListing(ENDPOINT, POOL), { wrapper });
  expect(second.result.current.items).toBeUndefined();
  await waitFor(() => expect(second.result.current.items).toBeDefined());
  expect(list).toHaveBeenCalledTimes(3);
});

it('reads one client by both ids once the engine address is known, and reads it again on every mount and "refresh"', async () => {
  const { result, rerender, unmount } = renderHook(({ endpoint }) => useClient(endpoint, POOL, 'a1'), {
    wrapper,
    initialProps: { endpoint: undefined as string | undefined },
  });
  expect(result.current.loading).toBe(true);
  expect(describe_).not.toHaveBeenCalled();
  rerender({ endpoint: ENDPOINT });
  await waitFor(() => expect(result.current.read).toEqual(found));
  expect(describe_).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, 'a1', expect.any(AbortSignal));
  act(() => result.current.refresh());
  await waitFor(() => expect(describe_).toHaveBeenCalledTimes(2));
  unmount();
  const again = renderHook(() => useClient(ENDPOINT, POOL, 'a1'), { wrapper });
  expect(again.result.current.read).toBeUndefined();
  await waitFor(() => expect(again.result.current.read).toEqual(found));
  expect(describe_).toHaveBeenCalledTimes(3);
});

it('sends nothing for an id that is no client id and gives its failure with the operation named', async () => {
  const bad = renderHook(() => useClient(ENDPOINT, POOL, 'a b'), { wrapper });
  expect(bad.result.current.read).toEqual({ kind: 'not-found' });
  expect(describe_).not.toHaveBeenCalled();
  describe_.mockRejectedValue(
    new RequestError({ kind: 'other', operation: 'DescribeUserPoolClient', code: 'Boom', message: 'no' }),
  );
  const { result } = renderHook(() => useClient(ENDPOINT, POOL, 'a1'), { wrapper });
  await waitFor(() =>
    expect(result.current.failure).toMatchObject({ code: 'Boom', operation: 'DescribeUserPoolClient' }),
  );
});

it('holds no secret in any key', async () => {
  const { result } = renderHook(() => useClient(ENDPOINT, POOL, 'a1'), { wrapper });
  await waitFor(() => expect(result.current.read).toEqual(found));
  expect(clientReadKey(ENDPOINT, POOL, 'a1')).toEqual(['cognito', 'user-pool-client', POOL, 'a1', ENDPOINT]);
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map(({ queryKey }) => queryKey),
    ),
  ).not.toContain('top-secret');
});

it("makes the client and, on its success, has the pool's client lists read again", async () => {
  list.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [{ id: 'new1' }] });
  const { result } = renderHook(
    () => ({ listing: useClientListing(ENDPOINT, POOL), make: useCreateClient(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toEqual([]));
  const signal = new AbortController().signal;
  const form = initialClientForm();
  await act(async () => {
    await expect(result.current.make(POOL, form, signal)).resolves.toBe('new1');
  });
  expect(create).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, form, signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([{ id: 'new1' }]));
});

it('reads no list again when the create is refused', async () => {
  create.mockRejectedValue(
    new RequestError({ kind: 'other', operation: 'CreateUserPoolClient', code: 'X', message: 'y' }),
  );
  const { result } = renderHook(
    () => ({ listing: useClientListing(ENDPOINT, POOL), make: useCreateClient(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toBeDefined());
  await act(async () => {
    await expect(result.current.make(POOL, initialClientForm(), new AbortController().signal)).rejects.toBeInstanceOf(
      RequestError,
    );
  });
  expect(list).toHaveBeenCalledOnce();
});

it("deletes and, on its success, reads the pool's client list again and marks the client's read old without reading it", async () => {
  list.mockResolvedValueOnce({ items: [{ id: 'a1' }] }).mockResolvedValueOnce({ items: [] });
  const { result } = renderHook(
    () => ({
      listing: useClientListing(ENDPOINT, POOL),
      one: useClient(ENDPOINT, POOL, 'a1'),
      remove: useDeleteClient(ENDPOINT),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.one.read).toEqual(found));
  await waitFor(() => expect(result.current.listing.items).toEqual([{ id: 'a1' }]));
  const signal = new AbortController().signal;
  await act(() => result.current.remove(POOL, 'a1', signal));
  expect(remove).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, 'a1', signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([]));
  expect(describe_).toHaveBeenCalledOnce();
  expect(
    client
      .getQueryCache()
      .findAll({ queryKey: CLIENT_KEYS.client(POOL, 'a1') })
      .map((query) => query.state.isInvalidated),
  ).toEqual([true]);
});

it("saves and, on its success, reads the pool's client list again and marks the client's read old without reading it", async () => {
  list.mockResolvedValueOnce({ items: [{ id: 'a1' }] }).mockResolvedValueOnce({ items: [{ id: 'a1' }, { id: 'a2' }] });
  const { result } = renderHook(
    () => ({
      listing: useClientListing(ENDPOINT, POOL),
      one: useClient(ENDPOINT, POOL, 'a1'),
      save: useUpdateClient(ENDPOINT),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.one.read).toEqual(found));
  await waitFor(() => expect(result.current.listing.items).toEqual([{ id: 'a1' }]));
  const signal = new AbortController().signal;
  const input = { ClientName: 'Renamed' };
  await act(() => result.current.save(POOL, 'a1', input, signal));
  expect(update).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, 'a1', input, signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([{ id: 'a1' }, { id: 'a2' }]));
  expect(list).toHaveBeenCalledTimes(2);
  expect(describe_).toHaveBeenCalledOnce();
  expect(
    client
      .getQueryCache()
      .findAll({ queryKey: CLIENT_KEYS.client(POOL, 'a1') })
      .map((query) => query.state.isInvalidated),
  ).toEqual([true]);
});

it('marks nothing old and reads no list again when the save is refused', async () => {
  update.mockRejectedValue(
    new RequestError({ kind: 'other', operation: 'UpdateUserPoolClient', code: 'X', message: 'y' }),
  );
  const { result } = renderHook(
    () => ({
      listing: useClientListing(ENDPOINT, POOL),
      one: useClient(ENDPOINT, POOL, 'a1'),
      save: useUpdateClient(ENDPOINT),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.one.read).toEqual(found));
  await waitFor(() => expect(result.current.listing.items).toBeDefined());
  await act(async () => {
    await expect(result.current.save(POOL, 'a1', {}, new AbortController().signal)).rejects.toBeInstanceOf(
      RequestError,
    );
  });
  expect(list).toHaveBeenCalledOnce();
  expect(
    client
      .getQueryCache()
      .findAll({ queryKey: CLIENT_KEYS.client(POOL, 'a1') })
      .map((query) => query.state.isInvalidated),
  ).toEqual([false]);
});

it('sends nothing without the engine address', async () => {
  const { result } = renderHook(() => useUpdateClient(undefined), { wrapper });
  await act(async () => {
    await expect(result.current(POOL, 'a1', {}, new AbortController().signal)).rejects.toThrow();
  });
  expect(update).not.toHaveBeenCalled();
});
