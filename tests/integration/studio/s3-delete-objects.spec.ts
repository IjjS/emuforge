// Deleting objects and folders (issue 480, task 4) from the Objects tab and an object's page, in the built app served
// by `bun run serve`, in front of a real engine and the run's emulator (test-criteria.md, Integration).
//
// `studio.s3-delete-objects-and-folders`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
//
// "The test's client" is the check's own signed requests to the emulator. Every bucket carries the check's prefix
// `<p>`. Words, readers and direct calls of the dialog and the page: `services/s3/s3-object-page.ts`; of the Objects
// tab: `services/s3/s3-objects.ts`; `Seeded`, `objectKeysDirect`, `objectVersionsDirect`: `services/s3/s3.ts`.

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import { objectKeysDirect, Seeded } from './services/s3/s3';
import { flashTexts, openObjectsTab } from './services/s3/s3-bucket-page';
import {
  CONFIRM_WORD,
  deleteDialog,
  deletedText,
  objectAddress,
  objectPage,
  OVERVIEW,
  rowCheckbox,
} from './services/s3/s3-object-page';
import { expectKeys, objectsAddress, objectsTab } from './services/s3/s3-objects';

test('studio.s3-delete-objects-and-folders', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'delete-objects');
  const name = `${p}-del`;
  const seeded = new Seeded(ctx, port, { listed: true });
  await seeded.bucket(name);
  for (const key of ['keep.txt', 'a.txt', 'tmp/1.txt', 'tmp/2.txt']) await seeded.object(name, key, `body of ${key}`);
  const dialog = deleteDialog(page);

  await lines.line(
    'Select `a.txt` and `tmp/`, "Delete" → the dialog reads "Delete 1 object and 1 folder?"; "Delete" is unavailable until `delete` is typed; then → "Deleted 3 objects." and only `keep.txt` is a row; the emulator holds only `keep.txt`',
    async () => {
      await openObjectsTab(page, name);
      await expectKeys(page, ['tmp/', 'a.txt', 'keep.txt'], 'the rows at the root');
      await rowCheckbox(page, 'a.txt').check(ACTION);
      await rowCheckbox(page, 'tmp/').check(ACTION);
      await objectsTab(page).table.getByRole('button', { name: 'Delete', exact: true }).click(ACTION);
      await expect(dialog.dialog.getByText('Delete 1 object and 1 folder?', { exact: true })).toBeVisible(ACTION);
      await expect(dialog.delete, '"Delete" before the word is typed').toBeDisabled();
      await dialog.confirm.fill('delet');
      await expect(dialog.delete, '"Delete" with "delet" typed').toBeDisabled();
      await dialog.confirm.fill(CONFIRM_WORD);
      await expect(dialog.delete, '"Delete" with "delete" typed').toBeEnabled();
      await dialog.delete.click(ACTION);
      await expect.poll(() => flashTexts(page), { message: 'the flash', ...ACTION }).toContain(deletedText(3));
      await expectKeys(page, ['keep.txt'], 'the rows after the deletion');
      expect(await objectKeysDirect(ctx, port, name), `a direct ListObjectsV2 of ${name}`).toEqual(['keep.txt']);
    },
  );

  await lines.line(
    'Open `keep.txt`\'s page, "Delete", type `delete` → back on the Objects tab at the root, empty; the emulator holds no key',
    async () => {
      await page.goto(objectAddress(name, 'keep.txt'));
      await expect(objectPage(page).section(OVERVIEW), `"${OVERVIEW}"`).toBeVisible(ACTION);
      await objectPage(page).delete.click(ACTION);
      await dialog.confirm.fill(CONFIRM_WORD);
      await dialog.delete.click(ACTION);
      await expect(page).toHaveURL(addressOf(objectsAddress(name)));
      await expect(objectsTab(page).table.getByText('No objects', { exact: true })).toBeVisible(ACTION);
      await expectKeys(page, [], 'no row');
      expect(await objectKeysDirect(ctx, port, name), `a direct ListObjectsV2 of ${name}`).toEqual([]);
    },
  );

  lines.end();
});
