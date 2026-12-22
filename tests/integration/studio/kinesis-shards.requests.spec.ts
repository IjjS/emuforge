import { expect, ownEmulatorStudio, test } from './support/request-check';
import { given, reported, type Given } from './services/kinesis/kinesis';
import { seeded } from './services/kinesis/kinesis-requests';
import { expectRefusal, shardApi } from './services/kinesis/shard-requests';
import { checkMerge, checkSplit, provisioned, settled, splitKey, type RangeShard } from './services/kinesis/shards';

test('studio.kinesis-request-describe-limits', async ({ ctx }) => {
  const { studio, emulatorPort } = await ownEmulatorStudio(ctx);
  const g = given(ctx, emulatorPort, 'limits');
  await g.stream(g.prefix + '-fixed', { ShardCount: 2 });
  await g.stream(g.prefix + '-auto', { StreamModeDetails: { StreamMode: 'ON_DEMAND' } });
  const api = await shardApi(studio);
  const limits = await g.kinesis.describeLimits({});
  expect([limits.OpenShardCount, limits.OnDemandStreamCount, limits.ChannelCount]).toContain(0);
  expect(await api.describeLimits(studio.endpoint, studio.signal)).toEqual({
    shards: { used: reported(limits.OpenShardCount, 'open shards'), limit: reported(limits.ShardLimit, 'shard limit') },
    onDemandStreams: {
      used: reported(limits.OnDemandStreamCount, 'on-demand streams'),
      limit: reported(limits.OnDemandStreamCountLimit, 'on-demand limit'),
    },
    channels: {
      used: reported(limits.ChannelCount, 'channels'),
      limit: reported(limits.ChannelCountLimit, 'channel limit'),
    },
  });
});

test('studio.kinesis-request-split-shard', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'split');
  const name = g.prefix;
  const parent = (await provisioned(g, name, 1))[0]!;
  const key = splitKey(parent);
  const api = await shardApi(studio);
  await api.splitShard(studio.endpoint, name, parent.id, key, studio.signal);
  checkSplit(await settled(g, name), parent, key);
});

async function closeBySplit(g: Given, parent: RangeShard) {
  const input = { StreamName: g.prefix, ShardToSplit: parent.id, NewStartingHashKey: splitKey(parent) };
  await g.kinesis.splitShard(input);
  const before = await settled(g, g.prefix);
  expect(before).toContainEqual({ ...parent, closed: true });
  return { input, before };
}

test('studio.kinesis-request-split-closed-shard', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'splitclosed');
  const parent = (await provisioned(g, g.prefix, 1))[0]!;
  const { input, before } = await closeBySplit(g, parent);
  const api = await shardApi(studio);
  await expectRefusal(g.kinesis.splitShard(input), () =>
    api.splitShard(studio.endpoint, g.prefix, parent.id, input.NewStartingHashKey, studio.signal),
  );
  expect(await settled(g, g.prefix)).toEqual(before);
});

test('studio.kinesis-request-merge-shards', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'merge');
  const [low, high] = await provisioned(g, g.prefix, 2);
  const api = await shardApi(studio);
  await api.mergeShards(studio.endpoint, g.prefix, high!.id, low!.id, studio.signal);
  const all = await settled(g, g.prefix);
  expect(all).toHaveLength(3);
  checkMerge(all, low!, high!);
});

test('studio.kinesis-request-merge-stale-shards', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'stale');
  const [low, high] = await provisioned(g, g.prefix, 2);
  const { before } = await closeBySplit(g, low!);
  const api = await shardApi(studio);
  await expectRefusal(
    g.kinesis.mergeShards({ StreamName: g.prefix, ShardToMerge: low!.id, AdjacentShardToMerge: high!.id }),
    () => api.mergeShards(studio.endpoint, g.prefix, low!.id, high!.id, studio.signal),
  );
  expect(await settled(g, g.prefix)).toEqual(before);
});

test('studio.kinesis-request-list-merged-shards', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'parents');
  const [low, high] = await provisioned(g, g.prefix, 2);
  await g.kinesis.mergeShards({ StreamName: g.prefix, ShardToMerge: low!.id, AdjacentShardToMerge: high!.id });
  const all = await settled(g, g.prefix);
  expect(all).toHaveLength(3);
  checkMerge(all, low!, high!);
  const api = await shardApi(studio);
  const page = await api.listShards(studio.endpoint, g.prefix, undefined, studio.signal);
  expect(page.items).toEqual(all);
});
