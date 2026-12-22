import {
  GetRecordsCommand,
  GetShardIteratorCommand,
  KinesisClient,
  PutRecordCommand,
  PutRecordsCommand,
} from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { EMPTY_RECORD } from './record-input';
import { putRecord, putRecords, readRecords, startRead, type RecordStart } from './records-api';

const endpoint = 'http://127.0.0.1:8300';
const signal = () => new AbortController().signal;
const timestamp = new Date('2026-12-04T09:10:11Z');
type Command = GetRecordsCommand | GetShardIteratorCommand | PutRecordCommand | PutRecordsCommand;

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
  [{ kind: 'at-sequence', sequenceNumber: '0' }, 'AT_SEQUENCE_NUMBER'],
  [{ kind: 'after-sequence', sequenceNumber: '9'.repeat(129) }, 'AFTER_SEQUENCE_NUMBER'],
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
    ...('sequenceNumber' in start ? { StartingSequenceNumber: start.sequenceNumber } : {}),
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

it.each(['0', '340282366920938463463374607431768211455'])('puts the explicit hash key %s as given', async (hash) => {
  send.mockResolvedValueOnce({ ShardId: 'placed', SequenceNumber: '128' });
  await putRecord(endpoint, 'orders', ' customer ', '', signal(), hash);
  expect(send.mock.calls[0]?.[0].input).toMatchObject({
    StreamName: 'orders',
    PartitionKey: ' customer ',
    ExplicitHashKey: hash,
  });
});

it('puts ordered bytes once and retains every batch reply position', async () => {
  const abortSignal = signal();
  const sequenceNumber = '9'.repeat(129);
  const maxHash = '340282366920938463463374607431768211455';
  send.mockResolvedValueOnce({
    FailedRecordCount: 2,
    Records: [
      { ShardId: 'placed', SequenceNumber: sequenceNumber },
      { ErrorCode: 'ProvisionedThroughputExceededException', ErrorMessage: '<b>rate exceeded</b>' },
    ],
  });
  const result = await putRecords(
    endpoint,
    'orders',
    [
      { partitionKey: ' spaced ', data: ' ✓ ', explicitHashKey: '0' },
      { partitionKey: 'k2', data: '', explicitHashKey: maxHash },
      { ...EMPTY_RECORD, partitionKey: 'k3' },
    ],
    abortSignal,
  );
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(PutRecordsCommand), { abortSignal });
  const client = send.mock.contexts[0] as unknown as KinesisClient;
  expect(await client.config.maxAttempts()).toBe(1);
  const command = send.mock.calls[0]?.[0];
  if (!(command instanceof PutRecordsCommand)) throw new Error('Expected PutRecordsCommand.');
  expect(command.input.StreamName).toBe('orders');
  expect(command.input.Records?.map(({ Data, ...fields }) => ({ ...fields, bytes: Array.from(Data ?? []) }))).toEqual([
    { PartitionKey: ' spaced ', ExplicitHashKey: '0', bytes: [32, 226, 156, 147, 32] },
    { PartitionKey: 'k2', ExplicitHashKey: maxHash, bytes: [] },
    { PartitionKey: 'k3', bytes: [] },
  ]);
  expect(result).toEqual({
    failedCount: 2,
    entries: [
      { record: 1, shardId: 'placed', sequenceNumber },
      { record: 2, errorCode: 'ProvisionedThroughputExceededException', errorMessage: '<b>rate exceeded</b>' },
      { record: 3 },
    ],
  });
});

const requests = [
  {
    operation: 'GetShardIterator',
    call: (abort: AbortSignal) => startRead(endpoint, 'orders', 'shard-1', { kind: 'oldest' }, abort),
  },
  { operation: 'GetRecords', call: (abort: AbortSignal) => readRecords(endpoint, 'iterator', abort) },
  { operation: 'PutRecord', call: (abort: AbortSignal) => putRecord(endpoint, 'orders', 'customer', '', abort) },
  {
    operation: 'PutRecords',
    call: (abort: AbortSignal) => putRecords(endpoint, 'orders', [{ ...EMPTY_RECORD, partitionKey: 'k' }], abort),
  },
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
