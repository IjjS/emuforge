import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';

export const listPath = '/aws/secretsmanager/secrets';
export const detailPath = (name: string) => listPath + '/detail?name=' + encodeURIComponent(name);
export const ui = createWrapper();

export function button(root: Page | Locator, name: string) {
  return root.getByRole('button', { name, exact: true });
}

export function textbox(root: Page | Locator, name: string) {
  return root.getByRole('textbox', { name, exact: true });
}

export function modal(page: Page) {
  return page.locator(ui.findModal().toSelector());
}

export function success(page: Page) {
  return page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
}

export async function submit(page: Page, action: string) {
  await button(modal(page), action).click();
  await expect(modal(page)).toBeHidden();
  await expect(success(page)).toBeVisible();
}

export function secretLink(page: Page, name: string) {
  return page.locator(ui.findTable().findRows().toSelector()).getByRole('link', { name, exact: true });
}

/** Resolve the named row and use the published table cell selector inside that row. */
export async function namedRowCell(page: Page, identifyingControl: Locator, column: number) {
  const table = ui.findTable();
  const row = page.locator(table.findRows().toSelector()).filter({ has: identifyingControl });
  await expect(row).toBeVisible();
  const index = await row.evaluate((element) => (element as HTMLTableRowElement).sectionRowIndex + 1);
  return page
    .locator(table.findBodyCell(index, column).toSelector())
    .and(row.getByRole('cell').or(row.getByRole('rowheader')));
}

export async function detail(page: Page, name: string) {
  await page.goto(detailPath(name));
  await expect(button(page, 'Retrieve secret value')).toBeEnabled();
}

export function valueRequests(page: Page) {
  const operations: string[] = [];
  page.on('request', (request) => {
    const target = request.headers()['x-amz-target']?.split('.').at(-1);
    if (target === 'GetSecretValue' || target === 'BatchGetSecretValue') operations.push(target);
  });
  return operations;
}

/** Locate the value text regardless of whether the other controls in its panel change. */
export function revealedText(page: Page, value: string) {
  return page
    .locator(ui.findContainer().toSelector())
    .filter({ has: page.getByRole('heading', { name: 'Secret value', exact: true }) })
    .getByText(value);
}

export async function expectRevealedText(locator: Locator, value: string) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.textContent()).toBe(value);
}

export async function openSection(page: Page, name: string) {
  const toggle = button(page, name);
  await toggle.click();
  return page.locator(ui.findExpandableSection().toSelector()).filter({ has: toggle });
}
