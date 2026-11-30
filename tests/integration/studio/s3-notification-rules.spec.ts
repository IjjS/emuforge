import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import { PutBucketNotificationConfigurationCommand } from '@aws-sdk/client-s3';
import { expect, startStack, test } from './support';
import { EnvError } from './support/check';
import { Seeded } from './services/s3/s3';
import { LocalNotifications, topicSettings } from './support/bucket-notifications';
import {
  destinationField,
  eventsField,
  fillRule,
  nameField,
  openCreate,
  properties,
  submitCreate,
  wrappers,
} from './support/bucket-notification-form';
import { chosenOf, triggerOf } from './support/form-choices';
import { connectedAt, expectLine, notStartedOn, LINE_CHANGE_BOUND_MS } from './support/aws-area';

test('studio.s3-notification-refused-destination-keeps-draft', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const f = new LocalNotifications(ctx, stack.emulatorPort, 'nr');
  await f.createBucket();
  // A queue with no policy, so one that does not allow S3: made and removed by `Seeded`, whose cleanup holds no code.
  const arn = await new Seeded(ctx, stack.emulatorPort, { listed: true }).queueWithNoPolicy(f.bucket + '-q');
  const initial = topicSettings(await f.topic());
  await f.seed(initial);
  // The code and the message are the emulator's, read in the run: the same rule put directly is refused, so it
  // changes nothing.
  const refusal = await f.s3
    .send(
      new PutBucketNotificationConfigurationCommand({
        Bucket: f.bucket,
        NotificationConfiguration: {
          ...initial,
          QueueConfigurations: [{ Id: 'denied', QueueArn: arn, Events: ['s3:ObjectCreated:Put'] }],
        },
      }),
    )
    .then(
      () => undefined,
      (error: unknown) => error as Error,
    );
  if (!refusal?.name || !refusal.message)
    throw new EnvError('a direct PutBucketNotificationConfiguration to a queue with no policy was not refused with a code and a message');
  expect(await f.read(), 'the refused direct put changed nothing').toEqual(initial);
  await openCreate(page, f.bucket);
  await fillRule(page, 'denied', arn, 'SQS queue', 's3:ObjectCreated:Put');
  await submitCreate(page).click();
  // The status and the form are siblings under the editor heading.
  const editor = page
    .getByRole('heading', { level: 1, name: 'Create event notification' })
    .locator('xpath=ancestor::*[descendant::form][1]');
  const alert = editor.locator(createWrapper(':scope').findAlert().findContent().toSelector());
  await expect(alert, "the emulator's code").toContainText(refusal.name);
  await expect(alert, "the emulator's message").toContainText(refusal.message);
  await expect(alert).toContainText('Check that the queue policy allows S3 to send messages from this bucket');
  await expect(nameField(page)).toHaveValue('denied');
  await expect(triggerOf(destinationField(page)), 'the destination kept').toContainText(arn);
  await expect(nameField(page)).toBeEditable();
  await expect(triggerOf(destinationField(page)), 'the destination field').toBeEnabled();
  for (const name of ['Prefix (optional)', 'Suffix (optional)']) {
    await expect(page.getByRole('textbox', { name })).toBeEditable();
  }
  const type = page.locator(wrappers.findRadioGroup().findInputByValue('SQS queue').toSelector());
  await expect(type).toBeChecked();
  await expect(type).toBeEnabled();
  await expect(chosenOf(eventsField(page)), 'the event kept').toHaveCount(1);
  await expect(chosenOf(eventsField(page)), 'the event kept').toContainText('s3:ObjectCreated:Put');
  await expect(submitCreate(page)).toBeEnabled();
  expect(await f.read()).toEqual(initial);
});

test('studio.s3-notification-editor-follows-emulator-restart', async ({ ctx, page }) => {
  test.setTimeout(300000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const f = new LocalNotifications(ctx, emulator.port, 'nx', true);
  await f.createBucket();
  const QueueArn = await f.queue(true);
  await f.seed({ QueueConfigurations: [{ Id: 'before-restart', QueueArn, Events: ['s3:ObjectCreated:Put'] }] });
  await page.goto(properties(f.bucket));
  await page.getByRole('link', { name: 'Edit before-restart' }).click();
  await expect(nameField(page)).toHaveValue('before-restart');
  const prefix = page.getByRole('textbox', { name: 'Prefix (optional)' });
  await prefix.fill('unsaved/');
  await expect(prefix).toHaveValue('unsaved/');
  await emulator.stop();
  await expectLine(page, notStartedOn(emulator.port));
  await emulator.startAgain();
  await expectLine(page, connectedAt(emulator.port), LINE_CHANGE_BOUND_MS * 2);
  await expect(page.getByRole('link', { name: 'Return to Properties' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(f.bucket);
  await expect(page.getByRole('main')).toContainText('Bucket not found');
  await expect(nameField(page)).toHaveCount(0);
  await expect(prefix).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  const fresh = new LocalNotifications(ctx, emulator.port, 'nx', true);
  expect(await fresh.exists()).toBe(false);
});
