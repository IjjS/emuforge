// The emulator side and the words of Step Functions' screens (test-criteria.md, issue 86), for the `states-*.spec.ts`
// checks.
//
// - Direct calls: `directSfn` of `support/aws-clients.ts` and `directIam`, `directSqs` and `directKms` of
//   `support/aws-clients-general.ts`, straight to the emulator, SigV4-signed with the key it wrote for this run, TLS
//   verified against its `ca.pem`, never through the engine.
// - `StatesSeeded`: the roles, state machines, executions, queues and keys a check makes, every name under the check's
//   prefix `<p>`. When the check ends it stops every running execution of the emulator's machines under `<p>`, deletes
//   those machines (those Studio's actions made included), the queues under `<p>` and the roles it made, and schedules
//   the deletion of its keys.
// - The definitions of test-criteria.md's header: a Pass machine, a wait machine, a choice machine.
// - The screens' words (requirement.md, section 4) and readers of what a screen shows. The words are the
//   requirement's, written here; nothing is read from Studio's source.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { EnvError, expect } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { creationDateText, SEOUL } from '../../support/service-screens';

import { isoOf } from './states-requests';

export * from './states-requests';

/** How Studio draws a date of the emulator's answer in the checks' time zone, Seoul (`test.use({ timezoneId })`). */
export function dateText(seconds: number | undefined): string {
  return creationDateText(isoOf(seconds), SEOUL);
}

// ---------------------------------------------------------------------------------------------------------------
// The screens' paths and words (requirement.md, sections 3 and 4).
// ---------------------------------------------------------------------------------------------------------------

export const STATES_PATH = '/aws/states';
export const STATE_MACHINES_PATH = '/aws/states/state-machines';
export const CREATE_PATH = '/aws/states/state-machines/create';
/** S3's path for the machine `arn`, its ARN one segment below `machine/`. */
export function machinePath(arn: string): string {
  return `${STATE_MACHINES_PATH}/machine/${encodeURIComponent(arn)}`;
}
/** S4's path. */
export function editPath(arn: string): string {
  return `${machinePath(arn)}/edit`;
}
/** S5's path. */
export function startPath(arn: string): string {
  return `${machinePath(arn)}/start`;
}
/** S6's path for the execution `arn`. */
export function executionPath(arn: string): string {
  return `${STATES_PATH}/executions/execution/${encodeURIComponent(arn)}`;
}
export const STATE_MACHINES = 'State machines';
export const CREATE_STATE_MACHINE = 'Create state machine';
export const START_EXECUTION = 'Start execution';
export const EDIT = 'Edit';
export const DELETE = 'Delete';
export const CREATE = 'Create';
export const SAVE = 'Save';
export const START = 'Start';
export const STOP = 'Stop';
export const REDRIVE = 'Redrive';
export const REFRESH = 'Refresh';
export const CHECK_DEFINITION = 'Check definition';

export const STANDARD = 'Standard';
export const EXPRESS = 'Express';
export const FAILED = 'Failed';

/**
 * Studio's words for values of the API's model (requirement.md, section 4): a check reads the value from the emulator
 * in the run and asserts the word of it, so it holds no status or default the emulator chose.
 */
const WORDS = {
  'machine status': { ACTIVE: 'Active', DELETING: 'Deleting' },
  'encryption type': { AWS_OWNED_KEY: 'AWS owned key', CUSTOMER_MANAGED_KMS_KEY: 'Customer managed KMS key' },
  'execution status': {
    RUNNING: 'Running',
    SUCCEEDED: 'Succeeded',
    FAILED: 'Failed',
    TIMED_OUT: 'Timed out',
    ABORTED: 'Aborted',
    PENDING_REDRIVE: 'Pending redrive',
  },
} as const;

/** Studio's word for the value `value` of `kind` the emulator reported; fails the check when it has none. */
export function wordOf(kind: keyof typeof WORDS, value: string | undefined): string {
  const word = value === undefined ? undefined : (WORDS[kind] as Record<string, string>)[value];
  if (word === undefined) throw new Error(`Studio has no word for the ${kind} ${String(value)} the emulator reports`);
  return word;
}
export const TRUSTS_STEP_FUNCTIONS = 'Trusts Step Functions';

export const EXPRESS_EXECUTIONS =
  'The emulator lists no executions of an Express state machine. Start one to see its result.';
export const EXPRESS_RESULT_NOTE = 'This result is shown once: the emulator keeps no Express execution to read again.';
export const DEFINITION_VALID = 'The definition is valid.';
export const created = (name: string) => `State machine ${name} created.`;
export const saved = (name: string) => `State machine ${name} saved.`;
export const deleted = (name: string) => `State machine ${name} deleted.`;
export const started = (name: string) => `Execution ${name} started.`;
export const stopped = (name: string) => `Execution ${name} stopped.`;
export const redriven = (name: string) => `Execution ${name} redriven.`;
/** The definition as S3 draws it for reading: the stored text parsed as JSON, indented by two spaces. */
export function indented(text: string): string {
  return JSON.stringify(JSON.parse(text), null, 2);
}

// ---------------------------------------------------------------------------------------------------------------
// Readers.
// ---------------------------------------------------------------------------------------------------------------

const wrapper = createWrapper();
/** A selector of Cloudscape's, usable inside a scoped locator (no leading `body`). */
function rel(selector: { toSelector(): string }): string {
  return selector.toSelector().replace(/^body /, '');
}
/** The part of a selector below its component's root, for a locator that is that root. */
function inside(selector: { toSelector(): string }): string {
  return rel(selector).replace(/^\[class\*="awsui_root_\w+"\] /, '');
}

const TABLE = rel(wrapper.findTable());
const ALERT = rel(wrapper.findAlert());
const CONTAINER = rel(wrapper.findContainer());
const NEXT_PAGE = inside(wrapper.findPagination().findNextPageButton());
const PREVIOUS_PAGE = inside(wrapper.findPagination().findPreviousPageButton());
const SELECT = rel(wrapper.findSelect());
const SELECT_TRIGGER = inside(wrapper.findSelect().findTrigger());
const SELECT_OPEN = inside(wrapper.findSelect().findDropdown().findOpenDropdown());
const SELECT_FILTER = inside(wrapper.findSelect().findFilteringInput().findNativeInput());
const MODAL = wrapper.findModal().toSelector();
const EDITOR_ROWS = rel(wrapper.findAttributeEditor().findRows());
function optionByValue(value: string): string {
  return inside(wrapper.findSelect().findDropdown().findOptionByValue(value));
}
function editorInput(row: number, column: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findField(column).findControl().findInput().findNativeInput());
}
function editorRemove(row: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findRemoveButton());
}

/** Opens `path` and waits for its `h1` `name`. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expect(heading(page, h1), `the h1 "${h1}" at ${path}`).toBeVisible({ timeout: 15_000 });
}

/** The name a machine's ARN ends with. */
export function nameOf(arn: string): string {
  return arn.slice(arn.lastIndexOf(':') + 1);
}

/** Opens S3 of the machine `arn` and waits for its details. */
export async function openMachine(page: Page, arn: string): Promise<void> {
  await open(page, machinePath(arn), nameOf(arn));
  await expect(page.getByRole('heading', { name: 'Details', exact: true }).first()).toBeVisible({ timeout: 15_000 });
}

/** The Cloudscape table of the page whose header is the heading `title` (`Executions`, `Tags`, `History`). */
export function tableTitled(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator(TABLE)
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .first();
}

/**
 * `text`, the emulator's reason, message or cause a scenario line names; a direct answer without one means the Given
 * does not hold.
 */
export function required(text: string | null | undefined, what: string): string {
  if (text === null || text === undefined || text.trim() === '') throw new EnvError(`the emulator gave no ${what}`);
  return text;
}

/** The most rows and columns a table reader asks for (S1 shows 25 rows a page, the history at most 100). */
const ROWS_BOUND = 100;

/**
 * The data rows of the table `table` as shown, each a record of its column headings' texts to its cells' texts (the
 * selection column, the cell holding the row's selection area, and a column without a heading left out). Rows, cells,
 * headings and selection areas are found with Cloudscape's table selectors (`findRows`, `findBodyCell`,
 * `findColumnHeaders`, `findRowSelectionArea`); a row lacking a cell of a headed column is not a data row.
 */
export async function rowsOf(table: Locator): Promise<Record<string, string>[]> {
  const headers = inside(wrapper.findTable().findColumnHeaders());
  const rows = inside(wrapper.findTable().findRows());
  const columns = await table.locator(headers).count();
  const count = Math.min(await table.locator(rows).count(), ROWS_BOUND);
  const cells: string[][] = [];
  const selections: string[] = [];
  for (let r = 1; r <= count; r++) {
    const row: string[] = [];
    for (let c = 1; c <= columns; c++) row.push(inside(wrapper.findTable().findBodyCell(r, c)));
    cells.push(row);
    selections.push(inside(wrapper.findTable().findRowSelectionArea(r)));
  }
  return table.evaluate(
    (root, { headers, cells, selections }) => {
      const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      const names = [...root.querySelectorAll(headers)].map((th) => norm(th.textContent));
      const read: Record<string, string>[] = [];
      cells.forEach((row, r) => {
        const selection = root.querySelector(selections[r] ?? '');
        const record: Record<string, string> = {};
        let whole = true;
        row.forEach((selector, i) => {
          const name = names[i] ?? '';
          if (name === '') return;
          const cell = root.querySelector(selector);
          if (selection !== null && cell !== null && cell.contains(selection)) return;
          if (cell === null) whole = false;
          else record[name] = norm(cell.textContent);
        });
        if (whole) read.push(record);
      });
      return read;
    },
    { headers, cells, selections },
  );
}

/** Waits until the table's loading text is gone and its rows or its empty slot are shown. */
export async function settled(table: Locator, what: string): Promise<void> {
  const loading = table.locator(inside(wrapper.findTable().findLoadingText()));
  await expect(loading, `${what}: read`).toHaveCount(0, { timeout: 20_000 });
}

const FIRST_PAIR = wrapper.findKeyValuePairs().findItems().get(1);
/** The pairs of Cloudscape's key-value lists, and a pair's label and value as selectors below the pair. */
const PAIR = rel(wrapper.findKeyValuePairs().findItems());
const PAIR_LABEL = FIRST_PAIR.findLabel().toSelector().slice(FIRST_PAIR.toSelector().length).trim();
const PAIR_VALUE = FIRST_PAIR.findValue().toSelector().slice(FIRST_PAIR.toSelector().length).trim();

/** The text of the value of `label` in the key-value pairs inside `scope`; `null` when it has no such label. */
export async function valueOf(scope: Locator, label: string): Promise<string | null> {
  return scope.evaluate(
    (root, { wanted, pair, pairLabel, pairValue }) => {
      const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      for (const item of root.querySelectorAll(pair)) {
        const label = item.querySelector(pairLabel);
        const value = item.querySelector(pairValue);
        if (label !== null && value !== null && norm(label.textContent) === wanted) return norm(value.textContent);
      }
      return null;
    },
    { wanted: label, pair: PAIR, pairLabel: PAIR_LABEL, pairValue: PAIR_VALUE },
  );
}

/** Waits until the value of `label` on the page holds `want` (a copy control beside a value adds no text of its own). */
export async function expectValue(page: Page, label: string, want: string): Promise<void> {
  await expect
    .poll(() => valueOf(page.getByRole('main'), label), { message: `"${label}" holds "${want}"`, timeout: 15_000 })
    .toContain(want);
}

/** The flash items of type `type`, as one locator. */
export function flashItems(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Locator {
  return page.locator(wrapper.findFlashbar().findItemsByType(type).toSelector());
}

/** Waits for one flash item of `type` holding every text of `texts`. */
export async function expectFlash(page: Page, type: 'success' | 'error' | 'info' | 'warning', ...texts: string[]): Promise<void> {
  let item = flashItems(page, type);
  for (const text of texts) item = item.filter({ hasText: text });
  await expect(item, `a ${type} flash holding ${texts.map((t) => `"${t}"`).join(', ')}`).toHaveCount(1, { timeout: 20_000 });
}

/** The open dialog: Cloudscape's modal that is shown. */
export function dialogOf(page: Page): Locator {
  return page.locator(MODAL).filter({ visible: true });
}

/** The alerts inside `scope`. */
export function alertsIn(scope: Locator): Locator {
  return scope.locator(ALERT);
}

/** A container of the page whose header is the heading `title`. */
export function containerTitled(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator(CONTAINER)
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .last();
}

/** The code text of the container titled `title` (S3's definition, S6's input and output), as drawn. */
export async function codeOf(page: Page, title: string): Promise<string> {
  // The text is drawn by Cloudscape's `Box variant="code"`, a `code` element (its role `code`).
  const code = containerTitled(page, title).getByRole('code').first();
  return ((await code.innerText({ timeout: 15_000 })) ?? '').replace(/ /g, ' ').trim();
}

/** The next and previous page buttons of `table`. */
export function pagesOf(table: Locator) {
  return { next: table.locator(NEXT_PAGE).first(), previous: table.locator(PREVIOUS_PAGE).first() };
}

/** The most times a check presses "Load more" in a select to reach its option (the emulator holds other checks'). */
const LOAD_MORE_BOUND = 40;

/**
 * Opens the one select inside `scope` and brings its option `value` into the list: the role and key choices of S2 and
 * S4 have no search and read a page at a time, so "Load more" at the list's end is pressed until the option is
 * listed. A select that has a search is searched for `find` first, when given. Leaves the list open.
 */
async function openToOption(scope: Locator, value: string, find?: string): Promise<Locator> {
  const select = scope.locator(SELECT).first();
  await select.locator(SELECT_TRIGGER).click(ACTION);
  const open = select.locator(SELECT_OPEN);
  await expect(open, 'the list of the select').toBeVisible(ACTION);
  const search = select.locator(SELECT_FILTER);
  if (find !== undefined && (await search.count()) > 0) await search.fill(find, ACTION);
  const option = select.locator(optionByValue(value));
  const more = open.getByRole('button', { name: 'Load more', exact: true });
  for (let i = 0; i < LOAD_MORE_BOUND; i++) {
    await expect(option.or(more).first(), `the option ${value}, or "Load more"`).toBeVisible({ timeout: 20_000 });
    if (await option.isVisible()) return option;
    await more.click(ACTION);
  }
  await expect(option, `the option ${value}`).toBeVisible({ timeout: 20_000 });
  return option;
}

/** In the one select inside `scope`: opens it, brings the option `value` into the list (`openToOption`), chooses it. */
export async function chooseOption(scope: Locator, value: string, find?: string): Promise<void> {
  const select = scope.locator(SELECT).first();
  const option = await openToOption(scope, value, find);
  await option.click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/** The option `value` of the select inside `scope`, opened and brought into the list (`openToOption`); left open. */
export async function offeredOption(scope: Locator, value: string, find: string): Promise<Locator> {
  return openToOption(scope, value, find);
}

/** Closes the open select of `scope` with nothing chosen. */
export async function closeSelect(scope: Locator): Promise<void> {
  await scope.page().keyboard.press('Escape');
  await expect(scope.locator(SELECT).first().locator(SELECT_OPEN), 'the list after Escape').toHaveCount(0);
}

/** What the select inside `scope` shows as chosen. */
export function selectShown(scope: Locator): Locator {
  return scope.locator(SELECT).first().locator(SELECT_TRIGGER);
}

/** Whether a request the page sent is the Step Functions action `action`. */
function isAction(headers: Record<string, string>, action: string): boolean {
  return headers['x-amz-target'] === `AWSStepFunctions.${action}`;
}

/** Runs `act` and waits for the page's answer to the Step Functions action `action`. */
export async function answered(page: Page, action: string, act: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse((r) => isAction(r.request().headers(), action), { timeout: 30_000 });
  await act();
  await answer;
}

// --- S1 ---

/** The parts of S1 a check acts on. */
export function listScreen(page: Page) {
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  return {
    main,
    table,
    link: (name: string) => table.getByRole('link', { name, exact: true }),
    radio: (name: string) => main.getByRole('radio', { name, exact: true }),
    del: main.getByRole('button', { name: DELETE, exact: true }),
    create: main.getByRole('link', { name: CREATE_STATE_MACHINE, exact: true }).first(),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }),
    ...pagesOf(table),
  };
}

/** The most pages of S1 a check goes through to find its machine (the emulator holds other checks' machines). */
const PAGES_BOUND = 60;

/** Waits until S1 has read its page. */
export async function listSettled(page: Page): Promise<void> {
  const s = listScreen(page);
  await settled(s.table, 'the state machines');
  await expect(s.refresh, 'the list has been read').toBeEnabled({ timeout: 20_000 });
}

/**
 * On S1, goes from the page shown through the following pages until one shows the machine `name`; returns its row as
 * shown, or `null` when no page up to the last (bounded) shows it.
 */
export async function findMachineRow(page: Page, name: string): Promise<Record<string, string> | null> {
  const s = listScreen(page);
  for (let i = 0; i < PAGES_BOUND; i++) {
    await listSettled(page);
    const row = (await rowsOf(s.table)).find((each) => each.Name === name);
    if (row !== undefined) return row;
    if (!(await s.next.isEnabled())) return null;
    await answered(page, 'ListStateMachines', () => s.next.click(ACTION));
  }
  return null;
}

// --- S3 ---

/** The parts of S3 a check acts on. */
export function machineScreen(page: Page) {
  const main = page.getByRole('main');
  const executions = tableTitled(page, 'Executions');
  const tags = tableTitled(page, 'Tags');
  return {
    main,
    executions,
    tags,
    button: (name: string) => main.getByRole('button', { name, exact: true }).first(),
    link: (name: string) => main.getByRole('link', { name, exact: true }).first(),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }).first(),
    executionLink: (name: string) => executions.getByRole('link', { name, exact: true }),
    status: executions,
    ...pagesOf(executions),
  };
}

/** The tags S3 shows, as `key=value` texts, sorted. */
export async function shownTags(page: Page): Promise<string[]> {
  const table = machineScreen(page).tags;
  await settled(table, 'the tags');
  return (await rowsOf(table)).map((r) => `${r.Key ?? ''}=${r.Value ?? ''}`).sort();
}

// --- S2, S4 ---

/** The parts of S2 and S4 a check acts on. */
export function formScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Name', exact: true }),
    type: (label: 'Standard' | 'Express') => main.getByRole('radio', { name: new RegExp(`^${label}( |$)`) }),
    encryption: (label: string) => main.getByRole('radio', { name: new RegExp(`^${label}( |$)`) }),
    definition: main.getByRole('textbox', { name: 'Definition' }).first(),
    roleField: containerTitled(page, 'Permissions'),
    encryptionField: containerTitled(page, 'Encryption'),
    reusePeriod: main.getByRole('textbox', { name: 'Data key reuse period - optional', exact: true }),
    checkDefinition: main.getByRole('button', { name: CHECK_DEFINITION, exact: true }),
    problems: main.getByRole('list', { name: 'Problems in the definition' }),
    create: main.getByRole('button', { name: CREATE, exact: true }),
    save: main.getByRole('button', { name: SAVE, exact: true }),
    alert: main.locator(ALERT),
    tags: tagEditor(containerTitled(page, 'Tags - optional')),
  };
}

/** Chooses the role `arn` (named `name`) in the role choice of S2 or S4. */
export async function chooseRole(page: Page, arn: string, name: string): Promise<void> {
  const f = formScreen(page);
  await chooseOption(f.roleField, arn, name);
  await expect(selectShown(f.roleField), `the role choice shows ${name}`).toContainText(name);
}

/** The parts of a tag editor inside `scope` a check acts on. */
export function tagEditor(scope: Locator) {
  return {
    rows: scope.locator(EDITOR_ROWS),
    key: (row: number) => scope.locator(editorInput(row, 1)),
    value: (row: number) => scope.locator(editorInput(row, 2)),
    remove: (row: number) => scope.locator(editorRemove(row)),
    add: scope.getByRole('button', { name: 'Add tag', exact: true }),
  };
}

// --- S5 ---

/** The parts of S5 a check acts on. */
export function startScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Name - optional', exact: true }),
    input: main.getByRole('textbox', { name: 'Input' }).first(),
    start: main.getByRole('button', { name: START, exact: true }),
    alert: main.locator(ALERT),
    /** The Express result: the container whose header begins "Execution ". */
    result: main.locator(CONTAINER).filter({ has: page.getByRole('heading', { name: /^Execution / }) }),
  };
}

/** Fills S5's input with `text`, replacing what it held. */
export async function fillInput(page: Page, text: string): Promise<void> {
  await startScreen(page).input.fill(text, ACTION);
}

// --- S6 ---

/** The parts of S6 a check acts on. */
export function executionScreen(page: Page) {
  const main = page.getByRole('main');
  const history = tableTitled(page, 'History');
  return {
    main,
    history,
    stop: main.getByRole('button', { name: STOP, exact: true }),
    redrive: main.getByRole('button', { name: REDRIVE, exact: true }),
    refresh: main.getByRole('button', { name: REFRESH, exact: true }).first(),
    alert: main.locator(ALERT),
    ...pagesOf(history),
  };
}

/** S6's history as shown once read: ID, type, state, time and details of each event. */
export async function historyRows(page: Page): Promise<Record<string, string>[]> {
  const table = executionScreen(page).history;
  await settled(table, 'the history');
  return rowsOf(table);
}

/** Waits up to `boundMs`, with no press of "Refresh", until S6's "Status" reads `status`. */
export async function expectStatus(page: Page, status: string, boundMs = 30_000): Promise<void> {
  await expect
    .poll(() => valueOf(page.getByRole('main'), 'Status'), { message: `"Status" reads "${status}"`, timeout: boundMs })
    .toBe(status);
}
