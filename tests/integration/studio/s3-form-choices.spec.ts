// The forms of S3 choosing from what the emulator holds (test-criteria.md, issue 679, "Integration —
// studio.s3-create-bucket-chooses-its-key", "Integration — studio.s3-versioning-keeps-object-lock-on" and
// "Integration — studio.s3-notification-chooses-its-destination"): the key of a new bucket, the versioning of a
// bucket with Object Lock, and the destination and events of a notification rule.
//
// The key check makes KMS keys, which the API cannot delete at once, so it runs on an emulator of its own. The other
// two name what they make with their own prefix and remove it at the end. Options are found by value
// (`support/form-choices.ts`); a described option's text is asserted on the option found.

import type { Page } from '@playwright/test';
import { directKms, directSqs } from './support/aws-clients-general';
import { EnvError, expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import {
  addTag,
  chosenOf,
  fieldError,
  formField,
  makeKey,
  openMultiselect,
  openSelect,
  triggerOf,
} from './support/form-choices';
import { LocalNotifications } from './support/bucket-notifications';
import {
  destinationField,
  eventsField,
  nameField,
  openCreate,
  submitCreate,
  success,
  wrappers,
} from './support/bucket-notification-form';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import { BUCKETS_PATH, bucketNamesDirect, bucketPropertiesDirect, H1, Seeded } from './services/s3/s3';
import { createdItem, expectFieldMessage, flashItem, form, MESSAGES, openForm, SSE_KMS } from './services/s3/s3-bucket-page';
import { headObjectDirect } from './services/s3/s3-object-page';

/** What "Default key" says it does (the key field's fixed first choice, issue 679, S1). */
const DEFAULT_KEY_SENTENCE = 'No key is sent. Objects put into the bucket report the key of alias/aws/s3.';
/** The value of a choice field's fixed first choice. */
const FIXED = '';
const OBJECT_LOCK_KEEPS_VERSIONING = 'A bucket with Object Lock keeps versioning on.';
const DUPLICATE_NAME = 'Another notification of this bucket has this name.';

test('studio.s3-create-bucket-chooses-its-key', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'create-key');
  const seeded = new Seeded(ctx, port);
  const f = form(page);
  const alias = `alias/${p}-bucket`;
  const aliased = await makeKey(ctx, port, { alias, description: `${p} aliased` });
  const disabled = await makeKey(ctx, port, { description: `${p} disabled`, disabled: true });
  const hmac = await makeKey(ctx, port, {
    description: `${p} hmac`,
    spec: 'HMAC_256',
    usage: 'GENERATE_VERIFY_MAC',
  });

  /** The form at start, then SSE-KMS. */
  async function formWithKms(name: string): Promise<void> {
    await openForm(page);
    await f.name.fill(name, ACTION);
    await f.encryption(SSE_KMS).check(ACTION);
    await expect(f.kmsKey, 'the key field').toBeVisible();
  }

  /** The list after "Create bucket", with the success item of `name`. */
  async function created(name: string): Promise<void> {
    await expect(page).toHaveURL(addressOf(BUCKETS_PATH));
    await expect(heading(page, H1), `the bucket list's h1 "${H1}"`).toBeVisible();
    await expect(flashItem(page, createdItem(name)), `the flash item "${createdItem(name)}"`).toBeVisible();
  }

  await lines.line(
    'Open create bucket, choose SSE-KMS and open "AWS KMS key" → "Default key" is chosen with its sentence; the alias\'s key is offered with "alias/<p>-bucket" in its description; the HMAC key is offered; the disabled key is not offered',
    async () => {
      await formWithKms(`${p}-look`);
      await expect(triggerOf(f.kmsKey), 'the key chosen at start').toContainText('Default key');
      const keys = await openSelect(f.kmsKey);
      await keys.expectOption(FIXED, 'Default key', DEFAULT_KEY_SENTENCE);
      await keys.expectOption(aliased.arn, alias);
      await keys.expectOption(hmac.arn);
      await keys.expectNone(disabled.arn);
      await keys.close();
    },
  );

  await lines.line(
    "Choose the alias's key, add tags `team`=`a` and `empty` with no value, create → the bucket page; the emulator reports `aws:kms` with that key's ARN and the two tags",
    async () => {
      const name = `${p}-chosen`;
      seeded.track(name);
      await formWithKms(name);
      await (await openSelect(f.kmsKey)).choose(aliased.arn);
      await expect(triggerOf(f.kmsKey), 'the key chosen').toContainText(alias);
      const main = page.getByRole('main');
      await addTag(main, 'team', 'a');
      await addTag(main, 'empty', '');
      await f.create.click(ACTION);
      await created(name);
      const props = await bucketPropertiesDirect(ctx, port, name);
      ctx.log(`direct properties of ${name}: ${JSON.stringify(props)}`);
      expect(props.encryption?.algorithm, 'the default encryption').toBe('aws:kms');
      expect(props.encryption?.keyId, 'the key of the default encryption').toBe(aliased.arn);
      expect(props.tags, 'the tags').toEqual([
        ['team', 'a'],
        ['empty', ''],
      ]);
    },
  );

  await lines.line(
    'Create a second bucket with SSE-KMS and "Default key" → the emulator reports `aws:kms` and no key; an object put directly into it reports the key of `alias/aws/s3`',
    async () => {
      const name = `${p}-default`;
      seeded.track(name);
      await formWithKms(name);
      await expect(triggerOf(f.kmsKey), 'the key chosen').toContainText('Default key');
      await f.create.click(ACTION);
      await created(name);
      const props = await bucketPropertiesDirect(ctx, port, name);
      ctx.log(`direct properties of ${name}: ${JSON.stringify(props)}`);
      expect(props.encryption?.algorithm, 'the default encryption').toBe('aws:kms');
      expect(props.encryption?.keyId ?? null, 'the key of the default encryption').toBe(null);
      await seeded.object(name, 'probe.txt', 'probe');
      const headers = await headObjectDirect(ctx, port, name, 'probe.txt');
      const described = await directKms(ctx, port, 'DescribeKey', { KeyId: 'alias/aws/s3' });
      if ('error' in described) throw new EnvError(`direct DescribeKey alias/aws/s3: ${described.error}`);
      expect(described.status, 'direct DescribeKey alias/aws/s3').toBe(200);
      const managed = (JSON.parse(described.body) as { KeyMetadata?: { Arn?: string } }).KeyMetadata?.Arn;
      expect(headers['x-amz-server-side-encryption'], 'the object encryption').toBe('aws:kms');
      expect(headers['x-amz-server-side-encryption-aws-kms-key-id'], "the object's key").toBe(managed);
    },
  );

  await lines.line(
    'A tag key `aws:x` → "A key cannot begin with “aws:”." and no bucket of that name exists in the emulator',
    async () => {
      const name = `${p}-refused`;
      seeded.track(name);
      await formWithKms(name);
      await addTag(page.getByRole('main'), 'aws:x', 'v');
      await f.create.click(ACTION);
      await expectFieldMessage(f.key(0), MESSAGES.awsKey, 'the key aws:x');
      expect(await bucketNamesDirect(ctx, port, name), 'the buckets of that name, directly').toEqual([]);
    },
  );

  await lines.line('Open the key field again after a key is made outside while the form is open → that key is offered', async () => {
    await formWithKms(`${p}-later`);
    const first = await openSelect(f.kmsKey);
    await first.expectOption(aliased.arn);
    await first.close();
    const later = await makeKey(ctx, port, { description: `${p} later` });
    const again = await openSelect(f.kmsKey);
    await again.expectOption(later.arn, `${p} later`);
    await again.close();
  });

  lines.end();
});

test('studio.s3-versioning-keeps-object-lock-on', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'versioning-lock');
  const seeded = new Seeded(ctx, port);
  const locked = `${p}-locked`;
  const plain = `${p}-plain`;
  await seeded.bucket(locked, 'us-east-1', { objectLock: true });
  await seeded.bucket(plain);
  await seeded.configure(plain, { versioning: 'Enabled' });
  const setting = () => formField(page.getByRole('main'), 'Versioning setting');
  const suspend = () => setting().getByRole('radio', { name: 'Suspend', exact: true });

  /** The versioning page of `bucket`, once it shows the emulator's status. */
  async function openVersioning(bucket: string): Promise<void> {
    await page.goto(`/aws/s3/bucket/${bucket}/property/versioning/edit`);
    await expect(setting(), 'the current status').toContainText('Current status: Enabled', { timeout: 30_000 });
  }

  await lines.line(
    'Open versioning of the Object Lock bucket → Suspend is disabled with "A bucket with Object Lock keeps versioning on."',
    async () => {
      await openVersioning(locked);
      await expect(suspend(), 'Suspend').toBeDisabled();
      await expect(setting(), 'the sentence of Suspend').toContainText(OBJECT_LOCK_KEEPS_VERSIONING);
    },
  );

  await lines.line('Open versioning of the other bucket, choose Suspend, save → the emulator reports `Suspended`', async () => {
    await openVersioning(plain);
    await expect(suspend(), 'Suspend').toBeEnabled();
    await suspend().check(ACTION);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click(ACTION);
    await expect
      .poll(async () => (await bucketPropertiesDirect(ctx, port, plain)).versioning, {
        message: 'the versioning status, directly',
        timeout: 30_000,
      })
      .toBe('Suspended');
  });

  lines.end();
});

test('studio.s3-notification-chooses-its-destination', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const f = new LocalNotifications(ctx, port, 'nd');
  await f.createBucket();
  const queue = await f.queue(true);
  const fifo = await fifoQueue();
  const topic = await f.topic();
  const fn = await f.functionDestination();
  const id = 'chosen';
  const radio = (value: string) => page.locator(wrappers.findRadioGroup().findInputByValue(value).toSelector());
  const ruleEdit = page.getByRole('link', { name: `Edit ${id}`, exact: true });
  const events = ['s3:ObjectCreated:*', 's3:ObjectRemoved:Delete'];

  /** A FIFO queue made directly, removed at the end. */
  async function fifoQueue(): Promise<string> {
    const call = async (action: string, input: object) => {
      const answer = await directSqs(ctx, port, action, input);
      if ('error' in answer) throw new EnvError(`direct ${action}: ${answer.error}`);
      if (answer.status !== 200) throw new EnvError(`direct ${action} answered ${String(answer.status)}`);
      return JSON.parse(answer.body) as { QueueUrl?: string; Attributes?: { QueueArn?: string } };
    };
    const { QueueUrl } = await call('CreateQueue', {
      QueueName: `${f.bucket}-f.fifo`,
      Attributes: { FifoQueue: 'true' },
    });
    if (QueueUrl === undefined) throw new EnvError('direct CreateQueue gave no URL');
    ctx.own({ dispose: async () => void (await directSqs(ctx, port, 'DeleteQueue', { QueueUrl })) });
    const arn = (await call('GetQueueAttributes', { QueueUrl, AttributeNames: ['QueueArn'] })).Attributes?.QueueArn;
    if (arn === undefined) throw new EnvError('direct GetQueueAttributes gave no ARN');
    return arn;
  }

  /** Chooses `arn` in "Destination", pressing "Load more" until it is offered (the shared emulator's lists page). */
  async function chooseOnShared(page: Page, arn: string): Promise<void> {
    const list = await openSelect(destinationField(page));
    await list.loadUntil(arn);
    await list.choose(arn);
  }

  /** Sorted, so the emulator's order of the events does not matter. */
  const sorted = (list: readonly string[] | undefined) => [...(list ?? [])].sort();

  await lines.line(
    'Open create notification, type SQS queue → the standard queue is offered with its ARN; the FIFO queue is not offered',
    async () => {
      await openCreate(page, f.bucket);
      await radio('SQS queue').check(ACTION);
      const queues = await openSelect(destinationField(page));
      // The shared emulator may hold more queues than the source's first page: the whole list is read first.
      await queues.readToEnd();
      await queues.expectOption(queue, queue);
      await queues.expectNone(fifo);
      await queues.close();
    },
  );

  await lines.line('Change the type to SNS topic → the destination is cleared and the topic is offered', async () => {
    await openCreate(page, f.bucket);
    await radio('SQS queue').check(ACTION);
    await chooseOnShared(page, queue);
    await expect(triggerOf(destinationField(page)), 'the queue chosen').toContainText(queue);
    await radio('SNS topic').check(ACTION);
    await expect(triggerOf(destinationField(page)), 'the destination after the type changed').toContainText(
      'Choose a topic',
    );
    const topics = await openSelect(destinationField(page));
    await topics.loadUntil(topic);
    await topics.expectOption(topic);
    await topics.close();
  });

  await lines.line(
    'Choose the topic, events `s3:ObjectCreated:*` and `s3:ObjectRemoved:Delete`, save → the bucket page lists the rule; the emulator reports a topic configuration with that ARN and those two events',
    async () => {
      await openCreate(page, f.bucket);
      await nameField(page).fill(id, ACTION);
      await radio('SNS topic').check(ACTION);
      await chooseOnShared(page, topic);
      const chosen = await openMultiselect(eventsField(page));
      for (const event of events) await chosen.choose(event);
      await chosen.close();
      await submitCreate(page).click(ACTION);
      await expect(success(page), 'the success item').toContainText('Event notification saved');
      await expect(ruleEdit, 'the rule on the bucket page').toBeVisible();
      const read = await f.read();
      expect(read.TopicConfigurations?.length, 'the topic configurations').toBe(1);
      expect(read.TopicConfigurations?.[0]?.Id, 'the rule').toBe(id);
      expect(read.TopicConfigurations?.[0]?.TopicArn, 'its topic').toBe(topic);
      expect(sorted(read.TopicConfigurations?.[0]?.Events), 'its events').toEqual(sorted(events));
    },
  );

  await lines.line('With `s3:ObjectCreated:*` chosen, `s3:ObjectCreated:Put` → disabled', async () => {
    await openCreate(page, f.bucket);
    const list = await openMultiselect(eventsField(page));
    await list.choose('s3:ObjectCreated:*');
    await expect(list.unavailable('s3:ObjectCreated:Put'), 's3:ObjectCreated:Put').toHaveCount(1);
    await list.close();
  });

  await lines.line(
    "Open the rule's edit → the type is SNS topic, the topic and the two events are chosen; change the type to Lambda function and choose the function, save → the emulator reports the rule as a function configuration with the same Id and events, and no topic configuration",
    async () => {
      await page.goto(`/aws/s3/buckets/${f.bucket}/properties`);
      await ruleEdit.click(ACTION);
      await expect(nameField(page), 'the rule').toHaveValue(id);
      await expect(radio('SNS topic'), 'the type').toBeChecked();
      await expect(triggerOf(destinationField(page)), 'the topic').toContainText(topic);
      await expect(chosenOf(eventsField(page)), 'the events chosen').toHaveCount(events.length);
      for (const event of events) {
        await expect(chosenOf(eventsField(page)).filter({ hasText: event }), `the event ${event} chosen`).toHaveCount(1);
      }
      await radio('Lambda function').check(ACTION);
      await chooseOnShared(page, fn.arn);
      await page.getByRole('button', { name: 'Save changes', exact: true }).click(ACTION);
      await expect(success(page), 'the success item').toContainText('Event notification saved');
      const read = await f.read();
      expect(read.TopicConfigurations ?? [], 'the topic configurations').toEqual([]);
      expect(read.LambdaFunctionConfigurations?.length, 'the function configurations').toBe(1);
      expect(read.LambdaFunctionConfigurations?.[0]?.Id, 'the rule').toBe(id);
      expect(read.LambdaFunctionConfigurations?.[0]?.LambdaFunctionArn, 'its function').toBe(fn.arn);
      expect(sorted(read.LambdaFunctionConfigurations?.[0]?.Events), 'its events').toEqual(sorted(events));
    },
  );

  await lines.line(
    'Create a second rule with the first rule\'s name → "Another notification of this bucket has this name." and the emulator\'s configuration is unchanged',
    async () => {
      const before = await f.read();
      await openCreate(page, f.bucket);
      await nameField(page).fill(id, ACTION);
      await radio('SQS queue').check(ACTION);
      await chooseOnShared(page, queue);
      const list = await openMultiselect(eventsField(page));
      await list.choose('s3:ObjectCreated:Put');
      await list.close();
      await submitCreate(page).click(ACTION);
      await expect(
        fieldError(formField(page.getByRole('main'), 'Notification name')),
        'the message of the name',
      ).toContainText(DUPLICATE_NAME);
      expect(await f.read(), "the emulator's configuration").toEqual(before);
    },
  );

  lines.end();
});
