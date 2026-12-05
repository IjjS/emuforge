import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { listConsumers, listConsumerTags, readConsumer, type ConsumerRead, type ConsumerRow } from './consumer-api';
import { useConsumer, useConsumerListing, useConsumerTags } from './consumer-queries';
import { READ_AGAIN_MS } from './queries';

vi.mock('./consumer-api', async (load) => ({
  ...(await load<typeof import('./consumer-api')>()),
  listConsumers: vi.fn(),
  listConsumerTags: vi.fn(),
  readConsumer: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:9300';
const STREAM_ARN = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const list = vi.mocked(listConsumers);
const read = vi.mocked(readConsumer);
const listTags = vi.mocked(listConsumerTags);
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

function row(name: string, status = 'ACTIVE'): ConsumerRow {
  return { name, arn: `${STREAM_ARN}/consumer/${name}:1234`, status, registeredAt: undefined };
}

function found(status: string): ConsumerRead {
  return { found: true, consumer: { ...row('app-1', status), streamArn: STREAM_ARN } };
}

async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  });
}

it.each([
  { enabled: false, arn: STREAM_ARN },
  { enabled: true, arn: undefined },
])('does not list if disabled or missing the stream ARN (%j)', ({ enabled, arn }) => {
  renderHook(() => useConsumerListing(ENDPOINT, 'orders', arn, enabled, 0), { wrapper });
  expect(list).not.toHaveBeenCalled();
});

it.each(['CREATING', 'DELETING'])('polls the shown page with its token while a consumer is %s', async (status) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  list.mockResolvedValueOnce({ items: [row('app-1')], next: 'token' });
  list.mockResolvedValueOnce({ items: [row('app-2', status)] });
  list.mockResolvedValueOnce({ items: [row('app-2')] });

  const { result } = renderHook(() => useConsumerListing(ENDPOINT, 'orders', STREAM_ARN, true, 0), { wrapper });
  await waitFor(() => expect(result.current.items).toEqual([row('app-1')]));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual([row('app-2', status)]));
  await poll();
  await waitFor(() => expect(result.current.items).toEqual([row('app-2')]));
  expect(result.current.currentPage).toBe(2);
  expect(list).toHaveBeenNthCalledWith(3, ENDPOINT, STREAM_ARN, 'token', expect.any(AbortSignal));
  await poll();
  expect(list).toHaveBeenCalledTimes(3);
});

it('uses the token for the next page and restarts at the first page on a new generation', async () => {
  list.mockResolvedValueOnce({ items: [row('app-1')], next: 'token' });
  list.mockResolvedValueOnce({ items: [row('app-2')] });
  list.mockResolvedValueOnce({ items: [row('app-3')] });

  const { result, rerender } = renderHook(
    ({ generation }) => useConsumerListing(ENDPOINT, 'orders', STREAM_ARN, true, generation),
    { initialProps: { generation: 0 }, wrapper },
  );
  await waitFor(() => expect(result.current.items).toEqual([row('app-1')]));
  expect(list).toHaveBeenNthCalledWith(1, ENDPOINT, STREAM_ARN, undefined, expect.any(AbortSignal));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(result.current.items).toEqual([row('app-2')]));
  expect(list).toHaveBeenNthCalledWith(2, ENDPOINT, STREAM_ARN, 'token', expect.any(AbortSignal));
  rerender({ generation: 1 });
  await waitFor(() => expect(result.current.items).toEqual([row('app-3')]));
  expect(result.current.currentPage).toBe(1);
  expect(list).toHaveBeenNthCalledWith(3, ENDPOINT, STREAM_ARN, undefined, expect.any(AbortSignal));
});

it('reports an invalid name as not found without reading it', () => {
  const { result } = renderHook(() => useConsumer(ENDPOINT, STREAM_ARN, 'a/b'), { wrapper });
  expect(result.current.loading).toBe(false);
  expect(result.current.value).toStrictEqual({ found: false });
  expect(read).not.toHaveBeenCalled();
});

it('does not read a consumer without a stream ARN', () => {
  renderHook(() => useConsumer(ENDPOINT, undefined, 'app-1'), { wrapper });
  expect(read).not.toHaveBeenCalled();
});

it('polls a creating consumer until it is active', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  read.mockResolvedValueOnce(found('CREATING'));
  read.mockResolvedValueOnce(found('ACTIVE'));
  const { result } = renderHook(() => useConsumer(ENDPOINT, STREAM_ARN, 'app-1'), { wrapper });

  await waitFor(() => expect(result.current.value).toEqual(found('CREATING')));
  await poll();
  await waitFor(() => expect(result.current.value).toEqual(found('ACTIVE')));
  expect(read).toHaveBeenNthCalledWith(2, ENDPOINT, STREAM_ARN, 'app-1', expect.any(AbortSignal));
  await poll();
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads tags again on a changed consumer ARN and reports a ListTagsForResource failure', async () => {
  const originalArn = row('app-1').arn;
  const newArn = `${STREAM_ARN}/consumer/app-1:5678`;
  const tags = [{ key: 'team', value: 'orders' }];
  const failure = { kind: 'other', operation: 'ListTagsForResource', code: 'ResourceNotFoundException' } as const;
  listTags.mockResolvedValueOnce(tags);
  listTags.mockRejectedValueOnce(new RequestError(failure));

  const { result, rerender } = renderHook(({ arn }) => useConsumerTags(ENDPOINT, arn, 0), {
    initialProps: { arn: originalArn },
    wrapper,
  });
  await waitFor(() => expect(result.current).toEqual({ kind: 'ready', tags }));
  expect(listTags).toHaveBeenNthCalledWith(1, ENDPOINT, originalArn, expect.any(AbortSignal));
  rerender({ arn: newArn });
  expect(result.current).toEqual({ kind: 'loading' });
  await waitFor(() => expect(result.current).toEqual({ kind: 'failed', failure }));
  expect(listTags).toHaveBeenNthCalledWith(2, ENDPOINT, newArn, expect.any(AbortSignal));
});
