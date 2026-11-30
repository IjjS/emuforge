// The S3 bucket list's states in the built app served by `bun run serve`, in front of a real engine and a real
// emulator (test-criteria.md, issue 56, Flow checks; requirement R4, R7): an emulator without buckets, pages that
// follow the emulator's tokens, the emulator stopped and started again, the engine stopped and started again, and
// the loading state while the list's request is held back.
//
// `studio.s3-bucket-list-follows-emulator-stop-and-restart`, `studio.s3-bucket-list-says-when-the-engine-stops-answering`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
//
// The checks that need the whole list (empty, paging, restart) start their own emulator; the others make their
// buckets on the run's emulator with their own prefix `<p>` and compare under the filter `<p>`. "Within two
// connection checks" is the emulator line's bound (`LINE_CHANGE_BOUND_MS`). The loading check holds the request in
// the browser (`ListBucketsHold`); nothing answers it but the engine. Words and readers: `support/s3.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { connectedAt, engineNotAnswering, expectLine, LINE_CHANGE_BOUND_MS, notStartedOn } from './support/aws-area';
import { ACTION, expectHome } from './support/frame';
import { markPage, stillSamePage } from './support/home';
import { Lines } from './support/lines';
import { appeared, checkPrefix, watchText } from './support/service-screens';
import {
  bucketNamesDirect,
  expectNames,
  filterFor,
  NO_BUCKETS,
  NOT_READ,
  openList,
  REFRESH,
  RETRY,
  screen,
  Seeded,
  shownNames,
} from './services/s3/s3';

/** The emulator line's "Connection status" link, here the one inside the table. */
const CONNECTION_STATUS = 'Connection status';

/** How long a screen may take to read again by itself once the connection is back: the line's bound, twice. */
const BACK_BOUND_MS = 2 * LINE_CHANGE_BOUND_MS;

/** The failure state's parts inside the table: its status text, "The bucket list could not be read." and "Retry". */
async function expectFailure(page: Page, status: RegExp, withConnectionStatus: boolean): Promise<void> {
  const table = screen(page).table;
  await expect(table.getByText(status), `the table shows ${String(status)}`).toBeVisible({
    timeout: LINE_CHANGE_BOUND_MS,
  });
  await expect(table.getByText(NOT_READ, { exact: true }), `"${NOT_READ}"`).toBeVisible();
  await expect(table.getByRole('button', { name: RETRY, exact: true }), `"${RETRY}"`).toBeVisible();
  if (withConnectionStatus) {
    await expect(
      table.getByRole('link', { name: CONNECTION_STATUS, exact: true }),
      `"${CONNECTION_STATUS}"`,
    ).toBeVisible();
  }
}

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.s3-bucket-list-follows-emulator-stop-and-restart', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const port = emulator.port;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'restart');
  const kept = `${p}-kept`;
  const seeded = new Seeded(ctx, port);
  await seeded.bucket(kept);
  const s = screen(page);

  await openList(page);
  await expectNames(page, [kept], 'the rows before the emulator stops');
  await markPage(page);

  await lines.line(
    'Stop the emulator and choose "Refresh Buckets" → within two connection checks the table shows "Not started on port `<port>`", as the emulator line does, with "The bucket list could not be read.", "Connection status" and "Retry"; the bucket\'s row is gone',
    async () => {
      await emulator.stop();
      await s.action(REFRESH).click(ACTION);
      await expectFailure(page, notStartedOn(port), true);
      await expectLine(page, notStartedOn(port));
      expect(await shownNames(page), "the bucket's row").toEqual([]);
      await expect(s.table.getByText(kept, { exact: true })).toHaveCount(0);
    },
  );

  await lines.line('"Connection status" → Home; Back → the same state', async () => {
    await s.table.getByRole('link', { name: CONNECTION_STATUS, exact: true }).click(ACTION);
    await expectHome(page);
    await page.goBack();
    await expect(s.h1).toBeVisible();
    await expectFailure(page, notStartedOn(port), true);
    expect(await shownNames(page), "the bucket's row").toEqual([]);
  });

  await lines.line(
    'Start an emulator on the same port → without a reload and without any action the table shows "No buckets" (the restarted emulator holds none, as a direct `ListBuckets` confirms) and never the earlier bucket',
    async () => {
      await watchText(page, kept);
      await emulator.startAgain();
      await expect(s.empty.getByText(NO_BUCKETS, { exact: true }), `"${NO_BUCKETS}" by itself`).toBeVisible({
        timeout: BACK_BOUND_MS,
      });
      expect(await bucketNamesDirect(ctx, port), 'a direct ListBuckets of the restarted emulator').toEqual([]);
      expect(await appeared(page, kept), `${kept} appeared after the restart`).toBe(false);
      expect(await stillSamePage(page), 'the document was not reloaded').toBe(true);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

test('studio.s3-bucket-list-says-when-the-engine-stops-answering', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const engine = stack.engine;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'engine');
  const seeded = new Seeded(ctx, port);
  await seeded.bucket(`${p}-a`);
  const s = screen(page);
  let running = true;

  await openList(page);
  await filterFor(page, p);
  await expectNames(page, [`${p}-a`], 'the rows under the filter <p>');
  await markPage(page);

  await lines.line(
    'Stop the engine and choose "Refresh Buckets" → within two connection checks the table shows "The EmuForge engine at `<engine origin>` is not answering", as the emulator line does, with "The bucket list could not be read." and "Retry"',
    async () => {
      await engine.stop();
      running = false;
      await s.action(REFRESH).click(ACTION);
      await expectFailure(page, engineNotAnswering(engine.url), false);
      await expectLine(page, engineNotAnswering(engine.url));
    },
  );

  await lines.line(
    'Start the engine again → without a reload the rows return (the filter `<p>` lists what a direct `ListBuckets` returns)',
    async () => {
      if (running) await engine.stop();
      await engine.startAgain();
      await expectLine(page, connectedAt(port));
      const direct = await bucketNamesDirect(ctx, port, p);
      if ((await s.filter.inputValue(ACTION)) !== p) await filterFor(page, p);
      await expectNames(page, direct, 'the rows under the filter <p> once the engine answers', BACK_BOUND_MS);
      expect(await stillSamePage(page), 'the document was not reloaded').toBe(true);
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------
