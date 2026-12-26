import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect } from '../../support';
import { rowReading, headerHeading } from '../../support/service-screens';
import type { Given } from './direct';
export const ui = createWrapper();
export const list = '/aws/acm/certificates';
export const main = (page: Page) => page.getByRole('main');
export const button = (page: Page, name: string) => main(page).getByRole('button', { name });
export const input = (page: Page, name: string) => main(page).getByRole('textbox', { name });
export const flash = (page: Page) => page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
export const table = (page: Page) => page.locator(ui.findTable().toSelector()).first();
export const id = (arn: string) => arn.split('/').pop()!;
export const item = (page: Page, arn: string) => rowReading(table(page), 2, id(arn));
async function detail(page: Page, arn: string) {
  await expect(headerHeading(page)).toContainText(id(arn));
  await expect(main(page)).toContainText(arn);
}
export async function inspect(page: Page, arn: string) {
  const { row } = await item(page, arn);
  await row.getByRole('link', { name: id(arn) }).click();
  await detail(page, arn);
}
export async function receipt(page: Page, g: Given, name: string) {
  await expect(flash(page)).toBeVisible();
  const matches = (await g.inventory()).filter((r) => r.DomainName === name);
  for (const r of matches) g.hold(r.CertificateArn!);
  expect(matches).toHaveLength(1);
  const arn = matches[0]!.CertificateArn!;
  const { row } = await item(page, arn);
  await expect(row).toContainText(name);
  await flash(page)
    .getByRole('link', { name: id(arn) })
    .click();
  await detail(page, arn);
  return g.detail(arn);
}
export async function tag(page: Page, key: string, value: string) {
  const tags = page
    .locator(ui.findTable().findRows().toSelector())
    .filter({ has: page.getByRole('button', { name: 'Remove tag ' + key }) });
  await expect(tags).toContainText(value);
}
