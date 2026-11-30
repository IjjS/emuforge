// "Create role" in the built app served by `bun run serve`, in front of a real engine started for that Studio and the
// run's emulator (test-criteria.md, issue 82, Flow checks; requirement R6.2 to R6.8): roles of each trusted entity type
// with policies, a description and a tag, as the emulator then reports them and the AWS CLI lists them.
//
// `studio.iam-role-create-appears-in-the-emulator`. What the form and the emulator refuse, a double press and an
// abandoned wizard are held by `studio.iam-request-create-a-role` and the unit tests of the page (issue 740).
//
// Issue 492 (its test-criteria.md; requirement R3.2, R4): aws-emulator 1.0.514 and later refuse a `Service` principal
// that is not a host name. `studio.iam-role-create-appears-in-the-emulator` makes its role of a principal that names no
// service with a host name, and `studio.iam-role-create-refusals-create-nothing` gained the line of a one-word
// principal the emulator refuses.
//
// Other checks make roles on the run's emulator at the same time, so each check names its roles with its own prefix
// `<p>` (lower-case letters and digits). Roles and policies are made and read directly with `support/iam.ts`; every
// role Studio may have made is adopted, so it is taken apart when the check ends. An emulator's refusal the wizard
// must show is read from the emulator itself with the same request sent directly, which it refuses and so changes
// nothing (requirement R2, `CreateRole`).

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect, startStack, test, type Ctx } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import {
  attachedPoliciesDirect,
  awsCli,
  callerUserDirect,
  containing,
  getRoleDirect,
  IamSeeded,
  instanceProfilesForRoleDirect,
  READ_ONLY_ACCESS,
  type DirectRole,
} from './services/iam/iam';
import { Lines } from './support/lines';

// ---------------------------------------------------------------------------------------------------------------
// The screen's words (requirement R6, R9.4, R10.3; English).
// ---------------------------------------------------------------------------------------------------------------

const ROLES_PATH = '/aws/iam/roles';
const CREATE_PATH = '/aws/iam/roles/create';
const LIST_H1 = 'Roles';
const FILTER = 'Search items';
const COL_NAME = 'Role name';
const COL_TRUSTED = 'Trusted entities';

/** The three steps' titles, each the page's `h1` while it is shown (R6.2). */
const STEP_TITLES = ['Select trusted entity', 'Add permissions', 'Name, review, and create'] as const;

const NEXT = 'Next';
const CREATE = 'Create role';

/** Step 1 (R6.3). */
const T_SERVICE = 'AWS service';
const T_ACCOUNT = 'AWS account';
const T_CUSTOM = 'Custom trust policy';
const F_SERVICE = 'Service or use case';
const THIS_ACCOUNT = 'This account';
const ANOTHER_ACCOUNT = 'Another AWS account';
const F_ACCOUNT_ID = 'Account ID';
const REQUIRE_EXTERNAL_ID = 'Require external ID';
const F_EXTERNAL_ID = 'External ID';
const REQUIRE_MFA = 'Require MFA';
const F_CUSTOM = 'Custom trust policy';

/** Step 2 (R6.4) and step 3 (R6.5). */
const POLICIES = 'Permissions policies';
const F_NAME = 'Role name';
const F_DESCRIPTION = 'Description';
const ADD_TAG = 'Add new tag';

/** The Flashbar's success item (R6.7) and the wizard's failure title (R10.3). */
function createdText(name: string): string {
  return `Role “${name}” was created in the local emulator.`;
}

/** The check's own prefix `<p>`: `efit<run id><tag>`, lower-case letters and digits only. */
function rolePrefix(ctx: Ctx, tag: string): string {
  return `efit${ctx.runId.toLowerCase().replace(/[^a-z0-9]/g, '')}${tag}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The screen.
// ---------------------------------------------------------------------------------------------------------------

const wrapper = createWrapper();
const FLASH_ITEMS = wrapper.findFlashbar().findItems().toSelector();
const LIST_TABLE = wrapper.findTable().toSelector();
const TAG_EDITOR = wrapper.findTagEditor();
const TAG_KEY = `${TAG_EDITOR.findRow(1).findField(1).findControl().toSelector()} input`;
const TAG_VALUE = `${TAG_EDITOR.findRow(1).findField(2).findControl().toSelector()} input`;

function screen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    step: (k: 1 | 2 | 3) => heading(page, STEP_TITLES[k - 1]),
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    radio: (name: string) => main.getByRole('radio', { name, exact: true }),
    checkbox: (name: string) => main.getByRole('checkbox', { name, exact: true }),
    service: main.getByLabel(F_SERVICE, { exact: true }),
    accountId: main.getByLabel(F_ACCOUNT_ID, { exact: true }),
    externalId: main.getByLabel(F_EXTERNAL_ID, { exact: true }),
    custom: main.getByRole('textbox', { name: F_CUSTOM, exact: true }),
    policies: main.getByRole('table', { name: POLICIES, exact: true }),
    filter: main.getByRole('searchbox', { name: FILTER, exact: true }),
    roleName: main.getByLabel(F_NAME, { exact: true }),
    description: main.getByLabel(F_DESCRIPTION, { exact: true }),
    tagKey: page.locator(TAG_KEY),
    tagValue: page.locator(TAG_VALUE),
    flashItems: page.locator(FLASH_ITEMS),
    listH1: main.getByRole('heading', { level: 1, name: new RegExp(`^${LIST_H1}(\\s|$)`) }),
    listTable: page.locator(LIST_TABLE).first(),
  };
}

/** Opens the wizard (at `?step=<k>` when given) and waits for the step's `h1`. */
async function openWizard(page: Page, step?: 1 | 2 | 3): Promise<void> {
  await page.goto(step === undefined ? CREATE_PATH : `${CREATE_PATH}?step=${String(step)}`);
  await expect(screen(page).step(step ?? 1), `the wizard's step ${String(step ?? 1)}`).toBeVisible();
}

/** "Next", then waits for step `k`. */
async function next(page: Page, k: 2 | 3): Promise<void> {
  await screen(page).button(NEXT).click(ACTION);
  await expect(screen(page).step(k), `step ${String(k)} after "${NEXT}"`).toBeVisible();
}

/** Types `text` into a field and leaves it with Tab, so a field with suggestions closes them. */
async function typeInto(page: Page, field: ReturnType<typeof screen>['service'], text: string): Promise<void> {
  await field.fill(text, ACTION);
  await field.press('Tab', ACTION);
}

/** What step 1 is given. */
type Trusted =
  | { type: 'service'; principal: string }
  | { type: 'this-account'; externalId?: string; mfa?: boolean }
  | { type: 'another-account'; account: string }
  | { type: 'custom'; document: string };

/** Fills step 1 with `trusted` (the wizard on step 1). */
async function fillStep1(page: Page, trusted: Trusted): Promise<void> {
  const s = screen(page);
  if (trusted.type === 'service') {
    await s.radio(T_SERVICE).check(ACTION);
    await typeInto(page, s.service, trusted.principal);
  } else if (trusted.type === 'custom') {
    await s.radio(T_CUSTOM).check(ACTION);
    await s.custom.fill(trusted.document, ACTION);
  } else {
    await s.radio(T_ACCOUNT).check(ACTION);
    if (trusted.type === 'another-account') {
      await s.radio(ANOTHER_ACCOUNT).check(ACTION);
      await typeInto(page, s.accountId, trusted.account);
    } else {
      await expect(s.radio(THIS_ACCOUNT), `"${THIS_ACCOUNT}"`).toBeChecked();
      if (trusted.externalId !== undefined) {
        await s.checkbox(REQUIRE_EXTERNAL_ID).check(ACTION);
        await typeInto(page, s.externalId, trusted.externalId);
      }
      if (trusted.mfa) await s.checkbox(REQUIRE_MFA).check(ACTION);
    }
  }
}

/** The data row of `policy` in step 2's table. */
function policyRow(page: Page, policy: string) {
  return screen(page)
    .policies.getByRole('row')
    .filter({ has: page.getByRole('cell', { name: policy, exact: true }) });
}

/** On step 2: finds each of `policies` with the filter and selects it. */
async function selectPolicies(page: Page, policies: string[]): Promise<void> {
  const s = screen(page);
  for (const policy of policies) {
    await s.filter.fill(policy, ACTION);
    await s.filter.press('Enter', ACTION);
    const row = policyRow(page, policy);
    await expect(row, `the row of ${policy} under the filter`).toHaveCount(1, { timeout: 20_000 });
    await row.getByRole('checkbox').check(ACTION);
  }
}

/** On step 3: the name, a description and tags. */
async function fillStep3(page: Page, name: string, description?: string, tag?: { key: string; value: string }) {
  const s = screen(page);
  await s.roleName.fill(name, ACTION);
  if (description !== undefined) await s.description.fill(description, ACTION);
  if (tag !== undefined) {
    await s.button(ADD_TAG).click(ACTION);
    await s.tagKey.fill(tag.key, ACTION);
    await s.tagValue.fill(tag.value, ACTION);
    await s.tagValue.press('Tab', ACTION);
  }
}

/** The whole wizard from step 1 up to step 3 filled, "Create role" not pressed. */
async function completeWizard(
  page: Page,
  trusted: Trusted,
  name: string,
  more: { policies?: string[]; description?: string; tag?: { key: string; value: string } } = {},
): Promise<void> {
  await openWizard(page);
  await fillStep1(page, trusted);
  await next(page, 2);
  if (more.policies !== undefined) await selectPolicies(page, more.policies);
  await next(page, 3);
  await fillStep3(page, name, more.description, more.tag);
}

async function flashTexts(page: Page): Promise<string[]> {
  return (await screen(page).flashItems.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
}

async function expectFlash(page: Page, parts: string[], message: string): Promise<void> {
  await expect
    .poll(async () => (await flashTexts(page)).some((t) => parts.every((part) => t.includes(part))), { message })
    .toBe(true);
}

/** "Create role" on step 3; waits for the list with the Flashbar's success item for `name`. */
async function createAndExpectList(page: Page, name: string): Promise<void> {
  const s = screen(page);
  await s.button(CREATE).click(ACTION);
  await expect(page, 'the list opens').toHaveURL(addressOf(ROLES_PATH), { timeout: 20_000 });
  await expect(s.listH1, `the role list's h1 "${LIST_H1}…"`).toBeVisible();
  await expectFlash(page, [createdText(name)], `the Flashbar says "${createdText(name)}"`);
}

/** On the role list (opened when another page is shown): applies the filter `text`, typed, then Enter. */
async function applyListFilter(page: Page, text: string): Promise<void> {
  const s = screen(page);
  if ((await s.listH1.count()) === 0) {
    await page.goto(ROLES_PATH);
    await expect(s.listH1).toBeVisible();
  }
  await s.filter.fill(text, ACTION);
  await s.filter.press('Enter', ACTION);
}

/**
 * The body cell of a table that holds exactly `text`, whatever its element: one of a row's `cells`, a `td` or the
 * `th` of a row header (the "Policy name" cell of "Permissions policies" is the row header).
 */
function bodyCell(table: Locator, text: string): Locator {
  const exact = new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
  return table.locator('tbody > tr > td, tbody > tr > th').filter({ hasText: exact });
}

/** The role list's rows as shown: name and trusted entities. */
async function listRows(page: Page): Promise<{ name: string; trusted: string }[]> {
  const s = screen(page);
  if ((await s.listTable.count()) === 0) return [];
  const read = () =>
    s.listTable.evaluate(
      (el, cols) => {
        const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
        for (const table of el.querySelectorAll('table')) {
          if (table.tBodies.length === 0 || table.closest('[aria-hidden="true"]')) continue;
          const head = table.tHead?.rows[0];
          if (!head) continue;
          const names = [...head.cells].map((c) => norm((c as HTMLElement).innerText));
          const at = cols.map((c) => names.indexOf(c));
          if (at.some((i) => i < 0)) continue;
          return [...table.tBodies[0].rows]
            .filter((r) => r.cells.length > 1)
            .map((r) => ({
              name: norm((r.cells[at[0]] as HTMLElement | undefined)?.innerText ?? ''),
              trusted: norm((r.cells[at[1]] as HTMLElement | undefined)?.innerText ?? ''),
            }));
        }
        return [];
      },
      [COL_NAME, COL_TRUSTED],
    );
  return read();
}

/** A one-statement statement list of a trust policy, members of one written as the value itself. */
function statements(role: DirectRole): Record<string, unknown>[] {
  const doc = role.trustPolicy as { Statement?: unknown } | null;
  const list = doc?.Statement;
  return (Array.isArray(list) ? list : list === undefined ? [] : [list]) as Record<string, unknown>[];
}
const one = (v: unknown) => (Array.isArray(v) && v.length === 1 ? (v[0] as unknown) : v);

/** The statement of `role`'s trust policy as `{ effect, action, principal, condition }`; fails unless there is one. */
function onlyStatement(role: DirectRole) {
  const list = statements(role);
  expect(list.length, `the statements of ${role.name}'s trust policy ${role.trustPolicyText}`).toBe(1);
  const st = list[0] ?? {};
  const principal = Object.fromEntries(
    Object.entries((st.Principal ?? {}) as Record<string, unknown>).map(([k, v]) => [k, one(v)]),
  );
  return { effect: st.Effect, action: one(st.Action), principal, condition: st.Condition ?? null };
}

// ---------------------------------------------------------------------------------------------------------------

test('studio.iam-role-create-appears-in-the-emulator', async ({ ctx, page }) => {
  test.setTimeout(420_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = rolePrefix(ctx, 'rcappear');
  const seeded = new IamSeeded(ctx, port);
  const customer = `${p}-cust`;
  const customerArn = await seeded.policy(customer);
  const names = { new: `${p}-new`, odd: `${p}-odd`, full: `${p}-full`, other: `${p}-other`, custom: `${p}-custom` };
  for (const name of Object.values(names)) seeded.adopt(name);
  const s = screen(page);
  const fullDescription = `Made by Studio for ${p}`;

  await lines.line(
    'On the wizard: "Service or use case" `lambda.amazonaws.com`, "Next", "Next", name `<p>-new`, "Create role" → the list with "Role “<p>-new” was created in the local emulator."; apply the filter `<p>` → its row with "AWS Service: lambda"; a direct `GetRole` reports a trust policy with one statement that allows `sts:AssumeRole` to the service `lambda.amazonaws.com`, the path `/` and no description; a direct `ListAttachedRolePolicies` returns none; a direct `ListInstanceProfilesForRole` returns none',
    async () => {
      await completeWizard(page, { type: 'service', principal: 'lambda.amazonaws.com' }, names.new);
      await createAndExpectList(page, names.new);
      await applyListFilter(page, p);
      await expect
        .poll(async () => (await listRows(page)).find((r) => r.name === names.new)?.trusted ?? null, {
          message: `the row of ${names.new} under the filter <p>`,
        })
        .toBe('AWS Service: lambda');
      const direct = await getRoleDirect(ctx, port, names.new);
      expect(onlyStatement(direct), `the trust policy of ${names.new}`).toEqual({
        effect: 'Allow',
        action: 'sts:AssumeRole',
        principal: { Service: 'lambda.amazonaws.com' },
        condition: null,
      });
      expect({ path: direct.path, description: direct.description ?? '' }, 'path and description').toEqual({
        path: '/',
        description: '',
      });
      expect(await attachedPoliciesDirect(ctx, port, names.new), 'a direct ListAttachedRolePolicies').toEqual([]);
      expect(await instanceProfilesForRoleDirect(ctx, port, names.new), 'a direct ListInstanceProfilesForRole').toEqual(
        [],
      );
    },
  );

  await lines.line(
    '"Service or use case" `<p>-nonsense.example.com` (a host name that names no service), name `<p>-odd`, "Create role" → the list with its "created" Flashbar; a direct `GetRole` reports that principal',
    async () => {
      const principal = `${p}-nonsense.example.com`;
      await completeWizard(page, { type: 'service', principal }, names.odd);
      await createAndExpectList(page, names.odd);
      expect(onlyStatement(await getRoleDirect(ctx, port, names.odd)).principal, 'the principal').toEqual({
        Service: principal,
      });
    },
  );

  await lines.line(
    '"AWS account", "This account", "Require external ID" with `<p>-ext`, "Require MFA"; on step 2 select `ReadOnlyAccess` (found with the filter) and a customer managed policy made directly; name `<p>-full`, a description, a tag `team` = `studio`, "Create role" → a direct `GetRole` reports the principal `arn:aws:iam::<account>:root` with the account of a direct `GetUser`, both conditions, the description and the tag; a direct `ListAttachedRolePolicies` returns the two policies',
    async () => {
      const account = (await callerUserDirect(ctx, port)).account;
      await completeWizard(page, { type: 'this-account', externalId: `${p}-ext`, mfa: true }, names.full, {
        policies: ['ReadOnlyAccess', customer],
        description: fullDescription,
        tag: { key: 'team', value: 'studio' },
      });
      await createAndExpectList(page, names.full);
      const direct = await getRoleDirect(ctx, port, names.full);
      const st = onlyStatement(direct);
      expect({ effect: st.effect, action: st.action, principal: st.principal }, 'the statement').toEqual({
        effect: 'Allow',
        action: 'sts:AssumeRole',
        principal: { AWS: `arn:aws:iam::${account}:root` },
      });
      const condition = (st.condition ?? {}) as Record<string, Record<string, unknown>>;
      expect(
        {
          externalId: one(condition.StringEquals?.['sts:ExternalId']),
          mfa: String(one(condition.Bool?.['aws:MultiFactorAuthPresent'])),
        },
        'the conditions',
      ).toEqual({ externalId: `${p}-ext`, mfa: 'true' });
      expect({ description: direct.description, tags: direct.tags }, 'description and tags').toEqual({
        description: fullDescription,
        tags: [{ key: 'team', value: 'studio' }],
      });
      const attached = (await attachedPoliciesDirect(ctx, port, names.full)).map((a) => a.arn).sort();
      expect(attached, 'a direct ListAttachedRolePolicies').toEqual([READ_ONLY_ACCESS, customerArn].sort());
    },
  );

  await lines.line(
    '"AWS account", "Another AWS account" with `123456789012`, name `<p>-other` → a direct `GetRole` reports the principal `arn:aws:iam::123456789012:root` and no condition',
    async () => {
      await completeWizard(page, { type: 'another-account', account: '123456789012' }, names.other);
      await createAndExpectList(page, names.other);
      const st = onlyStatement(await getRoleDirect(ctx, port, names.other));
      expect({ principal: st.principal, condition: st.condition }, 'principal and condition').toEqual({
        principal: { AWS: 'arn:aws:iam::123456789012:root' },
        condition: null,
      });
    },
  );

  await lines.line(
    '"Custom trust policy" with a document typed on several lines that allows `sts:AssumeRole` to `states.amazonaws.com`, name `<p>-custom` → a direct `GetRole` reports a trust policy of that content',
    async () => {
      const document = {
        Version: '2012-10-17',
        Statement: [{ Effect: 'Allow', Principal: { Service: 'states.amazonaws.com' }, Action: 'sts:AssumeRole' }],
      };
      const text = JSON.stringify(document, null, 2);
      expect(text.split('\n').length, 'the document is on several lines').toBeGreaterThan(1);
      await completeWizard(page, { type: 'custom', document: text }, names.custom);
      await createAndExpectList(page, names.custom);
      expect((await getRoleDirect(ctx, port, names.custom)).trustPolicy, 'the trust policy read back').toEqual(
        document,
      );
    },
  );

  await lines.line('Open the page of `<p>-full` from its row → the same values as the direct calls', async () => {
    const direct = await getRoleDirect(ctx, port, names.full);
    const attached = await attachedPoliciesDirect(ctx, port, names.full);
    await page.goto(ROLES_PATH);
    await expect(s.listH1).toBeVisible();
    await applyListFilter(page, names.full);
    await expect
      .poll(async () => (await listRows(page)).map((r) => r.name), { message: `the row of ${names.full}` })
      .toEqual([names.full]);
    await s.listTable.getByRole('link', { name: names.full, exact: true }).click(ACTION);
    await expect(heading(page, names.full), `the h1 "${names.full}"`).toBeVisible();
    await expect(s.main, 'the ARN').toContainText(direct.arn);
    await expect(s.main, 'the description').toContainText(fullDescription);
    const table = s.main.getByRole('table', { name: POLICIES, exact: true });
    for (const a of attached) {
      await expect(bodyCell(table, a.name), `the row of ${a.name}`).toBeVisible();
    }
    expect(attached.length, 'a direct ListAttachedRolePolicies').toBe(2);
  });

  await lines.line(
    'The AWS CLI pointed at the emulator lists the five roles (what Studio makes is there for any tool)',
    async () => {
      const run = await awsCli(ctx, port, ['iam', 'list-roles']);
      expect(run.exit, 'aws iam list-roles').toBe(0);
      const listed = ((JSON.parse(run.stdout || '{}') as { Roles?: { RoleName: string }[] }).Roles ?? []).map(
        (r) => r.RoleName,
      );
      expect(containing(listed, p).sort(), 'the roles of <p> the AWS CLI lists').toEqual(Object.values(names).sort());
    },
  );

  lines.end();
});

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
