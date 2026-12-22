// The screens of ECR as the browser checks read them (test-criteria/ecr.md, issues 74, 757 and 758;
// `ecr-repositories.spec.ts`, `ecr-policies.spec.ts`, `ecr-image.spec.ts`): the addresses of S1 to S6 and of an
// image's own page, their words, and readers of what a
// screen shows. The emulator side is `ecr-direct.ts`.
//
// What is inside a Cloudscape component (a table's rows and cells, its pagination, a flash, a modal, a radio group's
// inputs, a toggle, an attribute editor's rows, a select's options) is found with Cloudscape's own test selectors,
// an option and a radio input by its value; everything else by role and accessible name. A reader waits for the
// settled screen: the rows or the table's empty slot, never a time.

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { expect } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { creationDateText, SEOUL } from '../../support/service-screens';

// ---------------------------------------------------------------------------------------------------------------
// Addresses and words.
// ---------------------------------------------------------------------------------------------------------------

export const REPOSITORIES_PATH = '/aws/ecr/repositories';
export const CREATE_PATH = '/aws/ecr/repositories/create';

/** S3, the page of the repository `name`. */
export function repositoryPath(name: string): string {
  return `/aws/ecr/repositories/detail?name=${encodeURIComponent(name)}`;
}

/** S4, the edit form of the repository `name`. */
export function editPath(name: string): string {
  return `/aws/ecr/repositories/edit?name=${encodeURIComponent(name)}`;
}

/** S5, the repository policy of the repository `name`. */
export function repositoryPolicyPath(name: string): string {
  return `/aws/ecr/repositories/policy?name=${encodeURIComponent(name)}`;
}

/** S6, the lifecycle policy of the repository `name`. */
export function lifecyclePolicyPath(name: string): string {
  return `/aws/ecr/repositories/lifecycle-policy?name=${encodeURIComponent(name)}`;
}

export const REPOSITORIES_H1 = 'Repositories';
export const CREATE = 'Create repository';
export const EDIT_H1 = 'Edit repository';
export const EDIT = 'Edit';
export const SAVE = 'Save changes';
export const DELETE = 'Delete';

/** The browser zone the checks set, for the dates a screen writes. */
export const ZONE = SEOUL;

/** A date of a direct answer as the screens write it in `ZONE`. */
export function dateText(date: Date | undefined): string {
  return creationDateText(date === undefined ? null : date.toISOString(), ZONE);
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
const TABLE_ROWS = inside(wrapper.findTable().findRows());
const TABLE_HEADERS = inside(wrapper.findTable().findColumnHeaders());
const TABLE_EMPTY = inside(wrapper.findTable().findEmptySlot());
export const NEXT_PAGE = rel(wrapper.findPagination().findNextPageButton());
const CURRENT_PAGE = rel(wrapper.findPagination().findCurrentPage());
const HEADER_TEXT = rel(wrapper.findHeader().findHeadingText());
const MODAL = rel(wrapper.findModal());
const MODAL_HEADER = inside(wrapper.findModal().findHeader());
const MODAL_CONTENT = inside(wrapper.findModal().findContent());
const MODAL_FOOTER = inside(wrapper.findModal().findFooter());
const TOGGLE_INPUT = rel(wrapper.findToggle().findNativeInput());
const CONTAINER = rel(wrapper.findContainer());
const CONTAINER_HEADER = inside(wrapper.findContainer().findHeader());
const EDITOR = rel(wrapper.findAttributeEditor());
const EDITOR_ROWS = inside(wrapper.findAttributeEditor().findRows());
function editorRemove(row: number): string {
  return inside(wrapper.findAttributeEditor().findRow(row).findRemoveButton());
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** How long a screen may take to show what a read of the emulator has to bring. */
export const READ_BOUND_MS = 30_000;

/** The most pages of "Repositories" a check goes through; a bound, not a condition. */
const MOST_PAGES = 400;

/** Opens `path` and waits for its `h1` `name`. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expect(heading(page, h1), `the h1 "${h1}" at ${path}`).toBeVisible({ timeout: 20_000 });
}

/** A data row of a table as shown: its column headings' texts to its cells' texts as drawn, each on one line. */
export type Row = Record<string, string>;

/**
 * The data rows of the Cloudscape table `table` as shown; a column whose heading has no text is left out. The
 * selection column's heading holds its group's label and is read like any other; a check names its columns with
 * `columnsOf`. A cell is read as drawn, its lines joined by one space, so the tags of an image read "v1 latest".
 */
export async function rowsOf(table: Locator): Promise<Row[]> {
  return table.evaluate(
    (root, sel) => {
      const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
      const headers = [...root.querySelectorAll(sel.headers)].map((th) => norm(th.textContent));
      const rows: Record<string, string>[] = [];
      for (const tr of root.querySelectorAll(sel.rows)) {
        const row: Record<string, string> = {};
        [...tr.children].forEach((cell, i) => {
          const header = headers[i] ?? '';
          if (header !== '') row[header] = norm((cell as HTMLElement).innerText);
        });
        rows.push(row);
      }
      return rows;
    },
    { headers: TABLE_HEADERS, rows: TABLE_ROWS },
  );
}

/** The table of `main` whose header's heading text is `name`. */
export function tableOf(main: Locator, name: string): Locator {
  return main.locator(TABLE).filter({
    has: main.page().locator(HEADER_TEXT).filter({ hasText: new RegExp(`^\\s*${escaped(name)}\\s*$`) }),
  });
}

/** The table of S1. */
export function repositoriesTable(page: Page): Locator {
  return tableOf(page.getByRole('main'), REPOSITORIES_H1);
}

/** The rows of `table` once it has settled: its rows, or none with its empty slot shown. */
async function settledRows(table: Locator, what: string): Promise<Row[]> {
  let rows: Row[] = [];
  await expect
    .poll(
      async () => {
        rows = await rowsOf(table);
        return rows.length > 0 || (await table.locator(TABLE_EMPTY).count()) > 0;
      },
      { message: `${what} has settled`, timeout: READ_BOUND_MS },
    )
    .toBe(true);
  return rows;
}

/** Goes to the next page of S1 when there is one and waits for other rows, or none; whether it went. */
async function nextPage(page: Page, table: Locator, before: Row[]): Promise<boolean> {
  const next = page.getByRole('main').locator(NEXT_PAGE);
  if (before.length === 0 || (await next.count()) === 0 || (await next.isDisabled())) return false;
  const shown = (rows: Row[]) => rows.map((each) => each.Name).join('\n');
  await next.click(ACTION);
  await expect
    .poll(
      async () => {
        const rows = await rowsOf(table);
        return rows.length === 0 ? (await table.locator(TABLE_EMPTY).count()) > 0 : shown(rows) !== shown(before);
      },
      { message: 'the next page of repositories', timeout: READ_BOUND_MS },
    )
    .toBe(true);
  return true;
}

/**
 * On S1, which has no filter and lists every repository of the run's emulator in the order they were made: from
 * the page shown, pages on until the row of `name` is shown; the row.
 */
export async function findRepositoryRow(page: Page, name: string): Promise<Row> {
  const table = repositoriesTable(page);
  for (let i = 0; i < MOST_PAGES; i++) {
    const rows = await settledRows(table, 'the repositories table');
    const row = rows.find((each) => each.Name === name);
    if (row !== undefined) return row;
    if (!(await nextPage(page, table, rows))) break;
  }
  throw new Error(`"Repositories" shows no row named ${name} from the page it was on to its last`);
}

/** On S1, on every page from its first to its last: no row of `name`. The list must be on its first page. */
export async function expectNoRepositoryRow(page: Page, name: string): Promise<void> {
  const table = repositoriesTable(page);
  await settledRows(table, 'the repositories table');
  await expect(page.getByRole('main').locator(CURRENT_PAGE), 'the list is on its first page').toHaveText('1');
  for (let i = 0; i < MOST_PAGES; i++) {
    const rows = await settledRows(table, 'the repositories table');
    expect(
      rows.filter((each) => each.Name === name),
      `no row named ${name} on page ${String(i + 1)}`,
    ).toEqual([]);
    if (!(await nextPage(page, table, rows))) return;
  }
  throw new Error(`"Repositories" did not end in ${String(MOST_PAGES)} pages`);
}

/** The columns `columns` of a row: what a line asserts of it, the selection column's own label left out. */
export function columnsOf(row: Row, ...columns: string[]): Row {
  return Object.fromEntries(columns.map((column) => [column, row[column] ?? '']));
}

/** Waits until `table` shows exactly the rows `want`, each given by the columns it names, in order. */
export async function expectRows(table: Locator, want: Row[], what: string): Promise<void> {
  const columns = [...new Set(want.flatMap((row) => Object.keys(row)))];
  await expect
    .poll(
      async () =>
        (await rowsOf(table)).map((row) => Object.fromEntries(columns.map((column) => [column, row[column]]))),
      { message: what, timeout: READ_BOUND_MS },
    )
    .toEqual(want);
}

/** Selects the row of `table` whose `column` is `value`, by its selection control. */
export async function selectRow(table: Locator, column: string, value: string): Promise<void> {
  const index = (await rowsOf(table)).findIndex((row) => row[column] === value);
  if (index < 0) throw new Error(`the table shows no row whose "${column}" is ${value}`);
  await table.locator(inside(wrapper.findTable().findRowSelectionArea(index + 1))).click(ACTION);
}

/** The text of the value of `label` in the key-value pairs inside `scope`, as drawn; `null` without such a label. */
export async function valueOf(scope: Locator, label: string): Promise<string | null> {
  return scope.evaluate((root, wanted) => {
    const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
    for (const dt of root.querySelectorAll('dt')) {
      if (norm(dt.textContent) !== wanted) continue;
      const dd = dt.nextElementSibling as HTMLElement | null;
      return dd === null ? null : norm(dd.innerText);
    }
    return null;
  }, label);
}

/** Waits until the values of the labels of `want` inside `scope` are exactly those of `want`. */
export async function expectValues(scope: Locator, want: Record<string, string>, what: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const shown: Record<string, string | null> = {};
        for (const label of Object.keys(want)) shown[label] = await valueOf(scope, label);
        return shown;
      },
      { message: what, timeout: READ_BOUND_MS },
    )
    .toEqual(want);
}

/** Waits until the page shows exactly one success flash, reading `text`. */
export async function expectSuccess(page: Page, text: string): Promise<void> {
  const items = page.locator(wrapper.findFlashbar().findItemsByType('success').toSelector());
  await expect
    .poll(async () => (await items.allTextContents()).map((each) => each.replace(/\s+/g, ' ').trim()), {
      message: `one success flash reading "${text}"`,
      timeout: READ_BOUND_MS,
    })
    .toEqual([text]);
}

/** The open dialog and its parts. */
export function dialogOf(page: Page) {
  const modal = page.locator(MODAL).filter({ visible: true });
  return {
    modal,
    header: modal.locator(MODAL_HEADER),
    content: modal.locator(MODAL_CONTENT),
    /** The dialog's own action `name`, in its footer. */
    action: (name: string) => modal.locator(MODAL_FOOTER).getByRole('button', { name, exact: true }),
  };
}

/** A button of `scope` by its name. */
export function button(scope: Locator | Page, name: string): Locator {
  return scope.getByRole('button', { name, exact: true });
}

/** An action of `scope` by its name, whether the screen draws it as a button or as a link to another screen. */
export function action(scope: Locator | Page, name: string): Locator {
  return scope.getByRole('button', { name, exact: true }).or(scope.getByRole('link', { name, exact: true })).first();
}

/** The radio input of `value` in a radio group of `scope` (tag mutability, encryption type). */
export function radio(scope: Locator, value: string): Locator {
  return scope.locator(rel(wrapper.findRadioGroup().findInputByValue(value)));
}

/** The label the radio input of `value` stands under, as drawn: its accessible name. */
export function radioNamed(scope: Locator, name: string): Locator {
  return scope.getByRole('radio', { name, exact: true });
}

/** The "Scan on push" toggle of the form inside `scope`. */
export function scanToggle(scope: Locator): Locator {
  return scope.locator(TOGGLE_INPUT);
}

/** The rows of the resource tags' editor of the form inside `scope`: the last attribute editor of the form. */
function tagRows(scope: Locator): Locator {
  return scope.locator(EDITOR).last().locator(EDITOR_ROWS);
}

/** Sets the value of the resource tag row whose key is `key`. */
export async function setTagValue(scope: Locator, key: string, value: string): Promise<void> {
  const index = await tagRowIndex(scope, key);
  await tagRows(scope).nth(index).getByRole('textbox').nth(1).fill(value, ACTION);
}

/** Removes the resource tag row whose key is `key`. */
export async function removeTag(scope: Locator, key: string): Promise<void> {
  const index = await tagRowIndex(scope, key);
  const rows = tagRows(scope);
  const before = await rows.count();
  await scope.locator(EDITOR).last().locator(editorRemove(index + 1)).click(ACTION);
  await expect(rows, `the tag rows after the row of ${key} is removed`).toHaveCount(before - 1);
}

async function tagRowIndex(scope: Locator, key: string): Promise<number> {
  const rows = tagRows(scope);
  for (let i = 0; i < (await rows.count()); i++) {
    if ((await rows.nth(i).getByRole('textbox').nth(0).inputValue()) === key) return i;
  }
  throw new Error(`the resource tags show no row whose key is ${key}`);
}

// ---------------------------------------------------------------------------------------------------------------
// The policies of S3, S5 and S6 (issue 757).
// ---------------------------------------------------------------------------------------------------------------

export const REPOSITORY_POLICY = 'Repository policy';
export const LIFECYCLE_POLICY = 'Lifecycle policy';
export const PREVIEW_PART = 'Lifecycle policy preview';
export const EDIT_REPOSITORY_POLICY_H1 = 'Edit repository policy';
export const EDIT_LIFECYCLE_POLICY_H1 = 'Edit lifecycle policy';
export const POLICY_DOCUMENT = 'Policy document';
export const LIFECYCLE_POLICY_DOCUMENT = 'Lifecycle policy document';
export const FORCE = 'Allow a policy that blocks later changes';
export const PREVIEW = 'Preview';
/** The heading the preview part shows over the status of a preview that is no longer running. */
export const LAST_PREVIEW_RUN = 'Last preview run';
/** The label of the field the delete dialog of an image or of a policy is confirmed in. */
export const CONFIRM_DELETE = 'To confirm, type delete.';
/** The label of the field the delete dialog of a repository is confirmed in. */
export const CONFIRM_REPOSITORY_NAME = "To confirm, type the repository's name.";

/** The section of `main` (a Cloudscape container) whose header's heading text is `title`. */
export function sectionOf(main: Locator, title: string): Locator {
  return main.locator(CONTAINER).filter({
    has: main
      .page()
      .locator(`${CONTAINER_HEADER} ${HEADER_TEXT}`)
      .filter({ hasText: new RegExp(`^\\s*${escaped(title)}\\s*$`) }),
  });
}

/** The policy text a policy section shows, as drawn; `null` while it shows none. */
export async function policyShown(section: Locator): Promise<string | null> {
  const pre = section.locator('pre');
  return (await pre.count()) === 0 ? null : pre.innerText();
}

/** Waits until the policy section shows a text of which `holds` is true. */
export async function expectPolicyShown(
  section: Locator,
  holds: (text: string) => boolean,
  what: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const shown = await policyShown(section);
        return shown === null ? 'no text shown' : holds(shown) ? true : shown;
      },
      { message: what, timeout: READ_BOUND_MS },
    )
    .toBe(true);
}

/** The table of the preview part `part`. */
export function previewTable(part: Locator): Locator {
  return part.locator(TABLE);
}

/** The field the open dialog is confirmed in, by its label. */
export function confirmField(page: Page, label: string): Locator {
  return dialogOf(page).content.getByRole('textbox', { name: label, exact: true });
}

// ---------------------------------------------------------------------------------------------------------------
// An image's own page (issue 758).
// ---------------------------------------------------------------------------------------------------------------

/** The page of the image `digest` of the repository `name`. */
export function imagePath(name: string, digest: string): string {
  return `/aws/ecr/repositories/image?name=${encodeURIComponent(name)}&digest=${encodeURIComponent(digest)}`;
}

export const DETAILS = 'Details';
export const TAGS = 'Tags';
export const MANIFEST = 'Manifest';
export const IMAGES = 'Images';
export const REMOVE_TAG = 'Remove tag';

/** The words the image's page shows for an image's status; any other value is shown as it came. */
const STATUS_WORDS: Readonly<Record<string, string>> = {
  ACTIVE: 'Active',
  ARCHIVED: 'Archived',
  ACTIVATING: 'Activating',
};

/** An image's status of a direct answer as the image's page writes it. */
export function statusText(status: string | undefined): string {
  return status === undefined ? '-' : (STATUS_WORDS[status] ?? status);
}

const sizeNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false });

/** A size of a direct answer as the image's page writes it: decimal units, at most two decimals, no grouping. */
export function imageSizeText(bytes: number | undefined): string {
  if (bytes === undefined) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return `${sizeNumber.format(size)} ${units[unit]}`;
}

/** The link of the image `digest` in the Images table of a repository's page: the digest's own text. */
export function digestLink(main: Locator, digest: string): Locator {
  return tableOf(main, IMAGES).getByRole('link', { name: digest, exact: true });
}

/** The button `name` of the row of `table` whose `column` is `value`. */
export async function rowButton(table: Locator, column: string, value: string, name: string): Promise<Locator> {
  const index = (await rowsOf(table)).findIndex((row) => row[column] === value);
  if (index < 0) throw new Error(`the table shows no row whose "${column}" is ${value}`);
  return table.locator(TABLE_ROWS).nth(index).getByRole('button', { name, exact: true });
}

/** The manifest text the Manifest section shows, character for character; `null` while it shows none. */
export async function manifestShown(section: Locator): Promise<string | null> {
  const pane = section.getByRole('region', { name: 'Manifest text' }).locator('pre');
  return (await pane.count()) === 0 ? null : pane.textContent();
}
