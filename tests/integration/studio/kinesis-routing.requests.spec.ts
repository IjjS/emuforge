import { expect, test, type StudioCode } from './support/request-check';
import { reported, utf8, type Given } from './services/kinesis/kinesis';
import { seeded } from './services/kinesis/kinesis-requests';
import { expectRefusal, shardApi } from './services/kinesis/shard-requests';
import { provisioned, readBack, type RangeShard } from './services/kinesis/shards';

async function single(g: Given, studio: StudioCode, empty: boolean) {
  const shards = await provisioned(g, g.prefix, 2);
  const target = empty ? shards[0]! : shards[1]!;
  const key = empty ? target.startHashKey : target.endHashKey;
  if (empty) expect(BigInt(key)).toBe(0n);
  const data = empty ? '' : 'upper ✓';
  const api = await shardApi(studio);
  const result = await api.putRecord(studio.endpoint, g.prefix, 'same', data, studio.signal, key);
  expect(result.shardId).toBe(target.id);
  expect(await readBack(g, g.prefix, shards)).toEqual([{ ...result, partitionKey: 'same', bytes: [...utf8(data)] }]);
}

test('studio.kinesis-request-put-record-explicit', async ({ ctx, studio }) => {
  await single(seeded(ctx, 'upper'), studio, false);
});

test('studio.kinesis-request-put-record-explicit-empty', async ({ ctx, studio }) => {
  await single(seeded(ctx, 'zero'), studio, true);
});

async function batch(
  g: Given,
  studio: StudioCode,
  shards: RangeShard[],
  rows: { partitionKey: string; data: string; explicitHashKey: string }[],
) {
  const api = await shardApi(studio);
  const answer = await api.putRecords(studio.endpoint, g.prefix, rows, studio.signal);
  const held = await readBack(g, g.prefix, shards);
  expect(held).toHaveLength(rows.length);
  expect(answer.failedCount).toBe(rows.length - held.length);
  expect(answer.entries).toEqual(
    rows.map(({ partitionKey, data, explicitHashKey }, index) => {
      const record = reported(
        held.find((item) => item.partitionKey === partitionKey),
        partitionKey,
      );
      expect(record.bytes).toEqual([...utf8(data)]);
      if (explicitHashKey !== '') {
        const target = shards.find(
          (s) => BigInt(s.startHashKey) <= BigInt(explicitHashKey) && BigInt(explicitHashKey) <= BigInt(s.endHashKey),
        );
        expect(record.shardId).toBe(target!.id);
      }
      return { record: index + 1, shardId: record.shardId, sequenceNumber: record.sequenceNumber };
    }),
  );
}

test('studio.kinesis-request-put-records-default', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'batchdefault');
  await batch(g, studio, await provisioned(g, g.prefix, 1), [
    { partitionKey: 'single', data: 'text', explicitHashKey: '' },
  ]);
});

test('studio.kinesis-request-put-records-explicit', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'batchkeys');
  const shards = await provisioned(g, g.prefix, 2);
  await batch(g, studio, shards, [
    { partitionKey: 'upper', data: 'last', explicitHashKey: shards[1]!.endHashKey },
    { partitionKey: 'lower', data: '', explicitHashKey: shards[0]!.startHashKey },
  ]);
});

test('studio.kinesis-request-put-records-mixed', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'batchmixed');
  const shards = await provisioned(g, g.prefix, 2);
  await batch(g, studio, shards, [
    { partitionKey: 'default', data: '', explicitHashKey: '' },
    { partitionKey: 'routed', data: 'mixed ✓', explicitHashKey: shards[1]!.startHashKey },
  ]);
});

test('studio.kinesis-request-put-records-missing-stream', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'batchgone');
  await g.stream(g.prefix);
  const row = { partitionKey: 'key', data: 'ready', explicitHashKey: '' };
  await g.kinesis.deleteStream({ StreamName: g.prefix });
  expect(await g.gone(g.prefix)).toBe(true);
  const api = await shardApi(studio);
  await expectRefusal(
    g.kinesis.putRecords({ StreamName: g.prefix, Records: [{ PartitionKey: row.partitionKey, Data: utf8(row.data) }] }),
    () => api.putRecords(studio.endpoint, g.prefix, [row], studio.signal),
  );
  expect(await g.held(g.prefix)).toEqual([]);
});

async function start(g: Given, studio: StudioCode, kind: 'at-sequence' | 'after-sequence') {
  const shards = await provisioned(g, g.prefix, 1);
  for (const key of ['first', 'middle', 'last']) await g.put(g.prefix, key, utf8(key));
  const held = await readBack(g, g.prefix, shards);
  expect(held.map((r) => r.partitionKey)).toEqual(['first', 'middle', 'last']);
  const api = await shardApi(studio);
  const from = { kind, sequenceNumber: held[1]!.sequenceNumber };
  const iterator = await api.startRead(studio.endpoint, g.prefix, shards[0]!.id, from, studio.signal);
  const page = await api.readRecords(studio.endpoint, iterator, studio.signal);
  expect(page.records.map((r) => [r.sequenceNumber, r.partitionKey, [...r.data]])).toEqual(
    held.slice(kind === 'at-sequence' ? 1 : 2).map((r) => [r.sequenceNumber, r.partitionKey, r.bytes]),
  );
}

test('studio.kinesis-request-start-read-at-sequence', async ({ ctx, studio }) => {
  await start(seeded(ctx, 'atseq'), studio, 'at-sequence');
});

test('studio.kinesis-request-start-read-after-sequence', async ({ ctx, studio }) => {
  await start(seeded(ctx, 'afterseq'), studio, 'after-sequence');
});

test('studio.kinesis-request-start-read-wrong-shard', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'wrongseq');
  const shards = await provisioned(g, g.prefix, 2);
  const put = await g.put(g.prefix, 'source', utf8('source'));
  const sequenceNumber = reported(put.SequenceNumber, 'sequence number');
  const other = reported(
    shards.find((s) => s.id !== put.ShardId),
    'other shard',
  );
  const api = await shardApi(studio);
  await expectRefusal(
    g.kinesis.getShardIterator({
      StreamName: g.prefix,
      ShardId: other.id,
      ShardIteratorType: 'AT_SEQUENCE_NUMBER',
      StartingSequenceNumber: sequenceNumber,
    }),
    () => api.startRead(studio.endpoint, g.prefix, other.id, { kind: 'at-sequence', sequenceNumber }, studio.signal),
  );
});
