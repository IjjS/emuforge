// Request checks of a function's event sources (issue 730, test-criteria.md, "Request scenarios of Lambda", the file
// of `event-source-api.ts`). A mapping's `State` is the emulator's word: the checks learn the settled states from
// the emulator in the run and hold none (probe 5).

import { expect, test } from './support/request-check';
import { directDynamoDb } from './support/aws-clients-general';
import {
  eventSourceApi,
  eventSourceChoices,
  eventSources,
  optionsToEnd,
  PY_RUNTIME,
  seeded,
} from './services/lambda/lambda-requests';

test('studio.lambda-request-event-source-of-a-queue', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-queue');
  const api = await eventSourceApi(studio);
  const sources = eventSources(ctx, port, seed);
  const name = `${prefix}-fn`;
  const queueArn = await sources.queue(`${prefix}-queue`);
  await seed.function(name, { runtime: PY_RUNTIME, role: await sources.readerRole(`${prefix}-role`) });
  sources.ownMappingsOf(name);

  await api.changeEventSource(
    studio.endpoint,
    name,
    { operation: 'CreateEventSourceMapping', sourceArn: queueArn },
    studio.signal,
  );
  const direct = await sources.mappings(name);
  expect(
    direct.map((mapping) => mapping.EventSourceArn),
    'the emulator reports one mapping, of the queue',
  ).toEqual([queueArn]);
  const listed = await api.listEventSources(studio.endpoint, name, studio.signal);
  expect(
    listed.map((mapping) => ({ uuid: mapping.uuid, sourceArn: mapping.sourceArn })),
    'listEventSources gives the one the emulator reports',
  ).toEqual([{ uuid: direct[0]?.UUID, sourceArn: queueArn }]);
});

test('studio.lambda-request-event-source-of-a-stream', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-stream');
  const api = await eventSourceApi(studio);
  const sources = eventSources(ctx, port, seed);
  const name = `${prefix}-fn`;
  const tableStream = await sources.tableStream(`${prefix}-table`);
  const kinesisStream = await sources.kinesisStream(`${prefix}-stream`);
  await seed.function(name, { runtime: PY_RUNTIME, role: await sources.readerRole(`${prefix}-role`) });
  sources.ownMappingsOf(name);

  for (const sourceArn of [tableStream, kinesisStream]) {
    // The starting position the tab sends for a stream.
    await api.changeEventSource(
      studio.endpoint,
      name,
      { operation: 'CreateEventSourceMapping', sourceArn, startingPosition: 'LATEST' },
      studio.signal,
    );
  }
  const byUuid = <T>(rows: T[], uuid: (row: T) => string) => [...rows].sort((a, b) => (uuid(a) < uuid(b) ? -1 : 1));
  const direct = byUuid(await sources.mappings(name), (mapping) => mapping.UUID);
  expect(
    direct.map((mapping) => mapping.EventSourceArn).sort(),
    'the emulator reports a mapping of each stream',
  ).toEqual([tableStream, kinesisStream].sort());
  const listed = byUuid(await api.listEventSources(studio.endpoint, name, studio.signal), (mapping) => mapping.uuid);
  expect(
    listed.map((mapping) => ({ uuid: mapping.uuid, sourceArn: mapping.sourceArn })),
    'listEventSources gives both, as the emulator reports them',
  ).toEqual(direct.map((mapping) => ({ uuid: mapping.UUID, sourceArn: mapping.EventSourceArn })));
});

test('studio.lambda-request-event-source-update-and-delete', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-mapping');
  const api = await eventSourceApi(studio);
  const sources = eventSources(ctx, port, seed);
  const role = await sources.readerRole(`${prefix}-role`);
  const [one, two] = [`${prefix}-one`, `${prefix}-two`];
  const made: { uuid: string; settled: string }[] = [];
  for (const name of [one, two]) {
    const queueArn = await sources.queue(`${name}-queue`);
    await seed.function(name, { runtime: PY_RUNTIME, role });
    sources.ownMappingsOf(name);
    // Settled: the direct read no longer gives the state the answer of the create gave.
    const answer = await sources.connect(name, queueArn);
    const settled = await sources.stateOf(answer.UUID, (state) => state !== answer.State);
    expect(settled, `the mapping of ${name} settles after it was made`).not.toBe(answer.State);
    expect(settled, `the mapping of ${name} is held`).not.toBeNull();
    made.push({ uuid: answer.UUID, settled: settled ?? '' });
  }
  const [first, reference] = made;
  // The reference mapping, disabled directly: its settled state is neither the one before nor the answer's.
  const disabling = await sources.enable(reference.uuid, false);
  const disabled = await sources.stateOf(
    reference.uuid,
    (state) => state !== reference.settled && state !== disabling.State,
  );
  expect(disabled, 'the reference mapping is held').not.toBeNull();
  expect([reference.settled, disabling.State], 'the reference mapping settles after it was disabled').not.toContain(
    disabled,
  );

  const listedFirst = async () => {
    const listed = await api.listEventSources(studio.endpoint, one, studio.signal);
    expect(
      listed.map((mapping) => mapping.uuid),
      `listEventSources of ${one}`,
    ).toEqual([first.uuid]);
    return listed[0];
  };

  await api.changeEventSource(
    studio.endpoint,
    one,
    { operation: 'UpdateEventSourceMapping', mapping: await listedFirst(), enabled: false },
    studio.signal,
  );
  expect(
    await sources.stateOf(first.uuid, (state) => state === disabled),
    'disabled: the state the emulator reports for the reference',
  ).toBe(disabled);
  expect((await listedFirst()).state, 'listEventSources gives that state').toBe(disabled);

  await api.changeEventSource(
    studio.endpoint,
    one,
    { operation: 'UpdateEventSourceMapping', mapping: await listedFirst(), enabled: true },
    studio.signal,
  );
  expect(
    await sources.stateOf(first.uuid, (state) => state === first.settled),
    'enabled: the state it had when settled after it was made',
  ).toBe(first.settled);
  expect((await listedFirst()).state, 'listEventSources gives that state').toBe(first.settled);

  await api.changeEventSource(
    studio.endpoint,
    one,
    { operation: 'DeleteEventSourceMapping', mapping: await listedFirst() },
    studio.signal,
  );
  expect(await sources.mappingsCount(one, 0), `the emulator comes to list no mapping of ${one}`).toEqual([]);
  expect(await api.listEventSources(studio.endpoint, one, studio.signal), 'listEventSources gives none').toEqual([]);
  const kept = await sources.mappings(two);
  expect(
    kept.map((mapping) => ({ uuid: mapping.UUID, state: mapping.State })),
    'the second mapping is as it was',
  ).toEqual([{ uuid: reference.uuid, state: disabled }]);
});

// Issue 680 (test-criteria/lambda.md): the sources the "Add event source" dialog chooses from, and the mapping it
// makes of a table's stream from its oldest record.
test('studio.lambda-request-event-source-choices', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-choices');
  const api = await eventSourceApi(studio);
  const choices = await eventSourceChoices(studio);
  const sources = eventSources(ctx, port, seed);
  const name = `${prefix}-fn`;
  const withStream = `${prefix}-with-stream`;
  const withoutStream = `${prefix}-without-stream`;
  await sources.tableStream(withStream);
  await sources.tableWithoutStream(withoutStream);
  const kinesisName = `${prefix}-stream`;
  const kinesisArn = await sources.kinesisStream(kinesisName);
  // The stream's ARN as the emulator reports it now.
  const described = await directDynamoDb(ctx, port, 'DescribeTable', { TableName: withStream });
  expect('error' in described ? described.error : described.status, 'a direct DescribeTable').toBe(200);
  const streamArn =
    'error' in described ? '' : (JSON.parse(described.body) as { Table: { LatestStreamArn: string } }).Table.LatestStreamArn;
  expect(streamArn, 'the emulator reports the stream of the table').toBeTruthy();

  const tables = await optionsToEnd(studio, choices.tables);
  expect(
    tables.filter((option) => option.label === withStream).map((option) => option.value),
    "the tables source holds the table whose stream is on, with its stream's ARN",
  ).toEqual([streamArn]);
  expect(
    tables.map((option) => option.label),
    'and does not hold the table without a stream',
  ).not.toContain(withoutStream);

  const streams = await optionsToEnd(studio, choices.streams);
  expect(
    streams.filter((option) => option.label === kinesisName).map((option) => option.value),
    'the Kinesis source holds the stream, with the ARN the emulator reports',
  ).toEqual([kinesisArn]);

  await seed.function(name, { runtime: PY_RUNTIME, role: await sources.readerRole(`${prefix}-role`) });
  sources.ownMappingsOf(name);
  await api.changeEventSource(
    studio.endpoint,
    name,
    { operation: 'CreateEventSourceMapping', sourceArn: streamArn, startingPosition: 'TRIM_HORIZON' },
    studio.signal,
  );
  const direct = await sources.mappings(name);
  expect(
    direct.map((mapping) => ({ source: mapping.EventSourceArn, position: mapping.StartingPosition })),
    'the emulator reports the mapping with its source and starting position',
  ).toEqual([{ source: streamArn, position: 'TRIM_HORIZON' }]);
  const listed = await api.listEventSources(studio.endpoint, name, studio.signal);
  expect(
    listed.map((mapping) => ({ uuid: mapping.uuid, sourceArn: mapping.sourceArn })),
    'listEventSources gives the mapping as the tab reads it',
  ).toEqual([{ uuid: direct[0]?.UUID, sourceArn: streamArn }]);
});
