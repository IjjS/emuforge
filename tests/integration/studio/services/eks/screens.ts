import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page, Locator } from '@playwright/test';
import { expect } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { formField, openSelect } from '../../support/form-choices';

const ui = createWrapper();
const table = ui.findTable();
export function screens(page: Page) {
  const main = page.getByRole('main');
  const rows = page.locator(table.findRows().toSelector());
  const modal = page.locator(ui.findModal().toSelector());
  const flash = page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
  const button = (name: string, scope = main) => scope.getByRole('button', { name }).click(ACTION);
  const title = (name: string) => expect(heading(page, name)).toBeVisible({ timeout: 20000 });
  const choose = async (label: string, value: string, scope: Locator = main) => {
    const menu = await openSelect(formField(scope, label));
    await menu.loadUntil(value);
    await menu.choose(value);
  };
  async function list() {
    await page.goto('/aws/eks/clusters');
    await title('Clusters');
  }
  async function detail(name: string) {
    await list();
    await rows.getByRole('link', { name, exact: true }).click(ACTION);
    await title(name);
  }
  const accepted = (text: string) => expect(flash).toContainText(text);
  return {
    main,
    rows,
    modal,
    button,
    title,
    choose,
    list,
    detail,
    accepted,
    empty: page.locator(table.findEmptySlot().toSelector()),
    firstInsight: page.locator(table.findRowSelectionArea(1).toSelector()).last(),
  };
}
