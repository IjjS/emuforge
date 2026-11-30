
import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import {
  connectedAt,
  connectionStatusLink,
  currentCrumb,
  expectLine,
  LINE_CHANGE_BOUND_MS,
  notStartedOn,
} from './support/aws-area';
import {
  contentStopProblems,
  pressTab,
} from './support/focus';
import {
  ACTION,
  addressOf,
  expectHome,
  heading,
} from './support/frame';
import { markPage, stillSamePage } from './support/home';
import { Lines } from './support/lines';
import {
  action,
  expectNoScreenPart,
  expectPath,
  GO_HOME,
  goTo,
  NO_SCREEN_PART_H1,
  PART_SERVICES,
  partShown,
} from './support/no-screen-part';
import { expectLanding, landingPart } from './support/aws-landing';
import {
  H1 as BUCKETS_H1,
  NO_BUCKETS,
  screen,
} from './services/s3/s3';

const S3 = PART_SERVICES.s3;

/** The first action under S3 (R4.7): to the landing page, named by the service's crumb (issue 699, R4.1). */
const GO_TO_S3 = goTo(S3.crumb);

/**
 * A path of S3 that is no part: no screen matches it and it is no entry's path, so it opens the generic page. Until
 * issue 650 the checks opened `/aws/s3/directory-buckets` for it, which is the page of the entry "Directory buckets"
 * again (design.md, D6 B; `aws-service-entries.spec.ts` reads that page).
 */
const NO_SUCH_PART_PATH = '/aws/s3/no-such-part';

/** Waits for the bucket list at `at` (`/aws/s3/buckets`; `/aws/s3` is the landing page, issue 699), read: its `h1`. */
async function expectBucketList(page: Page, at: string): Promise<void> {
  await expect(page).toHaveURL(addressOf(at));
  await expect(heading(page, BUCKETS_H1), `the bucket list's h1 "${BUCKETS_H1}"`).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

test('studio.aws-no-screen-part-follows-emulator-stop-and-start', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const port = emulator.port;
  const lines = new Lines(ctx);

  /** Opens the page at `/aws/s3/no-such-part` and waits for it and for the line to read `status`. */
  async function openPart(status: RegExp): Promise<void> {
    await page.goto(NO_SUCH_PART_PATH);
    await expectNoScreenPart(page, S3.label, NO_SUCH_PART_PATH);
    await expectPath(page, NO_SUCH_PART_PATH);
    await expectLine(page, status, LINE_CHANGE_BOUND_MS * 2);
  }

  /** What the page shows of its own while the emulator runs: the expectation for every state. */
  const expected = {
    h1: NO_SCREEN_PART_H1,
    statement: true,
    path: NO_SUCH_PART_PATH,
    sentence: true,
    actions: [GO_TO_S3, GO_HOME],
  };

  await lines.line(
    'Open `/aws/s3/no-such-part` with the emulator running → the line reads "Connected at `<endpoint>`" and the changed page is shown',
    async () => {
      await openPart(connectedAt(port));
      expect(await partShown(page, S3.label), 'the page while connected').toEqual(expected);
    },
  );

  await lines.line(
    'Stop the emulator → within two connection checks the line reads "Not started on port `<port>`" with the link "Connection status"; the `h1`, statement, path, sentence and both actions are unchanged',
    async () => {
      await openPart(connectedAt(port));
      await emulator.stop();
      await expectLine(page, notStartedOn(port));
      await expect(connectionStatusLink(page), 'the line\'s "Connection status"').toBeVisible();
      expect(await partShown(page, S3.label), 'the page with the emulator stopped').toEqual(expected);
    },
  );

  await lines.line(
    'In that state, Tab through the content → "Connection status" comes before "Go to S3"; "Connection status" → Home; Back → the changed page in the same state',
    async () => {
      await emulator.stop();
      await openPart(notStartedOn(port));
      await expect(currentCrumb(page), 'the current-page crumb').toHaveText(NO_SCREEN_PART_H1);
      await currentCrumb(page).focus(ACTION);
      const first = await pressTab(page);
      expect(contentStopProblems(first, 'Connection status'), 'the next Tab reaches "Connection status"').toEqual([]);
      const second = await pressTab(page);
      expect(contentStopProblems(second, GO_TO_S3), `the Tab after reaches "${GO_TO_S3}"`).toEqual([]);
      await connectionStatusLink(page).click(ACTION);
      await expectHome(page);
      await page.goBack();
      await expectNoScreenPart(page, S3.label, NO_SUCH_PART_PATH);
      await expectLine(page, notStartedOn(port));
      expect(await partShown(page, S3.label), 'the page after Back').toEqual(expected);
    },
  );

  await lines.line(
    'Start an emulator on the same port → without a reload the line reads "Connected at `<endpoint>`", the page unchanged; "Go to S3" → the landing page; "General purpose buckets" on it → the bucket list reading "No buckets"',
    async () => {
      await emulator.stop();
      await openPart(notStartedOn(port));
      await markPage(page);
      await emulator.startAgain();
      await expectLine(page, connectedAt(port), LINE_CHANGE_BOUND_MS * 2);
      expect(await stillSamePage(page), 'no reload').toBe(true);
      expect(await partShown(page, S3.label), 'the page after the start').toEqual(expected);
      await action(page, GO_TO_S3).click(ACTION);
      await expectLanding(page, S3.route, S3.label);
      await landingPart(page, '/aws/s3/buckets').click(ACTION);
      await expectBucketList(page, '/aws/s3/buckets');
      await expect(screen(page).empty.getByText(NO_BUCKETS, { exact: true }), `"${NO_BUCKETS}"`).toBeVisible();
    },
  );

  lines.end();
});
