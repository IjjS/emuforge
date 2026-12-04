import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { READ_AGAIN_MS, useStream, useStreamListing } from './queries';
import { listStreams, readStream, type StreamRead, type StreamRow } from './streams-api';

vi.mock('./streams-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./streams-api')>()),
  listStreams: vi.fn(),
  readStream: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:9300';
const list = vi.mocked(listStreams);
const read = vi.mocked(readStream);
let client: QueryClient;

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient();
});
afterEach(() => {
  client.clear();
  vi.useRealTimers();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function row(name: string, status = 'ACTIVE'): StreamRow {
  return { name, status, arn: undefined, mode: undefined, createdAt: undefined };
}

function found(name: string, status: string): StreamRead {
  return {
    found: true,
    stream: {
      ...row(name, status),
      consumerCount: 0,
      encryptionType: undefined,
      keyId: undefined,
      maxRecordSizeInKiB: undefined,
      openShardCount: undefined,
      retentionHours: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  });
}

it('follows the next token, reuses the previous page, and refreshes from the first page', async () => {
  list.mockResolvedValueOnce({ items: [row('first')], next: 'token' });
  list.mockResolvedValueOnce({ items: [row('second')] });
  list.mockResolvedValueOnce({ items: [row('refreshed')] });
  const { result } = renderHook(() => useStreamListing(ENDPOINT), { wrapper });

  await waitFor(() => expect(result.current.items).toEqual([row('first')]));
  expect(list).toHaveBeenNthCalledWith(1, ENDPOINT, undefined, expect.any(AbortSignal));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual([row('second')]));
  expect(list).toHaveBeenNthCalledWith(2, ENDPOINT, 'token', expect.any(AbortSignal));
  act(() => result.current.goToPage(1));
  await waitFor(() => expect(result.current.items).toEqual([row('first')]));
  expect(list).toHaveBeenCalledTimes(2);
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.items).toEqual([row('refreshed')]));
  expect(result.current.currentPage).toBe(1);
  expect(list).toHaveBeenNthCalledWith(3, ENDPOINT, undefined, expect.any(AbortSignal));
});

it('only polls a page with a transitional stream, using the same token', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  list.mockResolvedValueOnce({ items: [row('first')], next: 'token' });
  list.mockResolvedValueOnce({ items: [row('second', 'CREATING')] });
  list.mockResolvedValueOnce({ items: [row('second')] });

  const { result } = renderHook(() => useStreamListing(ENDPOINT), { wrapper });
  await waitFor(() => expect(result.current.items).toEqual([row('first')]));
  await poll();
  expect(list).toHaveBeenCalledTimes(1);
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual([row('second', 'CREATING')]));
  await poll();
  await waitFor(() => expect(result.current.items).toEqual([row('second')]));
  expect(list).toHaveBeenNthCalledWith(3, ENDPOINT, 'token', expect.any(AbortSignal));
  expect(result.current.currentPage).toBe(2);
  await poll();
  expect(list).toHaveBeenCalledTimes(3);
});

it('keys the detail by name and does not read invalid names', async () => {
  read.mockImplementation((_endpoint, name) => Promise.resolve(found(name, 'ACTIVE')));
  const { result, rerender } = renderHook(({ name }) => useStream(ENDPOINT, name), {
    wrapper,
    initialProps: { name: '' },
  });
  expect(result.current.loading).toBe(false);
  expect(result.current.value).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
  rerender({ name: 'a/b' });
  expect(read).not.toHaveBeenCalled();
  rerender({ name: '..' });
  await waitFor(() => expect(result.current.value).toEqual(found('..', 'ACTIVE')));
  rerender({ name: 'create' });
  await waitFor(() => expect(result.current.value).toEqual(found('create', 'ACTIVE')));
  expect(read.mock.calls.map(([, name]) => name)).toEqual(['..', 'create']);
  expect(client.getQueryCache().getAll().at(-1)?.queryKey).toContain('create');
});

it.each(['active', 'not found', 'failed'] as const)('polls a transitional detail until %s', async (end) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  read.mockResolvedValueOnce(found('orders', 'UPDATING'));
  const failure = { kind: 'other', operation: 'DescribeStreamSummary', code: 'Refused' } as const;
  if (end === 'failed') read.mockRejectedValueOnce(new RequestError(failure));
  else read.mockResolvedValueOnce(end === 'active' ? found('orders', 'ACTIVE') : { found: false });

  const { result } = renderHook(() => useStream(ENDPOINT, 'orders'), { wrapper });
  await waitFor(() => expect(result.current.value).toEqual(found('orders', 'UPDATING')));
  await poll();
  await waitFor(() => {
    if (end === 'failed') expect(result.current.failure).toEqual(failure);
    else expect(result.current.value).toEqual(end === 'active' ? found('orders', 'ACTIVE') : { found: false });
  });
  expect(read).toHaveBeenNthCalledWith(2, ENDPOINT, 'orders', expect.any(AbortSignal));
  await poll();
  expect(read).toHaveBeenCalledTimes(2);
});
