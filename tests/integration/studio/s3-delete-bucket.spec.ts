// "Delete bucket" in the built app served by `bun run serve`, in front of a real engine started for that Studio and
// the run's emulator (test-criteria.md, issue 256, Flow checks; requirement R7, R9.5): an empty bucket is deleted once
// its name is typed, "Cancel" deletes nothing, and a bucket that holds anything is not deleted.
//
// `studio.s3-delete-bucket-removes-the-bucket`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
//
// Each check names its buckets with its own prefix `<p>` and reads them back directly by name; every bucket is made
// by `Seeded`, so whatever the page did, it is emptied and removed when the check ends. Words and readers:
// `support/s3-bucket-actions.ts`; direct calls and `Seeded`: `support/s3.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { connectedAt, emulatorLine, endpointPattern, expectLine } from './support/aws-area';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  BUCKETS_PATH,
  bucketNamesDirect,
  DELETE,
  expectNames,
  filterFor,
  H1,
  openList,
  screen,
  Seeded,
} from './services/s3/s3';
import {
  DELETE_H1,
  deletedItem,
  deletePage,
  deletePath,
  deleteSentence,
  expectFlash,
  expectPageShows,
  NOT_EMPTY,
  openDeletePage,
} from './services/s3/s3-bucket-actions';

/** Waits for the bucket list. */
async function expectList(page: Page): Promise<void> {
  await expect(page).toHaveURL(addressOf(BUCKETS_PATH));
  await expect(heading(page, H1), `the bucket list's h1 "${H1}"`).toBeVisible();
}

/** Waits for the delete page of a bucket that holds nothing: its field shown, no alert. */
async function expectEmptyBucketForm(page: Page): Promise<void> {
  const d = deletePage(page);
  await expect(d.field, 'the confirmation field').toBeVisible();
  await expect(d.alert, `the alert "${NOT_EMPTY}"`).toHaveCount(0);
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.s3-delete-bucket-removes-the-bucket', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'delete-removes');
  const [first, second, kept] = [`${p}-first`, `${p}-second`, `${p}-kept`];
  const seeded = new Seeded(ctx, port, { listed: true });
  for (const name of [first, second, kept]) await seeded.bucket(name);
  const d = deletePage(page);

  /** Waits for the list with the flash item of `name`'s deletion and no row for it, and checks it is gone. */
  async function expectDeleted(name: string): Promise<void> {
    await expectList(page);
    await expectFlash(page, 'success', deletedItem(name));
    await filterFor(page, name);
    await expectNames(page, [], `the rows under the filter ${name}`);
    expect(await bucketNamesDirect(ctx, port, name), `a direct ListBuckets under ${name}`).not.toContain(name);
  }

  await lines.line(
    'With an empty bucket made directly, select it in the list, "Delete" → the delete page with the bucket\'s name in its sentence and the endpoint the emulator line shows; "Delete bucket" is disabled',
    async () => {
      await openList(page);
      await filterFor(page, first);
      await expectNames(page, [first], `the rows under the filter ${first}`);
      await screen(page).radio(first).check(ACTION);
      await screen(page).action(DELETE).click(ACTION);
      await expect(page).toHaveURL(addressOf(deletePath(first)));
      await expect(d.h1, `the delete page's h1 "${DELETE_H1}"`).toBeVisible();
      await expectLine(page, connectedAt(port));
      await expect(emulatorLine(page)).toContainText(new RegExp(endpointPattern(port)));
      await expectPageShows(page, deleteSentence(first, port), 'the sentence names the bucket and the endpoint');
      await expectEmptyBucketForm(page);
      await expect(d.delete, '"Delete bucket" before the name is typed').toBeDisabled();
    },
  );

  await lines.line(
    'Type the name without its last character → still disabled; complete it → enabled; "Delete bucket" → the list with "Bucket “<name>” was deleted from the local emulator." and no row for it; a direct `ListBuckets` does not return it',
    async () => {
      await openDeletePage(page, first);
      await expectEmptyBucketForm(page);
      await d.field.fill(first.slice(0, -1), ACTION);
      await expect(d.delete, '"Delete bucket" with the name one character short').toBeDisabled();
      await d.field.fill(first, ACTION);
      await expect(d.delete, '"Delete bucket" with the name typed').toBeEnabled();
      await d.delete.click(ACTION);
      await expectDeleted(first);
    },
  );

  await lines.line('With another empty bucket, type the name and press Enter → the same', async () => {
    await openDeletePage(page, second);
    await expectEmptyBucketForm(page);
    await d.field.fill(second, ACTION);
    await d.field.press('Enter', ACTION);
    await expectDeleted(second);
  });

  await lines.line('On the delete page, "Cancel" → the list, and the bucket still exists directly', async () => {
    await openDeletePage(page, kept);
    await expectEmptyBucketForm(page);
    await d.cancel.click(ACTION);
    await expectList(page);
    expect(await bucketNamesDirect(ctx, port, kept), `a direct ListBuckets under ${kept}`).toContain(kept);
  });

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------
