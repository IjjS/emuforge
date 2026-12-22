import type { Shard } from '@aws-sdk/client-kinesis';

import { expect } from '../../support/check';
import { idOf, reported, type Given } from './kinesis';

function rangeShard(shard: Shard) {
  return {
    id: idOf(shard),
    startHashKey: reported(shard.HashKeyRange?.StartingHashKey, 'first key'),
    endHashKey: reported(shard.HashKeyRange?.EndingHashKey, 'last key'),
    closed: reported(shard.SequenceNumberRange, 'sequence range').EndingSequenceNumber !== undefined,
    parentId: shard.ParentShardId,
    adjacentParentId: shard.AdjacentParentShardId,
  };
}

export type RangeShard = ReturnType<typeof rangeShard>;

export async function settled(g: Given, name: string) {
  expect(await g.active(name), 'stream returned to ACTIVE').toBeDefined();
  return (await g.shards(name)).map(rangeShard);
}

export function byRange(shards: RangeShard[]) {
  return shards.filter((s) => !s.closed).sort((a, b) => (BigInt(a.startHashKey) < BigInt(b.startHashKey) ? -1 : 1));
}

export async function provisioned(g: Given, name: string, count: number) {
  await g.stream(name, { StreamModeDetails: { StreamMode: 'PROVISIONED' }, ShardCount: count });
  const open = byRange((await g.shards(name)).map(rangeShard));
  expect(open).toHaveLength(count);
  return open;
}

export function splitKey(parent: RangeShard) {
  return ((BigInt(parent.startHashKey) + BigInt(parent.endHashKey)) / 2n).toString();
}

export function checkSplit(all: RangeShard[], parent: RangeShard, key: string) {
  expect(all).toHaveLength(3);
  expect(all).toContainEqual({ ...parent, closed: true });
  const children = byRange(all);
  expect(children).toMatchObject([
    { startHashKey: parent.startHashKey, endHashKey: (BigInt(key) - 1n).toString(), parentId: parent.id },
    { startHashKey: key, endHashKey: parent.endHashKey, parentId: parent.id },
  ]);
  return children;
}

export function checkMerge(all: RangeShard[], low: RangeShard, high: RangeShard) {
  expect(all).toContainEqual({ ...low, closed: true });
  expect(all).toContainEqual({ ...high, closed: true });
  const open = byRange(all);
  expect(open).toMatchObject([{ startHashKey: low.startHashKey, endHashKey: high.endHashKey }]);
  expect([open[0]!.parentId, open[0]!.adjacentParentId].sort()).toEqual([low.id, high.id].sort());
}

/** Keep the direct order within each shard, independent of the batch response. */
export async function readBack(g: Given, name: string, shards: RangeShard[]) {
  const rows = [];
  for (const shard of shards) {
    for (const record of await g.records(name, shard.id)) {
      rows.push({
        shardId: shard.id,
        sequenceNumber: reported(record.SequenceNumber, 'sequence number'),
        partitionKey: reported(record.PartitionKey, 'partition key'),
        bytes: [...(record.Data ?? [])],
      });
    }
  }
  return rows;
}
