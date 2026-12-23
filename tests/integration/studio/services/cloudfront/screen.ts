import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect } from '../../support';
import { formField, openSelect } from '../../support/form-choices';
import { headerHeading, rowReading } from '../../support/service-screens';
export const list = '/aws/cloudfront/distributions';
export const ui = createWrapper();
export const table = (page: Page) => page.locator(ui.findTable().toSelector()).first();
export const main = (page: Page) => page.getByRole('main');
export const flash = (page: Page) => page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
export const input = (page: Page, name: string) => main(page).getByRole('textbox', { name }).first();
export const link = (page: Page, name: string) => main(page).getByRole('link', { name }).first();
export const button = (page: Page, name: string) => main(page).getByRole('button', { name }).first();
export async function follow(page: Page, id: string) {
  const { row } = await rowReading(table(page), 1, id);
  await row.getByRole('link', { name: id }).click();
  await expect(headerHeading(page)).toHaveText(id);
}
export async function select(page: Page, label: string, value: string) {
  const choices = await openSelect(formField(main(page), label));
  await choices.choose(value);
}

export function detailValue(page: Page, label: string) {
  const items = ui.findKeyValuePairs().findItems();
  const first = items.get(1);
  const below = (selector: string) => selector.slice(first.toSelector().length).trim();
  const key = page.locator(below(first.findLabel().toSelector())).filter({ hasText: label });
  return main(page).locator(items.toSelector()).filter({ has: key }).locator(below(first.findValue().toSelector()));
}
