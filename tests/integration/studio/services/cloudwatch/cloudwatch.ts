// The emulator side and the words of CloudWatch's alarm screens (test-criteria.md, issue 70), for the
// `cloudwatch-*.spec.ts` checks.
//
// - Direct calls: `directCloudWatch` here, AWS JSON 1.0 through `directPost` of `support/aws-clients-general.ts`
//   (straight to the emulator, SigV4-signed with the key it wrote for this run, TLS verified against its `ca.pem`).
//   A refusal is read from its JSON `__type` and `message`, and its code from the header `x-amzn-query-error`, which
//   the emulator sends to a request that carries `x-amzn-query-mode` as AWS's SDK's does; "the emulator's
//   reason" or "code" a line asks for is that of a direct call that is refused the same way, compared with what
//   the screen shows.
// - `CloudWatchSeeded`: the alarms and topics a check makes, every one named under the check's prefix `<p>`. When
//   the check ends it deletes every alarm of the emulator whose name starts with `<p>`, those Studio's actions made
//   included, composite alarms first, and the topics it made. A check ends with `finish`, which cleans up inside the
//   check so that what could not be removed fails it.
// - The screens' words (requirement.md) and readers of what a screen shows.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { EnvError, expect } from '../../support/check';
import { ACTION } from '../../support/frame';
import type { Lines } from '../../support/lines';

import type { CloudWatchSeeded } from './cloudwatch-requests';

export * from './cloudwatch-requests';

/**
 * Ends a check: removes what it made under its prefix (`CloudWatchSeeded.clean`), inside the check, then fails it
 * when a criteria line failed or the cleanup left something behind, naming both.
 */
export async function finish(lines: Lines, seeded: CloudWatchSeeded): Promise<void> {
  let cleanup: string | undefined;
  try {
    await seeded.clean();
  } catch (e) {
    if (e instanceof EnvError) throw e;
    cleanup = `cleanup: ${(e as Error).message}`;
  }
  try {
    lines.end();
  } catch (e) {
    throw cleanup === undefined ? e : new Error(`${(e as Error).message}\n${cleanup}`);
  }
  if (cleanup !== undefined) throw new Error(cleanup);
}

// ---------------------------------------------------------------------------------------------------------------
// Paths and words.
// ---------------------------------------------------------------------------------------------------------------

export const CLOUDWATCH_PATH = '/aws/cloudwatch';
export const ALARMS_PATH = `${CLOUDWATCH_PATH}/alarms`;
export const ALARM_PATH = `${ALARMS_PATH}/alarm`;
export const CREATE_ALARM_PATH = `${ALARMS_PATH}/create`;
export const EDIT_ALARM_PATH = `${ALARMS_PATH}/edit`;

/** The address of the page of the alarm `name`: the name is the query parameter `name`. */
export function alarmPath(name: string): string {
  return `${ALARM_PATH}?${new URLSearchParams({ name }).toString()}`;
}
/** The address of the edit form of the alarm `name`. */
export function editAlarmPath(name: string): string {
  return `${EDIT_ALARM_PATH}?${new URLSearchParams({ name }).toString()}`;
}

export const ALARMS = 'Alarms';
export const CREATE_ALARM = 'Create alarm';
export const EDIT_ALARM = 'Edit alarm';
export const SAVE_CHANGES = 'Save changes';
export const EDIT = 'Edit';
export const DELETE = 'Delete';
export const REFRESH = 'Refresh';
export const MANAGE_TAGS = 'Manage tags';
export const NO_ALARMS_MATCH = 'No alarms match';
export const ALARM_NOT_FOUND = 'Alarm not found';
export const NOT_A_TOPIC = 'Not a topic in the emulator';
export function alarmCreated(name: string): string {
  return `Alarm ${name} created.`;
}
export function alarmSaved(name: string): string {
  return `Alarm ${name} saved.`;
}
export function alarmDeleted(name: string): string {
  return `Alarm ${name} deleted.`;
}
export function deleteHeading(name: string): string {
  return `Delete alarm ${name}?`;
}
/** The sentence of the form's condition: how many periods of how many. */
export function alarmWhen(datapoints: number, periods: number): string {
  return `Alarm when ${String(datapoints)} out of ${String(periods)} periods meet the condition.`;
}
/** The state a screen shows for the `StateValue` of a direct answer. */
export function stateText(state: string | undefined): string {
  return { OK: 'OK', ALARM: 'In alarm', INSUFFICIENT_DATA: 'Insufficient data' }[state ?? ''] ?? '-';
}
/** The actions a screen shows for the `ActionsEnabled` of a direct answer. */
export function actionsText(enabled: boolean | undefined): string {
  return enabled === undefined ? '-' : enabled ? 'On' : 'Off';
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

export const TABLE = rel(wrapper.findTable());
/** The data rows of a table, below its root: a loading or an empty table has none. */
const TABLE_ROWS = inside(wrapper.findTable().findRows());
/** The column headings of a table, below its root, the selection column's (without a text) included. */
const TABLE_HEADERS = inside(wrapper.findTable().findColumnHeaders());
const TABLE_EMPTY = inside(wrapper.findTable().findEmptySlot());
const MODAL = wrapper.findModal().toSelector();
const MODAL_HEADER = inside(wrapper.findModal().findHeader());
const HEADING_TEXT = rel(wrapper.findHeader().findHeadingText());
const TEXT_FILTER = rel(wrapper.findTextFilter().findInput().findNativeInput());
const NEXT_PAGE = rel(wrapper.findPagination().findNextPageButton());
const PREVIOUS_PAGE = rel(wrapper.findPagination().findPreviousPageButton());
const FIRST_FLASH = wrapper.findFlashbar().findItems().get(1);
/** A flash item's content, as a selector below the item. */
const FLASH_CONTENT = FIRST_FLASH.findContent().toSelector().slice(FIRST_FLASH.toSelector().length).trim();
const CONTAINER = rel(wrapper.findContainer());
const FORM_FIELD = rel(wrapper.findFormField());
const SELECT = rel(wrapper.findSelect());
const SELECT_TRIGGER = inside(wrapper.findSelect().findTrigger());
const SELECT_OPEN = inside(wrapper.findSelect().findDropdown().findOpenDropdown());
const SELECT_FILTER = inside(wrapper.findSelect().findFilteringInput().findNativeInput());
const MULTISELECT = rel(wrapper.findMultiselect());
const TOGGLE = rel(wrapper.findToggle().findNativeInput());
const INPUT = rel(wrapper.findInput().findNativeInput());
const TEXTAREA = rel(wrapper.findTextarea().findNativeTextarea());
/** An option of a select or a multiselect by its value. */
function optionByValue(value: string): string {
  return inside(wrapper.findSelect().findDropdown().findOptionByValue(value));
}
/** The tags of the option the token `token` (1 the first) of a multiselect shows, below the multiselect's root. */
function tokenTags(token: number): string {
  return inside(wrapper.findMultiselect().findToken(token).findOption().findTags());
}
/** The description of the option the token `token` (1 the first) of a multiselect shows. */
function tokenDescription(token: number): string {
  return inside(wrapper.findMultiselect().findToken(token).findOption().findDescription());
}
/** The native input of field `column` (1 the first) of row `row` (1 the first) of an attribute editor. */
function editorInput(row: number, column: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findField(column).findControl().findInput().findNativeInput());
}
const norm = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The text each element of `found` draws, character for character: its text nodes that are drawn (not under
 * `display: none`, `visibility: hidden`, a zero opacity or a clipped-away box, and, but for white space alone, with a
 * box of their own), joined
 * in document order. A text that is in the page and not shown is no part of it, so a value hidden inside a shown
 * row, pair, alert or flash reads as absent. White space is as written; nothing is folded.
 */
export async function shownTexts(found: Locator): Promise<string[]> {
  return found.evaluateAll((els) => {
    const hidden = (from: Element): boolean => {
      for (let a: Element | null = from; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return true;
        if (cs.clip !== 'auto' && cs.clip !== '' && /absolute|fixed/.test(cs.position)) return true;
        if (/inset\(\s*50%/.test(cs.clipPath)) return true;
        const box = a.getBoundingClientRect();
        if (cs.overflow !== 'visible' && (box.width <= 1 || box.height <= 1)) return true;
      }
      return false;
    };
    return els.map((el) => {
      let text = '';
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const holder = node.parentElement;
        if (holder === null || hidden(holder)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        // White space between two words has no box of its own where the line breaks: it is kept with its holder.
        if ((node.textContent ?? '').trim() !== '' && range.getClientRects().length === 0) continue;
        text += node.textContent ?? '';
      }
      return text;
    });
  });
}

/** Waits until the texts the elements of `found` draw, white space folded, are `want`, each whole, in that order. */
export async function expectShown(found: Locator, want: string[], what: string, timeout = 15_000): Promise<void> {
  await expect
    .poll(async () => (await shownTexts(found)).map(norm), {
      message: what,
      timeout,
    })
    .toEqual(want.map(norm));
}

/** A text as an element draws it and how its white space is drawn. */
export interface DrawnText {
  /** The text the element draws, whole: every character, white space as written (`shownTexts`). */
  text: string;
  /**
   * Whether the element that holds the text's first characters keeps white space: its computed `white-space` is one
   * that draws repeated spaces and line feeds (`pre`, `pre-wrap`, `break-spaces`), whichever of them the area's
   * styles give a name.
   */
  keepsWhiteSpace: boolean;
}

/**
 * The text `element` draws, whole, and the computed `white-space` of the parent of its first text node. A name is
 * read so, never by an accessible name, which folds white space.
 */
export async function drawnText(element: Locator): Promise<DrawnText> {
  const [text] = await shownTexts(element);
  const whiteSpace = await element.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let first: Node | null = walker.nextNode();
    while (first !== null && (first.textContent ?? '') === '') first = walker.nextNode();
    return getComputedStyle(first?.parentElement ?? el).whiteSpace;
  });
  return { text: text ?? '', keepsWhiteSpace: ['pre', 'pre-wrap', 'break-spaces'].includes(whiteSpace) };
}

/** The heading text of the page's `h1`, found with Cloudscape's selector. */
export function pageHeading(page: Page): Locator {
  return page.locator(HEADING_TEXT).and(page.locator('h1 *')).first();
}

/** Waits until the page's `h1` is shown and reads `text`, character for character. */
export async function expectHeading(page: Page, text: string, timeout = 15_000): Promise<void> {
  await expect
    .poll(
      async () => {
        const heading = pageHeading(page);
        return (await heading.count()) === 1 && (await heading.isVisible()) ? (await drawnText(heading)).text : null;
      },
      { message: `the h1 ${JSON.stringify(text)}`, timeout },
    )
    .toBe(text);
}

/** Opens `path` and waits for its `h1` `h1`, character for character. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expectHeading(page, h1);
}

/** The data rows of the table `table`, found with Cloudscape's selector: what a row holds is looked for inside them. */
export function rowsIn(table: Locator): Locator {
  return table.locator(TABLE_ROWS);
}

/** The cell of data row `row` under heading `column` (each 1 the first) of a table, below its root. */
function bodyCell(row: number, column: number): string {
  return inside(wrapper.findTable().findBodyCell(row, column));
}

/**
 * The data rows of the table `table` as shown, each a record of its column headings' texts to its cells' texts (the
 * selection column has no heading and is left out), white space folded: a cell's text is what the cell draws
 * (`shownTexts`), so a value hidden inside a shown row reads as empty. Headings, rows and cells are found with
 * Cloudscape's selectors. A table that is loading, empty or failed has no data row; a row that is in the page and
 * not shown is an empty record, which no expectation of a text equals.
 */
export async function rowsOf(table: Locator): Promise<Record<string, string>[]> {
  const headers = (await table.locator(TABLE_HEADERS).allTextContents()).map(norm);
  const count = await rowsIn(table).count();
  return Promise.all(
    Array.from({ length: count }, async (_, r) => {
      const row: Record<string, string> = {};
      if (!(await rowsIn(table).nth(r).isVisible())) return row;
      await Promise.all(
        headers.map(async (header, c) => {
          if (header === '') return;
          const [text] = await shownTexts(table.locator(bodyCell(r + 1, c + 1)));
          if (text !== undefined) row[header] = norm(text);
        }),
      );
      return row;
    }),
  );
}

/** Waits until the rows of `table`, mapped by `pick`, equal `want`. */
export async function expectRows<T>(
  table: Locator,
  pick: (row: Record<string, string>) => T,
  want: T[],
  what: string,
  timeout = 15_000,
): Promise<void> {
  await expect.poll(async () => (await rowsOf(table)).map(pick), { message: what, timeout }).toEqual(want);
}

/** Waits until `table` shows no data row and its empty state reads `text`. */
export async function expectEmpty(table: Locator, text: string): Promise<void> {
  await expectShown(table.locator(TABLE_EMPTY), [text], `the table's empty state "${text}"`);
  expect(await rowsOf(table), 'the rows beside the empty state').toEqual([]);
}

/** The flash items of type `type`, as one locator. */
export function flashItems(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Locator {
  return page.locator(wrapper.findFlashbar().findItemsByType(type).toSelector());
}

/**
 * Waits until one flash item of `type` that is shown, and no more, draws `sentence`, whole (white space folded; the
 * content's drawn text, `shownTexts`); with `link`, the content is the sentence followed by a link of that name,
 * shown, and nothing else.
 */
export async function expectFlash(
  page: Page,
  type: 'success' | 'error' | 'warning',
  sentence: string,
  link?: string,
): Promise<void> {
  const contents = flashItems(page, type).filter({ visible: true }).locator(FLASH_CONTENT);
  const whole = (shown: string) => {
    const text = norm(shown);
    if (link === undefined) return text === norm(sentence);
    return text.endsWith(link) && norm(text.slice(0, text.length - link.length)) === norm(sentence);
  };
  await expect
    .poll(async () => (await shownTexts(contents)).filter(whole).length, {
      message: `one ${type} flash reading "${sentence}"${link === undefined ? '' : ` with the link "${link}"`}`,
      timeout: 15_000,
    })
    .toBe(1);
  if (link !== undefined) {
    await expect(
      flashItems(page, type).filter({ visible: true }).getByRole('link', { name: link, exact: true }),
      `the flash's link "${link}"`,
    ).toBeVisible();
  }
}

/** Whether a request the page sent to the engine is the CloudWatch operation `operation`. */
export function isOperation(headers: Record<string, string>, operation: string): boolean {
  return headers['x-amz-target'] === `GraniteServiceVersion20100801.${operation}`;
}

/** The answer to the page's `operation` whose JSON input satisfies `input` (any input when omitted). */
function answerTo(page: Page, operation: string, input?: (body: Record<string, unknown>) => boolean) {
  return page.waitForResponse(
    (r) => {
      if (!isOperation(r.request().headers(), operation)) return false;
      if (input === undefined) return true;
      try {
        return input(JSON.parse(r.request().postData() ?? '{}') as Record<string, unknown>);
      } catch {
        return false;
      }
    },
    { timeout: 30_000 },
  );
}

/** Runs `act` and waits for the page's answer to its `operation`. */
export async function answered(page: Page, operation: string, act: () => Promise<void>): Promise<void> {
  const answer = answerTo(page, operation);
  await act();
  await answer;
}

/**
 * The form field of `scope` whose control is labelled exactly `label`: the field is found from its control, which
 * the field's label names (an input, a text area, the trigger of a select or a multiselect).
 */
export function field(scope: Locator, label: string): Locator {
  return scope
    .locator(FORM_FIELD)
    .filter({ has: scope.page().getByLabel(label, { exact: true }) })
    .last();
}

/** The select of `scope`, opened: its trigger pressed, its list shown. */
async function opened(scope: Locator): Promise<Locator> {
  const select = scope.locator(SELECT).first();
  await select.locator(SELECT_TRIGGER).click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list of the select').toBeVisible(ACTION);
  return select;
}

/**
 * In the one select inside `scope`: opens it, types `find` into its own search when given (a list read from the
 * emulator, narrowed to what the check made), and chooses the option whose value is `value`.
 */
export async function chooseOption(scope: Locator, value: string, find?: string): Promise<void> {
  const select = await opened(scope);
  if (find !== undefined) await select.locator(SELECT_FILTER).fill(find, ACTION);
  const option = select.locator(optionByValue(value));
  await expect(option, `the option ${value === '' ? '(the first, fixed one)' : value}`).toBeVisible({ timeout: 20_000 });
  await option.click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/** The select inside `scope`, for what it shows as chosen. */
export function selectOf(scope: Locator): Locator {
  return scope.locator(SELECT).first().locator(SELECT_TRIGGER);
}

/** What the token `token` (1 the first) of the one multiselect inside `scope` shows: its description and tags. */
export function tokenOf(scope: Locator, token: number) {
  const multiselect = scope.locator(MULTISELECT).first();
  return {
    description: multiselect.locator(tokenDescription(token)),
    tags: multiselect.locator(tokenTags(token)),
  };
}

/** The open dialog: Cloudscape's modal that is shown (one that is closed stays in the page, hidden). */
export function dialogOf(page: Page): Locator {
  return page.locator(MODAL).filter({ visible: true });
}

/** The header of the open dialog, found with Cloudscape's selector. */
export function dialogHeader(page: Page): Locator {
  return dialogOf(page).locator(MODAL_HEADER);
}

/** In the open dialog: types `typed` into its one text field and chooses `action`. */
export async function confirmWith(page: Page, typed: string, action: string): Promise<void> {
  const dialog = dialogOf(page);
  await expect(dialog, 'the dialog').toBeVisible();
  await dialog.getByRole('textbox').fill(typed, ACTION);
  await dialog.getByRole('button', { name: action, exact: true }).click(ACTION);
}

// --- S1, Alarms -------------------------------------------------------------------------------------------------

/** The parts of S1 a check acts on. */
export function alarmList(page: Page) {
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  return {
    main,
    table,
    filter: table.locator(TEXT_FILTER),
    state: field(main, 'State'),
    /** The selection control of the alarm `name`: its accessible name is the alarm's name. */
    radio: (name: string) => rowsIn(table).getByRole('radio', { name, exact: true }),
    link: (name: string) => rowsIn(table).getByRole('link', { name, exact: true }),
    /** The link of the name in data row `row` (0 the first): a name with unusual white space is found by its place. */
    nameLink: (row: number) => rowsIn(table).nth(row).getByRole('link'),
    edit: main.getByRole('button', { name: EDIT, exact: true }),
    editLink: main.getByRole('link', { name: EDIT, exact: true }),
    del: main.getByRole('button', { name: DELETE, exact: true }),
    next: main.locator(NEXT_PAGE),
    previous: main.locator(PREVIOUS_PAGE),
  };
}

/**
 * Types `text` into the alarm list's filter and waits for the page's `DescribeAlarms` of that name prefix to be
 * answered, so nothing that follows meets the list while it is read again. `text` differs from the filter's text.
 */
export async function filterAlarms(page: Page, text: string): Promise<void> {
  const answer = answerTo(page, 'DescribeAlarms', (body) => (body.AlarmNamePrefix ?? '') === text);
  await alarmList(page).filter.fill(text, ACTION);
  await answer;
}

/**
 * Chooses the state of value `value` (`''` any state) in the alarm list's "State" and waits for the page's
 * `DescribeAlarms` of that state to be answered. `value` differs from the state chosen.
 */
export async function chooseState(page: Page, value: string): Promise<void> {
  const answer = answerTo(page, 'DescribeAlarms', (body) => (body.StateValue ?? '') === value);
  await chooseOption(alarmList(page).state, value);
  await answer;
}

/** Waits until the names the alarm list shows are `want`, in that order (white space folded). */
export async function expectAlarms(page: Page, want: string[]): Promise<void> {
  await expectRows(alarmList(page).table, (r) => r.Name, want, `the alarms listed: ${want.join(', ') || 'none'}`);
}

/** Opens Alarms and filters it by `prefix`. */
export async function openAlarms(page: Page, prefix: string): Promise<void> {
  await open(page, ALARMS_PATH, ALARMS);
  await filterAlarms(page, prefix);
}

// --- S3, an alarm's page ----------------------------------------------------------------------------------------

/** The parts of S3 a check acts on. */
export function alarmScreen(page: Page) {
  const main = page.getByRole('main');
  const history = page.getByRole('region', { name: 'History', exact: true });
  return {
    main,
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    /** The page's own "Refresh", not the history's. */
    refresh: main.getByRole('button', { name: REFRESH, exact: true }).first(),
    edit: main.getByRole('link', { name: EDIT, exact: true }),
    history,
    historyTable: history.locator(TABLE),
    historyRefresh: history.getByRole('button', { name: REFRESH, exact: true }),
    historyNext: history.locator(NEXT_PAGE),
    /** The table of the tags: the one that holds "Manage tags". */
    tags: main.locator(TABLE).filter({ has: page.getByRole('button', { name: MANAGE_TAGS, exact: true }) }),
    /** "Alarm not found" in the place of the alarm, whatever heading holds it. */
    notFound: main.getByRole('heading', { name: ALARM_NOT_FOUND, exact: true }),
    /** The way back to Alarms from a page that has no alarm to show: the link in the page's own container. */
    backToAlarms: main.locator(CONTAINER).getByRole('link', { name: ALARMS, exact: true }),
  };
}

/** Opens the page of the alarm `name` and waits for its `h1`, the name character for character. */
export async function openAlarm(page: Page, name: string): Promise<void> {
  await open(page, alarmPath(name), name);
}

/**
 * Presses `refresh` and waits for the page's answer to the `operation` it starts, then reads `read` once; repeated,
 * each try a new read of the emulator, until what is read equals `want` or `timeout` runs out.
 */
export async function refreshedUntil<T>(
  page: Page,
  refresh: Locator,
  operation: string,
  read: () => Promise<T>,
  want: T,
  what: string,
  timeout = 60_000,
): Promise<void> {
  await expect
    .poll(
      async () => {
        await answered(page, operation, () => refresh.click(ACTION));
        return read();
      },
      { message: what, timeout },
    )
    .toEqual(want);
}

// --- S2 and S4, the alarm form ----------------------------------------------------------------------------------

/** The parts of the alarm form (Create alarm and Edit alarm) a check acts on. */
export function alarmForm(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    /** The form itself, without the navigation and the crumbs around it. */
    form: main.locator('form'),
    name: field(main, 'Name').locator(INPUT),
    nameField: field(main, 'Name'),
    description: field(main, 'Description').locator(TEXTAREA),
    noDataYet: main.locator(TOGGLE),
    namespace: field(main, 'Namespace'),
    metricName: field(main, 'Metric name'),
    dimensions: field(main, 'Dimensions'),
    /**
     * With "Enter a metric that has no data yet" on: the typed namespace and metric name, and the dimensions in the
     * form's one attribute editor.
     */
    namespaceText: field(main, 'Namespace').locator(INPUT),
    metricNameText: field(main, 'Metric name').locator(INPUT),
    addDimension: main.getByRole('button', { name: 'Add dimension', exact: true }),
    dimensionName: (row: number) => main.locator(editorInput(row, 1)),
    dimensionValue: (row: number) => main.locator(editorInput(row, 2)),
    statistic: field(main, 'Statistic'),
    extendedStatistic: field(main, 'Extended statistic').locator(INPUT),
    period: field(main, 'Period'),
    comparison: field(main, 'Comparison'),
    threshold: field(main, 'Threshold').locator(INPUT),
    datapoints: field(main, 'Data points to alarm').locator(INPUT),
    periods: field(main, 'Evaluation periods').locator(INPUT),
    missingData: field(main, 'Missing data treatment'),
    enableActions: main.getByRole('checkbox', { name: 'Enable actions', exact: true }),
    inAlarm: field(main, 'In alarm'),
    create: main.getByRole('button', { name: CREATE_ALARM, exact: true }),
    save: main.getByRole('button', { name: SAVE_CHANGES, exact: true }),
  };
}

/** A metric named by hand, with "Enter a metric that has no data yet" on. */
export interface TypedMetric {
  namespace: string;
  metric: string;
  dimension?: { name: string; value: string };
}

/** Turns on "Enter a metric that has no data yet" and enters `typed`. */
export async function enterMetric(page: Page, typed: TypedMetric): Promise<void> {
  const form = alarmForm(page);
  await form.noDataYet.check(ACTION);
  await form.namespaceText.fill(typed.namespace, ACTION);
  await form.metricNameText.fill(typed.metric, ACTION);
  if (typed.dimension !== undefined) {
    await form.addDimension.click(ACTION);
    await form.dimensionName(1).fill(typed.dimension.name, ACTION);
    await form.dimensionValue(1).fill(typed.dimension.value, ACTION);
  }
}

/** Opens the edit form of the alarm `name` and waits until it shows the alarm's threshold `threshold`. */
export async function openEdit(page: Page, name: string, threshold: string): Promise<void> {
  await open(page, editAlarmPath(name), EDIT_ALARM);
  await expect(alarmForm(page).threshold, `the form holds the alarm's threshold ${threshold}`).toHaveValue(threshold, {
    timeout: 15_000,
  });
}
