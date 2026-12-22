import { KinesisClient, ListShardsCommand, ListTagsForStreamCommand } from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { listShards, listStreamTags } from './stream-api';

const endpoint = 'http://127.0.0.1:8310';
const name = 'orders';

function mockSend() {
  return vi
    .spyOn(
      KinesisClient.prototype as {
        send: (
          command: ListShardsCommand | ListTagsForStreamCommand,
          options: { abortSignal: AbortSignal },
        ) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({});
}

let send: ReturnType<typeof mockSend>;
beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

it.each([undefined, 'next'])(
  'sends ListShards with the name or token %s, and keeps the shard data in order',
  async (token) => {
    send.mockResolvedValueOnce({
      Shards: [
        {
          ShardId: 'z',
          ParentShardId: 'parent',
          AdjacentParentShardId: 'adjacent',
          HashKeyRange: { StartingHashKey: '100', EndingHashKey: '999' },
          SequenceNumberRange: { StartingSequenceNumber: '1', EndingSequenceNumber: '9' },
        },
        {
          ShardId: 'a',
          HashKeyRange: { StartingHashKey: '0', EndingHashKey: '99' },
          SequenceNumberRange: { StartingSequenceNumber: '9' },
        },
      ],
      ...(token === undefined ? { NextToken: 'next' } : {}),
    });
    const signal = new AbortController().signal;
    await expect(listShards(endpoint, name, token, signal)).resolves.toStrictEqual({
      items: [
        {
          id: 'z',
          startHashKey: '100',
          endHashKey: '999',
          parentId: 'parent',
          adjacentParentId: 'adjacent',
          closed: true,
        },
        { id: 'a', startHashKey: '0', endHashKey: '99', parentId: undefined, closed: false },
      ],
      ...(token === undefined ? { next: 'next' } : {}),
    });
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(ListShardsCommand);
    expect(command?.input).toStrictEqual(
      token === undefined ? { StreamName: name, MaxResults: 25 } : { NextToken: token, MaxResults: 25 },
    );
    expect(send.mock.calls[0]?.[1]).toEqual({ abortSignal: signal });
  },
);

it('reads tag pages in order, including an empty key used as a cursor', async () => {
  send
    .mockResolvedValueOnce({
      Tags: [
        { Key: 'z', Value: 'first' },
        { Key: '', Value: 'empty' },
      ],
      HasMoreTags: true,
    })
    .mockResolvedValueOnce({ Tags: [{ Key: 'a', Value: 'last' }], HasMoreTags: false });
  const signal = new AbortController().signal;
  await expect(listStreamTags(endpoint, name, signal)).resolves.toEqual([
    { key: 'z', value: 'first' },
    { key: '', value: 'empty' },
    { key: 'a', value: 'last' },
  ]);
  expect(send.mock.calls.map(([command]) => command.input)).toStrictEqual([
    { StreamName: name, Limit: 50 },
    { StreamName: name, Limit: 50, ExclusiveStartTagKey: '' },
  ]);
  for (const [command, options] of send.mock.calls) {
    expect(command).toBeInstanceOf(ListTagsForStreamCommand);
    expect(options).toEqual({ abortSignal: signal });
  }
});

it('fails ListTagsForStream when its tenth answer still has more tags', async () => {
  send.mockImplementation(async (command) => {
    const input = command.input as ListTagsForStreamCommand['input'];
    return { Tags: [{ Key: `${input.ExclusiveStartTagKey ?? ''}a`, Value: 'value' }], HasMoreTags: true };
  });
  await expect(listStreamTags(endpoint, name, new AbortController().signal)).rejects.toMatchObject({
    failure: { operation: 'ListTagsForStream', kind: 'other' },
  });
  expect(send).toHaveBeenCalledTimes(10);
});

it('returns no tags when the answer has no Tags field', async () => {
  await expect(listStreamTags(endpoint, name, new AbortController().signal)).resolves.toEqual([]);
});

it.each([
  ['ListShards', (signal: AbortSignal) => listShards(endpoint, name, undefined, signal)],
  ['ListTagsForStream', (signal: AbortSignal) => listStreamTags(endpoint, name, signal)],
] as const)('aborts an outstanding %s request without a result', async (_operation, read) => {
  send.mockReturnValueOnce(new Promise(() => undefined));
  const controller = new AbortController();
  const request = read(controller.signal);
  controller.abort();
  await expect(request).rejects.toBe(controller.signal.reason);
});
