import {
  DeleteStreamCommand,
  DescribeStreamSummaryCommand,
  KinesisClient,
  ListStreamsCommand,
} from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deleteStream, listStreams, readStream } from './streams-api';

const ENDPOINT = 'http://127.0.0.1:9300';
const CREATED = new Date('2026-11-20T10:11:12Z');
const orders = {
  StreamName: 'orders',
  StreamARN: 'arn:aws:kinesis:us-east-1:000000000000:stream/orders',
  StreamStatus: 'ACTIVE',
  StreamModeDetails: { StreamMode: 'PROVISIONED' },
  StreamCreationTimestamp: CREATED,
};
const events = { ...orders, StreamName: 'events', StreamARN: 'arn:aws:kinesis:us-east-1:000000000000:stream/events' };
const orderRow = { name: 'orders', arn: orders.StreamARN, status: 'ACTIVE', mode: 'PROVISIONED', createdAt: CREATED };

const signal = () => new AbortController().signal;
type Command = ListStreamsCommand | DescribeStreamSummaryCommand | DeleteStreamCommand;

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

function sent(command: typeof ListStreamsCommand | typeof DescribeStreamSummaryCommand | typeof DeleteStreamCommand) {
  const call = send.mock.calls[0];
  expect(send).toHaveBeenCalledTimes(1);
  const sentCommand = call?.[0];
  expect(sentCommand).toBeInstanceOf(command);
  return sentCommand?.input;
}

it.each([undefined, 'next-page'])('asks for 25 streams with token %s and preserves summary order', async (token) => {
  send.mockResolvedValueOnce({ StreamSummaries: [orders, events], HasMoreStreams: true, NextToken: 'following' });
  const abortSignal = signal();
  await expect(listStreams(ENDPOINT, token, abortSignal)).resolves.toEqual({
    items: [orderRow, { ...orderRow, name: 'events', arn: events.StreamARN }],
    next: 'following',
  });
  expect(sent(ListStreamsCommand)).toStrictEqual(token === undefined ? { Limit: 25 } : { Limit: 25, NextToken: token });
  expect(send.mock.calls[0]?.[1]).toEqual({ abortSignal });
});

it.each([false, undefined])('drops a token when HasMoreStreams is %s', async (HasMoreStreams) => {
  send.mockResolvedValueOnce({ HasMoreStreams, NextToken: 'unused' });
  await expect(listStreams(ENDPOINT, undefined, signal())).resolves.toStrictEqual({ items: [] });
});

it('reads a stream by name and keeps the detail values returned', async () => {
  send.mockResolvedValueOnce({
    StreamDescriptionSummary: {
      ...orders,
      OpenShardCount: 3,
      RetentionPeriodHours: 48,
      EncryptionType: 'KMS',
      KeyId: 'alias/key',
      ConsumerCount: 2,
      MaxRecordSizeInKiB: 2048,
      EnhancedMonitoring: [{ ShardLevelMetrics: ['IncomingBytes'] }, { ShardLevelMetrics: ['OutgoingBytes'] }],
    },
  });
  await expect(readStream(ENDPOINT, 'orders', signal())).resolves.toEqual({
    found: true,
    stream: {
      ...orderRow,
      openShardCount: 3,
      retentionHours: 48,
      encryptionType: 'KMS',
      keyId: 'alias/key',
      consumerCount: 2,
      maxRecordSizeInKiB: 2048,
      shardLevelMetrics: ['IncomingBytes', 'OutgoingBytes'],
    },
  });
  expect(sent(DescribeStreamSummaryCommand)).toStrictEqual({ StreamName: 'orders' });
});

it.each([
  { monitoring: [], metrics: [], warm: { CurrentMiBps: 0 }, throughput: { current: 0, target: undefined } },
  {
    monitoring: [{ ShardLevelMetrics: [] }],
    metrics: [],
    warm: { TargetMiBps: 0 },
    throughput: { current: undefined, target: 0 },
  },
  { monitoring: [{}], metrics: undefined, warm: undefined, throughput: undefined },
  { monitoring: undefined, metrics: undefined, warm: undefined, throughput: undefined },
])('distinguishes empty or absent monitoring and preserves independent throughput values %#', async (row) => {
  send.mockResolvedValueOnce({
    StreamDescriptionSummary: { ...orders, EnhancedMonitoring: row.monitoring, WarmThroughput: row.warm },
  });
  const answer = await readStream(ENDPOINT, 'orders', signal());
  expect(answer.found).toBe(true);
  if (!answer.found) return;
  expect(answer.stream.shardLevelMetrics).toEqual(row.metrics);
  expect(answer.stream.warmThroughput).toEqual(row.throughput);
});

it('returns not found for ResourceNotFoundException', async () => {
  send.mockRejectedValueOnce({
    name: 'ResourceNotFoundException',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(readStream(ENDPOINT, 'orders', signal())).resolves.toEqual({ found: false });
});

it('reports a different refusal with its DescribeStreamSummary failure', async () => {
  send.mockRejectedValueOnce({
    name: 'ResourceInUseException',
    message: 'Wait for the stream.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(readStream(ENDPOINT, 'orders', signal())).rejects.toMatchObject({
    failure: { operation: 'DescribeStreamSummary', code: 'ResourceInUseException', message: 'Wait for the stream.' },
  });
});

it('reports a successful response missing its summary as a DescribeStreamSummary failure', async () => {
  send.mockResolvedValueOnce({ $metadata: { httpStatusCode: 200 } });
  await expect(readStream(ENDPOINT, 'orders', signal())).rejects.toMatchObject({
    failure: { operation: 'DescribeStreamSummary', kind: 'other' },
  });
});

it.each([false, true])('deletes a stream by name, with consumers: %s', async (consumers) => {
  await expect(deleteStream(ENDPOINT, 'orders', consumers, signal())).resolves.toBeUndefined();
  expect(sent(DeleteStreamCommand)).toStrictEqual(
    consumers ? { StreamName: 'orders', EnforceConsumerDeletion: true } : { StreamName: 'orders' },
  );
});

it.each([
  ['ListStreams', (signal: AbortSignal) => listStreams(ENDPOINT, undefined, signal)],
  ['DescribeStreamSummary', (signal: AbortSignal) => readStream(ENDPOINT, 'orders', signal)],
  ['DeleteStream', (signal: AbortSignal) => deleteStream(ENDPOINT, 'orders', false, signal)],
] as const)('%s rejects when its signal aborts during the request', async (_operation, read) => {
  send.mockImplementationOnce(() => new Promise(() => undefined));
  const controller = new AbortController();
  const result = read(controller.signal);
  controller.abort();
  await expect(result).rejects.toBe(controller.signal.reason);
});
