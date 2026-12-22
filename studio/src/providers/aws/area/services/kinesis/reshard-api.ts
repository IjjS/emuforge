import { MergeShardsCommand, SplitShardCommand } from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const RESHARD_OPERATIONS = { split: 'SplitShard', merge: 'MergeShards' } as const;
export type ReshardAction = keyof typeof RESHARD_OPERATIONS;

export async function splitShard(endpoint: string, name: string, shard: string, key: string, signal: AbortSignal) {
  const command = new SplitShardCommand({ StreamName: name, ShardToSplit: shard, NewStartingHashKey: key });
  await sendRequest(
    RESHARD_OPERATIONS.split,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function mergeShards(
  endpoint: string,
  name: string,
  shard: string,
  adjacent: string,
  signal: AbortSignal,
) {
  const command = new MergeShardsCommand({ StreamName: name, ShardToMerge: shard, AdjacentShardToMerge: adjacent });
  await sendRequest(
    RESHARD_OPERATIONS.merge,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
