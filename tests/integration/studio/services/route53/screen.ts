// What Route 53's browser checks find on its screens (issue 77, test-criteria/route53.md, "Browser checks"): the
// addresses of S1 to S3, the tables and their rows as drawn, the details of a zone's page, the dialogs, the rows of
// the tag dialog and the flash. A part of a Cloudscape component is found with Cloudscape's test selectors,
// everything else by role and accessible name. Each read here is one step in the page, so a poll asserts on one state
// of the screen; nothing here asks the emulator (`route53.ts`).

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect } from '../../support/check';

const ui = createWrapper();
const table = ui.findTable();
const editor = ui.findAttributeEditor();

export const ZONES_PATH = '/aws/route53/hosted-zones';

/** The start of the address of a zone's page S3; the zone's ID follows it. */
export const ZONE_PATH_START = `${ZONES_PATH}/zone/`;

/** The address of a zone's page S3. */
export const zonePath = (id: string) => `${ZONE_PATH_START}${encodeURIComponent(id)}`;

/** How long the screen is waited for to show what a read or a change gave. */
export const FOLLOW_BOUND_MS = 30_000;

/** The most pages of S1 a check goes through before it gives up; a guard. */
const MOST_PAGES = 400;

/** The selector of a part of a table, below the table's root. */
function below(part: { toSelector(): string }): string {
  const root = table.toSelector();
  const selector = part.toSelector();
  if (!selector.startsWith(`${root} `)) throw new Error(`the selector ${selector} is not below the table's, ${root}`);
  return selector.slice(root.length + 1);
}

export const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
export const textbox = (root: Page | Locator, name: string) => root.getByRole('textbox', { name, exact: true });

/** The table whose header reads `title` ("Hosted zones", "Records", "Tags"). */
export function tableTitled(page: Page, title: string): Locator {
  const heading = page.locator(below(table.findHeaderSlot().findHeader().findHeadingText()));
  return page.locator(table.toSelector()).filter({ has: heading.filter({ hasText: new RegExp(`^${title}$`) }) });
}

/** The actions of the header of a table (one titled by `tableTitled`): its buttons and links are found by role. */
export function headerOf(root: Locator): Locator {
  return root.locator(below(table.findHeaderSlot()));
}

/**
 * The data rows of a table at one moment, each as the texts of its cells as drawn, in the columns' order (a
 * selection column counted); a cell of several lines reads them joined by a line break, each without the white
 * space at its ends. The rows are Cloudscape's; a row's cells are its own children.
 */
export async function rowsNow(root: Locator): Promise<string[][]> {
  return root.locator(below(table.findRows())).evaluateAll((rows) =>
    rows.map((row) =>
      [...row.children].map((cell) =>
        (cell as HTMLElement).innerText
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '')
          .join('\n'),
      ),
    ),
  );
}

/** Whether the table says it is reading. */
function loadingOf(root: Locator): Locator {
  return root.locator(below(table.findLoadingText()));
}

/**
 * The row of the zone with the ID `id` on S1, looked for from the list's first page through its pages (S1 has no
 * filter): the texts of its name, type, record count, comment and ID, or `undefined` when no page has it. The page
 * the row is on stays open.
 */
export async function zoneRow(page: Page, id: string): Promise<string[] | undefined> {
  const root = tableTitled(page, 'Hosted zones');
  const pagination = ui.findPagination();
  const current = page.locator(pagination.findCurrentPage().toSelector());
  const next = page.locator(pagination.findNextPageButton().toSelector());
  await expect(loadingOf(root)).toBeHidden();
  if ((await current.innerText()).trim() !== '1') {
    await page.locator(pagination.findPageNumberByIndex(1).toSelector()).click();
  }
  for (let number = 1; number <= MOST_PAGES; number++) {
    await expect(current).toHaveText(String(number));
    await expect(loadingOf(root)).toBeHidden();
    const rows = await rowsNow(root);
    const found = rows.find((row) => row[5] === id);
    if (found !== undefined) return found.slice(1);
    if (rows.length === 0 || (await next.isDisabled())) return undefined;
    await next.click();
  }
  throw new Error(`the list of hosted zones did not end in ${String(MOST_PAGES)} pages`);
}

/**
 * The labelled values of the page's details at one moment, each as drawn, its lines joined by a line break; empty
 * while the page reads.
 */
export async function detailsNow(page: Page): Promise<Record<string, string>> {
  const items = ui.findKeyValuePairs().findItems();
  const first = items.get(1);
  const part = (selector: string) => selector.slice(first.toSelector().length).trim();
  const pairs = await page.locator(items.toSelector()).evaluateAll(
    (found, { label, value }) =>
      found.map((item) => [
        (item.querySelector<HTMLElement>(label)?.innerText ?? '').trim(),
        (item.querySelector<HTMLElement>(value)?.innerText ?? '')
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '')
          .join('\n'),
      ]),
    { label: part(first.findLabel().toSelector()), value: part(first.findValue().toSelector()) },
  );
  return Object.fromEntries(pairs) as Record<string, string>;
}

/** Waits until the details show each of `expected`. */
export async function expectDetails(page: Page, expected: Record<string, string>, what: string): Promise<void> {
  await expect.poll(() => detailsNow(page), { message: what, timeout: FOLLOW_BOUND_MS }).toMatchObject(expected);
}

/**
 * Waits until the table reads exactly `expected`: the cells of each row from the first data column (`selection`
 * says whether a selection column stands before it), as many as a row of `expected` has.
 */
export async function expectRows(
  root: Locator,
  expected: string[][],
  what: string,
  selection = false,
): Promise<void> {
  const skip = selection ? 1 : 0;
  const columns = expected[0]?.length ?? 0;
  await expect
    .poll(async () => (await rowsNow(root)).map((row) => row.slice(skip, skip + columns)), {
      message: what,
      timeout: FOLLOW_BOUND_MS,
    })
    .toEqual(expected);
}

export const modal = (page: Page) => page.locator(ui.findModal().toSelector()).filter({ visible: true });
export const modalHeader = (page: Page) => page.locator(ui.findModal().findHeader().toSelector()).filter({ visible: true });
export const modalFooter = (page: Page) => page.locator(ui.findModal().findFooter().toSelector()).filter({ visible: true });

/** Presses the dialog's `action` and waits until the dialog is closed. */
export async function confirm(page: Page, action: string): Promise<void> {
  await button(modalFooter(page), action).click();
  await expect(modal(page)).toBeHidden();
}

/** The page's success flashes. */
export function successFlash(page: Page): Locator {
  return page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
}

/** Waits until the page says exactly `message` as its one success. */
export async function expectFlash(page: Page, message: string): Promise<void> {
  await expect(successFlash(page)).toHaveText([message]);
}

/** The trigger of the page's one select (S2's "VPC"). */
export function selectTrigger(page: Page): Locator {
  return page.locator(ui.findSelect().findTrigger().toSelector());
}

/** The rows of the tag dialog's editor. */
export function tagRows(page: Page): Locator {
  return page.locator(editor.findRows().toSelector());
}

/** The key (`column` 1) or the value (`column` 2) of the tag dialog's row `row`, counted from 1. */
export function tagInput(page: Page, row: number, column: 1 | 2): Locator {
  return page.locator(editor.findRow(row).findField(column).findControl().findInput().findNativeInput().toSelector());
}

/** "Remove" of the tag dialog's row `row`, counted from 1. */
export function tagRemove(page: Page, row: number): Locator {
  return page.locator(editor.findRow(row).findRemoveButton().toSelector());
}

/** "Add tag" of the tag dialog. */
export function tagAdd(page: Page): Locator {
  return page.locator(editor.findAddButton().toSelector());
}

export async function chooseRecordOption(page: Page, name: string, value: string) {
  const trigger = page.locator(ui.findSelect().findTrigger().toSelector());
  await trigger.and(modal(page).getByRole('button', { name: new RegExp('^' + name) })).click();
  await page.locator(ui.findSelect().findDropdown().findOptionByValue(value).toSelector()).click();
}
