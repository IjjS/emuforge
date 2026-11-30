// The IAM role list in the built app served by `bun run serve`, in front of a real engine started for that Studio
// and a real emulator (test-criteria.md, issue 82, Flow checks; requirement R4): what the emulator holds.
//
// `studio.iam-role-list-shows-what-the-emulator-holds`. The list's pages and filter are held by IAM's request checks
// (`iam-roles.requests.spec.ts`), its empty, loading and re-read states by the unit tests of the page (issue 740).
//
// Other checks make roles on the run's emulator at the same time, so the check names its roles with its own prefix
// `<p>` (lower-case letters and digits) and compares the screen with a direct `ListRoles` under the filter `<p>`.
// Roles are made and read directly with `services/iam/iam.ts`, and taken apart when the check ends.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { BrowserContext, Locator, Page } from '@playwright/test';

import { expect, startStack, test, type Ctx } from './support';
import { expectLanding, landingPart } from './support/aws-landing';
import { ACTION, addressOf, expectHome, providersSection } from './support/frame';
import {
  accountTrust,
  callerUserDirect,
  containing,
  directSts,
  getRoleDirect,
  IamSeeded,
  LAMBDA_TRUST,
  readAnswer,
  roleNamesDirect,
  serviceTrust,
  SERVICE_ROLE_PATH,
  shownRead,
} from './services/iam/iam';
import { Lines } from './support/lines';

// ---------------------------------------------------------------------------------------------------------------
// The screen's words (requirement R0, R3, R4, R8 to R10; English).
// ---------------------------------------------------------------------------------------------------------------

/** The service's route and the role list's own route (R0), and the wizard's (R0, R8). */
const IAM_PATH = '/aws/iam';
const ROLES_PATH = '/aws/iam/roles';

/** Home's link to the service. */
const SERVICE_LABEL = 'AWS Identity and Access Management';

/** The `h1` without its counter (R3 row 3), and the wizard's first step title, its `h1` (R6.2). */
const H1 = 'Roles';

/** The actions (R3 row 4, R8) and the filter (R4.7). */
const REFRESH = 'Refresh roles';
const FILTER = 'Search items';
const PREFERENCES = 'Preferences';
const NEXT_PAGE = 'Next page';
const PREVIOUS_PAGE = 'Previous page';

/** The columns (R4.2). */
const COL_NAME = 'Role name';
const COL_TRUSTED = 'Trusted entities';
const COL_LAST = 'Last activity';

// ---------------------------------------------------------------------------------------------------------------
// Names and values as the screen writes them.
// ---------------------------------------------------------------------------------------------------------------

/**
 * The check's own prefix `<p>`: `efit<run id><tag>`, lower-case letters and digits only. Each check passes its own
 * `tag`, none of which is a prefix of another, so a filter on one check's prefix (a part of a name, R4.7) never lists
 * another check's role on the run's shared emulator.
 */
function rolePrefix(ctx: Ctx, tag: string): string {
  return `efit${ctx.runId.toLowerCase().replace(/[^a-z0-9]/g, '')}${tag}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Last activity" for a `RoleLastUsed.LastUsedDate` of a direct `GetRole` (R4.2): "-" while it holds none. */
function lastActivityText(iso: string | null, now = Date.now()): string {
  if (iso === null) return '-';
  const days = Math.floor((now - Date.parse(iso)) / DAY_MS);
  if (days < 1) return 'Today';
  return days === 1 ? '1 day ago' : `${String(days)} days ago`;
}

// ---------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------

const wrapper = createWrapper();
const TABLE = wrapper.findTable().toSelector();
const TABLE_EMPTY = wrapper.findTable().findEmptySlot().toSelector();
/** The visible match count of the table's text filter; Cloudscape also writes it in a hidden live region. */
const RESULTS_COUNT = wrapper.findTable().findTextFilter().findResultsCount().toSelector();

/** The screen's parts a check acts on or reads, all inside the page's `main`. */
function screen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    h1: main.getByRole('heading', { level: 1, name: new RegExp(`^${H1}(\\s|$)`) }),
    table: page.locator(TABLE).first(),
    empty: page.locator(TABLE_EMPTY).first(),
    filter: main.getByRole('searchbox', { name: FILTER, exact: true }),
    resultsCount: page.locator(RESULTS_COUNT),
    action: (name: string) => main.getByRole('button', { name, exact: true }).first(),
    nextPage: main.getByRole('button', { name: NEXT_PAGE, exact: true }),
    previousPage: main.getByRole('button', { name: PREVIOUS_PAGE, exact: true }),
    preferences: main.getByRole('button', { name: PREFERENCES, exact: true }),
  };
}

/** Opens `at` and waits for the role list's `h1`. */
async function openList(page: Page, at: string = ROLES_PATH): Promise<void> {
  await page.goto(at);
  await expect(screen(page).h1, `the role list's h1 "${H1}…" at ${at}`).toBeVisible();
}

/** Applies the filter `text`: types it into "Search items", replacing what it held, and presses Enter (criteria). */
async function applyFilter(page: Page, text: string): Promise<void> {
  const filter = screen(page).filter;
  await filter.fill(text, ACTION);
  await filter.press('Enter', ACTION);
}

/** One row as shown: the cells under "Role name", "Trusted entities" and "Last activity". */
interface ShownRole {
  name: string;
  trusted: string;
  last: string;
}

/**
 * The rows of the table inside `root`, each read by the column headings `headings`; a row whose only cell spans the
 * table (loading, empty and failure states) is not a data row. `null` when there is no such table.
 */
async function tableRows(root: Locator, headings: string[]): Promise<string[][] | null> {
  if ((await root.count()) === 0) return null;
  return root.first().evaluate((el, wanted) => {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    // The table that holds a body and every heading; a sticky copy of the header is hidden from assistive technology.
    for (const table of el.querySelectorAll('table')) {
      if (table.tBodies.length === 0 || table.closest('[aria-hidden="true"]')) continue;
      const head = table.tHead?.rows[0];
      if (!head) continue;
      const names = [...head.cells].map((c) => norm((c as HTMLElement).innerText));
      const at = wanted.map((w) => names.indexOf(w));
      if (at.some((i) => i < 0)) continue;
      const rows: string[][] = [];
      for (const row of table.tBodies[0].rows) {
        if (row.cells.length <= 1) continue;
        rows.push(at.map((i) => norm((row.cells[i] as HTMLElement | undefined)?.innerText ?? '')));
      }
      return rows;
    }
    return null;
  }, headings);
}

/** The role list's data rows as shown; `[]` when there is no table. */
async function shownRoles(page: Page): Promise<ShownRole[]> {
  const rows = await tableRows(screen(page).table, [COL_NAME, COL_TRUSTED, COL_LAST]);
  return (rows ?? []).map(([name, trusted, last]) => ({ name, trusted, last }));
}

// ---------------------------------------------------------------------------------------------------------------
// The page's IAM requests to the engine.
// ---------------------------------------------------------------------------------------------------------------

/** The IAM action and parameters of a request to the engine at `engineOrigin` (`POST /`, a Query body), or null. */
function iamRequestOf(
  url: string,
  method: string,
  body: string | null,
  engineOrigin: string,
): { action: string; params: Record<string, string> } | null {
  const u = new URL(url);
  if (u.origin !== engineOrigin || method !== 'POST' || u.pathname !== '/' || body === null) return null;
  const params = Object.fromEntries(new URLSearchParams(body));
  return typeof params.Action === 'string' && params.Version === '2010-05-08'
    ? { action: params.Action, params }
    : null;
}

/** One IAM request of the page, with its answer's status once it came. */
interface IamRequest {
  action: string;
  params: Record<string, string>;
  status: number | null;
}

/** The page's IAM requests to the engine, from Playwright's request events of the context; it only listens. */
class IamRecord {
  readonly requests: IamRequest[] = [];

  static attach(ctx: Ctx, context: BrowserContext, engineOrigin: string): IamRecord {
    const record = new IamRecord();
    const byRequest = new Map<object, IamRequest>();
    context.on('request', (request) => {
      const seen = iamRequestOf(request.url(), request.method(), request.postData(), engineOrigin);
      if (seen === null) return;
      const entry: IamRequest = { ...seen, status: null };
      byRequest.set(request, entry);
      record.requests.push(entry);
    });
    context.on('requestfinished', (request) => {
      const entry = byRequest.get(request);
      if (!entry) return;
      void request.response().then((response) => {
        entry.status = response?.status() ?? 0;
        ctx.log(`${entry.action} ${entry.params.RoleName ?? ''} answered ${String(entry.status)}`);
      });
    });
    return record;
  }

  /** How many `action` requests (with the role `role`, when given) have been answered so far. */
  answered(action: string, role?: string): number {
    return this.requests.filter(
      (r) => r.action === action && r.status !== null && (role === undefined || r.params.RoleName === role),
    ).length;
  }
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.iam-role-list-shows-what-the-emulator-holds', async ({ ctx, page, context }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = rolePrefix(ctx, 'rlshows');
  const seeded = new IamSeeded(ctx, port);
  const account = (await callerUserDirect(ctx, port)).account;
  const [a, b, c] = [`${p}-a`, `${p}-b`, `${p}-c`];
  await seeded.role(a, { trust: LAMBDA_TRUST });
  const roleB = await seeded.role(b, { trust: accountTrust(account) });
  await seeded.role(c, { path: `${SERVICE_ROLE_PATH}${p}/`, trust: serviceTrust(`${p}.amazonaws.com`) });
  const trusted: Record<string, string> = {
    [a]: 'AWS Service: lambda',
    [b]: `AWS: arn:aws:iam::${account}:root`,
    [c]: `AWS Service: ${p} (Service-linked role)`,
  };
  const record = IamRecord.attach(ctx, context, stack.engine.url);
  const s = screen(page);

  /** The rows under the filter `<p>`, names and trusted entities, against a direct `ListRoles`. */
  async function expectThreeRows(): Promise<void> {
    const direct = containing(await roleNamesDirect(ctx, port), p);
    expect([...direct].sort(), 'a direct ListRoles holds the three roles').toEqual([a, b, c]);
    await expect
      .poll(async () => (await shownRoles(page)).map((r) => ({ name: r.name, trusted: r.trusted })), {
        message: 'the rows under the filter <p>: name and trusted entities',
      })
      .toEqual(direct.map((name) => ({ name, trusted: trusted[name] })));
  }

  await lines.line(
    'Make directly `<p>-a` (trusted by `lambda.amazonaws.com`), `<p>-b` (trusted by the account `000000000000`\'s root) and `<p>-c` (path `/aws-service-role/<p>/`, trusted by a service principal `<p>.amazonaws.com`), open `/aws/iam/roles` and apply the filter `<p>` → three rows in the order a direct `ListRoles` returns them, with "AWS Service: lambda", "AWS: arn:aws:iam::000000000000:root" and "AWS Service: <p> (Service-linked role)"; "3 matches"',
    async () => {
      ctx.log(`the caller's account: ${account}`);
      await openList(page);
      await applyFilter(page, p);
      await expectThreeRows();
      await expect(s.resultsCount).toHaveText('3 matches');
      await expect(s.resultsCount).toBeVisible();
    },
  );

  await lines.line(
    'Assume `<p>-b` directly and make one call with the role\'s credentials, then "Refresh roles" → the row\'s "Last activity" is what a direct `GetRole` reports for the role in R4.2\'s form ("-" while the emulator reports no date)',
    async () => {
      if ((await s.filter.count()) === 0 || (await s.filter.inputValue(ACTION)) !== p) {
        await openList(page);
        await applyFilter(page, p);
      }
      const credentials = await seeded.assume(roleB.arn);
      const call = readAnswer(await directSts(ctx, port, 'GetCallerIdentity', {}, credentials));
      ctx.log(`direct GetCallerIdentity with the credentials of ${b}: ${shownRead(call)}`);
      const before = record.answered('GetRole', b);
      await s.action(REFRESH).click(ACTION);
      await expect
        .poll(() => record.answered('GetRole', b), { message: `the refresh sent a GetRole of ${b} that was answered` })
        .toBeGreaterThan(before);
      const direct = await getRoleDirect(ctx, port, b);
      ctx.log(`direct GetRole ${b}: RoleLastUsed.LastUsedDate ${String(direct.lastUsedDate)}`);
      await expect
        .poll(async () => (await shownRoles(page)).find((r) => r.name === b)?.last ?? null, {
          message: `"${COL_LAST}" of ${b}`,
        })
        .toBe(lastActivityText(direct.lastUsedDate));
    },
  );

  await lines.line('Open `/aws/iam` → the landing page (`h1` "AWS Identity and Access Management"), the address unchanged', async () => {
    await page.goto(IAM_PATH);
    await expectLanding(page, IAM_PATH, SERVICE_LABEL);
    await expect(page).toHaveURL(addressOf(IAM_PATH));
  });

  await lines.line('From Home, the link "AWS Identity and Access Management" → the landing page at `/aws/iam`; "Roles" on it → the role list at `/aws/iam/roles`', async () => {
    await page.goto('/');
    await expectHome(page);
    await providersSection(page).getByRole('link', { name: SERVICE_LABEL, exact: true }).click(ACTION);
    await expectLanding(page, IAM_PATH, SERVICE_LABEL);
    await landingPart(page, ROLES_PATH).click(ACTION);
    await expect(s.h1, `the role list's h1 "${H1}…"`).toBeVisible();
    await expect(page).toHaveURL(addressOf(ROLES_PATH));
    await applyFilter(page, p);
    await expectThreeRows();
  });

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
