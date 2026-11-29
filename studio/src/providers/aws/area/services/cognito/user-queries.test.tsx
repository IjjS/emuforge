import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import type { UserFilter } from './user-filter';
import { useCreateUser, useDeleteUser, useUserListing } from './user-queries';
import { createUser, deleteUser, listUsers, type UserRow } from './users-api';

vi.mock('./users-api', async (load) => ({
  ...(await load<typeof import('./users-api')>()),
  listUsers: vi.fn(),
  createUser: vi.fn(),
  deleteUser: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8414';
const POOL = 'us-east-1_abc123';
const read = vi.mocked(listUsers);
const remove = vi.mocked(deleteUser);
const create = vi.mocked(createUser);
const carol: UserRow = { username: 'carol' };
let client: QueryClient;

beforeEach(() => {
  read.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
  create.mockReset().mockResolvedValue('dave');
  client = new QueryClient();
});

afterEach(() => client.clear());

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('reads the first page of the pool with the filter and no token', async () => {
  read.mockResolvedValue({ items: [carol] });
  const filter: UserFilter = { attribute: 'email', value: 'c' };
  const { result } = renderHook(() => useUserListing(ENDPOINT, POOL, filter), { wrapper });
  await waitFor(() => expect(result.current.items).toEqual([carol]));
  expect(read).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, filter, undefined, expect.any(AbortSignal));
});

it('keys the listing by the filter: a changed filter starts at the first page, with the same filter the token goes on', async () => {
  read
    .mockResolvedValueOnce({ items: [carol], next: 'token-2' })
    .mockResolvedValueOnce({ items: [{ username: 'dave' }] })
    .mockResolvedValue({ items: [{ username: 'erin' }] });
  const { result, rerender } = renderHook(
    ({ filter }: { filter: UserFilter | undefined }) => useUserListing(ENDPOINT, POOL, filter),
    { wrapper, initialProps: { filter: undefined as UserFilter | undefined } },
  );
  await waitFor(() => expect(result.current.items).toEqual([carol]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual([{ username: 'dave' }]));
  expect(read).toHaveBeenLastCalledWith(ENDPOINT, POOL, undefined, 'token-2', expect.any(AbortSignal));
  const filter: UserFilter = { attribute: 'username', value: 'e' };
  rerender({ filter });
  await waitFor(() => expect(result.current.items).toEqual([{ username: 'erin' }]));
  expect(result.current.currentPage).toBe(1);
  expect(read).toHaveBeenLastCalledWith(ENDPOINT, POOL, filter, undefined, expect.any(AbortSignal));
});

it('keys the listing by the endpoint and the pool: another of either gives another listing, read from its first page', async () => {
  const other = 'http://127.0.0.1:8415';
  const otherPool = 'us-east-1_xyz789';
  read.mockImplementation(async (endpoint, pool) => ({ items: [{ username: `${endpoint}|${pool}` }] }));
  const { result, rerender } = renderHook(
    ({ endpoint, pool }: { endpoint: string; pool: string }) => useUserListing(endpoint, pool, undefined),
    { wrapper, initialProps: { endpoint: ENDPOINT, pool: POOL } },
  );
  await waitFor(() => expect(result.current.items).toEqual([{ username: `${ENDPOINT}|${POOL}` }]));
  rerender({ endpoint: other, pool: POOL });
  await waitFor(() => expect(result.current.items).toEqual([{ username: `${other}|${POOL}` }]));
  expect(read).toHaveBeenLastCalledWith(other, POOL, undefined, undefined, expect.any(AbortSignal));
  rerender({ endpoint: other, pool: otherPool });
  await waitFor(() => expect(result.current.items).toEqual([{ username: `${other}|${otherPool}` }]));
  expect(read).toHaveBeenLastCalledWith(other, otherPool, undefined, undefined, expect.any(AbortSignal));
  expect(result.current.currentPage).toBe(1);
});

it('reads again from the emulator each time it is opened', async () => {
  read.mockResolvedValueOnce({ items: [carol] });
  const first = renderHook(() => useUserListing(ENDPOINT, POOL, undefined), { wrapper });
  await waitFor(() => expect(first.result.current.items).toEqual([carol]));
  first.unmount();
  read.mockReturnValueOnce(new Promise(() => undefined));
  const second = renderHook(() => useUserListing(ENDPOINT, POOL, undefined), { wrapper });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(second.result.current.items).toBeUndefined();
  expect(second.result.current.loading).toBe(true);
});

it("invalidates the pool's user lists after a delete", async () => {
  read.mockResolvedValueOnce({ items: [carol] }).mockResolvedValueOnce({ items: [] });
  const { result } = renderHook(
    () => ({ listing: useUserListing(ENDPOINT, POOL, undefined), remove: useDeleteUser(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toEqual([carol]));
  const signal = new AbortController().signal;
  await act(() => result.current.remove(POOL, 'carol', signal));
  expect(remove).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, 'carol', signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([]));
  expect(read).toHaveBeenCalledTimes(2);
});

it("invalidates the pool's user lists after a create, and gives the new username", async () => {
  read.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [{ username: 'dave' }] });
  const { result } = renderHook(
    () => ({ listing: useUserListing(ENDPOINT, POOL, undefined), make: useCreateUser(ENDPOINT) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toEqual([]));
  const user = { username: 'Dave', attributes: [] };
  const signal = new AbortController().signal;
  await expect(act(() => result.current.make(POOL, user, signal))).resolves.toBe('dave');
  expect(create).toHaveBeenCalledExactlyOnceWith(ENDPOINT, POOL, user, signal);
  await waitFor(() => expect(result.current.listing.items).toEqual([{ username: 'dave' }]));
});

it('reads nothing again when a delete or a create is refused', async () => {
  read.mockResolvedValue({ items: [carol] });
  const refused = new RequestError({ kind: 'other', operation: 'AdminDeleteUser', code: 'X', message: 'y' });
  remove.mockRejectedValue(refused);
  create.mockRejectedValue(refused);
  const { result } = renderHook(
    () => ({
      listing: useUserListing(ENDPOINT, POOL, undefined),
      remove: useDeleteUser(ENDPOINT),
      make: useCreateUser(ENDPOINT),
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.listing.items).toBeDefined());
  const signal = new AbortController().signal;
  await act(async () => {
    await expect(result.current.remove(POOL, 'carol', signal)).rejects.toBe(refused);
    await expect(result.current.make(POOL, { username: 'x', attributes: [] }, signal)).rejects.toBe(refused);
  });
  expect(read).toHaveBeenCalledOnce();
});
