// The emulator side and the words of EventBridge's screens (test-criteria.md, issue 75), for the `events-*.spec.ts`
// checks.
//
// - Direct calls: EventBridge's own sender here, over `directJson` of `support/aws-clients-general.ts`, and that
//   file's `directSqs`, `directSns` and `directLogs` for what a rule points at (straight to the emulator,
//   SigV4-signed with the key it wrote for this run, TLS verified against its `ca.pem`).
//   A refusal is read from its JSON `__type` and `message`; "the emulator's reason" a line asks for is the `message`
//   of a direct call that is refused the same way, compared with what the screen shows.
// - `EventsSeeded`: what a check makes, every name under the check's prefix `<p>`. When the check ends it removes
//   every event bus of the emulator whose name starts with `<p>` with its rules and their targets, every rule of
//   `default` whose name starts with `<p>`, and the queues, topics and log groups the check made, those Studio's
//   actions made included.
// - The screens' words (requirement.md, section 4) and readers of what a screen shows.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { waitFor } from '../../support/wait';

import { type EventsSeeded } from './events-requests';

export * from './events-requests';

/**
 * The end of a check: removes what it made, then fails the check when a criteria line failed or when something
 * could not be removed (both are named when both happened). The removal is attempted whatever the lines did.
 */
export async function finish(lines: { end(): void }, seeded: EventsSeeded): Promise<void> {
  let cleanup: Error | undefined;
  try {
    await seeded.removeAll();
  } catch (e) {
    cleanup = e as Error;
  }
  try {
    lines.end();
  } catch (e) {
    if (cleanup === undefined) throw e;
    throw new Error(`${(e as Error).message}\n${cleanup.message}`);
  }
  if (cleanup !== undefined) throw cleanup;
}

// ---------------------------------------------------------------------------------------------------------------
// Paths and words.
// ---------------------------------------------------------------------------------------------------------------

export const EVENT_BUSES_PATH = '/aws/events/event-buses';
export const RULES_PATH = '/aws/events/rules';
export const CREATE_RULE_PATH = `${RULES_PATH}/create`;
export const SEND_EVENTS_PATH = '/aws/events/send-events';

/** A name as one segment of an address (requirement, section 3): percent-encoded, `.` and `..` behind a `*`. */
function segment(name: string): string {
  return name === '.' || name === '..' ? `*${name}` : encodeURIComponent(name);
}
/** S3's path for the event bus `bus`. */
export function busPath(bus: string): string {
  return `${EVENT_BUSES_PATH}/bus/${segment(bus)}`;
}
/** S6's path for the rule `rule` of `bus`. */
export function rulePath(bus: string, rule: string): string {
  return `${RULES_PATH}/rule/${segment(bus)}/${segment(rule)}`;
}
/** S4's, S5's and S7's address with `bus` as its `?bus=`, written as the screens write it. */
export function withBus(path: string, bus: string): string {
  return `${path}?${new URLSearchParams({ bus }).toString()}`;
}

export const EVENT_BUSES = 'Event buses';
export const RULES = 'Rules';
export const CREATE_RULE = 'Create rule';
export const SEND_EVENTS = 'Send events';
export const SEND = 'Send';
export const DELETE = 'Delete';
export const DELETE_RULE = 'Delete rule';
export const REMOVE = 'Remove';
export const ENABLE = 'Enable';
export const DISABLE = 'Disable';
export const ADD_TARGET = 'Add target';
export const NO_BUSES_MATCH = 'No event buses match';
export const NO_RULES_MATCH = 'No rules match';
export const RULE_NOT_FOUND = 'Rule not found';
export const DEFAULT_BUS_CANNOT_BE_DELETED = 'The default event bus cannot be deleted.';
export const AT_MOST_FIVE_TARGETS = 'A rule holds at most 5 targets.';
export const ADDRESS_NAMES_NO_BUS = 'The address names no event bus. Choose an event bus.';
export const EVENT_PATTERN = 'Event pattern';
export const EDIT_RULE = 'Edit rule';
export const SAVE = 'Save';
export const MANAGE_TAGS = 'Manage tags';
export const ADD_TAG = 'Add tag';
export const MATCHED_EVENT = 'Matched event';
export const DELIVERY_SETTINGS = 'Delivery settings';
export const ADD_INPUT_PATH = 'Add input path';
/** The fixed first choice of a role or dead-letter field. */
export const NONE = 'None';

/** The address of S8, Edit rule, of the rule `rule` of `bus` (issue 670). */
export function editRulePath(bus: string, rule: string): string {
  return `${rulePath(bus, rule)}/edit`;
}
/** S8's `h1`: "Edit rule" and the rule's name. */
export function editRuleHeading(rule: string): string {
  return `${EDIT_RULE} ${rule}`;
}
export function ruleSaved(name: string): string {
  return `Rule ${name} saved.`;
}
export function targetSaved(id: string): string {
  return `Target ${id} saved.`;
}
export function ruleTagsSaved(name: string): string {
  return `Tags of ${name} saved.`;
}
/** The accessible name of the control that edits the target `id`, and the heading of its dialog. */
export function editTarget(id: string): string {
  return `Edit target ${id}`;
}

export function busDeleted(name: string): string {
  return `Event bus ${name} deleted.`;
}
export function ruleCreated(name: string): string {
  return `Rule ${name} created.`;
}
export function ruleDeleted(name: string): string {
  return `Rule ${name} deleted.`;
}
export function ruleSwitched(name: string, to: 'enabled' | 'disabled'): string {
  return `Rule ${name} ${to}.`;
}
export function targetRemoved(id: string, rule: string): string {
  return `Target ${id} removed from ${rule}.`;
}
/** What the bus field says of a bus the emulator does not hold. */
export function busNotInEmulator(name: string): string {
  return `Event bus ${name} is not in your local emulator. Choose an event bus.`;
}
/** What the name's field says of a rule name the bus holds. */
export function ruleNameTaken(name: string, bus: string): string {
  return `A rule named ${name} already exists on ${bus}. Creating it again would replace it.`;
}
/** What the delete dialog says is removed with a rule of `count` targets (two or more): its whole sentence. */
export function ruleAndTargetsRemoved(count: number): string {
  return `The rule and its ${String(count)} targets are removed from your local emulator. This cannot be undone.`;
}
/** The heading of what Send events says when nothing was sent, and what stands below it. */
export const EVENT_NOT_SENT = 'The event was not sent.';
export const CHECK_THE_FORM = 'Check the form for details.';
export const CHECK_THE_BUS_FIELD = 'Check the event bus field.';
/** The accessible name of the control that removes the target `id` from its rule. */
export function removeTarget(id: string): string {
  return `Remove target ${id}`;
}

/** The state a screen shows for the `State` of a direct answer. */
export function stateText(state: string | undefined): string {
  return { ENABLED: 'Enabled', DISABLED: 'Disabled' }[state ?? ''] ?? '-';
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
const HEADING_TEXT = rel(wrapper.findHeader().findHeadingText());
const TEXT_FILTER = rel(wrapper.findTextFilter().findInput().findNativeInput());
const NEXT_PAGE = rel(wrapper.findPagination().findNextPageButton());
const PREVIOUS_PAGE = rel(wrapper.findPagination().findPreviousPageButton());
const CONTAINER = rel(wrapper.findContainer());
const FORM_FIELD = rel(wrapper.findFormField());
const FORM_FIELD_LABEL = inside(wrapper.findFormField().findLabel());
const FORM_FIELD_ERROR = inside(wrapper.findFormField().findError());
const SELECT = rel(wrapper.findSelect());
const SELECT_TRIGGER = inside(wrapper.findSelect().findTrigger());
const SELECT_OPEN = inside(wrapper.findSelect().findDropdown().findOpenDropdown());
const SELECT_OPTIONS = inside(wrapper.findSelect().findDropdown().findOptions());
const SELECT_FILTER = inside(wrapper.findSelect().findFilteringInput().findNativeInput());
const FIRST_OPTION = wrapper.findSelect().findDropdown().findOption(1);
/** An option's label, below the option: the trigger of a select that shows its choice as an option holds one. */
const OPTION_LABEL = below(FIRST_OPTION, FIRST_OPTION.findLabel());
/** The part of `whole` below `root`, for a locator that is `root`'s element. */
function below(root: { toSelector(): string }, whole: { toSelector(): string }): string {
  return whole.toSelector().slice(root.toSelector().length).trim();
}
const FIRST_FLASH = wrapper.findFlashbar().findItems().get(1);
/** A flash item's heading and content, below the item. */
const FLASH_HEADER = below(FIRST_FLASH, FIRST_FLASH.findHeader());
const FLASH_CONTENT = below(FIRST_FLASH, FIRST_FLASH.findContent());
const MODAL_CONTENT = below(wrapper.findModal(), wrapper.findModal().findContent());
const FIRST_PAIR = wrapper.findKeyValuePairs().findItems().get(1);
const PAIRS = rel(wrapper.findKeyValuePairs().findItems());
const PAIR_LABEL = below(FIRST_PAIR, FIRST_PAIR.findLabel());
const PAIR_VALUE = below(FIRST_PAIR, FIRST_PAIR.findValue());
/** The native input of the choice whose value is `value`, in a radio group. */
function radioByValue(value: string): string {
  return rel(wrapper.findRadioGroup().findInputByValue(value));
}
/** A text as a screen draws it: every run of white space one space, none at its ends. */
const norm = (text: string) => text.replace(/\s+/g, ' ').trim();
/** An option of a select by its value. */
function optionByValue(value: string): string {
  return inside(wrapper.findSelect().findDropdown().findOptionByValue(value));
}
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Opens `path` and waits for its `h1` `name`. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expect(heading(page, h1), `the h1 "${h1}" at ${path}`).toBeVisible({ timeout: 15_000 });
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
 * selection column has no heading and is left out). Headings, rows and cells are found with Cloudscape's selectors:
 * the cell under the heading `c` of the row `r` is `findBodyCell(r, c)`. No row is left out: a cell that is not there
 * under a named heading leaves its row without that heading, which no expectation of a text equals. A table that is
 * loading, empty or failed has no data row.
 */
export async function rowsOf(table: Locator): Promise<Record<string, string>[]> {
  const norm = (text: string) => text.replace(/\s+/g, ' ').trim();
  const headers = (await table.locator(TABLE_HEADERS).allTextContents()).map(norm);
  const count = await rowsIn(table).count();
  return Promise.all(
    Array.from({ length: count }, async (_, r) => {
      const row: Record<string, string> = {};
      await Promise.all(
        headers.map(async (header, c) => {
          if (header === '') return;
          const [text] = await table.locator(bodyCell(r + 1, c + 1)).allTextContents();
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
  await expect(table.locator(TABLE_EMPTY), `the table's empty state "${text}"`).toHaveText(text, { timeout: 15_000 });
  expect(await rowsOf(table), 'the rows beside the empty state').toEqual([]);
}

/** The table of the page's content whose header's heading reads `title` ("Rules", "Targets", "Tags"). */
export function tableTitled(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator(TABLE)
    .filter({ has: page.locator(HEADING_TEXT).filter({ hasText: new RegExp(`^${escaped(title)}$`) }) });
}

/** The flash items of type `type`, as one locator. */
export function flashItems(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Locator {
  return page.locator(wrapper.findFlashbar().findItemsByType(type).toSelector());
}

/** What a flash item shows: its heading (`null` without one) and its content, each whole. */
export interface ShownFlash {
  header: string | null;
  content: string;
}

/** The flash items of `type` as shown: the heading and the content of each, found with Cloudscape's selectors. */
export async function shownFlashes(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Promise<ShownFlash[]> {
  const items = flashItems(page, type);
  const count = await items.count();
  return Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const item = items.nth(i);
      const [header] = await item.locator(FLASH_HEADER).allTextContents();
      const [content] = await item.locator(FLASH_CONTENT).allTextContents();
      // A flash without a heading may still hold the heading's element, empty.
      const heading = norm(header ?? '');
      return { header: heading === '' ? null : heading, content: norm(content ?? '') };
    }),
  );
}

/**
 * Waits until the flash items of `type` are one, whose content is `content`, whole, and whose heading is `header`
 * (none when omitted).
 */
export async function expectFlash(
  page: Page,
  type: 'success' | 'error' | 'warning',
  content: string,
  header: string | null = null,
): Promise<void> {
  await expect
    .poll(() => shownFlashes(page, type), { message: `the one ${type} flash "${content}"`, timeout: 15_000 })
    .toEqual([{ header, content: norm(content) }]);
}

/** Whether a request the page sent to the engine is the EventBridge operation `operation`. */
export function isOperation(headers: Record<string, string>, operation: string): boolean {
  return headers['x-amz-target'] === `AWSEvents.${operation}`;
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
 * Runs `act` and waits for the page's answer to the SQS operation `operation`: the read of a queue's ARN a target's
 * queue field makes once a queue is chosen (`GetQueueAttributes`).
 */
export async function answeredBySqs(page: Page, operation: string, act: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse((r) => r.request().headers()['x-amz-target'] === `AmazonSQS.${operation}`, {
    timeout: 30_000,
  });
  await act();
  await answer;
}

/** The form fields of `scope` labelled exactly `label`, in document order. */
export function fields(scope: Locator, label: string): Locator {
  return scope
    .locator(FORM_FIELD)
    .filter({ has: scope.page().locator(FORM_FIELD_LABEL).filter({ hasText: new RegExp(`^${escaped(label)}$`) }) });
}

/** The form field of `scope` labelled exactly `label`: the innermost when one field holds another. */
export function field(scope: Locator, label: string): Locator {
  return fields(scope, label).last();
}

/** The error text of the form field `of`. */
export function fieldError(of: Locator): Locator {
  return of.locator(FORM_FIELD_ERROR);
}

/**
 * In the one select inside `scope`: opens it, types `find` into its own search when given (a list read from the
 * emulator, narrowed to what the check made), and chooses the option whose value is `value`.
 */
export async function chooseOption(scope: Locator, value: string, find?: string): Promise<void> {
  const select = scope.locator(SELECT).first();
  await select.locator(SELECT_TRIGGER).click(ACTION);
  if (find !== undefined) await select.locator(SELECT_FILTER).fill(find, ACTION);
  const option = select.locator(optionByValue(value));
  await expect(option, `the option ${value}`).toBeVisible({ timeout: 20_000 });
  await option.click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/**
 * In the one select inside `scope`, whose list is read from the emulator a page at a time and takes no search:
 * opens it and chooses the option whose value is `value`, asking for a further page with "Load more" while the
 * option is not among those read. Every page is waited for by what the list then shows (the option, more options,
 * or "Load more" again), within a bound; the emulator's list holds what other checks made too.
 */
export async function chooseListed(scope: Locator, value: string): Promise<void> {
  const select = scope.locator(SELECT).first();
  const option = select.locator(optionByValue(value));
  const options = select.locator(SELECT_OPTIONS);
  const more = select.getByRole('button', { name: 'Load more', exact: true });
  await select.locator(SELECT_TRIGGER).click(ACTION);
  let read = -1;
  for (let pages = 0; pages < 200; pages++) {
    const state = await waitFor(20_000, async () => {
      if ((await option.count()) > 0) return 'found' as const;
      const count = await options.count();
      // A page asked for is read once the list holds more options than before; "Load more" then stands again.
      if (count > read && (await more.isVisible())) return 'more' as const;
      return undefined;
    });
    if (state === 'found') {
      await option.click(ACTION);
      await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
      return;
    }
    if (state === undefined) break;
    read = await options.count();
    await more.click(ACTION);
  }
  throw new Error(`the list never offered the option ${value}`);
}

/** The select inside `scope`, for what it shows as chosen. */
export function selectOf(scope: Locator): Locator {
  return scope.locator(SELECT).first().locator(SELECT_TRIGGER);
}

/**
 * The label of the choice the select inside `scope` shows, for a select that shows a listed choice as an option (its
 * label above its description): the label alone, without the description. A fixed choice, as "None", is drawn
 * without the option's label part: read it with `fixedChoiceShown`.
 */
export function chosenLabelOf(scope: Locator): Locator {
  return selectOf(scope).locator(OPTION_LABEL);
}

/** What a select shows for its fixed choice `label` with its description below it: both, whole, and nothing else. */
export function fixedChoiceShown(label: string, description: string): RegExp {
  return new RegExp(`^${escaped(label)}\\s*${escaped(description)}$`);
}

/** The description of the fixed choice "None" of a rule's "Role". */
export const RULE_HAS_NO_ROLE = 'The rule has no role.';

/** The content of the open dialog `dialog`, below its heading and above its actions. */
export function dialogContent(dialog: Locator): Locator {
  return dialog.locator(MODAL_CONTENT);
}

/** The key-value pairs inside `scope` (a table's cell) as shown: each label with its value, whole. */
export async function pairsIn(scope: Locator): Promise<Record<string, string>> {
  const pairs = scope.locator(PAIRS);
  const count = await pairs.count();
  const read = await Promise.all(
    Array.from({ length: count }, async (_, i) => [
      norm((await pairs.nth(i).locator(PAIR_LABEL).allTextContents()).join(' ')),
      norm((await pairs.nth(i).locator(PAIR_VALUE).allTextContents()).join(' ')),
    ]),
  );
  return Object.fromEntries(read) as Record<string, string>;
}

/** The choice of the radio group inside the form field `of` whose value is `value`. */
export function radioOf(of: Locator, value: string): Locator {
  return of.locator(radioByValue(value));
}

/** The open dialog: Cloudscape's modal that is shown (one that is closed stays in the page, hidden). */
export function dialogOf(page: Page): Locator {
  return page.locator(MODAL).filter({ visible: true });
}

/** The label of the field a delete dialog asks the name in: of Delete rule's, and of the event bus's Delete. */
export const CONFIRM_RULE_NAME = "To confirm, type the rule's name.";
export const CONFIRM_BUS_NAME = "To confirm, type the event bus's name.";

/** In the open dialog: types `name` into the text field labelled `label`, whole, and chooses `action`. */
export async function confirmWith(page: Page, label: string, name: string, action: string): Promise<void> {
  const dialog = dialogOf(page);
  await expect(dialog, 'the dialog').toBeVisible();
  await dialog.getByRole('textbox', { name: label, exact: true }).fill(name, ACTION);
  await dialog.getByRole('button', { name: action, exact: true }).click(ACTION);
}

/**
 * The text `text`, whole, in the place of a page's data when the page holds a field too: inside a container of the
 * page's content that holds no form field (the field says the same text as its error).
 */
export function stateBesideFields(page: Page, text: string): Locator {
  return page
    .getByRole('main')
    .locator(CONTAINER)
    .filter({ hasNot: page.locator(FORM_FIELD) })
    .getByText(text, { exact: true });
}

/**
 * The reason a button that cannot be pressed gives: the text its `aria-describedby` names; `null` when the button
 * can be pressed or names none.
 */
export async function unavailableReason(button: Locator): Promise<string | null> {
  await expect(button, 'the button is on the page').toHaveCount(1);
  return button.evaluate((el) => {
    const off = el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled;
    if (!off) return null;
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id !== '');
    const text = ids
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text === '' ? null : text;
  });
}

/** Waits until `button` cannot be pressed and gives `reason` for it. */
export async function expectUnavailable(button: Locator, reason: string): Promise<void> {
  await expect.poll(() => unavailableReason(button), { message: `the button says "${reason}"`, timeout: 15_000 }).toBe(reason);
}

// --- The bus field (S4, S5, S7) ---------------------------------------------------------------------------------

/** The field "Event bus" of the page's content. */
export function busField(page: Page): Locator {
  return field(page.getByRole('main'), 'Event bus');
}

/** Chooses the event bus `name` in the bus field, from the emulator's list narrowed to that name. */
export async function chooseBus(page: Page, name: string): Promise<void> {
  await chooseOption(busField(page), name, name);
}

/** Waits until the bus field shows `name` as chosen and says nothing against it. */
export async function expectBusChosen(page: Page, name: string): Promise<void> {
  await expect(selectOf(busField(page)), `the bus field shows ${name}`).toHaveText(name, { timeout: 15_000 });
  await expect(fieldError(busField(page)), 'the bus field has no error').toHaveCount(0);
}

// --- S1, Event buses --------------------------------------------------------------------------------------------

/** The parts of S1 a check acts on. */
export function busList(page: Page) {
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  return {
    main,
    table,
    filter: table.locator(TEXT_FILTER),
    /** The selection control of the row whose Name cell is, whole, `name`: Cloudscape's row selection area. */
    select: async (name: string) => {
      const index = (await rowsOf(table)).findIndex((row) => row.Name === name);
      if (index < 0) throw new Error(`"Event buses" shows no row whose Name is ${name}`);
      await table.locator(inside(wrapper.findTable().findRowSelectionArea(index + 1))).click(ACTION);
    },
    link: (name: string) => rowsIn(table).getByRole('link', { name, exact: true }),
    del: main.getByRole('button', { name: DELETE, exact: true }),
    next: main.locator(NEXT_PAGE),
    previous: main.locator(PREVIOUS_PAGE),
  };
}

/**
 * Types `text` into the event bus list's filter and waits for the page's `ListEventBuses` of that prefix to be
 * answered, so nothing that follows meets the list while it is read again. `text` differs from the filter's text.
 */
export async function filterBuses(page: Page, text: string): Promise<void> {
  const answer = answerTo(page, 'ListEventBuses', (body) => (body.NamePrefix ?? '') === text);
  await busList(page).filter.fill(text, ACTION);
  await answer;
}

/** Waits until the names the event bus list shows are `want`, in that order. */
export async function expectBuses(page: Page, want: string[]): Promise<void> {
  await expectRows(busList(page).table, (r) => r.Name, want, `the event buses listed: ${want.join(', ')}`);
}

// --- S2, Create event bus ---------------------------------------------------------------------------------------

// --- S3, an event bus's page ------------------------------------------------------------------------------------

/** The parts of S3 a check acts on. */
export function busScreen(page: Page) {
  const main = page.getByRole('main');
  const rules = tableTitled(page, RULES);
  return {
    main,
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    link: (name: string) => main.getByRole('link', { name, exact: true }),
    tags: tableTitled(page, 'Tags'),
    rules,
    ruleLink: (name: string) => rowsIn(rules).getByRole('link', { name, exact: true }),
  };
}

// --- The rules listing (S3's section and S4) --------------------------------------------------------------------

/** What a rules listing shows of a rule. */
export interface ShownRule {
  name: string | undefined;
  state: string | undefined;
  trigger: string | undefined;
  description: string | undefined;
}

/** A row of a rules listing as `ShownRule`. */
export function shownRule(row: Record<string, string>): ShownRule {
  return { name: row.Name, state: row.State, trigger: row.Trigger, description: row.Description };
}

/**
 * Types `prefix` into the filter of the rules table `table` and waits for the page's `ListRules` of that prefix to
 * be answered. `prefix` differs from the filter's text and is not empty.
 */
export async function filterRules(page: Page, table: Locator, prefix: string): Promise<void> {
  const answer = answerTo(page, 'ListRules', (body) => body.NamePrefix === prefix);
  await table.locator(TEXT_FILTER).fill(prefix, ACTION);
  await answer;
}

/** Waits until the rule names the table `table` shows are `want`, in that order. */
export async function expectRules(table: Locator, want: string[]): Promise<void> {
  await expectRows(table, (r) => r.Name, want, `the rules listed: ${want.join(', ') || 'none'}`);
}

// --- S5, Create rule --------------------------------------------------------------------------------------------

/** The parts of S5 a check acts on. A target's fields are those of its row, the first row 1. */
export function createRuleScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    name: main.getByRole('textbox', { name: 'Rule name', exact: true }),
    nameField: field(main, 'Rule name'),
    description: main.getByRole('textbox', { name: 'Description - optional', exact: true }),
    /** The choices of "State", "What starts the rule" and "Unit", each by its value in its radio group. */
    state: (value: 'ENABLED' | 'DISABLED') => radioOf(field(main, 'State'), value),
    trigger: (value: 'pattern' | 'schedule') => radioOf(field(main, 'What starts the rule'), value),
    pattern: main.getByRole('textbox', { name: EVENT_PATTERN, exact: true }),
    rate: main.getByRole('textbox', { name: 'Rate', exact: true }),
    unit: (value: 'minute' | 'hour' | 'day') => radioOf(field(main, 'Unit'), value),
    addTarget: main.getByRole('button', { name: ADD_TARGET, exact: true }),
    /** The field labelled `label` of the targets, the `nth` of that label (1 the first) in document order. */
    targetField: (label: string, nth: number) => fields(main, label).nth(nth - 1),
    submit: main.getByRole('button', { name: CREATE_RULE, exact: true }),
  };
}

/** The text field inside the form field `of`. */
export function textOf(of: Locator): Locator {
  return of.getByRole('textbox');
}

// --- S6, a rule's page ------------------------------------------------------------------------------------------

/** The parts of S6 a check acts on. */
export function ruleScreen(page: Page) {
  const main = page.getByRole('main');
  const targets = tableTitled(page, 'Targets');
  return {
    main,
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    link: (name: string) => main.getByRole('link', { name, exact: true }),
    targets,
    remove: (id: string) => rowsIn(targets).getByRole('button', { name: removeTarget(id), exact: true }),
    /** The target's "Edit" (issue 670). */
    edit: (id: string) => rowsIn(targets).getByRole('button', { name: editTarget(id), exact: true }),
    /** The Tags table of the rule (issue 670). */
    tags: tableTitled(page, 'Tags'),
  };
}

/** The tags a Tags table shows, each key with its value, in the order of the keys. */
export async function shownTags(table: Locator): Promise<Record<string, string>> {
  const rows = (await rowsOf(table)).map((row) => [row.Key ?? '', row.Value ?? ''] as const);
  return Object.fromEntries([...rows].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** Waits until the Tags table `table` shows exactly `want`. */
export async function expectTags(table: Locator, want: Record<string, string>, what: string): Promise<void> {
  const sorted = Object.fromEntries(Object.entries(want).sort(([a], [b]) => (a < b ? -1 : 1)));
  await expect.poll(() => shownTags(table), { message: what, timeout: 15_000 }).toEqual(sorted);
}

// --- The attribute editors of a dialog (tags, a target's input paths) ------------------------------------------

const EDITOR = rel(wrapper.findAttributeEditor());
const EDITOR_ROWS = inside(wrapper.findAttributeEditor().findRows());
/** The native input of field `column` of row `row` (each 1 the first) of an attribute editor. */
function editorInput(row: number, column: number): string {
  return inside(wrapper.findAttributeEditor().findRow(row).findField(column).findControl().findInput().findNativeInput());
}
/** The remove button of row `row` (1 the first) of an attribute editor. */
function editorRemove(row: number): string {
  return inside(wrapper.findAttributeEditor().findRow(row).findRemoveButton());
}

/** The parts of the one attribute editor inside `scope` a check acts on, its add button named `add`. */
export function attributeEditor(scope: Locator, add: string) {
  const editor = scope.locator(EDITOR).last();
  return {
    rows: editor.locator(EDITOR_ROWS),
    first: (row: number) => editor.locator(editorInput(row, 1)),
    second: (row: number) => editor.locator(editorInput(row, 2)),
    remove: (row: number) => editor.locator(editorRemove(row)),
    add: scope.getByRole('button', { name: add, exact: true }),
    /** The 1-based row whose first field reads `text`; fails the check when no row holds it. */
    rowOf: async (text: string): Promise<number> => {
      const count = await editor.locator(EDITOR_ROWS).count();
      for (let row = 1; row <= count; row++) {
        if ((await editor.locator(editorInput(row, 1)).inputValue()) === text) return row;
      }
      throw new Error(`the editor holds no row whose first field reads ${text}`);
    },
  };
}

// --- S8, Edit rule (issue 670) ----------------------------------------------------------------------------------

/** The parts of S8 a check acts on. */
export function editRuleScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    /**
     * The name `rule` shown under "Rule name": the text that is, whole, `rule`, in the innermost block of the page's
     * content that holds both it and the label "Rule name", whole (the label's own box holds the label alone).
     */
    name: (rule: string) =>
      main
        .locator('div')
        .filter({ has: page.getByText('Rule name', { exact: true }) })
        .filter({ has: page.getByText(rule, { exact: true }) })
        .last()
        .getByText(rule, { exact: true }),
    description: main.getByRole('textbox', { name: 'Description', exact: true }),
    pattern: main.getByRole('textbox', { name: EVENT_PATTERN, exact: true }),
    roleField: field(main, 'Role'),
    save: main.getByRole('button', { name: SAVE, exact: true }),
  };
}

// --- Edit target, a dialog of S6 (issue 670) --------------------------------------------------------------------

/** The parts of the open dialog "Edit target" a check acts on. */
export function editTargetDialog(page: Page) {
  const dialog = dialogOf(page);
  return {
    dialog,
    receives: field(dialog, 'What the target receives'),
    paths: attributeEditor(dialog, ADD_INPUT_PATH),
    template: dialog.getByRole('textbox', { name: 'Input template', exact: true }),
    delivery: dialog.getByRole('button', { name: DELIVERY_SETTINGS, exact: true }),
    deadLetter: field(dialog, 'Dead-letter queue'),
    retryAttempts: textOf(field(dialog, 'Maximum retry attempts')),
    role: field(dialog, 'Role'),
    save: dialog.getByRole('button', { name: SAVE, exact: true }),
  };
}

/**
 * The cell under the heading `column` of the target `id` on a rule's page: the row is the one whose "ID" cell reads
 * `id`, whole; row, heading and cell are found with Cloudscape's selectors. Fails the check when no row holds it.
 */
export async function targetCell(page: Page, id: string, column: string): Promise<Locator> {
  const table = ruleScreen(page).targets;
  const headers = (await table.locator(TABLE_HEADERS).allTextContents()).map(norm);
  const at = headers.indexOf(column);
  const row = (await rowsOf(table)).findIndex((each) => each.ID === id);
  if (at < 0 || row < 0) throw new Error(`the targets table shows no cell "${column}" for the target ${id}`);
  return table.locator(bodyCell(row + 1, at + 1));
}

/** The targets a rule's page shows, each row as its headings' texts, in the order of their IDs. */
export async function shownTargets(page: Page): Promise<Record<string, string>[]> {
  return (await rowsOf(ruleScreen(page).targets)).sort((a, b) => ((a.ID ?? '') < (b.ID ?? '') ? -1 : 1));
}

/** Waits until the target IDs the rule's page shows are `want` (in the order of the IDs). */
export async function expectTargetIds(page: Page, want: string[]): Promise<void> {
  await expect
    .poll(async () => (await shownTargets(page)).map((row) => row.ID), {
      message: `the targets listed: ${want.join(', ') || 'none'}`,
      timeout: 15_000,
    })
    .toEqual([...want].sort());
}

// --- S7, Send events --------------------------------------------------------------------------------------------

/** The parts of S7 a check acts on. */
export function sendScreen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    source: main.getByRole('textbox', { name: 'Source', exact: true }),
    detailType: main.getByRole('textbox', { name: 'Detail type', exact: true }),
    detail: main.getByRole('textbox', { name: 'Detail', exact: true }),
    send: main.getByRole('button', { name: SEND, exact: true }),
  };
}

/**
 * Starts counting the `PutEvents` the page sends to the engine; the returned function gives the count so far. A
 * listener only: no request is intercepted.
 */
export function countPutEvents(page: Page): () => number {
  let sent = 0;
  page.on('request', (request) => {
    if (isOperation(request.headers(), 'PutEvents')) sent += 1;
  });
  return () => sent;
}
