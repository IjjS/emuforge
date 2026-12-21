// Request checks of a Kinesis stream's consumers (issue 766, test-criteria/kinesis.md, "Request checks"):
// `listConsumers`, `readConsumer`, `registerConsumer`, `deregisterConsumer`, `listConsumerTags`, `tagConsumer` and
// `untagConsumer`, each with the input its screens give it, and the emulator asked directly what it holds. The
// stream's ARN given to a function is the one `readStream` returned, as the screens read it; a consumer's ARN, status,
// registration time and a refusal's code are read from the emulator in the run, and a consumer is waited for by the
// status the emulator reports.

import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import { waitFor } from './support/wait';
import { reported, STATE_BOUND_MS, type Given } from './services/kinesis/kinesis';
import {
  failureOf,
  found,
  foundConsumer,
  kinesisApi,
  seeded,
  time,
  type Api,
  type ConsumerRow,
  type StudioTag,
} from './services/kinesis/kinesis-requests';

const pairs = (tags: readonly { Key?: string; Value?: string }[]): StudioTag[] =>
  tags.map((tag) => ({ key: tag.Key ?? '', value: tag.Value ?? '' }));
const byKey = (tags: readonly StudioTag[]) => [...tags].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

/** A stream made outside and its ARN as Studio's `readStream` gives it (the input the screens give the functions). */
async function streamOf(g: Given, api: Api, studio: StudioCode, name: string): Promise<string> {
  await g.stream(name);
  const arn = found(await api.readStream(studio.endpoint, name, studio.signal), name).arn;
  if (arn === undefined) throw new Error(`readStream of ${name} gave no ARN`);
  return arn;
}

/** A row of Studio's as the fields a line compares, with the time as a number. */
const fieldsOf = (row: ConsumerRow) => ({
  name: row.name,
  arn: row.arn,
  status: row.status,
  registeredAt: time(row.registeredAt),
});

/** A consumer of the emulator's answer as the same fields. */
const reportedFields = (consumer: {
  ConsumerName?: string;
  ConsumerARN?: string;
  ConsumerStatus?: string;
  ConsumerCreationTimestamp?: Date;
}) => ({
  name: reported(consumer.ConsumerName, 'consumer name'),
  arn: reported(consumer.ConsumerARN, 'consumer ARN'),
  status: reported(consumer.ConsumerStatus, 'consumer status'),
  registeredAt: reported(time(consumer.ConsumerCreationTimestamp), 'registration time'),
});

/** Whether a direct `DescribeStreamConsumer` of `arn` is refused with the code of one of a consumer never held. */
async function notHeldCode(g: Given, streamArn: string, arn: string, never: string): Promise<[string, string]> {
  const reference = await g.codeOf(`a direct DescribeStreamConsumer of ${never}, never registered`, () =>
    g.kinesis.describeStreamConsumer({ StreamARN: streamArn, ConsumerName: never }),
  );
  const asked = await g.codeOf(`a direct DescribeStreamConsumer of ${arn}`, () =>
    g.kinesis.describeStreamConsumer({ ConsumerARN: arn }),
  );
  return [asked, reference];
}

test('studio.kinesis-request-list-consumers', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'cl');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-cl`;
  const streamArn = await streamOf(g, api, studio, stream);
  await g.consumer(stream, `${g.prefix}-c1`);
  await g.consumer(stream, `${g.prefix}-c2`);

  const page = await api.listConsumers(studio.endpoint, streamArn, undefined, studio.signal);
  const direct = await g.consumersOf(streamArn);
  expect(direct.length, 'the Given: the emulator lists two consumers of the stream').toBe(2);
  expect(
    page.items.map(fieldsOf),
    'both consumers, each with the name, ARN, status and registration time of the emulator\'s own answer',
  ).toEqual(direct.map(reportedFields));
  expect(page.next, 'and no next token').toBeUndefined();
});

test('studio.kinesis-request-list-consumers-next-page', async ({ ctx, studio }) => {
  test.setTimeout(180_000);
  const g = seeded(ctx, 'cp');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-cp`;
  const streamArn = await streamOf(g, api, studio, stream);
  const names = Array.from({ length: 11 }, (_, n) => `${g.prefix}-p${String(n).padStart(2, '0')}`);
  // One at a time, each awaited ACTIVE before the next: the emulator refuses a sixth consumer still CREATING.
  for (const name of names) await g.consumer(stream, name);

  const first = await api.listConsumers(studio.endpoint, streamArn, undefined, studio.signal);
  expect(first.items.length, 'the first page holds 10 consumers').toBe(10);
  expect(first.next, 'and a next token').toBeTruthy();
  const second = await api.listConsumers(studio.endpoint, streamArn, first.next, studio.signal);
  expect(second.items.length, 'the page of that token holds the remaining one').toBe(1);
  expect(second.next, 'and no next token').toBeUndefined();

  const together = [...first.items, ...second.items].map((row) => row.name);
  expect(new Set(together).size, 'no consumer is in both pages').toBe(together.length);
  const direct = (await g.consumersOf(streamArn)).map((consumer) => reported(consumer.ConsumerName, 'consumer name'));
  expect([...together].sort(), 'together the 11 names the emulator lists').toEqual([...direct].sort());
  expect([...direct].sort(), 'which are the 11 registered').toEqual([...names].sort());
});

test('studio.kinesis-request-read-consumer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'cr');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-cr`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;
  await g.consumer(stream, name);

  const consumer = foundConsumer(await api.readConsumer(studio.endpoint, streamArn, name, studio.signal), name);
  const direct = await g.consumerNamed(streamArn, name);
  expect(
    { ...fieldsOf(consumer), streamArn: consumer.streamArn },
    "found, with the name, ARN, status, registration time and stream ARN of the emulator's own answer",
  ).toEqual({ ...reportedFields(direct), streamArn: reported(direct.StreamARN, 'stream ARN of the consumer') });
});

test('studio.kinesis-request-read-consumer-not-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'cn');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-cn`;
  const streamArn = await streamOf(g, api, studio, stream);
  const never = `${g.prefix}-never`;
  const gone = `${g.prefix}-gone`;
  const made = await g.consumer(stream, gone);
  await g.kinesis.deregisterStreamConsumer({ ConsumerARN: reported(made.ConsumerARN, 'consumer ARN') });
  const listed = await waitFor(STATE_BOUND_MS, async () =>
    (await g.consumersOf(streamArn)).some((consumer) => consumer.ConsumerName === gone) ? undefined : true,
  );
  if (listed === undefined) throw new EnvError(`the emulator still lists ${gone} after its deregistration`);
  if ((await g.consumersOf(streamArn)).some((consumer) => consumer.ConsumerName === never)) {
    throw new EnvError(`the emulator holds a consumer named ${never}`);
  }

  expect(
    await api.readConsumer(studio.endpoint, streamArn, never, studio.signal),
    'readConsumer of a name never registered: not found, not a failure',
  ).toEqual({ found: false });
  expect(
    await api.readConsumer(studio.endpoint, streamArn, gone, studio.signal),
    'readConsumer of the deregistered consumer: not found, not a failure',
  ).toEqual({ found: false });
});

test('studio.kinesis-request-register-consumer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rg');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-rg`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;
  const tags = [
    { key: 'team', value: 'payments' },
    { key: 'cost-center', value: '42' },
  ];

  const result = await api.registerConsumer(studio.endpoint, streamArn, name, tags, studio.signal);
  if (result.kind !== 'registered') throw new Error(`registerConsumer gave ${result.kind}`);
  const direct = await g.consumerNamed(streamArn, name);
  expect(
    { name: result.consumer.name, arn: result.consumer.arn },
    'registered, with the name sent and the ARN the emulator describes for it',
  ).toEqual({ name, arn: reported(direct.ConsumerARN, 'consumer ARN') });
  expect(
    (await g.consumerAt(result.consumer.arn)).ConsumerName,
    'the emulator describes that consumer by the ARN returned',
  ).toBe(name);
  expect(
    byKey(pairs(await g.consumerTags(result.consumer.arn))),
    'and lists for it exactly the two tags',
  ).toEqual(byKey(tags));
  expect(result.consumer.status, 'the registration returned a status').toBeDefined();
  expect(
    api.isInBetween(result.consumer.status),
    "the status returned is in between by Studio's predicate, so the consumer's page reads it again",
  ).toBe(true);
});

test('studio.kinesis-request-register-consumer-without-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rn');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-rn`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;

  const result = await api.registerConsumer(studio.endpoint, streamArn, name, [], studio.signal);
  if (result.kind !== 'registered') throw new Error(`registerConsumer gave ${result.kind}`);
  const direct = await g.consumerNamed(streamArn, name);
  expect(direct.ConsumerARN, 'the emulator describes the consumer registered, by the ARN returned').toBe(
    result.consumer.arn,
  );
  expect(await g.consumerTags(result.consumer.arn), 'and lists no tag for it').toEqual([]);
});

test('studio.kinesis-request-register-consumer-name-held', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rh');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-rh`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;
  const earlier = reported((await g.consumer(stream, name)).ConsumerARN, 'consumer ARN');

  const result = await api.registerConsumer(studio.endpoint, streamArn, name, [], studio.signal);
  const code = await g.codeOf(`a direct RegisterStreamConsumer of ${name}, held`, () =>
    g.kinesis.registerStreamConsumer({ StreamARN: streamArn, ConsumerName: name }),
  );
  expect(
    result.kind === 'in-use' ? { kind: result.kind, code: result.failure.code } : { kind: result.kind },
    'the in-use result, with the code the emulator gives the same registration sent directly',
  ).toEqual({ kind: 'in-use', code });
  const named = (await g.consumersOf(streamArn)).filter((consumer) => consumer.ConsumerName === name);
  expect(
    named.map((consumer) => consumer.ConsumerARN),
    'the emulator lists one consumer of that name, with its earlier ARN',
  ).toEqual([earlier]);
});

test('studio.kinesis-request-deregister-consumer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'dr');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-dr`;
  const streamArn = await streamOf(g, api, studio, stream);
  const first = `${g.prefix}-c1`;
  const second = `${g.prefix}-c2`;
  await g.consumer(stream, first);
  const kept = reported((await g.consumer(stream, second)).ConsumerARN, 'consumer ARN');
  const arn = foundConsumer(await api.readConsumer(studio.endpoint, streamArn, first, studio.signal), first).arn;

  await api.deregisterConsumer(studio.endpoint, arn, studio.signal);
  const gone = await waitFor(STATE_BOUND_MS, async () =>
    (await g.consumersOf(streamArn)).some((consumer) => consumer.ConsumerARN === arn) ? undefined : true,
  );
  expect(gone, 'the emulator comes to list the first consumer no more').toBe(true);
  const [asked, reference] = await notHeldCode(g, streamArn, arn, `${g.prefix}-never`);
  expect(asked, 'the emulator answers that ARN as it answers a consumer never registered').toBe(reference);
  expect(
    (await g.consumersOf(streamArn)).map((consumer) => consumer.ConsumerARN),
    'and lists only the second consumer',
  ).toEqual([kept]);
});

test('studio.kinesis-request-deregister-consumer-registered-again', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'da');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-da`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;
  await g.consumer(stream, name);
  const earlier = foundConsumer(await api.readConsumer(studio.endpoint, streamArn, name, studio.signal), name).arn;

  // Deregistered and registered again directly until the new consumer's ARN is another: the emulator's ARN carries
  // the registration's second, so a registration within the same second gives the same ARN again.
  let current = earlier;
  const again = await waitFor(STATE_BOUND_MS, async () => {
    await g.kinesis.deregisterStreamConsumer({ ConsumerARN: current });
    const made = await g.kinesis.registerStreamConsumer({ StreamARN: streamArn, ConsumerName: name });
    current = reported(made.Consumer?.ConsumerARN, 'consumer ARN');
    return current === earlier ? undefined : current;
  });
  if (again === undefined) throw new EnvError(`a registration of ${name} again gave no other ARN within the bound`);

  let threw: unknown;
  try {
    await api.deregisterConsumer(studio.endpoint, earlier, studio.signal);
  } catch (error) {
    threw = error;
  }
  if (threw === undefined) throw new Error('deregisterConsumer of the earlier ARN was not refused');
  const code = await g.codeOf(`a direct DeregisterStreamConsumer of ${earlier}`, () =>
    g.kinesis.deregisterStreamConsumer({ ConsumerARN: earlier }),
  );
  expect(failureOf(threw).code, 'refused, with the code the emulator gives the same deregistration sent directly').toBe(
    code,
  );
  expect(
    (await g.consumerAt(again)).ConsumerName,
    'afterwards the emulator still describes the consumer by its new ARN',
  ).toBe(name);
});

test('studio.kinesis-request-list-consumer-tags', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'lt');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-lt`;
  const streamArn = await streamOf(g, api, studio, stream);
  const name = `${g.prefix}-c1`;
  await g.consumer(stream, name, { team: 'payments', 'cost-center': '42' });
  const arn = foundConsumer(await api.readConsumer(studio.endpoint, streamArn, name, studio.signal), name).arn;
  await g.kinesis.tagResource({ ResourceARN: arn, Tags: { note: '' } });
  const listed = await g.consumerTags(arn);
  expect(listed).toContainEqual(expect.objectContaining({ Key: 'note', Value: '' }));
  const direct = pairs(listed);
  if (direct.length !== 3) throw new EnvError(`the emulator lists ${String(direct.length)} tags of ${name}, not 3`);
  expect(byKey(direct)).toEqual([
    { key: 'cost-center', value: '42' },
    { key: 'note', value: '' },
    { key: 'team', value: 'payments' },
  ]);

  const tags = await api.listConsumerTags(studio.endpoint, arn, studio.signal);
  expect(byKey(tags), "the three tags of the emulator's own ListTagsForResource").toEqual(byKey(direct));
});

test('studio.kinesis-request-tag-consumer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'tg');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-tg`;
  await g.stream(stream);
  const arn = reported((await g.consumer(stream, `${g.prefix}-c1`, { keep: '1', change: 'old' })).ConsumerARN, 'ARN');

  await api.tagConsumer(studio.endpoint, arn, { change: 'new', added: 'yes' }, studio.signal);
  expect(byKey(pairs(await g.consumerTags(arn))), 'the emulator lists exactly keep=1, change=new, added=yes').toEqual([
    { key: 'added', value: 'yes' },
    { key: 'change', value: 'new' },
    { key: 'keep', value: '1' },
  ]);
});

test('studio.kinesis-request-untag-consumer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ut');
  const api = await kinesisApi(studio);
  const stream = `${g.prefix}-ut`;
  await g.stream(stream);
  const arn = reported((await g.consumer(stream, `${g.prefix}-c1`, { keep: '1', drop: '1' })).ConsumerARN, 'ARN');

  await api.untagConsumer(studio.endpoint, arn, ['drop'], studio.signal);
  expect(pairs(await g.consumerTags(arn)), 'the emulator lists exactly keep=1').toEqual([{ key: 'keep', value: '1' }]);
});
