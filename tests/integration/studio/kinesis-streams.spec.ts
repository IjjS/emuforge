// Kinesis's core scenarios in the built app, in front of a real engine and the run's emulator (issue 76,
// test-criteria/kinesis.md, "Browser checks"): streams made outside are listed and read, a stream is created,
// changed and deleted, a shard's records are read and a record is put. Each check names its streams with its own
// prefix `<p>` and deletes them when it ends (`services/kinesis/kinesis.ts`); an ARN, a shard, a hash key, a sequence
// number and a date are read from the emulator in the run. The requests behind the screens, each with every shape
// of input, are held by the `kinesis-*.requests.spec.ts` files.

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { creationDateText, headerHeading, modalContent, SEOUL } from './support/service-screens';
import { base64, given, idOf, NOT_TEXT, reported, utf8 } from './services/kinesis/kinesis';
import {
  button,
  confirm,
  createLink,
  expectDetails,
  expectFlash,
  expectRows,
  FOLLOW_BOUND_MS,
  modal,
  modalFooter,
  modalHeader,
  openAction,
  recordSelects,
  recordsTable,
  rowsNow,
  streamPath,
  streamRow,
  STREAMS_PATH,
  successFlash,
  tableTitled,
  textbox,
} from './services/kinesis/screen';

test.use({ timezoneId: SEOUL.timeZone });

const created = (date: Date | undefined) =>
  creationDateText(reported(date, 'creation time').toISOString(), SEOUL);

/** Whether the address is the stream's page: its path, with the name as the query value. */
const onStreamPage = (name: string) => (url: URL) =>
  url.pathname === `${STREAMS_PATH}/stream` && url.searchParams.get('name') === name;

const tagRows = (tags: readonly { Key?: string; Value?: string }[]) => tags.map((tag) => [tag.Key ?? '', tag.Value ?? '']);
const byKey = (rows: string[][]) => [...rows].sort(([a = ''], [b = '']) => (a < b ? -1 : a > b ? 1 : 0));

test('studio.kinesis-streams-made-outside-are-listed-and-read', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'listed');
  const one = `${g.prefix}-ls.one`;
  const onDemand = `${g.prefix}-ls-od`;
  await g.stream(one, { ShardCount: 2 });
  await g.retention(one, 48);
  await g.tagged(one, { team: 'core' });
  await g.stream(onDemand, { StreamModeDetails: { StreamMode: 'ON_DEMAND' } });
  const reportedOne = await g.summary(one);
  const reportedOnDemand = await g.summary(onDemand);

  await page.goto(STREAMS_PATH);
  expect(await streamRow(page, onDemand), 'the row of the on-demand stream').toEqual([
    onDemand,
    'Active',
    'On-demand',
    created(reportedOnDemand.StreamCreationTimestamp),
  ]);
  expect(await streamRow(page, one), 'the row of the provisioned stream').toEqual([
    one,
    'Active',
    'Provisioned',
    created(reportedOne.StreamCreationTimestamp),
  ]);

  await tableTitled(page, 'Streams').getByRole('link', { name: one, exact: true }).click(ACTION);
  await expect(page).toHaveURL(onStreamPage(one));
  await expect(headerHeading(page)).toHaveText(one);
  await expectDetails(
    page,
    {
      ARN: reported(reportedOne.StreamARN, 'ARN'),
      Status: 'Active',
      'Capacity mode': 'Provisioned',
      'Open shards': '2',
      Retention: '48 hours',
    },
    "the stream's page shows the ARN as the emulator reports it, Active, Provisioned, 2 open shards and 48 hours",
  );

  const shards = await g.shards(one);
  expect(shards.length, 'the emulator reports two shards').toBe(2);
  await expectRows(
    tableTitled(page, 'Shards'),
    shards.map((shard) => [
      idOf(shard),
      'Open',
      `${reported(shard.HashKeyRange?.StartingHashKey, 'starting hash key')} to ${reported(shard.HashKeyRange?.EndingHashKey, 'ending hash key')}`,
    ]),
    'under Shards: two rows, each with a shard ID and the hash key range the emulator reports for it, each Open',
  );
  await expectRows(tableTitled(page, 'Tags'), [['team', 'core']], 'under Tags: the tag team = core');
});

test('studio.kinesis-create-stream', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'make');
  const name = g.own(`${g.prefix}-make_1`);
  expect(await g.held(name), 'the Given: no stream of that name').toEqual([]);

  await page.goto(STREAMS_PATH);
  await createLink(page).click(ACTION);
  await expect(headerHeading(page)).toHaveText('Create stream');
  await expect(page.getByRole('radio', { name: 'Provisioned', exact: true }), '"Provisioned" is chosen').toBeChecked();
  await expect(textbox(page, 'Shard count'), 'the shard count holds 1').toHaveValue('1');

  await textbox(page, 'Stream name').fill(name);
  await textbox(page, 'Shard count').fill('2');
  await textbox(page, 'Largest record size - optional').fill('2048');
  await button(page, 'Add tag').click();
  await textbox(page, 'Key').fill('team');
  await textbox(page, 'Value - optional').fill('core');
  await button(page, 'Create stream').click();

  await expect(page).toHaveURL(onStreamPage(name));
  await expect(headerHeading(page)).toHaveText(name);
  await expectFlash(page, `Stream ${name} is being created.`);
  await expectDetails(
    page,
    { Status: 'Active', 'Capacity mode': 'Provisioned', 'Open shards': '2', 'Largest record size': '2048 KiB' },
    'once it shows Active: Provisioned, 2 open shards and 2048 KiB',
  );
  await expect
    .poll(async () => (await rowsNow(tableTitled(page, 'Shards'))).length, {
      message: 'two rows under Shards',
      timeout: FOLLOW_BOUND_MS,
    })
    .toBe(2);
  await expectRows(tableTitled(page, 'Tags'), [['team', 'core']], 'and the tag');

  const direct = await g.summary(name);
  expect(
    {
      streams: (await g.held(name)).length,
      status: direct.StreamStatus,
      mode: direct.StreamModeDetails?.StreamMode,
      openShards: direct.OpenShardCount,
      recordSize: direct.MaxRecordSizeInKiB,
      tags: tagRows(await g.tags(name)),
    },
    'the emulator reports one stream of the name: ACTIVE, PROVISIONED, 2 open shards, 2048 and the tag',
  ).toEqual({
    streams: 1,
    status: 'ACTIVE',
    mode: 'PROVISIONED',
    openShards: 2,
    recordSize: 2048,
    tags: [['team', 'core']],
  });
});

test('studio.kinesis-change-a-stream', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'change');
  const name = `${g.prefix}-chg`;
  await g.stream(name);
  await g.tagged(name, { keep: '1', change: 'old', drop: 'x' });
  const tags = tableTitled(page, 'Tags');

  await page.goto(streamPath(name));
  await expectDetails(page, { Status: 'Active' }, "the stream's page shows the stream");
  await expectRows(tags, tagRows(await g.tags(name)), 'and its three tags');

  for (const hours of [48, 36]) {
    await openAction(page, 'retention', 'Edit retention');
    await textbox(modal(page), 'Retention hours').fill(String(hours));
    await confirm(page, 'Save');
    await expectFlash(page, `Retention of ${name} set to ${String(hours)} hours.`);
    await expectDetails(page, { Retention: `${String(hours)} hours` }, `the page shows ${String(hours)} hours`);
    expect((await g.summary(name)).RetentionPeriodHours, `the emulator reports the retention ${String(hours)}`).toBe(
      hours,
    );
    // The page read the stream and its tags again: "Manage tags" is offered once the tags are shown.
    await expectRows(tags, tagRows(await g.tags(name)), 'the tags are shown again');
  }

  await openAction(page, 'tags', 'Manage tags');
  const keys = textbox(modal(page), 'Key');
  const values = textbox(modal(page), 'Value');
  const shown = await keys.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect([...shown].sort(), 'the dialog holds the three tags').toEqual(['change', 'drop', 'keep']);
  await values.nth(shown.indexOf('change')).fill('new');
  await button(modal(page), 'Remove tag drop').click();
  await button(modal(page), 'Add tag').click();
  await keys.last().fill('added');
  await values.last().fill('y');
  await confirm(page, 'Save');
  await expectFlash(page, `Tags of ${name} saved.`);
  const saved = tagRows(await g.tags(name));
  expect(byKey(saved), 'the emulator reports exactly those three tags').toEqual([
    ['added', 'y'],
    ['change', 'new'],
    ['keep', '1'],
  ]);
  await expectRows(tags, saved, 'the page shows keep = 1, change = new and added = y, without drop');

  await openAction(page, 'shards', 'Change shard count');
  await textbox(modal(page), 'Shard count').fill('2');
  await confirm(page, 'Save');
  await expectFlash(page, `The shard count of ${name} is changing to 2.`);
  await expectDetails(page, { Status: 'Active', 'Open shards': '2' }, 'once it shows Active again: 2 open shards');
  const direct = await g.summary(name);
  expect(
    { status: direct.StreamStatus, openShards: direct.OpenShardCount },
    'the emulator reports the stream ACTIVE with 2 open shards',
  ).toEqual({ status: 'ACTIVE', openShards: 2 });
});

test('studio.kinesis-delete-stream', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'gone');
  const name = `${g.prefix}-del`;
  await g.stream(name);
  await g.consumers(name, 2);

  await page.goto(STREAMS_PATH);
  expect(await streamRow(page, name), 'the list has the row of the stream').toBeDefined();
  await page.getByRole('radio', { name: `Select ${name}`, exact: true }).check(ACTION);
  await button(page, 'Delete').click();
  await expect(modalHeader(page)).toHaveText(`Delete stream ${name}?`);
  await expect(modalContent(page), 'the dialog says the stream and its records are removed').toContainText(
    'The stream and its records are removed from your local emulator.',
  );
  await expect(modalContent(page), 'and that its 2 consumers are removed with it').toContainText(
    'This stream has 2 consumers. They are removed with it.',
  );
  await expect(button(modalFooter(page), 'Delete'), 'its "Delete" is unavailable').toBeDisabled();

  await textbox(modal(page), 'To confirm, type delete.').fill('delete');
  await confirm(page, 'Delete');
  await expectFlash(page, `Stream ${name} is being deleted.`);
  await expect
    .poll(
      // The list reads itself again while a stream is being deleted; the check presses nothing.
      () => streamRow(page, name),
      { message: 'once the list has followed the delete, no page has a row of that name', timeout: FOLLOW_BOUND_MS },
    )
    .toBeUndefined();
  expect(await g.gone(name), 'the emulator comes to hold no stream of that name').toBe(true);
  expect(await g.held(name), 'the emulator reports that it holds no stream of that name').toEqual([]);
});

test('studio.kinesis-read-and-put-records', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'records');
  const name = `${g.prefix}-rec`;
  await g.stream(name);
  await g.put(name, 'k-1', utf8('first'));
  await g.put(name, 'k 2', utf8('{"n":2}'));
  await g.put(name, 'k-3', NOT_TEXT);
  const shardId = idOf((await g.shards(name))[0]);
  const put = await g.records(name, shardId);
  expect(put.length, 'the Given: the emulator holds the three records').toBe(3);
  const records = recordsTable(page);
  /** The rows of the records read: the sequence number, the partition key, and what the Data cell says, by line. */
  const read = async () =>
    (await rowsNow(records)).map((row) => [row[0], row[1], ...(row[4] ?? '').split(/\n+/)]);
  const three = [
    [put[0]?.SequenceNumber, 'k-1', 'first'],
    [put[1]?.SequenceNumber, 'k 2', '{"n":2}'],
    [put[2]?.SequenceNumber, 'k-3', base64(NOT_TEXT), 'Shown as base64: this data is not UTF-8 text.'],
  ];

  await page.goto(streamPath(name));
  await expectDetails(page, { Status: 'Active' }, "the stream's page shows the stream");
  await expect(recordSelects(page).nth(0), "the stream's one shard is chosen").toHaveText(shardId);
  await expect(recordSelects(page).nth(1), '"Oldest record" is chosen').toHaveText('Oldest record');

  await button(page, 'Read records').click();
  await expect.poll(read, { message: 'three rows in the order put' }).toEqual(three);

  await button(page, 'Read more').click();
  await expect(page.getByText('No more records yet', { exact: true })).toBeVisible();
  expect(await read(), 'the three rows stay').toEqual(three);

  await button(page, 'Put record').click();
  await expect(modalHeader(page)).toHaveText('Put record');
  await textbox(modal(page), 'Partition key').fill('from-studio');
  await textbox(modal(page), 'Data').fill('hello ✓');
  await confirm(page, 'Put record');
  await expect(successFlash(page)).toHaveCount(1);
  const direct = await g.records(name, shardId);
  expect(direct.length, 'the emulator, read directly from the shard\'s start, reports four records').toBe(4);
  const fourth = direct[3];
  expect(
    { partitionKey: fourth?.PartitionKey, data: [...(fourth?.Data ?? [])] },
    'the fourth with the partition key from-studio and the UTF-8 bytes of the data',
  ).toEqual({ partitionKey: 'from-studio', data: [...utf8('hello ✓')] });
  const sequence = reported(fourth?.SequenceNumber, 'sequence number');
  await expectFlash(page, `Record put in shard ${shardId}. Sequence number ${sequence}.`);

  await button(page, 'Read more').click();
  await expect
    .poll(read, { message: 'a fourth row with that sequence number, the partition key and the data' })
    .toEqual([...three, [sequence, 'from-studio', 'hello ✓']]);
});
