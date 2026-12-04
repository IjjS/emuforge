import { GetRecordsCommand, GetShardIteratorCommand, KinesisClient, PutRecordCommand } from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { putRecord, readRecords, startRead, type RecordStart } from './records-api';

const endpoint = 'http://127.0.0.1:8300';
const signal = () => new AbortController().signal;
const timestamp = new Date('2026-12-04T09:10:11Z');
type Command = GetRecordsCommand | GetShardIteratorCommand | PutRecordCommand;

const mockSend = () =>
  vi
    .spyOn(
      KinesisClient.prototype as {
        send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({});
let send: ReturnType<typeof mockSend>;

beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

it.each<[RecordStart, string]>([
  [{ kind: 'oldest' }, 'TRIM_HORIZON'],
  [{ kind: 'new' }, 'LATEST'],
  [{ kind: 'time', timestamp }, 'AT_TIMESTAMP'],
])('starts the selected read with %j', async (start, type) => {
  send.mockResolvedValueOnce({ ShardIterator: 'iterator' });
  const abortSignal = signal();
  await expect(startRead(endpoint, 'orders', 'shard-1', start, abortSignal)).resolves.toBe('iterator');
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetShardIteratorCommand), { abortSignal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({
    StreamName: 'orders',
    ShardId: 'shard-1',
    ShardIteratorType: type,
    ...(start.kind === 'time' ? { Timestamp: timestamp } : {}),
  });
});

it('reports a successful response missing the iterator as a GetShardIterator failure', async () => {
  await expect(startRead(endpoint, 'orders', 'shard-1', { kind: 'oldest' }, signal())).rejects.toMatchObject({
    failure: { operation: 'GetShardIterator', message: 'No shard iterator returned.' },
  });
});

it('maps records in order, preserving arrival and bytes, and passes on continuations', async () => {
  const bytes = Uint8Array.of(255, 0, 128);
  send
    .mockResolvedValueOnce({
      Records: [
        { SequenceNumber: '12', PartitionKey: 'second', ApproximateArrivalTimestamp: timestamp, Data: bytes },
        { SequenceNumber: '11', PartitionKey: 'first' },
      ],
      NextShardIterator: 'next',
    })
    .mockResolvedValueOnce({ ChildShards: [{ ShardId: 'child-1' }, { ShardId: 'child-2' }] });
  const abortSignal = signal();
  await expect(readRecords(endpoint, 'iterator', abortSignal)).resolves.toEqual({
    records: [
      { sequenceNumber: '12', partitionKey: 'second', arrival: timestamp, data: bytes },
      { sequenceNumber: '11', partitionKey: 'first', arrival: undefined, data: new Uint8Array() },
    ],
    nextIterator: 'next',
    childShardIds: [],
  });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetRecordsCommand), { abortSignal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ ShardIterator: 'iterator', Limit: 25 });
  await expect(readRecords(endpoint, 'next', abortSignal)).resolves.toEqual({
    records: [],
    nextIterator: undefined,
    childShardIds: ['child-1', 'child-2'],
  });
});

it.each([
  ['hello ✓', Uint8Array.of(104, 101, 108, 108, 111, 32, 226, 156, 147)],
  ['', new Uint8Array()],
])('puts %j as bytes and returns the shard and sequence from the answer', async (text, Data) => {
  send.mockResolvedValueOnce({ ShardId: 'placed', SequenceNumber: '128' });
  const abortSignal = signal();
  await expect(putRecord(endpoint, 'orders', 'customer', text, abortSignal)).resolves.toEqual({
    shardId: 'placed',
    sequenceNumber: '128',
  });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutRecordCommand), { abortSignal });
  const command = send.mock.calls[0]?.[0];
  if (!(command instanceof PutRecordCommand)) throw new Error('Expected PutRecordCommand.');
  const { Data: sentData, ...input } = command.input;
  expect(input).toStrictEqual({ StreamName: 'orders', PartitionKey: 'customer' });
  expect(Object.prototype.toString.call(sentData)).toBe('[object Uint8Array]');
  expect(Array.from(sentData ?? [])).toEqual(Array.from(Data));
});

const requests = [
  {
    operation: 'GetShardIterator',
    call: (abort: AbortSignal) => startRead(endpoint, 'orders', 'shard-1', { kind: 'oldest' }, abort),
  },
  { operation: 'GetRecords', call: (abort: AbortSignal) => readRecords(endpoint, 'iterator', abort) },
  { operation: 'PutRecord', call: (abort: AbortSignal) => putRecord(endpoint, 'orders', 'customer', '', abort) },
];

it.each(requests)('$operation preserves the code and message of a refusal', async ({ operation, call }) => {
  const name = 'ResourceNotFoundException';
  const message = 'Stream is not ACTIVE.';
  send.mockRejectedValueOnce({ name, message, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  await expect(call(signal())).rejects.toMatchObject({ failure: { kind: 'other', operation, code: name, message } });
});

it.each(requests)('$operation rejects when its signal aborts', async ({ call }) => {
  const controller = new AbortController();
  send.mockReturnValueOnce(new Promise(() => undefined));
  const pending = call(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
  await expect(call(controller.signal)).rejects.toBe(controller.signal.reason);
  expect(send).toHaveBeenCalledTimes(1);
});
