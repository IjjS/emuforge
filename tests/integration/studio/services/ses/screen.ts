import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';
import { formField, openSelect } from '../../support/form-choices';
import { rowReading } from '../../support/service-screens';

const ui = createWrapper();
export const list = '/aws/ses/email-identities';
export const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
export const table = (page: Page) => page.locator(ui.findTable().toSelector());
export const next = (page: Page) => page.locator(ui.findPagination().findNextPageButton().toSelector());
export const cell = (page: Page, row: number, column: number) =>
  page.locator(ui.findTable().findBodyCell(row, column).toSelector());

export async function follow(page: Page, name: string) {
  const { row } = await rowReading(table(page), 1, name);
  await row.getByRole('link', { name, exact: true }).click();
  await details(page, { Identity: name });
}

export async function details(page: Page, expected: Record<string, string>) {
  const items = ui.findKeyValuePairs().findItems();
  const first = items.get(1);
  const below = (selector: string) => selector.slice(first.toSelector().length).trim();
  await expect
    .poll(() =>
      page
        .locator(items.toSelector())
        .evaluateAll(
          (nodes, parts) =>
            Object.fromEntries(
              nodes.map((node) => [
                node.querySelector<HTMLElement>(parts.label)?.innerText.trim(),
                node.querySelector<HTMLElement>(parts.value)?.innerText.trim().split(/\n+/).join('\n'),
              ]),
            ),
          { label: below(first.findLabel().toSelector()), value: below(first.findValue().toSelector()) },
        ),
    )
    .toMatchObject(expected);
}

export async function choose(scope: Locator, label: string, value: string) {
  const choices = await openSelect(formField(scope, label));
  await choices.option(value).click();
}

export async function success(page: Page, message: string) {
  await expect(page.locator(ui.findFlashbar().findItemsByType('success').toSelector())).toContainText([message]);
}

export async function edit(page: Page, name: string, label: string, value: string, shown: string) {
  const title = 'Edit ' + (label.startsWith('DKIM') ? label : label.toLowerCase());
  await button(page, title).click();
  const dialog = page.locator(ui.findModal().toSelector()).filter({ visible: true });
  await expect(dialog).toHaveAccessibleName(title);
  await choose(dialog, label, value);
  await button(dialog, 'Save changes').click();
  await expect(dialog).toBeHidden();
  await success(page, label + ' updated for ' + name + '.');
  await details(page, { Identity: name, [label]: shown });
}

export async function listedNames(page: Page) {
  const rows = page.locator(ui.findTable().findRows().toSelector());
  await expect(rows.first()).toBeVisible();
  await expect(page.locator(ui.findTable().findLoadingText().toSelector())).toBeHidden();
  return rows.getByRole('link').allInnerTexts();
}
