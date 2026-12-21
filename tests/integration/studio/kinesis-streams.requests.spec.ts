// Request checks of Kinesis's streams (issue 76, test-criteria/kinesis.md, "Request checks"): `listStreams`,
// `readStream`, `listShards`, `listStreamTags`, `createStream` and `deleteStream`, each with the input its screen
// gives it, and the emulator asked directly what it holds. An ARN, a status, a time, a shard, a limit and a refusal's
// message are read from the emulator in the run; a stream is waited for by the status the emulator reports.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { waitFor } from './support/wait';
import { idOf, reported, STATE_BOUND_MS } from './services/kinesis/kinesis';
import {
  found,
  kinesisApi,
  seeded,
  time,
  type StreamRead,
  type StreamRow,
  type StudioTag,
} from './services/kinesis/kinesis-requests';

/** The most pages of `listStreams` a check follows before it gives up; a guard. */
const MOST_PAGES = 400;

const sorted = (values: readonly string[]) => [...values].sort();
const pairs = (tags: readonly { Key?: string; Value?: string }[]): StudioTag[] =>
  tags.map((tag) => ({ key: tag.Key ?? '', value: tag.Value ?? '' }));
const byKey = (tags: readonly StudioTag[]) => [...tags].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

test('studio.kinesis-request-list-streams', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'list');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rl`;
  const made = await g.stream(name);

  let row: StreamRow | undefined;
  let token: string | undefined;
  for (let pages = 0; row === undefined; pages++) {
    if (pages >= MOST_PAGES) throw new Error(`listStreams did not give ${name} in ${String(MOST_PAGES)} pages`);
    const page = await api.listStreams(studio.endpoint, token, studio.signal);
    expect(page.items.length, 'no page holds more than 25 rows').toBeLessThanOrEqual(25);
    row = page.items.find((item) => item.name === name);
    if (row === undefined && page.next === undefined) throw new Error(`listStreams ended without ${name}`);
    token = page.next;
  }
  expect(
    { name: row.name, arn: row.arn, status: row.status, mode: row.mode, createdAt: time(row.createdAt) },
    'the row has the name, and the ARN, status, mode and creation time the emulator reports',
  ).toEqual({
    name,
    arn: reported(made.StreamARN, 'ARN'),
    status: reported(made.StreamStatus, 'status'),
    mode: reported(made.StreamModeDetails?.StreamMode, 'mode'),
    createdAt: reported(time(made.StreamCreationTimestamp), 'creation time'),
  });
});

test('studio.kinesis-request-list-streams-next-page', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const g = seeded(ctx, 'pages');
  const api = await kinesisApi(studio);
  const names = Array.from({ length: 26 }, (_, n) => `${g.prefix}-pg-${String(n).padStart(2, '0')}`);
  await g.streams(names);

  const pages: { names: string[]; next: string | undefined }[] = [];
  let token: string | undefined;
  for (;;) {
    if (pages.length >= MOST_PAGES) throw new Error(`listStreams did not end in ${String(MOST_PAGES)} pages`);
    const page = await api.listStreams(studio.endpoint, token, studio.signal);
    pages.push({ names: page.items.map((item) => item.name), next: page.next });
    if (page.next === undefined) break;
    token = page.next;
  }
  expect(pages.length, 'the first page gives a token').toBeGreaterThan(1);
  expect(
    pages.slice(0, -1).every((page) => page.next !== undefined && page.next !== ''),
    'every page but the last gives a token',
  ).toBe(true);
  for (const name of names) {
    expect(pages.filter((page) => page.names.includes(name)).length, `${name} is in exactly one page`).toBe(1);
  }
  const mine = new Set(names);
  const direct = (await g.listed()).flatMap((stream) => (mine.has(stream.StreamName ?? '') ? [stream.StreamName] : []));
  expect(direct.length, 'the emulator, asked directly for the whole list, reports the 26').toBe(26);
  expect(
    pages.flatMap((page) => page.names).filter((name) => mine.has(name)),
    'taken together the pages hold the 26 in the order the emulator reports them in',
  ).toEqual(direct);
});

test('studio.kinesis-request-read-stream', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'read');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rd`;
  await g.stream(name, { ShardCount: 2 });
  await g.retention(name, 48);
  const direct = await g.summary(name);

  const stream = found(await api.readStream(studio.endpoint, name, studio.signal), name);
  expect(
    {
      arn: stream.arn,
      status: stream.status,
      createdAt: time(stream.createdAt),
      openShardCount: stream.openShardCount,
      retentionHours: stream.retentionHours,
      encryptionType: stream.encryptionType,
      consumerCount: stream.consumerCount,
      maxRecordSizeInKiB: stream.maxRecordSizeInKiB,
    },
    'the stream found, with what the emulator reports',
  ).toEqual({
    arn: reported(direct.StreamARN, 'ARN'),
    status: reported(direct.StreamStatus, 'status'),
    createdAt: reported(time(direct.StreamCreationTimestamp), 'creation time'),
    openShardCount: reported(direct.OpenShardCount, 'open shard count'),
    retentionHours: reported(direct.RetentionPeriodHours, 'retention'),
    encryptionType: reported(direct.EncryptionType, 'encryption type'),
    consumerCount: reported(direct.ConsumerCount, 'consumer count'),
    maxRecordSizeInKiB: reported(direct.MaxRecordSizeInKiB, 'largest record size'),
  });
  expect(
    { openShardCount: stream.openShardCount, retentionHours: stream.retentionHours },
    'which the Given made',
  ).toEqual({ openShardCount: 2, retentionHours: 48 });
  expect(
    {
      status: api.statusText(stream.status),
      mode: api.modeText(stream.mode),
      encryption: api.encryptionDetails(stream.encryptionType, stream.keyId).label,
    },
    "Studio's words for its status, mode and encryption",
  ).toEqual({ status: 'Active', mode: 'Provisioned', encryption: 'None' });
  expect(
    {
      active: api.isActive(stream.status),
      inBetween: api.isInBetween(stream.status),
      onDemand: api.isOnDemand(stream.mode),
    },
    "active, and neither in between nor on demand by Studio's predicates",
  ).toEqual({ active: true, inBetween: false, onDemand: false });
});

test('studio.kinesis-request-read-stream-on-demand', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ondemand');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rd-od`;
  const direct = await g.stream(name, { StreamModeDetails: { StreamMode: 'ON_DEMAND' } });

  const stream = found(await api.readStream(studio.endpoint, name, studio.signal), name);
  expect(
    { onDemand: api.isOnDemand(stream.mode), mode: api.modeText(stream.mode), openShardCount: stream.openShardCount },
    "on demand by Studio's predicate, its word for the mode, and the open shard count the emulator reports",
  ).toEqual({
    onDemand: true,
    mode: 'On-demand',
    openShardCount: reported(direct.OpenShardCount, 'open shard count'),
  });
});

test('studio.kinesis-request-read-stream-not-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'none');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rd-none`;
  if ((await g.held(name)).length > 0) throw new EnvError(`the emulator holds a stream named ${name}`);

  expect(
    await api.readStream(studio.endpoint, name, studio.signal),
    'readStream of a name the emulator does not hold: not found, not a failure',
  ).toEqual({ found: false });
});

test('studio.kinesis-request-read-stream-follows-a-create', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'follow');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-rd-new`;
  await g.created(name);

  let reads = 0;
  const last = await waitFor(STATE_BOUND_MS, async (): Promise<StreamRead | undefined> => {
    reads += 1;
    const read = await api.readStream(studio.endpoint, name, studio.signal);
    return read.found && api.isInBetween(read.stream.status) ? undefined : read;
  });
  if (last === undefined) throw new Error(`${name} was still in between after ${String(reads)} reads`);
  const stream = found(last, name);
  const direct = await g.summary(name);
  expect(api.isReady(stream.status), "the last result is the stream found, ready by Studio's predicate").toBe(true);
  expect(direct.StreamStatus, 'and the emulator, asked directly then, reports it ACTIVE').toBe('ACTIVE');
});

test('studio.kinesis-request-list-shards', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'shards');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-sh`;
  await g.stream(name);
  await g.shardCount(name, 2);
  const direct = await g.shards(name);
  const closed = direct.filter((shard) => shard.SequenceNumberRange?.EndingSequenceNumber !== undefined).map(idOf);
  if (direct.length !== 3 || closed.length !== 1) {
    throw new EnvError(`the emulator reports ${String(direct.length)} shards, ${String(closed.length)} closed`);
  }

  const page = await api.listShards(studio.endpoint, name, undefined, studio.signal);
  expect(page.next, 'no token').toBeUndefined();
  expect(
    page.items.map((shard) => ({ id: shard.id, start: shard.startHashKey, end: shard.endHashKey })),
    'the three shards the emulator reports, in its order, each with its ID and hash key range',
  ).toEqual(
    direct.map((shard) => ({
      id: idOf(shard),
      start: reported(shard.HashKeyRange?.StartingHashKey, 'starting hash key'),
      end: reported(shard.HashKeyRange?.EndingHashKey, 'ending hash key'),
    })),
  );
  expect(
    page.items.filter((shard) => shard.closed).map((shard) => shard.id),
    'the one the emulator reports with an ending sequence number is closed',
  ).toEqual(closed);
  expect(
    page.items.filter((shard) => !shard.closed).map((shard) => shard.parentId),
    'the other two are open and name it as their parent',
  ).toEqual([closed[0], closed[0]]);
});

test('studio.kinesis-request-list-shards-next-page', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'shardpages');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-sh-pg`;
  await g.stream(name, { ShardCount: 26 });
  const direct = (await g.shards(name)).map(idOf);
  if (direct.length !== 26) throw new EnvError(`the emulator reports ${String(direct.length)} shards of ${name}`);

  const first = await api.listShards(studio.endpoint, name, undefined, studio.signal);
  expect(first.items.length, 'the first page has 25 shards').toBe(25);
  expect(first.next, 'and a token').toBeTruthy();
  const second = await api.listShards(studio.endpoint, name, first.next, studio.signal);
  expect(second.items.length, 'the second has the one left').toBe(1);
  expect(second.next, 'and no token').toBeUndefined();
  expect(
    sorted([...first.items, ...second.items].map((shard) => shard.id)),
    'together they hold the 26 shard IDs the emulator reports, once each',
  ).toEqual(sorted(direct));
});

test('studio.kinesis-request-list-stream-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'tags');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-tg`;
  const none = `${g.prefix}-tg-none`;
  await g.stream(name);
  await g.tagged(name, { b: '2', a: '1', note: '' });
  await g.stream(none);
  const listed = await g.tags(name);
  expect(listed).toContainEqual(expect.objectContaining({ Key: 'note', Value: '' }));
  const direct = pairs(listed);
  expect(byKey(direct), 'the Given: the emulator holds the three tags').toEqual(
    byKey([
      { key: 'b', value: '2' },
      { key: 'a', value: '1' },
      { key: 'note', value: '' },
    ]),
  );

  const tags = await api.listStreamTags(studio.endpoint, name, studio.signal);
  expect(tags, 'the three tags with their keys and values, in the order the emulator reports them').toEqual(direct);
  expect(tags.filter((tag) => api.hasEmptyTagKey(tag)), 'even the tag with an empty value has a key').toEqual([]);

  expect(
    await api.listStreamTags(studio.endpoint, none, studio.signal),
    'of the stream with no tag: an empty list',
  ).toEqual([]);
});

test('studio.kinesis-request-create-stream-provisioned', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'create');
  const api = await kinesisApi(studio);
  const name = g.own(`${g.prefix}-cr`);
  if ((await g.held(name)).length > 0) throw new EnvError(`the emulator holds a stream named ${name}`);

  const input = api.createStreamInput({ ...api.INITIAL_STREAM_FORM, name, mode: 'PROVISIONED', shardCount: '2' });
  expect(await api.createStream(studio.endpoint, input, studio.signal), 'the result is "created"').toEqual({
    kind: 'created',
  });
  const direct = await g.active(name);
  if (direct === undefined) throw new Error(`the emulator did not report ${name} ACTIVE within the bound`);
  expect(
    { mode: direct.StreamModeDetails?.StreamMode, openShardCount: direct.OpenShardCount, tags: await g.tags(name) },
    'the emulator, once it reports the stream ACTIVE, reports PROVISIONED, 2 open shards and no tag',
  ).toEqual({ mode: 'PROVISIONED', openShardCount: 2, tags: [] });
});

test('studio.kinesis-request-create-stream-on-demand', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'createod');
  const api = await kinesisApi(studio);
  const name = g.own(`${g.prefix}-cr-od`);
  if ((await g.held(name)).length > 0) throw new EnvError(`the emulator holds a stream named ${name}`);

  const input = api.createStreamInput({ ...api.INITIAL_STREAM_FORM, name, mode: 'ON_DEMAND' });
  expect(await api.createStream(studio.endpoint, input, studio.signal), 'the result is "created"').toEqual({
    kind: 'created',
  });
  expect(
    (await g.summary(name)).StreamModeDetails?.StreamMode,
    'the emulator reports the stream ON_DEMAND',
  ).toBe('ON_DEMAND');
});

test('studio.kinesis-request-create-stream-with-record-size-and-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'createall');
  const api = await kinesisApi(studio);
  const name = g.own(`${g.prefix}-cr-all`);
  if ((await g.held(name)).length > 0) throw new EnvError(`the emulator holds a stream named ${name}`);
  const tags = [
    { key: 'team', value: 'core' },
    { key: 'empty', value: '' },
  ];

  const input = api.createStreamInput({
    ...api.INITIAL_STREAM_FORM,
    name,
    mode: 'PROVISIONED',
    shardCount: '1',
    recordSize: '2048',
    tags,
  });
  expect(await api.createStream(studio.endpoint, input, studio.signal), 'the result is "created"').toEqual({
    kind: 'created',
  });
  expect(
    { recordSize: (await g.summary(name)).MaxRecordSizeInKiB, tags: byKey(pairs(await g.tags(name))) },
    'the emulator reports the largest record size 2048 and exactly those two tags',
  ).toEqual({ recordSize: 2048, tags: byKey(tags) });
});

test('studio.kinesis-request-create-stream-name-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'held');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-cr-held`;
  const made = await g.stream(name);
  const refusal = await g.refusalOf('a direct CreateStream of a name held', () =>
    g.kinesis.createStream({ StreamName: name, ShardCount: 1 }),
  );

  const input = api.createStreamInput({ ...api.INITIAL_STREAM_FORM, name, mode: 'PROVISIONED', shardCount: '1' });
  const result = await api.createStream(studio.endpoint, input, studio.signal);
  expect(
    { kind: result.kind, message: result.kind === 'created' ? undefined : result.failure.message },
    'the result is "the name is held", with the message of the emulator\'s refusal, not a failure',
  ).toEqual({ kind: 'name-held', message: refusal });
  expect(
    (await g.held(name)).map((stream) => time(stream.StreamCreationTimestamp)),
    'the emulator still reports one stream of that name with the creation time it had',
  ).toEqual([reported(time(made.StreamCreationTimestamp), 'creation time')]);
});

test('studio.kinesis-request-create-stream-over-the-shard-limit', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'limit');
  const api = await kinesisApi(studio);
  const name = g.own(`${g.prefix}-cr-lim`);
  if ((await g.held(name)).length > 0) throw new EnvError(`the emulator holds a stream named ${name}`);
  const limit = reported((await g.kinesis.describeLimits({})).ShardLimit, 'shard limit');
  // The emulator's message holds the account's shard count of the moment, so the refusal is asked directly before
  // and after Studio's call: Studio's message is the emulator's of one of the two moments.
  const refused = () =>
    g.refusalOf('a direct CreateStream over the shard limit', () =>
      g.kinesis.createStream({ StreamName: name, ShardCount: limit + 1 }),
    );
  const before = await refused();

  const input = api.createStreamInput({
    ...api.INITIAL_STREAM_FORM,
    name,
    mode: 'PROVISIONED',
    shardCount: String(limit + 1),
  });
  const result = await api.createStream(studio.endpoint, input, studio.signal);
  const after = await refused();
  expect(result.kind, 'the result is "the shard limit is passed", not a failure').toBe('shard-limit');
  expect(
    [before, after],
    "with the message of the emulator's refusal",
  ).toContain(result.kind === 'created' ? undefined : result.failure.message);
  expect(await g.held(name), 'the emulator reports no stream of that name').toEqual([]);
});

test('studio.kinesis-request-delete-stream', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'delete');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-dl`;
  const made = await g.stream(name);
  expect(made.ConsumerCount ?? 0, 'the Given: the stream has no consumer').toBe(0);

  await api.deleteStream(studio.endpoint, name, false, studio.signal);
  expect(
    await g.gone(name),
    'the emulator, asked until it no longer reports the stream, reports no stream of that name',
  ).toBe(true);
});

test('studio.kinesis-request-delete-stream-with-consumers', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'deletec');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-dl-c`;
  await g.stream(name);
  await g.consumers(name, 1);
  const direct = reported((await g.summary(name)).ConsumerCount, 'consumer count');

  const stream = found(await api.readStream(studio.endpoint, name, studio.signal), name);
  expect(stream.consumerCount, 'readStream: the consumer count the emulator reports').toBe(direct);
  expect(stream.consumerCount, 'which is not none').toBeGreaterThan(0);

  await api.deleteStream(studio.endpoint, name, true, studio.signal);
  expect(await g.gone(name), 'the emulator comes to report no stream of that name').toBe(true);
});
