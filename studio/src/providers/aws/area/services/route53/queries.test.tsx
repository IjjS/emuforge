import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { useHostedZone, useHostedZoneListing } from './queries';
import { listHostedZones, readHostedZone } from './zones-api';

vi.mock('./zones-api', async (load) => ({
  ...(await load<typeof import('./zones-api')>()),
  listHostedZones: vi.fn(),
  readHostedZone: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8310';
const zone = { id: 'Z1', name: 'example.test.', private: false, recordCount: 2, comment: undefined };
const list = vi.mocked(listHostedZones);
const read = vi.mocked(readHostedZone);
let client: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient();
});
afterEach(() => client.clear());

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

it('uses the reached page tokens when advancing, going back, and refreshing', async () => {
  list.mockResolvedValueOnce({ items: [zone], next: 'second' });
  list.mockResolvedValueOnce({ items: [zone], next: 'third' });
  list.mockResolvedValueOnce({ items: [zone] });
  list.mockResolvedValueOnce({ items: [{ ...zone, id: 'Z2' }], next: 'third' });
  list.mockResolvedValueOnce({ items: [{ ...zone, id: 'Z3' }], next: 'third' });
  const { result } = renderHook(() => useHostedZoneListing(endpoint), { wrapper });

  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.openEnd).toBe(true));
  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(3));
  await waitFor(() => expect(result.current.items).toEqual([zone]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items?.[0]?.id).toBe('Z2'));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.items?.[0]?.id).toBe('Z3'));

  expect(result.current.currentPage).toBe(2);
  expect(list.mock.calls.map(([, marker]) => marker)).toStrictEqual([undefined, 'second', 'third', 'second', 'second']);
});

it('keys zone reads by ID and engine, ignores invalid IDs, and refreshes without keeping failed data', async () => {
  read.mockImplementation((_endpoint, id) =>
    Promise.resolve({ found: true, zone: { ...zone, id, nameServers: [], vpcs: [] } }),
  );
  const { result, rerender } = renderHook(({ endpoint, id }) => useHostedZone(endpoint, id), {
    initialProps: { endpoint, id: 'create' },
    wrapper,
  });

  expect(result.current.loading).toBe(false);
  expect(read).not.toHaveBeenCalled();
  rerender({ endpoint, id: 'Z1' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z1' } }));
  rerender({ endpoint, id: 'Z2' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z2' } }));

  const nextEndpoint = 'http://127.0.0.1:8311';
  rerender({ endpoint: nextEndpoint, id: 'Z2' });
  await waitFor(() => expect(result.current.value).toMatchObject({ found: true, zone: { id: 'Z2' } }));
  expect(client.getQueryCache().getAll().at(-1)?.queryKey).toEqual(expect.arrayContaining([nextEndpoint, 'Z2']));
  expect(read).toHaveBeenNthCalledWith(3, nextEndpoint, 'Z2', expect.any(AbortSignal));

  const failure = { kind: 'other', operation: 'GetHostedZone', code: 'InvalidInput' } as const;
  read.mockRejectedValueOnce(new RequestError(failure));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.failure).toStrictEqual(failure));
  expect(result.current.value).toBeUndefined();
  expect(read).toHaveBeenNthCalledWith(4, nextEndpoint, 'Z2', expect.any(AbortSignal));
});
