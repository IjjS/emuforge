// SNS's forms choosing from what the emulator holds (test-criteria.md, issue 681, "Integration —
// studio.sns-topic-and-subscription-choose-from-the-emulator"): a topic's key on create and in its settings, a
// subscription's queue and dead-letter queue on create, and the dead-letter queue in the subscription's settings.
//
// The check makes KMS keys, which the API cannot delete at once, so it runs on an emulator of its own. Options are
// found by value (`support/form-choices.ts`); "not offered" is read on the settled list, once the option that must be
// there is shown. What the emulator holds afterwards is read directly. Words, direct calls and readers:
// `services/sns/sns.ts`.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';

import { expect, startStack, test } from './support';
import { addTag, makeKey, openSelect, triggerOf } from './support/form-choices';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  answered,
  CREATE_TOPIC,
  CREATE_TOPIC_PATH,
  createTopicScreen,
  ENCRYPTION_KEY,
  nameOf,
  open,
  openSubscribe,
  openTopic,
  SnsSeeded,
  subscribeScreen,
  subscriptionAttributesDirect,
  subscriptionsDirect,
  subscriptionSettingsScreen,
  topicArnsDirect,
  topicAttributesDirect,
  topicTagsDirect,
  valueOf,
  writeSubscriptionSetting,
} from './services/sns/sns';
import { openSettings } from './services/sns/topic-settings';

const CONTAINER = createWrapper().findContainer().toSelector().replace(/^body /, '');

test('studio.sns-topic-and-subscription-choose-from-the-emulator', async ({ ctx, page }) => {
  test.setTimeout(240_000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'choose');
  const seeded = new SnsSeeded(ctx, port, p);
  const firstAlias = `alias/${p}-first`;
  const first = await makeKey(ctx, port, { alias: firstAlias });
  const second = await makeKey(ctx, port, { alias: `alias/${p}-second` });
  const inbox = await seeded.queue(`${p}-inbox`);
  const dead = await seeded.queue(`${p}-dead`);
  const other = await seeded.queue(`${p}-other.fifo`, { FifoQueue: 'true' });
  const name = `${p}-topic`;
  let topic: string | undefined;
  let subscription: string | undefined;

  /** The topic's `KmsMasterKeyId` as the emulator reports it. */
  const keyDirect = async () => (await topicAttributesDirect(ctx, port, topic as string))?.KmsMasterKeyId;
  /** The section "Encryption key" of the topic's settings. */
  const keySection = () =>
    page
      .getByRole('main')
      .locator(CONTAINER)
      .filter({ has: page.getByRole('heading', { name: ENCRYPTION_KEY, exact: true }) })
      .last();

  await lines.line(
    'On Create topic: a standard topic with "Encryption key" the first key and the tag `team` = `core`, create → the emulator reports the topic with `KmsMasterKeyId` the first key\'s ARN and the tag',
    async () => {
      const s = createTopicScreen(page);
      await open(page, CREATE_TOPIC_PATH, CREATE_TOPIC);
      await expect(s.type('Standard'), 'type Standard chosen').toBeChecked();
      await s.name.fill(name, ACTION);
      await (await openSelect(s.key)).choose(first.arn);
      await addTag(s.main, 'team', 'core');
      await answered(page, 'CreateTopic', () => s.submit.click(ACTION));
      await expect
        .poll(async () => (await topicArnsDirect(ctx, port)).filter((arn) => nameOf(arn) === name).length, {
          message: 'the emulator holds the topic',
          timeout: 15_000,
        })
        .toBe(1);
      topic = (await topicArnsDirect(ctx, port)).find((arn) => nameOf(arn) === name);
      expect(await keyDirect(), "the topic's KmsMasterKeyId, directly").toBe(first.arn);
      expect(await topicTagsDirect(ctx, port, topic as string), "the topic's tags, directly").toEqual({ team: 'core' });
    },
  );
  // The lines below are about a topic that holds the first key, however the line above ended.
  topic ??= await seeded.topic(name, { KmsMasterKeyId: first.arn });
  const arn = topic;

  await lines.line(
    'On the topic\'s Settings: "Encryption key" starts on the first key; choose the second, save → the emulator reports `KmsMasterKeyId` the second key\'s ARN; choose "No key", save → the emulator reports no `KmsMasterKeyId`',
    async () => {
      const ui = await openSettings(page, arn);
      await ui.button('Edit encryption key').click(ACTION);
      await expect(triggerOf(keySection()), 'the choice starts on the first key').toContainText(firstAlias);
      await (await openSelect(keySection())).choose(second.arn);
      await answered(page, 'SetTopicAttributes', () => ui.save.click(ACTION));
      await expect
        .poll(keyDirect, { message: "the topic's KmsMasterKeyId, directly", timeout: 15_000 })
        .toBe(second.arn);

      await expect(ui.button('Edit encryption key'), 'the setting is shown again after the save').toBeVisible({
        timeout: 15_000,
      });
      await ui.button('Edit encryption key').click(ACTION);
      await (await openSelect(keySection())).choose('');
      await answered(page, 'SetTopicAttributes', () => ui.save.click(ACTION));
      await expect
        .poll(keyDirect, { message: 'the topic has no KmsMasterKeyId, directly', timeout: 15_000 })
        .toBeUndefined();
    },
  );

  await lines.line(
    'On Create subscription for the topic: "Queue" offers `inbox` and `dead` and not `other.fifo`; choose `inbox`; "Dead-letter queue" offers `dead` and neither `inbox` nor `other.fifo`; choose `dead`, create → the emulator reports the subscription with endpoint `inbox`\'s ARN and a `RedrivePolicy` naming `dead`\'s ARN',
    async () => {
      const s = subscribeScreen(page);
      await openSubscribe(page, arn);
      const queues = await openSelect(s.queue);
      await queues.expectOption(inbox.arn, inbox.name);
      await queues.expectOption(dead.arn, dead.name);
      await queues.readToEnd();
      await queues.expectNone(other.arn);
      await queues.choose(inbox.arn);
      await expect(s.endpoint, `"Queue" shows ${inbox.name}`).toContainText(inbox.name);

      const deadLetters = await openSelect(s.deadLetter);
      await deadLetters.expectOption(dead.arn, dead.name);
      await deadLetters.readToEnd();
      await deadLetters.expectNone(inbox.arn, other.arn);
      await deadLetters.choose(dead.arn);
      await expect(triggerOf(s.deadLetter), `"Dead-letter queue" shows ${dead.name}`).toContainText(dead.name);
      await answered(page, 'Subscribe', () => s.submit.click(ACTION));

      await expect
        .poll(async () => (await subscriptionsDirect(ctx, port, arn)).map((each) => each.endpoint), {
          message: "the topic's subscriptions, directly",
          timeout: 15_000,
        })
        .toEqual([inbox.arn]);
      subscription = (await subscriptionsDirect(ctx, port, arn))[0]?.arn;
      const policy = JSON.parse(
        (await subscriptionAttributesDirect(ctx, port, subscription as string)).RedrivePolicy ?? '{}',
      ) as Record<string, unknown>;
      expect(policy.deadLetterTargetArn, "the subscription's redrive policy, directly").toBe(dead.arn);
    },
  );
  // The line below is about a subscription whose dead-letter queue is `dead`, however the line above ended.
  if (subscription === undefined) {
    subscription = await seeded.subscribe(arn, 'sqs', inbox.arn);
    const written = await writeSubscriptionSetting(
      ctx,
      port,
      subscription,
      'RedrivePolicy',
      JSON.stringify({ deadLetterTargetArn: dead.arn }),
    );
    expect(written.status, 'the direct SetSubscriptionAttributes of the redrive policy').toBe(200);
  }
  const subscriptionArn = subscription;

  await lines.line(
    'On that subscription\'s settings: "Dead-letter queue" starts on `dead`; choose "None", save → the emulator reports the subscription with no `RedrivePolicy`',
    async () => {
      const ui = subscriptionSettingsScreen(page);
      await openTopic(page, arn);
      await ui.row.click(ACTION);
      await ui.open.click(ACTION);
      await expect.poll(() => valueOf(ui.editor, 'Endpoint'), { message: "the settings of the subscription" }).toBe(inbox.arn);
      await expect(ui.deadLetter, 'the choice starts on `dead`').toContainText(dead.name, { timeout: 15_000 });
      await (await openSelect(ui.deadLetterField)).choose('');
      await answered(page, 'SetSubscriptionAttributes', () => ui.saveDeadLetter.click(ACTION));
      await expect
        .poll(async () => (await subscriptionAttributesDirect(ctx, port, subscriptionArn)).RedrivePolicy, {
          message: 'the subscription has no RedrivePolicy, directly',
          timeout: 15_000,
        })
        .toBeUndefined();
    },
  );

  lines.end();
});
