// Request checks of a Kinesis shard's records (issue 76, test-criteria/kinesis.md, "Request checks"): `startRead`,
// `readRecords` and `putRecord`, each with the input the Records part or the put dialog gives it. A shard ID, a
// sequence number and an arrival time are read from the emulator in the run; "a record put outside" is the check's
// own direct `PutRecord`.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { base64, idOf, NOT_TEXT, reported, utf8, type DirectRecord, type Given } from './services/kinesis/kinesis';
import { kinesisApi, seeded, time, type Api, type RecordsPage, type ShardRecord } from './services/kinesis/kinesis-requests';

/** The most reads a check follows a shard's iterators before it gives up; a guard. */
const MOST_READS = 20;

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** A record of Studio's as the lines compare it: its sequence number, arrival, partition key and bytes. */
const read = (record: ShardRecord) => ({
  sequenceNumber: record.sequenceNumber,
  arrival: time(record.arrival),
  partitionKey: record.partitionKey,
  data: [...record.data],
});

/** A record of a direct read, in the same shape. */
const direct = (record: DirectRecord) => ({
  sequenceNumber: reported(record.SequenceNumber, 'sequence number'),
  arrival: reported(time(record.ApproximateArrivalTimestamp), 'arrival time'),
  partitionKey: reported(record.PartitionKey, 'partition key'),
  data: [...(record.Data ?? new Uint8Array())],
});

/** The stream's one shard, as `listShards` gives it to the Records part. */
async function oneShard(api: Api, endpoint: string, name: string, signal: AbortSignal): Promise<string> {
  const page = await api.listShards(endpoint, name, undefined, signal);
  expect(page.items.length, 'listShards gives the one shard of the stream').toBe(1);
  return page.items[0]?.id ?? '';
}

/** A stream of 1 shard made outside with records put outside, in order; the records as a direct read gives them. */
async function withRecords(g: Given, name: string, records: readonly [string, Uint8Array][]): Promise<DirectRecord[]> {
  await g.stream(name);
  for (const [partitionKey, data] of records) await g.put(name, partitionKey, data);
  const held = await g.records(name, idOf((await g.shards(name))[0]));
  if (held.length !== records.length) {
    throw new EnvError(`a direct read of ${name} gives ${String(held.length)} records, not ${String(records.length)}`);
  }
  return held;
}

test('studio.kinesis-request-start-read-oldest', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'oldest');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-it`;
  const put: [string, Uint8Array][] = [
    ['k-1', utf8('one')],
    ['k-2', utf8('two')],
  ];
  const held = await withRecords(g, name, put);

  const shardId = await oneShard(api, studio.endpoint, name, studio.signal);
  const iterator = await api.startRead(studio.endpoint, name, shardId, { kind: 'oldest' }, studio.signal);
  const page = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(
    page.records.map(read),
    'the two records in the order put, each with the sequence number and arrival time the emulator reports',
  ).toEqual(held.map(direct));
  expect(
    page.records.map((record) => [record.partitionKey, text(record.data)]),
    'its partition key and the bytes put',
  ).toEqual(put.map(([partitionKey, data]) => [partitionKey, text(data)]));
  expect(page.nextIterator, 'and a next iterator').toBeTruthy();
});

test('studio.kinesis-request-start-read-new-only', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'newonly');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-it-new`;
  await withRecords(g, name, [['before', utf8('before')]]);

  const shardId = await oneShard(api, studio.endpoint, name, studio.signal);
  const iterator = await api.startRead(studio.endpoint, name, shardId, { kind: 'new' }, studio.signal);
  const first = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(first.records, 'startRead with "new records only", then readRecords: no record').toEqual([]);
  expect(first.nextIterator, 'and a next iterator').toBeTruthy();

  const further = await g.put(name, 'after', utf8('after'));
  const second = await api.readRecords(studio.endpoint, first.nextIterator ?? '', studio.signal);
  expect(
    second.records.map((record) => [record.sequenceNumber, record.partitionKey, text(record.data)]),
    'after a further record put outside, readRecords with that next iterator: that record alone',
  ).toEqual([[reported(further.SequenceNumber, 'sequence number'), 'after', 'after']]);
});

test('studio.kinesis-request-start-read-from-a-time', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'attime');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-it-at`;
  const held = await withRecords(g, name, [
    ['k-1', utf8('one')],
    ['k-2', utf8('two')],
  ]);
  const second = held[1];
  const at = reported(second?.ApproximateArrivalTimestamp, 'arrival time of the second record');

  const shardId = await oneShard(api, studio.endpoint, name, studio.signal);
  const expected = await g.records(name, shardId, { ShardIteratorType: 'AT_TIMESTAMP', Timestamp: at });
  const iterator = await api.startRead(studio.endpoint, name, shardId, { kind: 'time', timestamp: at }, studio.signal);
  const page = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(
    page.records.map((record) => record.sequenceNumber),
    'startRead with "from a time" and that arrival time: the records the emulator gives a direct read from that time',
  ).toEqual(expected.map((record) => record.SequenceNumber));
  expect(
    page.records.map((record) => record.sequenceNumber),
    'which hold the second record',
  ).toContain(reported(second?.SequenceNumber, 'sequence number'));

  const ahead = new Date(at.getTime() + 24 * 60 * 60 * 1000);
  const later = await api.startRead(studio.endpoint, name, shardId, { kind: 'time', timestamp: ahead }, studio.signal);
  const none = await api.readRecords(studio.endpoint, later, studio.signal);
  expect(none.records, 'with a time a day ahead of that one: no record').toEqual([]);
  expect(none.nextIterator, 'and a next iterator').toBeTruthy();
});

test('studio.kinesis-request-read-records-more', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'more');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-more`;
  const data = Array.from({ length: 27 }, (_, n) => `r-${String(n).padStart(2, '0')}`);
  await withRecords(
    g,
    name,
    data.map((each) => ['k', utf8(each)]),
  );

  const shardId = await oneShard(api, studio.endpoint, name, studio.signal);
  const iterator = await api.startRead(studio.endpoint, name, shardId, { kind: 'oldest' }, studio.signal);
  const first = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(
    first.records.map((record) => text(record.data)),
    'readRecords with the iterator of "oldest record": 25 records, r-00 to r-24',
  ).toEqual(data.slice(0, 25));
  expect(first.nextIterator, 'and a next iterator').toBeTruthy();

  const second = await api.readRecords(studio.endpoint, first.nextIterator ?? '', studio.signal);
  expect(
    second.records.map((record) => text(record.data)),
    'readRecords with that next iterator: r-25 and r-26',
  ).toEqual(data.slice(25));
  expect(second.nextIterator, 'and a next iterator').toBeTruthy();
});

test('studio.kinesis-request-read-records-closed-shard', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'closed');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-cl`;
  const held = await withRecords(g, name, [['k', utf8('one')]]);
  await g.shardCount(name, 2);
  const shards = await g.shards(name);
  const closed = shards.filter((shard) => shard.SequenceNumberRange?.EndingSequenceNumber !== undefined).map(idOf);
  if (closed.length !== 1) throw new EnvError(`the emulator reports ${String(closed.length)} closed shards of ${name}`);
  const first = closed[0] ?? '';
  const children = shards.filter((shard) => shard.ParentShardId === first).map(idOf);
  if (children.length !== 2) throw new EnvError(`the emulator reports ${String(children.length)} children of ${first}`);

  const pages: RecordsPage[] = [];
  let iterator: string | undefined = await api.startRead(studio.endpoint, name, first, { kind: 'oldest' }, studio.signal);
  while (iterator !== undefined) {
    if (pages.length >= MOST_READS) throw new Error(`the closed shard gave a next iterator ${String(MOST_READS)} times`);
    const page = await api.readRecords(studio.endpoint, iterator, studio.signal);
    pages.push(page);
    iterator = page.nextIterator;
  }
  expect(
    pages.flatMap((page) => page.records.map((record) => record.sequenceNumber)),
    'the results together hold the one record',
  ).toEqual(held.map((record) => record.SequenceNumber));
  expect(
    [...(pages.at(-1)?.childShardIds ?? [])].sort(),
    'the last has no next iterator and names, as child shards, the two the emulator reports as its children',
  ).toEqual([...children].sort());
});

test('studio.kinesis-request-read-records-not-text', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'nottext');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-bin`;
  const put: [string, Uint8Array][] = [
    ['k-1', utf8('plain ✓')],
    ['k-2', NOT_TEXT],
    ['k-3', new Uint8Array()],
  ];
  await withRecords(g, name, put);

  const shardId = await oneShard(api, studio.endpoint, name, studio.signal);
  const iterator = await api.startRead(studio.endpoint, name, shardId, { kind: 'oldest' }, studio.signal);
  const page = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(
    page.records.map((record) => [...record.data]),
    'the three records with the bytes put, the third with none',
  ).toEqual(put.map(([, data]) => [...data]));
  expect(
    page.records.map((record) => {
      const reading = api.recordData(record.data);
      return { kind: reading.kind, value: reading.value };
    }),
    "Studio's reading: the text, \"not text\" with the base64 of the four bytes, an empty text",
  ).toEqual([
    { kind: 'text', value: 'plain ✓' },
    { kind: 'base64', value: base64(NOT_TEXT) },
    { kind: 'text', value: '' },
  ]);
});

test('studio.kinesis-request-put-record', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'put');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-put`;
  await g.stream(name, { ShardCount: 2 });
  const shards = (await g.shards(name)).map(idOf);

  const result = await api.putRecord(studio.endpoint, name, 'k 1', 'hello ✓', studio.signal);
  expect(shards, 'the result names a shard ID the emulator reports for the stream').toContain(result.shardId);
  expect(
    (await g.records(name, result.shardId)).map((record) => ({
      sequenceNumber: record.SequenceNumber,
      partitionKey: record.PartitionKey,
      data: [...(record.Data ?? new Uint8Array())],
    })),
    "the emulator, read directly from that shard's start, reports one record with that sequence number, key and bytes",
  ).toEqual([{ sequenceNumber: result.sequenceNumber, partitionKey: 'k 1', data: [...utf8('hello ✓')] }]);
});

test('studio.kinesis-request-put-record-empty-data', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'putempty');
  const api = await kinesisApi(studio);
  const name = `${g.prefix}-put-e`;
  await g.stream(name);
  const shardId = idOf((await g.shards(name))[0]);

  const result = await api.putRecord(studio.endpoint, name, 'k', '', studio.signal);
  expect(result.shardId, 'the result names the shard').toBe(shardId);
  expect(
    (await g.records(name, shardId)).map((record) => ({
      sequenceNumber: record.SequenceNumber,
      data: [...(record.Data ?? new Uint8Array())],
    })),
    'the emulator reports one record with that sequence number and no data',
  ).toEqual([{ sequenceNumber: result.sequenceNumber, data: [] }]);
});
