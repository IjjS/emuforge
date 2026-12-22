import { KinesisClient, MergeShardsCommand, SplitShardCommand } from '@aws-sdk/client-kinesis';
import { afterEach, expect, it, vi } from 'vitest';

import { mergeShards, splitShard } from './reshard-api';

afterEach(() => vi.restoreAllMocks());

it('sends only the stream and chosen shard identities and keeps the decimal split key unchanged', async () => {
  const send = vi
    .spyOn(
      KinesisClient.prototype as {
        send: (
          command: SplitShardCommand | MergeShardsCommand,
          options: { abortSignal: AbortSignal },
        ) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({});
  const at = 'http://127.0.0.1:8318';
  const signal = new AbortController().signal;
  const key = '170141183460469231731687303715884105728';
  await splitShard(at, 'orders', 'shard-z', key, signal);
  await mergeShards(at, 'orders', 'shard-z', 'shard-a', signal);
  const [first, second] = send.mock.calls;
  expect(first?.[0]).toBeInstanceOf(SplitShardCommand);
  expect(first?.[0].input).toStrictEqual({ StreamName: 'orders', ShardToSplit: 'shard-z', NewStartingHashKey: key });
  expect(second?.[0]).toBeInstanceOf(MergeShardsCommand);
  expect(second?.[0].input).toStrictEqual({
    StreamName: 'orders',
    ShardToMerge: 'shard-z',
    AdjacentShardToMerge: 'shard-a',
  });
  expect(first?.[1]).toEqual({ abortSignal: signal });
  expect(second?.[1]).toEqual({ abortSignal: signal });
});
