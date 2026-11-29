import type { Locator } from '@playwright/test';

import { expect, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { formField, openSelect, triggerOf } from './support/form-choices';
import { Lines } from './support/lines';
import {
  changeAlert,
  metadataEditor,
  metadataInput,
  metadataRows,
  overviewValues,
  openChange,
  openSource,
  seedSource,
  sourceBody,
  sourceKey,
  successItems,
  verifyObject,
} from './services/s3/object-changes';
import { expectFlash } from './services/s3/s3-bucket-actions';
import { deleteObjectDirect, getObjectDirect, headObjectDirect, objectAddress } from './services/s3/s3-object-page';
import { listObjectsDirect } from './services/s3/s3-objects';
import { objectKeysDirect, s3Direct } from './services/s3/s3';

/** The "Destination bucket" field of the change dialog `modal`, a choice of the emulator's buckets (issue 679). */
const destinationField = (modal: Locator) => formField(modal, 'Destination bucket');

async function chooseDestination(modal: Locator, name: string): Promise<void> {
  await (await openSelect(destinationField(modal))).choose(name);
  await expect(triggerOf(destinationField(modal)), 'the destination chosen').toContainText(name);
}


test('studio.s3-copy-object-to-another-bucket', async ({ ctx, page }) => {
  test.setTimeout(240_000);
  const { seeded, bucket, port } = await seedSource(ctx, 'copy499');
  const destination = bucket + '-to';
  const key = 'copied settings.txt';
  await seeded.bucket(destination);
  await seeded.object(destination, key, 'previous');
  await openSource(page, bucket);
  async function confirmCopy() {
    const modal = await openChange(page, 'copy');
    await chooseDestination(modal, destination);
    await modal.getByRole('textbox', { name: 'Destination key' }).fill(key);
    await modal.getByRole('button', { name: 'Copy object' }).click();
    await expect(modal.getByRole('textbox', { name: 'Enter destination key to confirm' })).toBeVisible();
    return modal;
  }
  const cancelled = await confirmCopy();
  await cancelled.getByRole('button', { name: 'Cancel' }).click();
  await expect(cancelled).toBeHidden();
  expect(await getObjectDirect(ctx, port, bucket, sourceKey)).toEqual(Buffer.from(sourceBody));
  expect(await getObjectDirect(ctx, port, destination, key)).toEqual(Buffer.from('previous'));
  const modal = await confirmCopy();
  await modal.getByRole('textbox', { name: 'Enter destination key to confirm' }).fill(key);
  await modal.getByRole('button', { name: 'Replace object' }).click();
  await expect(page).toHaveURL(addressOf(objectAddress(destination, key)));
  await expectFlash(page, 'success', 'Object copied.');
  await expect.poll(() => overviewValues(page), ACTION).toMatchObject({ Key: key });
  await verifyObject(ctx, port, bucket, sourceKey);
  await verifyObject(ctx, port, destination, key);

  // The added lines (test-criteria.md, issue 679, "Integration — studio.s3-copy-object-to-another-bucket (added lines)").
  const lines = new Lines(ctx);
  const second = bucket + '-second';
  const west = bucket + '-west';
  await seeded.bucket(second);
  await seeded.bucket(west, 'us-west-2');
  /** The keys a direct `ListObjectsV2` of `name` gives, signed for its Region. */
  const keysIn = async (name: string, region = 'us-east-1') => {
    const answer = await s3Direct(ctx, port, { method: 'GET', pathname: `/${name}`, query: [['list-type', '2']], region });
    expect('error' in answer ? answer.error : answer.status, `direct ListObjectsV2 ${name}`).toBe(200);
    const body = 'error' in answer ? '' : answer.body;
    return [...body.matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1]);
  };

  await lines.line(
    'Open Copy, open the destination bucket field → the object\'s bucket is chosen; the second bucket is offered with "US East (N. Virginia) us-east-1", the us-west-2 bucket with "US West (Oregon) us-west-2"',
    async () => {
      await openSource(page, bucket);
      const modal = await openChange(page, 'copy');
      await expect(triggerOf(destinationField(modal)), "the object's bucket chosen").toContainText(bucket);
      const buckets = await openSelect(destinationField(modal));
      await buckets.expectOption(second, 'US East (N. Virginia) us-east-1');
      await buckets.expectOption(west, 'US West (Oregon) us-west-2');
      await buckets.close();
      await modal.getByRole('button', { name: 'Cancel' }).click();
      await expect(modal).toBeHidden();
    },
  );

  await lines.line(
    "Choose the us-west-2 bucket, copy → the emulator's `ListObjectsV2` of that bucket holds the key",
    async () => {
      const westKey = 'west copy.txt';
      await openSource(page, bucket);
      const modal = await openChange(page, 'copy');
      await chooseDestination(modal, west);
      await modal.getByRole('textbox', { name: 'Destination key' }).fill(westKey);
      await modal.getByRole('button', { name: 'Copy object' }).click();
      await expect(page).toHaveURL(addressOf(objectAddress(west, westKey)));
      await expectFlash(page, 'success', 'Object copied.');
      expect(await keysIn(west, 'us-west-2'), 'the us-west-2 bucket, directly').toEqual([westKey]);
    },
  );

  await lines.line(
    "Choose the second bucket, delete it outside, copy → the emulator's refusal `NoSuchBucket` is shown, the dialog stays open with the bucket still chosen, and no bucket of the emulator holds a new copy",
    async () => {
      const goneKey = 'gone copy.txt';
      const before = {
        [bucket]: await objectKeysDirect(ctx, port, bucket),
        [destination]: await objectKeysDirect(ctx, port, destination),
        [west]: await keysIn(west, 'us-west-2'),
      };
      await openSource(page, bucket);
      const modal = await openChange(page, 'copy');
      await chooseDestination(modal, second);
      await modal.getByRole('textbox', { name: 'Destination key' }).fill(goneKey);
      await seeded.remove(second);
      await modal.getByRole('button', { name: 'Copy object' }).click();
      await expect(changeAlert(page), 'the refusal').toContainText('NoSuchBucket', { timeout: 30_000 });
      await expect(modal, 'the dialog').toBeVisible();
      await expect(triggerOf(destinationField(modal)), 'the bucket still chosen').toContainText(second);
      expect(
        {
          [bucket]: await objectKeysDirect(ctx, port, bucket),
          [destination]: await objectKeysDirect(ctx, port, destination),
          [west]: await keysIn(west, 'us-west-2'),
        },
        'the buckets of the check, directly',
      ).toEqual(before);
      const gone = await s3Direct(ctx, port, { method: 'GET', pathname: `/${second}`, query: [['list-type', '2']] });
      expect('error' in gone ? gone.error : gone.status, 'the deleted bucket, directly').toBe(404);
    },
  );

  lines.end();
});

test('studio.s3-rename-object-to-another-key', async ({ ctx, page }) => {
  const { bucket, port } = await seedSource(ctx, 'rename499');
  const key = 'next.txt';
  await openSource(page, bucket);
  async function confirmRename() {
    const modal = await openChange(page, 'rename');
    await modal.getByRole('textbox', { name: 'New key' }).fill(key);
    await modal.getByRole('button', { name: 'Rename object' }).click();
    await expect(modal.getByRole('textbox', { name: 'Enter original key to confirm' })).toBeVisible();
    return modal;
  }
  const cancelled = await confirmRename();
  await cancelled.getByRole('button', { name: 'Cancel' }).click();
  await expect(cancelled).toBeHidden();
  const keys = async () => (await listObjectsDirect(ctx, port, bucket)).objects.map((item) => item.key);
  expect(await keys()).toEqual([sourceKey]);
  const modal = await confirmRename();
  await modal.getByRole('textbox', { name: 'Enter original key to confirm' }).fill(sourceKey);
  await modal.getByRole('button', { name: 'Rename object' }).click();
  await expect(page).toHaveURL(addressOf(objectAddress(bucket, key)));
  await expectFlash(page, 'success', 'Object renamed.');
  await expect.poll(() => overviewValues(page), ACTION).toMatchObject({ Key: key });
  expect(await keys()).toEqual([key]);
  await verifyObject(ctx, port, bucket, key);
});

test('studio.s3-edit-object-properties-in-place', async ({ ctx, page }) => {
  const headers = {
    'cache-control': 'no-cache',
    'content-encoding': 'identity',
    'content-disposition': 'inline',
    'content-language': 'en',
    expires: 'Tue, 01 Jan 2030 00:00:00 GMT',
    'x-amz-website-redirect-location': '/home',
  };
  const { bucket, port } = await seedSource(ctx, 'edit499', { ...headers, 'x-amz-meta-drop': 'old' });
  const before = await headObjectDirect(ctx, port, bucket, sourceKey);
  expect(before).toMatchObject(headers);
  await openSource(page, bucket);
  let modal = await openChange(page, 'edit');
  await expect(metadataInput(page, 1, 1)).toHaveValue('drop');
  await page.locator(metadataEditor.findRow(1).findRemoveButton().toSelector()).click();
  await metadataInput(page, 1, 2).fill('qa');
  await page.locator(metadataEditor.findAddButton().toSelector()).click();
  await metadataInput(page, 2, 1).fill('purpose');
  await metadataInput(page, 2, 2).fill('test');
  async function save(type: string) {
    await modal.getByRole('button', { name: 'Save changes' }).click();
    await expect(modal).toBeHidden();
    await expectFlash(page, 'success', 'Object properties updated.');
    await expect.poll(() => overviewValues(page), ACTION).toMatchObject({ Key: sourceKey, 'Content type': type });
    await expect
      .poll(() => metadataRows(page), ACTION)
      .toEqual([
        ['owner', 'qa'],
        ['purpose', 'test'],
      ]);
    const head = await verifyObject(ctx, port, bucket, sourceKey, type, { owner: 'qa', purpose: 'test' });
    expect(head).toMatchObject(headers);
  }
  await save('text/plain');
  await page.locator(successItems.get(1).findDismissButton().toSelector()).click();
  await expect(page.locator(successItems.toSelector())).toHaveCount(0);
  modal = await openChange(page, 'edit');
  await modal.getByRole('textbox', { name: 'Content type' }).fill('text/markdown');
  await save('text/markdown');
});

test('studio.s3-copy-object-bucket-limit', async ({ ctx, page }) => {
  const { bucket, port, seeded } = await seedSource(ctx, 'quota499');
  const destination = bucket + '-full';
  const key = 'extra';
  await seeded.bucket(destination);
  await seeded.objects(
    destination,
    Array.from({ length: 1000 }, (_, n) => 'item-' + n),
    '',
  );
  await openSource(page, bucket);
  const modal = await openChange(page, 'copy');
  await chooseDestination(modal, destination);
  await modal.getByRole('textbox', { name: 'Destination key' }).fill(key);
  await modal.getByRole('button', { name: 'Copy object' }).click();
  await expect(changeAlert(page)).toContainText('ValidationException');
  await expect(changeAlert(page)).toContainText(
    `the bucket "${destination}" already holds the maximum of 1000 objects this emulator keeps per bucket; delete an object before copying "${key}" into it`,
  );
  expect(await getObjectDirect(ctx, port, bucket, sourceKey)).toEqual(Buffer.from(sourceBody));
  expect((await listObjectsDirect(ctx, port, destination, key)).objects).toEqual([]);
});

test('studio.s3-edit-object-after-source-removed', async ({ ctx, page }) => {
  const { bucket, port } = await seedSource(ctx, 'gone499');
  await openSource(page, bucket);
  const modal = await openChange(page, 'edit');
  await modal.getByRole('textbox', { name: 'Content type' }).fill('application/json');
  await deleteObjectDirect(ctx, port, bucket, sourceKey);
  await modal.getByRole('button', { name: 'Save changes' }).click();
  await expect(changeAlert(page)).toContainText('NoSuchKey');
  await expect(changeAlert(page)).toContainText('The specified key does not exist.');
  await expect(page.locator(successItems.toSelector())).toHaveCount(0);
  expect((await listObjectsDirect(ctx, port, bucket)).objects).toEqual([]);
});
