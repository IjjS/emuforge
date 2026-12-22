// What Kinesis's browser checks find on its screens (issue 76, test-criteria/kinesis.md, "Browser checks"): the
// addresses of S1 to S3, the tables and their rows as drawn, the details of a stream's page, the dialogs and the
// flash. A part of a Cloudscape component is found with Cloudscape's test selectors, everything else by role and
// accessible name. Each read here is one step in the page, so a poll asserts on one state of the screen; nothing
// here asks the emulator (`kinesis.ts`).

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect } from '../../support/check';

const ui = createWrapper();
const table = ui.findTable();

export const STREAMS_PATH = '/aws/kinesis/streams';

/** The address of a stream's page S3: the name is a query value. */
export const streamPath = (name: string) => `${STREAMS_PATH}/stream?${new URLSearchParams({ name }).toString()}`;

/** The address of a consumer's page S4 (issue 766): the stream's name and the consumer's name are query values. */
export const consumerPath = (stream: string, name: string) =>
  `${STREAMS_PATH}/stream/consumer?${new URLSearchParams({ stream, name }).toString()}`;

/** How long the screen is waited for to follow the emulator (a stream becoming active, a list read again). */
export const FOLLOW_BOUND_MS = 60_000;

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

/** The table whose header reads `title` ("Streams", "Shards", "Tags"). */
export function tableTitled(page: Page, title: string): Locator {
  const heading = page.locator(below(table.findHeaderSlot().findHeader().findHeadingText()));
  return page.locator(table.toSelector()).filter({ has: heading.filter({ hasText: new RegExp(`^${title}$`) }) });
}

/** "Create stream" among the actions of S1's header (an empty list offers a second one below). */
export function createLink(page: Page): Locator {
  return page.locator(table.findHeaderSlot().toSelector()).getByRole('link', { name: 'Create stream', exact: true });
}

/** A link among the actions of the header of a table (one titled by `tableTitled`), by its accessible name. */
export function headerLink(root: Locator, name: string): Locator {
  return root.locator(below(table.findHeaderSlot())).getByRole('link', { name, exact: true });
}

/** The counter of the header of a table (one titled by `tableTitled`), as drawn. */
export function headerCounter(root: Locator): Locator {
  return root.locator(below(table.findHeaderSlot().findHeader().findCounter()));
}

/** A link among the page's details (its key-value pairs), by its accessible name. */
export function detailsLink(page: Page, name: string): Locator {
  return page.locator(ui.findKeyValuePairs().toSelector()).getByRole('link', { name, exact: true });
}

/** The table of the records read, which has no header: found by its label. */
export function recordsTable(page: Page): Locator {
  return page.locator(table.toSelector()).filter({ has: page.getByRole('table', { name: 'Shard records' }) });
}

/**
 * The data rows of a table at one moment, each as the texts of its cells as drawn, in the columns' order (a
 * selection column counted). The rows are Cloudscape's; a row's cells are its own children.
 */
export async function rowsNow(root: Locator): Promise<string[][]> {
  return root.locator(below(table.findRows())).evaluateAll((rows) =>
    rows.map((row) =>
      [...row.children].map((cell) => (cell as HTMLElement).innerText.replace(/^[ \n]+|[ \n]+$/g, '')),
    ),
  );
}

/** Whether the table says it is reading. */
function loadingOf(root: Locator): Locator {
  return root.locator(below(table.findLoadingText()));
}

/**
 * The row of the stream `name` on S1, looked for from the list's first page through its pages (S1 has no filter):
 * the texts of its name, status, capacity mode and creation time, or `undefined` when no page has it. The page the
 * row is on stays open.
 */
export async function streamRow(page: Page, name: string): Promise<string[] | undefined> {
  const root = tableTitled(page, 'Streams');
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
    const found = rows.find((row) => row[1] === name);
    if (found !== undefined) return found.slice(1);
    if (rows.length === 0 || (await next.isDisabled())) return undefined;
    await next.click();
  }
  throw new Error(`the list of streams did not end in ${String(MOST_PAGES)} pages`);
}

/** The labelled values of the page's details at one moment, each as drawn; empty while the page reads. */
export async function detailsNow(page: Page): Promise<Record<string, string>> {
  const items = ui.findKeyValuePairs().findItems();
  const first = items.get(1);
  const part = (selector: string) => selector.slice(first.toSelector().length).trim();
  const pairs = await page.locator(items.toSelector()).evaluateAll(
    (found, { label, value, button }) =>
      found.map((item) => {
        const name = (item.querySelector<HTMLElement>(label)?.innerText ?? '').trim();
        const cell = item.querySelector<HTMLElement>(value);
        let text = cell?.innerText ?? '';
        // Keep the displayed value, including a missing-value dash, apart from its inline edit control.
        if (cell && ['Capacity mode', 'Open shards', 'Retention', 'Largest record size'].includes(name)) {
          for (const control of cell.querySelectorAll<HTMLElement>(button)) {
            text = text.replace(control.innerText, '');
          }
        }
        return [name, text.trim()];
      }),
    {
      label: part(first.findLabel().toSelector()),
      value: part(first.findValue().toSelector()),
      button: ui.findButton().toSelector().replace(/^body /, ''),
    },
  );
  return Object.fromEntries(pairs) as Record<string, string>;
}

/** Waits until the details show each of `expected`. */
export async function expectDetails(page: Page, expected: Record<string, string>, what: string): Promise<void> {
  await expect.poll(() => detailsNow(page), { message: what, timeout: FOLLOW_BOUND_MS }).toMatchObject(expected);
}

/** Waits until the table reads exactly `expected` (`columns` cells of each row, from the first). */
export async function expectRows(root: Locator, expected: string[][], what: string): Promise<void> {
  const columns = expected[0]?.length ?? 0;
  await expect
    .poll(async () => (await rowsNow(root)).map((row) => row.slice(0, columns)), {
      message: what,
      timeout: FOLLOW_BOUND_MS,
    })
    .toEqual(expected);
}

export const modal = (page: Page) => page.locator(ui.findModal().toSelector()).filter({ visible: true });
export const modalHeader = (page: Page) => page.locator(ui.findModal().findHeader().toSelector()).filter({ visible: true });
export const modalFooter = (page: Page) => page.locator(ui.findModal().findFooter().toSelector()).filter({ visible: true });

/** Chooses `id` of the stream page's "Actions" and waits for the dialog titled `title`. */
export async function openAction(page: Page, id: string, title: string): Promise<void> {
  await button(page, 'Actions').click();
  await page.locator(ui.findButtonDropdown().findItemById(id).toSelector()).click();
  await expect(modalHeader(page)).toHaveText(title);
}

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

/** The selector of a part as Cloudscape gives it, without the `body` it starts from: for a locator below another. */
const within = (part: { toSelector(): string }) => part.toSelector().replace(/^body /, '');

/** The triggers of the selects of the Records part, in order: the shard, then where the read starts. */
export function recordSelects(page: Page): Locator {
  const records = page
    .locator(ui.findContainer().toSelector())
    .filter({ has: page.getByRole('heading', { name: 'Records', exact: true }) });
  return records.locator(within(ui.findSelect().findTrigger()));
}

export function modalSelects(page: Page): Locator {
  return modal(page).locator(within(ui.findSelect().findTrigger()));
}

export async function choose(page: Page, trigger: Locator, value: string) {
  await trigger.click();
  const option = ui.findSelect().findDropdown().findOptionByValue(value);
  await page.locator(option.toSelector()).filter({ visible: true }).click();
}
