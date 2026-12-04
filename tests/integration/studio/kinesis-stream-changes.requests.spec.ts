// Request checks of the changes of a Kinesis stream (issue 76, test-criteria/kinesis.md, "Request checks"): the
// retention raised and lowered, the shard count, the mode, the tags added and removed, each with the input its
// dialog gives it, and the emulator asked directly what it holds afterwards. A stream that changes is waited for by
// the status the emulator reports.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { reported } from './services/kinesis/kinesis';
import { found, kinesisApi, seeded } from './services/kinesis/kinesis-requests';

const pairs = (tags: readonly { Key?: string; Value?: string }[]) =>
  tags.map((tag) => [tag.Key ?? '', tag.Value ?? '']).sort(([a = ''], [b = '']) => (a < b ? -1 : a > b ? 1 : 0));

test('studio.kinesis-request-increase-retention', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'retup');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rt-up`;
  const made = await g.stream(name);
  const before = reported(made.RetentionPeriodHours, 'retention');
  if (before >= 48) throw new EnvError(`a stream is made with a retention of ${String(before)} hours, not below 48`);

  await api.increaseRetention(studio.endpoint, name, 48, studio.signal);
  expect((await g.summary(name)).RetentionPeriodHours, 'the emulator reports the retention 48').toBe(48);
});

test('studio.kinesis-request-decrease-retention', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'retdown');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rt-dn`;
  await g.stream(name);
  await g.retention(name, 72);
  if ((await g.summary(name)).RetentionPeriodHours !== 72) throw new EnvError('the retention raised directly is not 72');

  await api.decreaseRetention(studio.endpoint, name, 36, studio.signal);
  expect((await g.summary(name)).RetentionPeriodHours, 'the emulator reports the retention 36').toBe(36);
});

test('studio.kinesis-request-update-shard-count', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'count');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-sc`;
  await g.stream(name, { ShardCount: 3 });

  const open = found(await api.readStream(studio.endpoint, name, studio.signal), name).openShardCount;
  expect(open, 'readStream gives the 3 open shards of the Given').toBe(3);
  const target = api.shardCountRange(open ?? 0).min;
  expect(target, "the lowest target Studio's range gives for that count is 2").toBe(2);

  await api.updateShardCount(studio.endpoint, name, target, studio.signal);
  const direct = await g.active(name);
  if (direct === undefined) throw new Error(`the emulator did not report ${name} ACTIVE again within the bound`);
  expect(direct.OpenShardCount, 'the emulator, once it reports the stream ACTIVE again, reports 2 open shards').toBe(2);
});

test('studio.kinesis-request-update-stream-mode', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'mode');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-md`;
  await g.stream(name);
  const arn = found(await api.readStream(studio.endpoint, name, studio.signal), name).arn;
  if (arn === undefined) throw new Error(`readStream of ${name} gave no ARN`);

  for (const mode of ['ON_DEMAND', 'PROVISIONED'] as const) {
    await api.updateStreamMode(studio.endpoint, arn, mode, studio.signal);
    const direct = await g.active(name);
    if (direct === undefined) throw new Error(`the emulator did not report ${name} ACTIVE again within the bound`);
    expect(
      direct.StreamModeDetails?.StreamMode,
      `updateStreamMode with the ARN and ${mode}: the emulator, once it reports the stream ACTIVE again, reports it`,
    ).toBe(mode);
  }
});

test('studio.kinesis-request-add-stream-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'tagadd');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-ta`;
  await g.stream(name);
  await g.tagged(name, { change: 'old' });

  await api.addStreamTags(studio.endpoint, name, { change: 'new', added: 'y' }, studio.signal);
  expect(pairs(await g.tags(name)), 'the emulator reports exactly those two tags').toEqual([
    ['added', 'y'],
    ['change', 'new'],
  ]);
});

test('studio.kinesis-request-remove-stream-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'tagdel');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-tr`;
  await g.stream(name);
  await g.tagged(name, { keep: '1', drop: 'x' });

  await api.removeStreamTags(studio.endpoint, name, ['drop'], studio.signal);
  expect(pairs(await g.tags(name)), 'the emulator reports the tag keep = 1 alone').toEqual([['keep', '1']]);
});
