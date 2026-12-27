import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page, Locator } from '@playwright/test';
import { expect } from '../../support/check';
import { resourceKinds } from '../../support/aws-entries';
import { ACTION, heading } from '../../support/frame';
import { formField, openSelect } from '../../support/form-choices';

const ui = createWrapper();
const table = ui.findTable();
export function screens(page: Page) {
  const main = page.getByRole('main');
  const inside = (part: { toSelector(): string }) => part.toSelector().slice(table.toSelector().length).trim();
  const namedTable = (name: string) =>
    page
      .locator(table.toSelector())
      .filter({ has: page.getByRole('table', { name }).or(page.getByRole('grid', { name })) });
  const clusters = namedTable('Clusters');
  const rows = clusters.locator(inside(table.findRows()));
  const tags = namedTable('Tags');
  const insights = namedTable('Insights');
  const cell = (root: Locator, row: number, column: number) => root.locator(inside(table.findBodyCell(row, column)));
  async function tag(key: string, value: string) {
    await expect(tags.locator(inside(table.findRows()))).toHaveCount(1);
    await expect(cell(tags, 1, 2)).toHaveText(key);
    await expect(cell(tags, 1, 3)).toHaveText(value);
  }
  async function selectInsight(id: string) {
    const lines = insights.locator(inside(table.findRows()));
    let match = 0;
    await expect
      .poll(async () => {
        for (let i = 1; i <= (await lines.count()); i++) {
          if ((await cell(insights, i, 7).allTextContents())[0]?.trim() === id) {
            match = i;
            return true;
          }
        }
        return false;
      })
      .toBe(true);
    await expect(cell(insights, match, 7)).toHaveText(id);
    await insights.locator(inside(table.findRowSelectionArea(match))).click(ACTION);
  }
  async function overview(index: number, label: string, value: string) {
    const item = ui.findKeyValuePairs().findItems().get(index);
    await expect(page.locator(item.findLabel().toSelector()).first()).toHaveText(label);
    await expect(page.locator(item.findValue().toSelector()).first()).toHaveText(value);
  }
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
  async function detail(name: string, fromService = false) {
    if (fromService) {
      await page.goto('/aws/eks');
      await resourceKinds(page).getByRole('link', { name: 'Clusters', exact: true }).click(ACTION);
      await title('Clusters');
    } else await list();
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
    empty: clusters.locator(inside(table.findEmptySlot())),
    tag,
    selectInsight,
    overview,
  };
}
