

import { expect, test } from './support';
import { ACTION } from './support/frame';
import {
  metadataEditor,
  metadataInput,
  metadataRows,
  overviewValues,
  openChange,
  openSource,
  seedSource,
  sourceKey,
  successItems,
  verifyObject,
} from './services/s3/object-changes';
import { expectFlash } from './services/s3/s3-bucket-actions';
import { headObjectDirect } from './services/s3/s3-object-page';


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
