import {
  DeregisterStreamConsumerCommand,
  DescribeStreamConsumerCommand,
  KinesisClient,
  ListStreamConsumersCommand,
  ListTagsForResourceCommand,
  RegisterStreamConsumerCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import {
  deregisterConsumer,
  listConsumers,
  listConsumerTags,
  readConsumer,
  registerConsumer,
  tagConsumer,
  untagConsumer,
} from './consumer-api';

const ENDPOINT = 'http://127.0.0.1:9300';
const STREAM_ARN = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const CONSUMER_ARN = `${STREAM_ARN}/consumer/app-1:1795385872`;
const REGISTERED = new Date('2026-11-22T21:24:32Z');
const consumer = {
  ConsumerName: 'app-1',
  ConsumerARN: CONSUMER_ARN,
  ConsumerStatus: 'CREATING',
  ConsumerCreationTimestamp: REGISTERED,
};
const row = { name: 'app-1', arn: CONSUMER_ARN, status: 'CREATING', registeredAt: REGISTERED };
const secondArn = `${STREAM_ARN}/consumer/app-2:1795385873`;
const secondConsumer = { ...consumer, ConsumerName: 'app-2', ConsumerARN: secondArn, ConsumerStatus: 'ACTIVE' };
const secondRow = { ...row, name: 'app-2', arn: secondArn, status: 'ACTIVE' };

type CommandClass =
  | typeof ListStreamConsumersCommand
  | typeof DescribeStreamConsumerCommand
  | typeof RegisterStreamConsumerCommand
  | typeof DeregisterStreamConsumerCommand
  | typeof ListTagsForResourceCommand
  | typeof TagResourceCommand
  | typeof UntagResourceCommand;

const signal = () => new AbortController().signal;
const mockSend = () =>
  vi.spyOn(
    KinesisClient.prototype as {
      send: (command: InstanceType<CommandClass>, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  );
let send: ReturnType<typeof mockSend>;

beforeEach(() => {
  send = mockSend().mockResolvedValue({});
});
afterEach(() => vi.restoreAllMocks());

function sent(command: CommandClass) {
  expect(send).toHaveBeenCalledTimes(1);
  const actual = send.mock.calls[0]?.[0];
  expect(actual).toBeInstanceOf(command);
  return actual?.input;
}

function refusal(code: string, message: string) {
  return { name: code, message, $fault: 'client', $metadata: { httpStatusCode: 400 } };
}

it.each([undefined, 'token'])('lists 10 consumers by stream ARN with token %s', async (token) => {
  send.mockResolvedValueOnce({
    Consumers: [consumer, secondConsumer],
    ...(token === undefined ? { NextToken: 'token' } : {}),
  });
  const abortSignal = signal();
  await expect(listConsumers(ENDPOINT, STREAM_ARN, token, abortSignal)).resolves.toStrictEqual({
    items: [row, secondRow],
    ...(token === undefined ? { next: 'token' } : {}),
  });
  expect(sent(ListStreamConsumersCommand)).toStrictEqual({
    StreamARN: STREAM_ARN,
    MaxResults: 10,
    ...(token === undefined ? {} : { NextToken: 'token' }),
  });
  expect(send).toHaveBeenCalledWith(expect.any(ListStreamConsumersCommand), { abortSignal });
});

it('skips list items without a name or ARN and keeps the answer order', async () => {
  send.mockResolvedValueOnce({
    Consumers: [secondConsumer, { ConsumerName: 'no-arn' }, consumer, { ConsumerARN: CONSUMER_ARN }],
  });
  await expect(listConsumers(ENDPOINT, STREAM_ARN, undefined, signal())).resolves.toStrictEqual({
    items: [secondRow, row],
  });
});

it('reads by stream ARN and consumer name, keeping the description and its stream ARN', async () => {
  send.mockResolvedValueOnce({ ConsumerDescription: { ...consumer, StreamARN: STREAM_ARN } });
  await expect(readConsumer(ENDPOINT, STREAM_ARN, 'app-1', signal())).resolves.toStrictEqual({
    found: true,
    consumer: { ...row, streamArn: STREAM_ARN },
  });
  expect(sent(DescribeStreamConsumerCommand)).toStrictEqual({ StreamARN: STREAM_ARN, ConsumerName: 'app-1' });
});

it('reports a consumer not found for ResourceNotFoundException', async () => {
  send.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'The consumer was removed.'));
  await expect(readConsumer(ENDPOINT, STREAM_ARN, 'app-1', signal())).resolves.toStrictEqual({ found: false });
});

it('passes through another describe refusal with its code and message', async () => {
  send.mockRejectedValueOnce(refusal('ResourceInUseException', 'Wait for the stream.'));
  await expect(readConsumer(ENDPOINT, STREAM_ARN, 'app-1', signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DescribeStreamConsumer',
      code: 'ResourceInUseException',
      message: 'Wait for the stream.',
    },
  });
});

it('reports an unreadable answer when the description is missing', async () => {
  await expect(readConsumer(ENDPOINT, STREAM_ARN, 'app-1', signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'DescribeStreamConsumer', code: UNREADABLE_ANSWER },
  });
});

it.each([false, true])('registers by stream ARN and name (with tags: %s)', async (withTags) => {
  const tags = withTags
    ? [
        { key: 'team', value: 'orders' },
        { key: 'stage', value: '' },
      ]
    : [];
  send.mockResolvedValueOnce({ Consumer: consumer });
  await expect(registerConsumer(ENDPOINT, STREAM_ARN, 'app-1', tags, signal())).resolves.toStrictEqual({
    kind: 'registered',
    consumer: row,
  });
  const input = sent(RegisterStreamConsumerCommand);
  expect(input).toStrictEqual({
    StreamARN: STREAM_ARN,
    ConsumerName: 'app-1',
    ...(withTags ? { Tags: { team: 'orders', stage: '' } } : {}),
  });
  if (withTags)
    expect(Object.keys((input as RegisterStreamConsumerCommand['input']).Tags ?? {})).toEqual(['team', 'stage']);
});

it('returns the original in-use failure for ResourceInUseException', async () => {
  send.mockRejectedValueOnce(refusal('ResourceInUseException', 'This name is held.'));
  await expect(registerConsumer(ENDPOINT, STREAM_ARN, 'app-1', [], signal())).resolves.toStrictEqual({
    kind: 'in-use',
    failure: {
      kind: 'other',
      operation: 'RegisterStreamConsumer',
      code: 'ResourceInUseException',
      message: 'This name is held.',
    },
  });
});

it('passes through the registration limit refusal with its code and message', async () => {
  send.mockRejectedValueOnce(refusal('LimitExceededException', 'Too many consumers.'));
  await expect(registerConsumer(ENDPOINT, STREAM_ARN, 'app-1', [], signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'RegisterStreamConsumer',
      code: 'LimitExceededException',
      message: 'Too many consumers.',
    },
  });
});

it('deregisters by consumer ARN only', async () => {
  await expect(deregisterConsumer(ENDPOINT, CONSUMER_ARN, signal())).resolves.toBeUndefined();
  expect(sent(DeregisterStreamConsumerCommand)).toStrictEqual({ ConsumerARN: CONSUMER_ARN });
});

it('lists tags in one call and preserves their order, empty keys and missing values', async () => {
  send.mockResolvedValueOnce({
    Tags: [{ Key: 'team', Value: 'orders' }, { Key: '', Value: 'empty' }, { Key: 'flag' }],
  });
  await expect(listConsumerTags(ENDPOINT, CONSUMER_ARN, signal())).resolves.toStrictEqual([
    { key: 'team', value: 'orders' },
    { key: '', value: 'empty' },
    { key: 'flag', value: '' },
  ]);
  expect(sent(ListTagsForResourceCommand)).toStrictEqual({ ResourceARN: CONSUMER_ARN });
});

it('sends the changed tags with the consumer ARN', async () => {
  const tags = { team: 'orders' };
  await expect(tagConsumer(ENDPOINT, CONSUMER_ARN, tags, signal())).resolves.toBeUndefined();
  expect(sent(TagResourceCommand)).toStrictEqual({ ResourceARN: CONSUMER_ARN, Tags: tags });
});

it('sends the removed keys with the consumer ARN', async () => {
  const keys = ['team', 'stage'];
  await expect(untagConsumer(ENDPOINT, CONSUMER_ARN, keys, signal())).resolves.toBeUndefined();
  expect(sent(UntagResourceCommand)).toStrictEqual({ ResourceARN: CONSUMER_ARN, TagKeys: keys });
});

it.each([
  ['ListStreamConsumers', () => listConsumers(ENDPOINT, STREAM_ARN, undefined, signal())],
  ['DescribeStreamConsumer', () => readConsumer(ENDPOINT, STREAM_ARN, 'app-1', signal())],
  ['RegisterStreamConsumer', () => registerConsumer(ENDPOINT, STREAM_ARN, 'app-1', [], signal())],
  ['DeregisterStreamConsumer', () => deregisterConsumer(ENDPOINT, CONSUMER_ARN, signal())],
  ['ListTagsForResource', () => listConsumerTags(ENDPOINT, CONSUMER_ARN, signal())],
  ['TagResource', () => tagConsumer(ENDPOINT, CONSUMER_ARN, { team: 'orders' }, signal())],
  ['UntagResource', () => untagConsumer(ENDPOINT, CONSUMER_ARN, ['team'], signal())],
] as const)('names %s in a 501 failure', async (operation, request) => {
  send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
  await expect(request()).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation } });
});
