import { ListShardsCommand, ListTagsForStreamCommand } from '@aws-sdk/client-kinesis';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import type { Tag } from '../../components/tags';
import type { TokenPage } from '../../components/use-token-listing';
import { kinesisClient } from './client';

export const STREAM_OPERATIONS = {
  listShards: 'ListShards',
  listStreamTags: 'ListTagsForStream',
} as const;

export interface StreamShard {
  id: string;
  startHashKey: string | undefined;
  endHashKey: string | undefined;
  parentId: string | undefined;
  adjacentParentId?: string;
  closed: boolean;
}

export async function listShards(
  endpoint: string,
  name: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<StreamShard>> {
  const command = new ListShardsCommand({
    MaxResults: 25,
    ...(token === undefined ? { StreamName: name } : { NextToken: token }),
  });
  const answer = await sendRequest(
    STREAM_OPERATIONS.listShards,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  const items = (answer.Shards ?? []).flatMap((shard) =>
    shard.ShardId === undefined
      ? []
      : [
          {
            id: shard.ShardId,
            startHashKey: shard.HashKeyRange?.StartingHashKey,
            endHashKey: shard.HashKeyRange?.EndingHashKey,
            parentId: shard.ParentShardId,
            ...(shard.AdjacentParentShardId === undefined ? {} : { adjacentParentId: shard.AdjacentParentShardId }),
            closed: shard.SequenceNumberRange?.EndingSequenceNumber !== undefined,
          },
        ],
  );
  return { items, ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }) };
}

export async function listStreamTags(endpoint: string, name: string, signal: AbortSignal): Promise<Tag[]> {
  const operation = STREAM_OPERATIONS.listStreamTags;
  const tags: Tag[] = [];
  let lastKey: string | undefined;

  for (let page = 0; page < 10; page += 1) {
    const command = new ListTagsForStreamCommand({
      StreamName: name,
      Limit: 50,
      ...(lastKey === undefined ? {} : { ExclusiveStartTagKey: lastKey }),
    });
    const answer = await sendRequest(
      operation,
      (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    const pageTags = answer.Tags ?? [];
    for (const tag of pageTags) {
      if (tag.Key !== undefined) tags.push({ key: tag.Key, value: tag.Value ?? '' });
    }
    if (!answer.HasMoreTags) return tags;

    lastKey = pageTags.at(-1)?.Key;
    if (lastKey === undefined) {
      throw new RequestError({
        kind: 'other',
        operation,
        code: UNREADABLE_ANSWER,
        message: 'No last tag key returned.',
      });
    }
  }

  throw new RequestError({
    kind: 'other',
    operation,
    code: UNREADABLE_ANSWER,
    message: 'The tag list did not end after 10 pages.',
  });
}
