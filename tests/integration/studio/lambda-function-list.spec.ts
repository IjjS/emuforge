// The Lambda function list ("Event Functions") in the built app served by `bun run serve`, in front of a real engine
// started for that Studio and the run's emulator (test-criteria.md, issue 84, Flow checks; requirement R4, R6.1, R8):
// what the emulator holds.
//
// `studio.lambda-function-list-shows-what-the-emulator-holds`, the core scenario "listing" of Lambda. Issue 730 left
// it alone of this file's checks: the list's requests are held by `lambda-functions.requests.spec.ts`, and what the
// page does with their answers by Studio's unit tests.
//
// Issue 467 rewrote one step of `studio.lambda-function-list-shows-what-the-emulator-holds` (its test-criteria.md,
// "Flow checks, changed"; requirement R9, rule 1): what the notice, the `h1`'s description and the page say of where
// the functions are. Readers of those: `support/screen-rules.ts`.
//
// Other checks make functions on the run's emulator at the same time, so each check names its functions with its own
// prefix `<p>` and compares the screen with a direct `ListFunctions` under the filter `<p>`. Words and readers:
// `support/lambda-list.ts`; direct calls and the functions a check makes: `support/lambda.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { connectedAt, crumbs, endpointPattern, expectLine } from './support/aws-area';
import { expectLanding } from './support/aws-landing';
import { ACTION, addressOf } from './support/frame';
import {
  endpointOf,
  LambdaSeeded,
  listFunctionsDirect,
} from './services/lambda/lambda';
import {
  applyFilter,
  CRUMBS,
  expectedRow,
  FUNCTIONS_PATH,
  H1,
  LAMBDA_PATH,
  LIST_DESCRIPTION,
  listHeading,
  openList,
  screen,
  SERVICE_LABEL,
  shownRows,
} from './services/lambda/lambda-list';
import { Lines } from './support/lines';
import { checkPrefix, SEOUL } from './support/service-screens';
import { NOTICE_BODY, noticeBody, pageHeader, timesOnPage } from './support/screen-rules';

/** The list's frame at `path`: the address and the `h1` "Event Functions". */
async function expectListAt(page: Page, path: string): Promise<void> {
  await expect(page).toHaveURL(addressOf(path));
  await expect(listHeading(page), `the h1 "${H1}"`).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------------

test.describe(() => {
  // "Last modified" is written in the zone the check sets on its browser context.
  test.use({ timezoneId: SEOUL.timeZone });

  test('studio.lambda-function-list-shows-what-the-emulator-holds', async ({ ctx, page }) => {
    const stack = await startStack(ctx);
    const port = stack.emulatorPort;
    const lines = new Lines(ctx);
    const p = checkPrefix(ctx, 'lfl-shows');
    const seeded = new LambdaSeeded(ctx, port, p);
    await seeded.function(`${p}-node`, {
      runtime: 'nodejs22.x',
      description: `Made by ${p} for the list`,
    });
    await seeded.function(`${p}-py`, {
      runtime: 'python3.13',
      architecture: 'arm64',
    });
    await seeded.function(`${p}-durable`, { durable: true });
    const s = screen(page);

    await lines.line(
      'With three functions made directly (one `nodejs22.x` with a description, one `python3.13` on `arm64`, one durable), apply the filter `<p>` → three rows in the order a direct `ListFunctions` returns them, each with the name, description, package type, runtime name, type ("Durable" for the third, "Standard" for the others) and last modified time that the direct answer gives',
      async () => {
        await openList(page);
        await applyFilter(page, p);
        const direct = await listFunctionsDirect(ctx, port, p);
        ctx.log(
          `direct: ${JSON.stringify(direct.map((f) => ({ name: f.FunctionName, description: f.Description, packageType: f.PackageType, runtime: f.Runtime, durable: f.DurableConfig !== undefined, lastModified: f.LastModified })))}`,
        );
        expect(
          [...direct.map((f) => f.FunctionName)].sort(),
          'a direct ListFunctions lists the three functions',
        ).toEqual([`${p}-durable`, `${p}-node`, `${p}-py`]);
        expect(
          direct.find((f) => f.FunctionName === `${p}-durable`)?.DurableConfig,
          'the direct answer carries DurableConfig for the durable function',
        ).toBeDefined();
        const expected = direct.map((f) => expectedRow(f, SEOUL));
        await expect
          .poll(() => shownRows(page), {
            message: 'the rows: name, description, package type, runtime, type, last modified',
          })
          .toEqual(expected);
        expect(
          expected.map((r) => r.type),
          'the types of the rows in the direct order',
        ).toEqual(direct.map((f) => (f.FunctionName === `${p}-durable` ? 'Durable' : 'Standard')));
      },
    );

    // Issue 467 (requirement R9, rule 1) replaced "the notice … names the endpoint the emulator line shows" with the
    // notice's body of R3, the description under the `h1` and the endpoint drawn once.
    await lines.line(
      'The crumbs read EmuForge, AWS, Lambda, Event Functions; the notice reads "These functions are in your local emulator" with the body of R3; under the `h1`: "The filter matches the start of a name and is case-sensitive."; the endpoint the emulator line shows is on the page once; closing the notice and choosing the (i) control brings it back',
      async () => {
        await expectListAt(page, FUNCTIONS_PATH);
        await expect.poll(() => crumbs(page), { message: 'the crumbs' }).toEqual(CRUMBS);
        await expectLine(page, connectedAt(port));
        await expect(s.notice, 'the notice').toBeVisible();
        await expect.poll(() => noticeBody(page), { message: "the notice's body" }).toBe(NOTICE_BODY);
        await expect
          .poll(async () => (await pageHeader(page))?.description ?? null, { message: 'the description under the h1' })
          .toBe(LIST_DESCRIPTION);
        expect(await timesOnPage(page, endpointPattern(port)), `how often ${endpointOf(port)} is on the page`).toBe(1);
        await s.noticeClose.click(ACTION);
        await expect(s.notice, 'the notice once closed').toHaveCount(0);
        await s.about.click(ACTION);
        await expect(s.notice, 'the notice once the (i) control is chosen').toBeVisible();
        await expect.poll(() => noticeBody(page), { message: "the notice's body once brought back" }).toBe(NOTICE_BODY);
      },
    );

    await lines.line('Open `/aws/lambda` → the landing page (`h1` "AWS Lambda"), and the address stays `/aws/lambda`', async () => {
      await page.goto(LAMBDA_PATH);
      await expectLanding(page, LAMBDA_PATH, SERVICE_LABEL);
      await expect(page).toHaveURL(addressOf(LAMBDA_PATH));
    });

    lines.end();
  });
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
