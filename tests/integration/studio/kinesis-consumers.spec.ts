// A Kinesis stream's consumers in the built app, in front of a real engine and the run's emulator (issue 766,
// test-criteria/kinesis.md, "Browser checks"): consumers registered outside are listed and read, a consumer is
// registered, deregistered and its tags changed. Each check names its streams and consumers with its own prefix and
// deletes its streams, with their consumers, when it ends (`services/kinesis/kinesis.ts`); an ARN, a count, a tag and
// a refusal's code are read from the emulator in the run. The requests behind the screens, each with every shape of
// input, are held by `kinesis-consumers.requests.spec.ts`.

import type { Locator } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { headerHeading } from './support/service-screens';
import { given, reported, type Given } from './services/kinesis/kinesis';
import {
  button,
  confirm,
  consumerPath,
  detailsLink,
  expectDetails,
  expectFlash,
  FOLLOW_BOUND_MS,
  headerCounter,
  headerLink,
  modal,
  modalHeader,
  rowsNow,
  streamPath,
  STREAMS_PATH,
  tableTitled,
  textbox,
} from './services/kinesis/screen';

const tagRows = (tags: readonly { Key?: string; Value?: string }[]) => tags.map((tag) => [tag.Key ?? '', tag.Value ?? '']);
const byKey = (rows: string[][]) => [...rows].sort(([a = ''], [b = '']) => (a < b ? -1 : a > b ? 1 : 0));

/** Whether the address is the stream's page: its path, with the name as the query value. */
const onStreamPage = (name: string) => (url: URL) =>
  url.pathname === `${STREAMS_PATH}/stream` && url.searchParams.get('name') === name;

/** Whether the address is a consumer's page: its path, with the stream's and the consumer's names as query values. */
const onConsumerPage = (stream: string, name: string) => (url: URL) =>
  url.pathname === `${STREAMS_PATH}/stream/consumer` &&
  url.searchParams.get('stream') === stream &&
  url.searchParams.get('name') === name;

/** The rows of the stream page's Consumers section at one moment: each consumer's name and status, by name. */
async function consumerRowsNow(section: Locator): Promise<string[][]> {
  // The section's first column is its selection; the name and the status follow.
  return byKey((await rowsNow(section)).map((row) => [row[1] ?? '', row[2] ?? '']));
}

/** Waits until the Consumers section reads exactly `expected` (name and status, by name). */
async function expectConsumers(section: Locator, expected: string[][], what: string): Promise<void> {
  await expect.poll(() => consumerRowsNow(section), { message: what, timeout: FOLLOW_BOUND_MS }).toEqual(byKey(expected));
}

/** The code the emulator gives a direct `DescribeStreamConsumer` of `arn`, and the one of a consumer never held. */
async function notHeldCodes(g: Given, streamArn: string, arn: string): Promise<[string, string]> {
  const never = `${g.prefix}-never`;
  return [
    await g.codeOf(`a direct DescribeStreamConsumer of ${arn}`, () =>
      g.kinesis.describeStreamConsumer({ ConsumerARN: arn }),
    ),
    await g.codeOf(`a direct DescribeStreamConsumer of ${never}, never registered`, () =>
      g.kinesis.describeStreamConsumer({ StreamARN: streamArn, ConsumerName: never }),
    ),
  ];
}

test('studio.kinesis-consumers-made-outside-are-listed-and-read', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'cons');
  const stream = `${g.prefix}-cons`;
  const first = `${g.prefix}-a`;
  const second = `${g.prefix}-b`;
  await g.stream(stream);
  const one = await g.consumer(stream, first, { team: 'payments', 'cost-center': '42' });
  await g.consumer(stream, second);
  const section = tableTitled(page, 'Consumers');

  await page.goto(streamPath(stream));
  await expectConsumers(
    section,
    [
      [first, 'Active'],
      [second, 'Active'],
    ],
    'the section lists both consumers, each with the word of the status the emulator reports, Active',
  );
  await expect(headerCounter(section), 'and its header counts 2').toHaveText('(2)');

  await section.getByRole('link', { name: first, exact: true }).click(ACTION);
  await expect(page).toHaveURL(onConsumerPage(stream, first));
  await expect(headerHeading(page)).toHaveText(first);
  await expectDetails(
    page,
    { ARN: reported(one.ConsumerARN, 'consumer ARN'), Status: 'Active', Stream: stream },
    "the consumer's page shows its ARN as the emulator reports it, Active and the stream's name",
  );
  const tags = tagRows(await g.consumerTags(reported(one.ConsumerARN, 'consumer ARN')));
  expect(tags.length, 'the Given: the emulator lists the two tags of the consumer').toBe(2);
  await expect
    .poll(async () => byKey(await rowsNow(tableTitled(page, 'Tags'))), {
      message: 'the tags table holds exactly the tags the emulator lists for that ARN',
      timeout: FOLLOW_BOUND_MS,
    })
    .toEqual(byKey(tags));

  await detailsLink(page, stream).click(ACTION);
  await expect(page).toHaveURL(onStreamPage(stream));
  const count = reported((await g.summary(stream)).ConsumerCount, 'consumer count');
  await expectDetails(
    page,
    { Consumers: String(count) },
    "the stream's page shows the consumer count the emulator reports",
  );
});

test('studio.kinesis-register-consumer', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'reg');
  const stream = `${g.prefix}-reg`;
  const name = `${g.prefix}-new`;
  await g.stream(stream);
  const streamArn = await g.streamArn(stream);
  expect(await g.consumersOf(streamArn), 'the Given: the stream has no consumer').toEqual([]);
  const section = tableTitled(page, 'Consumers');

  await page.goto(streamPath(stream));
  await expectDetails(page, { Status: 'Active' }, "the stream's page shows the stream");
  await expect(headerCounter(section), 'the section has read the stream\'s consumers, none').toHaveText('(0)');
  await headerLink(section, 'Register consumer').click(ACTION);
  await expect(headerHeading(page)).toHaveText('Register consumer');
  await textbox(page, 'Consumer name').fill(name);
  await button(page, 'Add tag').click();
  await textbox(page, 'Key').fill('team');
  await textbox(page, 'Value - optional').fill('payments');
  await button(page, 'Register consumer').click();

  await expect(page).toHaveURL(onConsumerPage(stream, name));
  await expectFlash(page, `Consumer ${name} is being registered.`);
  await expectDetails(page, { Status: 'Active' }, 'the page shows Active once the emulator reports it ACTIVE');
  const direct = await g.consumerNamed(streamArn, name);
  expect(direct.ConsumerStatus, 'the emulator reports the consumer ACTIVE').toBe('ACTIVE');
  expect(
    tagRows(await g.consumerTags(reported(direct.ConsumerARN, 'consumer ARN'))),
    'the emulator lists for its ARN exactly the tag entered',
  ).toEqual([['team', 'payments']]);

  await detailsLink(page, stream).click(ACTION);
  await expect(page).toHaveURL(onStreamPage(stream));
  await expectConsumers(section, [[name, 'Active']], "back on the stream's page the section lists the consumer");
});

test('studio.kinesis-deregister-consumer', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'dereg');
  const stream = `${g.prefix}-dereg`;
  const first = `${g.prefix}-a`;
  const second = `${g.prefix}-b`;
  await g.stream(stream);
  const streamArn = await g.streamArn(stream);
  const gone = reported((await g.consumer(stream, first)).ConsumerARN, 'consumer ARN');
  const kept = reported((await g.consumer(stream, second)).ConsumerARN, 'consumer ARN');

  await page.goto(consumerPath(stream, first));
  await expectDetails(page, { ARN: gone, Status: 'Active' }, "the first consumer's page shows it");
  await button(page, 'Deregister').click();
  await expect(modalHeader(page)).toHaveText(`Deregister consumer ${first}?`);
  await confirm(page, 'Deregister');

  await expect(page).toHaveURL(onStreamPage(stream));
  await expectFlash(page, `Consumer ${first} deregistered.`);
  await expectConsumers(
    tableTitled(page, 'Consumers'),
    [[second, 'Active']],
    'the section lists only the second consumer',
  );
  const [asked, reference] = await notHeldCodes(g, streamArn, gone);
  expect(asked, "the emulator answers the first consumer's ARN as it answers a consumer never registered").toBe(
    reference,
  );
  expect((await g.consumerAt(kept)).ConsumerName, 'and still describes the second').toBe(second);
});

test('studio.kinesis-change-consumer-tags', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort, 'ctags');
  const stream = `${g.prefix}-ctags`;
  const name = `${g.prefix}-c`;
  await g.stream(stream);
  const arn = reported(
    (await g.consumer(stream, name, { keep: '1', change: 'old', drop: '1' })).ConsumerARN,
    'consumer ARN',
  );
  const tags = tableTitled(page, 'Tags');

  await page.goto(consumerPath(stream, name));
  await expectDetails(page, { Status: 'Active' }, "the consumer's page shows the consumer");
  const before = byKey(tagRows(await g.consumerTags(arn)));
  await expect
    .poll(async () => byKey(await rowsNow(tags)), { message: 'and its three tags', timeout: FOLLOW_BOUND_MS })
    .toEqual(before);

  await button(page, 'Manage tags').click();
  await expect(modalHeader(page)).toHaveText('Manage tags');
  const keys = textbox(modal(page), 'Key');
  const values = textbox(modal(page), 'Value');
  const shown = await keys.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect([...shown].sort(), 'the dialog holds the three tags').toEqual(['change', 'drop', 'keep']);
  await values.nth(shown.indexOf('change')).fill('new');
  await button(modal(page), 'Remove tag drop').click();
  await button(modal(page), 'Add tag').click();
  await keys.last().fill('added');
  await values.last().fill('yes');
  await confirm(page, 'Save');

  await expectFlash(page, `Tags of consumer ${name} saved.`);
  const expected = [
    ['added', 'yes'],
    ['change', 'new'],
    ['keep', '1'],
  ];
  await expect
    .poll(async () => byKey(await rowsNow(tags)), {
      message: 'the tags table shows keep = 1, change = new and added = yes',
      timeout: FOLLOW_BOUND_MS,
    })
    .toEqual(expected);
  expect(byKey(tagRows(await g.consumerTags(arn))), 'the emulator lists exactly those three tags').toEqual(expected);
});
