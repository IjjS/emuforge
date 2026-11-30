// The S3 bucket list in the built app served by `bun run serve`, in front of a real engine started for that Studio
// and the run's emulator (test-criteria.md, issue 56, Flow checks; requirement R3 to R8): what the emulator holds,
// read again on every opening and refresh, the filter, the actions and where they lead, "Copy ARN", the help panel
// and the notice.
//
// `studio.s3-bucket-list-shows-what-the-emulator-holds`.
// (Issue 731 removed the file's other checks: request checks and unit tests hold what they held.)
//
// Other checks make buckets on the run's emulator at the same time, so each check names its buckets with its own
// prefix `<p>` and compares the screen with a direct `ListBuckets` under the filter `<p>`. Words and readers:
// `support/s3.ts`.
//
// Issue 467 rewrote one step of `studio.s3-bucket-list-shows-what-the-emulator-holds` (its test-criteria.md, "Flow
// checks, changed"; requirement R9, rule 1): what the notice, the description and the page say of where the buckets
// are. Readers of those: `support/screen-rules.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { connectedAt, crumbs, endpointPattern, expectLine } from './support/aws-area';
import { expectLanding, landingPart } from './support/aws-landing';
import { ACTION, addressOf, heading, providersSection, SIDE_NAVIGATION, SIDE_NAVIGATION_ACTIVE } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, creationDateText, SEOUL } from './support/service-screens';
import {
  BUCKETS_PATH,
  bucketNamesDirect,
  CRUMBS,
  expectNames,
  FILTER,
  filterFor,
  H1,
  listBucketsDirect,
  NAV_GENERAL,
  NAV_HEADER,
  NOTICE,
  regionText,
  S3_PATH,
  screen,
  Seeded,
  SERVICE_LABEL,
  shownRows,
  TABLE_TITLE,
} from './services/s3/s3';
import {
  HEADER,
  headerDescriptions,
  NOTICE_BODY,
  noticeBody,
  pageHeader,
  textsBetween,
  timesOnPage,
} from './support/screen-rules';

/** The side navigation as shown: every link's text in order, and the current one(s). */
async function navigation(page: Page): Promise<{ links: string[]; current: string[] }> {
  const nav = page.locator(SIDE_NAVIGATION);
  const norm = (texts: string[]) => texts.map((t) => t.replace(/\s+/g, ' ').trim());
  return {
    links: norm(await nav.getByRole('link').allInnerTexts()),
    current: norm(await page.locator(SIDE_NAVIGATION_ACTIVE).allInnerTexts()),
  };
}

/** The bucket list's frame at `path`: the address, the `h1` and the table's title. */
async function expectListAt(page: Page, path: string): Promise<void> {
  await expect(page).toHaveURL(addressOf(path));
  await expect(heading(page, H1), `the h1 "${H1}"`).toBeVisible();
  await expect(screen(page).title, `the table's title "${TABLE_TITLE}"`).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------------

test.describe(() => {
  // The date line reads "Creation date" in the zone the check sets on its browser context.
  test.use({ timezoneId: SEOUL.timeZone });

  test('studio.s3-bucket-list-shows-what-the-emulator-holds', async ({ ctx, page }) => {
    const stack = await startStack(ctx);
    const port = stack.emulatorPort;
    const lines = new Lines(ctx);
    const p = checkPrefix(ctx, 'shows');
    const seeded = new Seeded(ctx, port, { listed: true });
    await seeded.bucket(`${p}-a`);
    await seeded.bucket(`${p}-b`, 'ap-northeast-2');
    await seeded.bucket(`${p}-c`);

    await lines.line(
      'With three buckets `<p>-…` made directly, one of them in `ap-northeast-2`, open `/` and choose "Amazon Simple Storage Service" → the address is `/aws/s3`, the landing page; "General purpose buckets" on it → the address is `/aws/s3/buckets`, the `h1` is "Buckets", the crumbs are "EmuForge", "AWS", "S3", "Buckets", and the side navigation\'s link "General purpose buckets" is current',
      async () => {
        await page.goto('/');
        await providersSection(page).getByRole('link', { name: SERVICE_LABEL, exact: true }).click(ACTION);
        await expectLanding(page, S3_PATH, SERVICE_LABEL);
        await landingPart(page, BUCKETS_PATH).click(ACTION);
        await expect(page).toHaveURL(addressOf(BUCKETS_PATH));
        await expect(heading(page, H1), `the h1 "${H1}"`).toBeVisible();
        await expect.poll(() => crumbs(page), { message: 'the crumbs' }).toEqual(CRUMBS);
        await expect
          .poll(async () => (await navigation(page)).current, { message: 'the current link' })
          .toEqual([NAV_GENERAL]);
      },
    );

    await lines.line(
      'Type `<p>` into "Find buckets by name" → the rows\' names, in order, equal the names a direct `ListBuckets` with that prefix returns',
      async () => {
        await filterFor(page, p);
        const direct = await bucketNamesDirect(ctx, port, p);
        expect(direct, 'a direct ListBuckets with the prefix lists the three buckets').toEqual([
          `${p}-a`,
          `${p}-b`,
          `${p}-c`,
        ]);
        await expectNames(page, direct, 'the rows under the filter <p>');
      },
    );

    await lines.line(
      'Each of those rows → its "AWS Region" is the Region name and the code the direct answer gives for that bucket, and its "Creation date" is that answer\'s date in the form of R4.2 in the zone the check sets on its browser context, Asia/Seoul, ending "(UTC+09:00)"',
      async () => {
        const direct = await listBucketsDirect(ctx, port, p);
        ctx.log(
          `direct: ${JSON.stringify(direct.map((b) => ({ name: b.name, region: b.region, date: b.creationDate })))}`,
        );
        expect(direct.find((b) => b.name === `${p}-b`)?.region, 'the direct answer puts <p>-b in ap-northeast-2').toBe(
          'ap-northeast-2',
        );
        const expected = direct.map((b) => ({
          name: b.name,
          region: regionText(b.region),
          date: creationDateText(b.creationDate, SEOUL),
        }));
        await expect
          .poll(() => shownRows(page), { message: 'the rows: name, AWS Region, Creation date' })
          .toEqual(expected);
        for (const row of expected) expect(row.date.endsWith('(UTC+09:00)'), `${row.date}`).toBe(true);
      },
    );

    await lines.line(
      'Open `/aws/s3/buckets` directly, then reload → the same screen both times, the address unchanged',
      async () => {
        await page.goto(BUCKETS_PATH);
        await expectListAt(page, BUCKETS_PATH);
        await page.reload();
        await expectListAt(page, BUCKETS_PATH);
      },
    );

    // Issue 467 (requirement R9, rule 1) replaced "the notice reads …, and the description names the same endpoint"
    // with the notice's body of R3, nothing between the `h1` and the table's controls, and the endpoint drawn once.
    await lines.line(
      'On the screen → the side navigation has the header "Amazon S3" and the link "General purpose buckets" (current); the emulator line reads "Connected at `<endpoint>`"; the notice reads "These buckets are in your local emulator" with the body "They are not in an AWS account. EmuForge Studio is a stand-alone local tool, not an AWS feature."; nothing stands between the `h1` and the table\'s controls; the endpoint the emulator line shows is on the page once',
      async () => {
        await expectListAt(page, BUCKETS_PATH);
        // Issue 650 (design.md, D6 A): the navigation holds every entry of S3, so the header and this link are
        // among its links; that it holds every entry and nothing else is `studio.aws-entries-navigation-holds-…`.
        await expect
          .poll(() => navigation(page), { message: 'the side navigation' })
          .toEqual({ links: expect.arrayContaining([NAV_HEADER, NAV_GENERAL]), current: [NAV_GENERAL] });
        await expectLine(page, connectedAt(port));
        await expect(screen(page).notice, `the notice "${NOTICE}"`).toBeVisible();
        const s = screen(page);
        await expect(s.filter, `the table's filter "${FILTER}"`).toBeVisible();
        const header = await pageHeader(page);
        const descriptions = await headerDescriptions(page);
        // From the bottom of the h1's header row to the top of the filter and the preferences: the table's own
        // header (its title, counter, Info and actions) are the page's controls, anything else stands
        // between.
        const h1Header = page.locator(HEADER).filter({ has: page.getByRole('heading', { level: 1 }) });
        const between = await textsBetween(page, h1Header, [s.filter, s.preferences]);
        ctx.log(
          `the h1's header ${JSON.stringify(header)}; the descriptions in the main ${JSON.stringify(descriptions)}; the texts between the h1 and the table's controls ${JSON.stringify(between)}`,
        );
        expect(
          { description: header?.description ?? null, descriptions, between },
          "the description under the h1, and what stands between the h1 and the table's controls",
        ).toEqual({ description: null, descriptions: [], between: [] });
        await expect.poll(() => noticeBody(page), { message: "the notice's body" }).toBe(NOTICE_BODY);
        expect(
          await timesOnPage(page, endpointPattern(port)),
          `how often https://127.0.0.1:${String(port)} is on the page`,
        ).toBe(1);
      },
    );

    lines.end();
  });
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
