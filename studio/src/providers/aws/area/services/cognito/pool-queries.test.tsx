import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { useDeleteUserPool, useUserPoolListing } from './pool-queries';
import { deleteUserPool, listUserPools, type PoolRow } from './pools-api';

vi.mock('./pools-api', async (load) => ({
  ...(await load<typeof import('./pools-api')>()),
  listUserPools: vi.fn(),
  deleteUserPool: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8411';
const read = vi.mocked(listUserPools);
const remove = vi.mocked(deleteUserPool);
let client: QueryClient;

beforeEach(() => {
  read.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
  client = new QueryClient();
});

afterEach(() => client.clear());

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function pending() {
  let resolve!: (page: TokenPage<PoolRow>) => void;
  const promise = new Promise<TokenPage<PoolRow>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('reads nothing until the engine address is known, then reads the first page', async () => {
  read.mockResolvedValue({ items: [{ id: 'us-east-1_a', name: 'one' }] });
  const { result, rerender } = renderHook(({ endpoint }) => useUserPoolListing(endpoint), {
    wrapper,
    initialProps: { endpoint: undefined as string | undefined },
  });
  expect(result.current.loading).toBe(true);
  expect(read).not.toHaveBeenCalled();
  rerender({ endpoint: ENDPOINT });
  await waitFor(() => expect(result.current.items).toEqual([{ id: 'us-east-1_a', name: 'one' }]));
  expect(read).toHaveBeenCalledExactlyOnceWith(ENDPOINT, undefined, expect.any(AbortSignal));
});

it('shows loading until the page answers', async () => {
  const page = pending();
  read.mockReturnValue(page.promise);
  const { result } = renderHook(() => useUserPoolListing(ENDPOINT), { wrapper });
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  expect(result.current.loading).toBe(true);
  expect(result.current.items).toBeUndefined();
  await act(async () => page.resolve({ items: [] }));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.items).toEqual([]);
});

it('gives the failure with the operation named', async () => {
  read.mockRejectedValue(new RequestError({ kind: 'other', operation: 'ListUserPools', code: 'Boom', message: 'no' }));
  const { result } = renderHook(() => useUserPoolListing(ENDPOINT), { wrapper });
  await waitFor(() =>
    expect(result.current.failure).toEqual({ kind: 'other', operation: 'ListUserPools', code: 'Boom', message: 'no' }),
  );
  expect(result.current.loading).toBe(false);
  expect(result.current.items).toBeUndefined();
});

it('reads again from the emulator each time it is opened, showing nothing of an earlier visit', async () => {
  read.mockResolvedValueOnce({ items: [{ id: 'us-east-1_old' }] });
  const first = renderHook(() => useUserPoolListing(ENDPOINT), { wrapper });
  await waitFor(() => expect(first.result.current.items).toEqual([{ id: 'us-east-1_old' }]));
  first.unmount();
  const page = pending();
  read.mockReturnValueOnce(page.promise);
  const second = renderHook(() => useUserPoolListing(ENDPOINT), { wrapper });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(second.result.current.items).toBeUndefined();
  expect(second.result.current.loading).toBe(true);
  await act(async () => page.resolve({ items: [{ id: 'us-east-1_new' }] }));
  await waitFor(() => expect(second.result.current.items).toEqual([{ id: 'us-east-1_new' }]));
});

it('sends the delete and, on its success, has the list read again', async () => {
  read.mockResolvedValueOnce({ items: [{ id: 'us-east-1_a' }] }).mockResolvedValueOnce({ items: [] });
  const { result } = renderHook(
    () => ({ listing: useUserPoolListing(ENDPOINT), remove: useDeleteUserPool(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toEqual([{ id: 'us-east-1_a' }]));
  const signal = new AbortController().signal;
  await act(() => result.current.remove('us-east-1_a', signal));
  expect(remove).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'us-east-1_a', signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([]));
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads nothing again when the delete is refused', async () => {
  read.mockResolvedValue({ items: [{ id: 'us-east-1_a' }] });
  remove.mockRejectedValue(new RequestError({ kind: 'other', operation: 'DeleteUserPool', code: 'X', message: 'y' }));
  const { result } = renderHook(
    () => ({ listing: useUserPoolListing(ENDPOINT), remove: useDeleteUserPool(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toBeDefined());
  await act(async () => {
    await expect(result.current.remove('us-east-1_a', new AbortController().signal)).rejects.toBeInstanceOf(
      RequestError,
    );
  });
  expect(read).toHaveBeenCalledOnce();
});
