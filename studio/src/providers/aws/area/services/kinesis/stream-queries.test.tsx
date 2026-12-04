import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { listShards, listStreamTags } from './stream-api';
import { useShardListing, useStreamTags } from './stream-queries';
import type { StreamRead } from './streams-api';

vi.mock('./stream-api', async (load) => ({
  ...(await load<typeof import('./stream-api')>()),
  listShards: vi.fn(),
  listStreamTags: vi.fn(),
}));

const shards = vi.mocked(listShards);
const tags = vi.mocked(listStreamTags);
const endpoint = 'http://127.0.0.1:8310';

function found(name: string, status: string): StreamRead {
  return {
    found: true,
    stream: {
      name,
      status,
      arn: undefined,
      mode: undefined,
      createdAt: undefined,
      openShardCount: undefined,
      retentionHours: undefined,
      encryptionType: undefined,
      keyId: undefined,
      consumerCount: undefined,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function wrapper() {
  const client = new QueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.resetAllMocks());

it('waits for a ready summary, uses its name, and follows the next token', async () => {
  shards.mockResolvedValueOnce({ items: [], next: 'token' }).mockResolvedValue({ items: [] });
  const { result, rerender } = renderHook(
    ({ name, status }) => useShardListing(endpoint, name, found(name, status), 0),
    { initialProps: { name: 'orders', status: 'CREATING' }, wrapper: wrapper() },
  );
  expect(shards).not.toHaveBeenCalled();
  rerender({ name: 'orders', status: 'ACTIVE' });
  await waitFor(() => expect(result.current.openEnd).toBe(true));
  expect(shards).toHaveBeenNthCalledWith(1, endpoint, 'orders', undefined, expect.any(AbortSignal));
  act(() => result.current.goToPage(2));
  await waitFor(() => expect(shards).toHaveBeenNthCalledWith(2, endpoint, 'orders', 'token', expect.any(AbortSignal)));
  rerender({ name: 'events', status: 'UPDATING' });
  await waitFor(() =>
    expect(shards).toHaveBeenNthCalledWith(3, endpoint, 'events', undefined, expect.any(AbortSignal)),
  );
});

it('waits for a found stream before reading tags, then reads the name given', async () => {
  tags.mockResolvedValue([]);
  const { rerender } = renderHook<ReturnType<typeof useStreamTags>, { name: string; value?: StreamRead }>(
    ({ name, value }) => useStreamTags(endpoint, name, value, 0),
    { initialProps: { name: 'orders' }, wrapper: wrapper() },
  );
  expect(tags).not.toHaveBeenCalled();
  rerender({ name: 'orders', value: { found: false } });
  expect(tags).not.toHaveBeenCalled();
  rerender({ name: 'orders', value: found('orders', 'CREATING') });
  await waitFor(() => expect(tags).toHaveBeenNthCalledWith(1, endpoint, 'orders', expect.any(AbortSignal)));
  rerender({ name: 'events', value: found('events', 'ACTIVE') });
  await waitFor(() => expect(tags).toHaveBeenNthCalledWith(2, endpoint, 'events', expect.any(AbortSignal)));
});
