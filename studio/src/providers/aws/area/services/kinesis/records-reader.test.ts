import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { readRecords, startRead, type RecordStart, type RecordsPage } from './records-api';
import { useRecordsReader } from './records-reader';

vi.mock('./records-api', async (load) => ({
  ...(await load<typeof import('./records-api')>()),
  readRecords: vi.fn(),
  startRead: vi.fn(),
}));
const start = vi.mocked(startRead);
const read = vi.mocked(readRecords);
const endpoint = 'http://127.0.0.1:8300';
const oldest = { kind: 'oldest' } as const;

const record = (sequenceNumber: string) => ({
  sequenceNumber,
  partitionKey: 'key',
  arrival: undefined,
  data: new Uint8Array(),
});
const page = (sequences: string[] = [], nextIterator: string | undefined = 'next'): RecordsPage => ({
  records: sequences.map(record),
  nextIterator,
  childShardIds: [],
});
const reader = () => renderHook(() => useRecordsReader(endpoint, 'orders'));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function refusal(operation: string) {
  return new RequestError({ kind: 'other', operation, code: 'InvalidArgumentException', message: 'Cannot read.' });
}

beforeEach(() => {
  start.mockReset().mockResolvedValue('initial');
  read.mockReset().mockResolvedValue(page(['1']));
});

it('starts idle without requests, then uses and continues the returned iterators in order', async () => {
  const { result } = reader();
  expect(result.current).toMatchObject({ records: [], status: 'idle' });
  expect(start).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  await act(() => result.current.start('shard-1', oldest));
  expect(start).toHaveBeenCalledExactlyOnceWith(endpoint, 'orders', 'shard-1', oldest, expect.any(AbortSignal));
  expect(read).toHaveBeenCalledExactlyOnceWith(endpoint, 'initial', expect.any(AbortSignal));
  expect(result.current).toMatchObject({ records: [record('1')], nextIterator: 'next' });
  read.mockResolvedValueOnce(page(['2'], 'third'));
  await act(() => result.current.more());
  expect(read).toHaveBeenLastCalledWith(endpoint, 'next', expect.any(AbortSignal));
  expect(result.current).toMatchObject({ records: [record('1'), record('2')], nextIterator: 'third' });
});

it.each<[RecordStart, string]>([
  [oldest, 'first'],
  [{ kind: 'new' }, 'first-yet'],
  [{ kind: 'time', timestamp: new Date('2026-12-04T00:00:00Z') }, 'first-yet'],
])('shows the first empty state for %j, with the next iterator', async (from, empty) => {
  read.mockResolvedValueOnce(page());
  const { result } = reader();
  await act(() => result.current.start('shard-1', from));
  expect(result.current).toMatchObject({ records: [], empty, nextIterator: 'next' });
});

it('keeps rows after an empty continuation and clears its state when more records arrive', async () => {
  const { result } = reader();
  await act(() => result.current.start('shard-1', oldest));
  read.mockResolvedValueOnce(page([], 'after-empty'));
  await act(() => result.current.more());
  expect(result.current).toMatchObject({ records: [record('1')], empty: 'more', nextIterator: 'after-empty' });
  read.mockResolvedValueOnce(page(['2']));
  await act(() => result.current.more());
  expect(read).toHaveBeenLastCalledWith(endpoint, 'after-empty', expect.any(AbortSignal));
  expect(result.current.records).toEqual([record('1'), record('2')]);
  expect(result.current.empty).toBeUndefined();
});

it('marks an answer without a next iterator as closed and carries child IDs', async () => {
  read.mockResolvedValueOnce({
    records: [record('1')],
    nextIterator: undefined,
    childShardIds: ['child-1', 'child-2'],
  });
  const { result } = reader();
  await act(() => result.current.start('shard-1', oldest));
  expect(result.current.childShardIds).toEqual(['child-1', 'child-2']);
  await act(() => result.current.more());
  expect(read).toHaveBeenCalledTimes(1);
});

it('names the failure of either operation and restarts with the same selection', async () => {
  const { result } = reader();
  start.mockRejectedValueOnce(refusal('GetShardIterator'));
  await act(() => result.current.start('shard-1', oldest));
  expect(result.current).toMatchObject({ records: [], failure: { operation: 'GetShardIterator' } });
  await act(() => result.current.startAgain());
  read.mockRejectedValueOnce(refusal('GetRecords'));
  await act(() => result.current.more());
  expect(result.current).toMatchObject({ records: [record('1')], failure: { operation: 'GetRecords' } });
  read.mockResolvedValueOnce(page(['2']));
  await act(() => result.current.startAgain());
  expect(start).toHaveBeenLastCalledWith(endpoint, 'orders', 'shard-1', oldest, expect.any(AbortSignal));
  expect(result.current.records).toEqual([record('2')]);
  expect(result.current.failure).toBeUndefined();
});

it('clears rows, empty state and failures on reset without sending a request', async () => {
  const { result } = reader();
  await act(() => result.current.start('shard-1', oldest));
  read.mockResolvedValueOnce(page());
  await act(() => result.current.more());
  act(() => result.current.reset());
  expect(result.current).toMatchObject({ records: [], status: 'idle' });
  expect(result.current.empty).toBeUndefined();
  expect(start).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
  start.mockRejectedValueOnce(refusal('GetShardIterator'));
  await act(() => result.current.start('shard-1', oldest));
  act(() => result.current.reset());
  expect(result.current.failure).toBeUndefined();
  expect(start).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(2);
});

it('ignores the earlier answer after a new start and aborts the read on unmount', async () => {
  const first = deferred<RecordsPage>();
  const last = deferred<RecordsPage>();
  read
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(page(['2']))
    .mockReturnValueOnce(last.promise);
  const { result, unmount } = reader();
  await act(async () => {
    void result.current.start('shard-1', oldest);
  });
  const oldSignal = read.mock.calls[0]?.[2];
  await act(() => result.current.start('shard-1', oldest));
  expect(oldSignal?.aborted).toBe(true);
  await act(() => first.resolve(page(['1'])));
  expect(result.current.records).toEqual([record('2')]);
  await act(async () => {
    void result.current.more();
  });
  const lastSignal = read.mock.calls[2]?.[2];
  unmount();
  expect(lastSignal?.aborted).toBe(true);
});

it.each(['shard', 'start', 'position', 'stream'] as const)(
  'clears a pending iterator and ignores its late failure when the %s changes',
  async (change) => {
    const pending = deferred<string>();
    start.mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderHook(({ name }) => useRecordsReader(endpoint, name), {
      initialProps: { name: 'orders' },
    });
    const initial = { kind: 'at-sequence', sequenceNumber: '101' } as const;
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.start('shard-1', initial);
    });
    const signal = start.mock.calls[0]?.[4];
    if (change === 'stream') rerender({ name: 'payments' });
    else act(() => result.current.reset());
    expect(signal?.aborted).toBe(true);
    expect(result.current).toMatchObject({ records: [], status: 'idle' });
    expect(result.current.nextIterator).toBeUndefined();
    await act(async () => {
      pending.reject(new RequestError({ kind: 'not-implemented', operation: 'GetShardIterator' }));
      await done;
    });
    expect(result.current.failure).toBeUndefined();
    expect(result.current.unavailable).toBe(false);
    expect(read).not.toHaveBeenCalled();

    const shard = change === 'shard' ? 'shard-2' : 'shard-1';
    const next: RecordStart =
      change === 'start' ? oldest : change === 'position' ? { ...initial, sequenceNumber: '102' } : initial;
    await act(() => result.current.start(shard, next));
    expect(start).toHaveBeenLastCalledWith(
      endpoint,
      change === 'stream' ? 'payments' : 'orders',
      shard,
      next,
      expect.any(AbortSignal),
    );
    expect(read).toHaveBeenCalledExactlyOnceWith(endpoint, 'initial', expect.any(AbortSignal));
  },
);

it.each([false, true])(
  'drops a previous continuation and its late rows on reset (new stream: %s)',
  async (newStream) => {
    const pending = deferred<RecordsPage>();
    const { result, rerender } = renderHook(({ name }) => useRecordsReader(endpoint, name), {
      initialProps: { name: 'orders' },
    });
    await act(() => result.current.start('shard-1', oldest));
    read.mockReturnValueOnce(pending.promise);
    let done: Promise<void> | undefined;
    act(() => {
      done = result.current.more();
    });
    const signal = read.mock.calls[1]?.[2];
    if (newStream) rerender({ name: 'payments' });
    else act(() => result.current.reset());
    expect(signal?.aborted).toBe(true);
    expect(result.current).toMatchObject({ records: [], status: 'idle' });
    expect(result.current.nextIterator).toBeUndefined();
    await act(async () => {
      pending.resolve(page(['old'], 'stale-token'));
      await done;
      await result.current.more();
      await result.current.startAgain();
    });
    expect(result.current.records).toEqual([]);
    expect(read).toHaveBeenCalledTimes(2);

    const next = { kind: 'after-sequence', sequenceNumber: '102' } as const;
    start.mockResolvedValueOnce('new-iterator');
    await act(() => result.current.start('shard-3', next));
    expect(start).toHaveBeenLastCalledWith(
      endpoint,
      newStream ? 'payments' : 'orders',
      'shard-3',
      next,
      expect.any(AbortSignal),
    );
    expect(read).toHaveBeenLastCalledWith(endpoint, 'new-iterator', expect.any(AbortSignal));
  },
);
