// "Create bucket" in the built app served by `bun run serve`, in front of a real engine started for that Studio and
// the run's emulator (test-criteria.md, issue 256, Flow checks; requirement R6, R9.3, R11.4): a bucket the form
// creates is in the emulator with every setting the form sent, what the form refuses creates nothing, and a double
// press, "Cancel" or leaving the form creates nothing more.
//
// `studio.s3-create-bucket-appears-in-the-emulator`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
//
// Each check names its buckets with its own prefix `<p>` and reads them back directly by name; a bucket the form may
// make is tracked by `Seeded` so it is emptied and removed when the check ends, whatever the check found. The page's
// requests to the engine are listened to (`EngineRecord`), never changed. Words and readers:
// `support/s3-bucket-page.ts`; direct calls and `Seeded`: `support/s3.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  BUCKETS_PATH,
  createdBucketDirect,
  CREATE,
  expectNames,
  filterFor,
  H1,
  listBucketsDirect,
  openList,
  screen,
  Seeded,
} from './services/s3/s3';
import {
  CREATE_H1,
  CREATE_PATH,
  createdItem,
  flashItem,
  form,
} from './services/s3/s3-bucket-page';

/** Waits for the bucket list after the form. */
async function expectList(page: Page): Promise<void> {
  await expect(page).toHaveURL(addressOf(BUCKETS_PATH));
  await expect(heading(page, H1), `the bucket list's h1 "${H1}"`).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.s3-create-bucket-appears-in-the-emulator', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'create-appears');
  const name = `${p}-plain`;
  const seeded = new Seeded(ctx, port, { listed: true });
  seeded.track(name);
  const f = form(page);

  await lines.line(
    'From the list, "Create bucket", type `<p>-plain`, "Create bucket" → the list is shown with "Bucket “<p>-plain” was created in the local emulator." and a row for it under the filter `<p>-plain`',
    async () => {
      await openList(page);
      await screen(page).action(CREATE).click(ACTION);
      await expect(page).toHaveURL(addressOf(CREATE_PATH));
      await expect(f.h1, `the form's h1 "${CREATE_H1}"`).toBeVisible();
      await f.name.fill(name, ACTION);
      await f.create.click(ACTION);
      await expectList(page);
      await expect(flashItem(page, createdItem(name)), `the flash item "${createdItem(name)}"`).toBeVisible();
      await filterFor(page, name);
      await expectNames(page, [name], `the rows under the filter ${name}`);
    },
  );

  await lines.line(
    'Directly: the bucket exists in `us-east-1` with ownership `BucketOwnerEnforced`, all four public access settings on, no versioning status, no tags, SSE-S3 and no Object Lock',
    async () => {
      const bucket = (await listBucketsDirect(ctx, port, name)).find((b) => b.name === name);
      expect(bucket, `a direct ListBuckets lists ${name}`).toBeDefined();
      expect(bucket?.region, `the Region of ${name}`).toBe('us-east-1');
      const props = await createdBucketDirect(ctx, port, name);
      ctx.log(`direct properties of ${name}: ${JSON.stringify(props)}`);
      expect(props.ownership, 'ownership').toBe('BucketOwnerEnforced');
      expect(props.publicAccessBlock, 'the public access settings').toEqual({
        BlockPublicAcls: true,
        IgnorePublicAcls: true,
        BlockPublicPolicy: true,
        RestrictPublicBuckets: true,
      });
      expect(props.versioning, 'the versioning status').toBeNull();
      expect(props.tags, 'the tags').toBeNull();
      expect(props.encryption?.algorithm, 'the default encryption').toBe('AES256');
      expect(props.objectLock, 'Object Lock').toBeNull();
    },
  );

  await lines.line('Dismiss the flash item → it is gone', async () => {
    const item = flashItem(page, createdItem(name));
    await expect(item, `the flash item "${createdItem(name)}"`).toBeVisible();
    await item.getByRole('button', { name: 'Dismiss', exact: true }).click(ACTION);
    await expect(item, 'the dismissed item').toHaveCount(0);
  });

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
