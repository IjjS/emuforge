import { test, expect, startStack } from './support';
import { ACTION } from './support/frame';
import { addTag, formField } from './support/form-choices';
import { direct, target, world } from './services/firehose/direct';
import { screens } from './services/firehose/screens';

test('studio.firehose-inspect', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort),
    ui = screens(page);
  const d = await w.seed({ ...direct(w.name, await w.base()), Tags: [{ Key: 'origin', Value: w.name + 'external' }] });
  await ui.detail(d);
  const tags = await w.fh.listTagsForDeliveryStream({ DeliveryStreamName: w.name });
  for (const tag of tags.Tags!) {
    await expect(ui.rows).toContainText([tag.Key!]);
    await expect(ui.rows).toContainText([tag.Value!]);
  }
  await w.fh.updateDestination({ ...target(d), ExtendedS3DestinationUpdate: { Prefix: 'external/' } });
  const next = await w.active(w.name, d.VersionId);
  await ui.button('Refresh');
  await ui.changed(next);
});
test('studio.firehose-create', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort),
    ui = screens(page),
    base = await w.base();
  w.track();
  await ui.list();
  await ui.main.getByRole('link', { name: 'Create delivery stream' }).click(ACTION);
  await ui.title('Create delivery stream');
  await ui.main.getByRole('textbox', { name: 'Delivery stream name' }).fill(w.name, ACTION);
  await ui.choose('Source', 'DirectPut');
  await ui.choose('Destination', 'S3');
  await ui.choose('Bucket', base.BucketARN);
  await ui.choose('IAM role', base.RoleARN);
  await addTag(ui.main, 'origin', w.name);
  await ui.button('Create delivery stream');
  await ui.title('Delivery streams');
  await expect(ui.flash).toContainText('Creation requested for ' + w.name);
  await expect(ui.flash.getByRole('link', { name: w.name })).toHaveAttribute(
    'href',
    '/aws/firehose/delivery-streams/name/' + w.name,
  );
  const d = await w.active();
  expect(d.DeliveryStreamName).toBe(w.name);
  expect(d.DeliveryStreamType).toBe('DirectPut');
  expect(d.Destinations[0].ExtendedS3DestinationDescription).toMatchObject(base);
  expect((await w.fh.listTagsForDeliveryStream({ DeliveryStreamName: w.name })).Tags).toEqual([
    { Key: 'origin', Value: w.name },
  ]);
});
test('studio.firehose-send', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort),
    ui = screens(page);
  await ui.detail(await w.seed(direct(w.name, await w.base())));
  await ui.button('Send test records');
  const text = ' 한글 ' + w.name + ' ';
  await ui.modal.getByRole('textbox', { name: 'Record' }).fill(text, ACTION);
  const reply = page.waitForResponse((r) => r.request().headers()['x-amz-target']?.endsWith('.PutRecord') === true);
  await ui.button('Send record', ui.modal);
  const { RecordId } = await (await reply).json();
  expect(RecordId).toBeTruthy();
  await expect(ui.modal).toContainText('The emulator accepted what you sent.');
  await expect(ui.recordId).toContainText(RecordId);
  await w.delivered(text);
});
test('studio.firehose-edit', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort),
    ui = screens(page);
  const d = await w.seed(direct(w.name, await w.base()));
  await ui.detail(d);
  await ui.main.getByRole('link', { name: 'Edit destination' }).click(ACTION);
  await ui.title('Edit destination');
  await formField(ui.main, 'Prefix - optional').getByRole('textbox', { name: 'Prefix' }).fill('changed/', ACTION);
  await ui.button('Save changes');
  const next = await w.active(w.name, d.VersionId);
  expect(next.Destinations[0].ExtendedS3DestinationDescription.Prefix).toBe('changed/');
  await ui.changed(next);
});
test('studio.firehose-delete', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort),
    ui = screens(page);
  await ui.detail(await w.seed(direct(w.name, await w.base())));
  await ui.button('Delete');
  await ui.modal.getByRole('textbox', { name: 'Delivery stream name' }).fill(w.name, ACTION);
  await ui.button('Delete', ui.modal);
  await ui.title('Delivery streams');
  await expect(ui.flash).toContainText('Deletion requested for ' + w.name);
  await w.gone();
});
