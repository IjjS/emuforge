import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { CacheCluster } from '@aws-sdk/client-elasticache';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';
import { formField, openSelect } from '../../support/form-choices';
import { rowReading } from '../../support/service-screens';

const ui = createWrapper();
export const modal = (page: Page) => page.locator(ui.findModal().toSelector()).filter({ visible: true });
export const modalHeader = (page: Page) =>
  page.locator(ui.findModal().findHeader().toSelector()).filter({ visible: true });
export const list = '/aws/elasticache/cache-clusters';
export const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });
export const table = (page: Page) => page.locator(ui.findTable().toSelector());
export const empty = (page: Page) => page.locator(ui.findTable().findEmptySlot().toSelector());
export const loading = (page: Page) => page.locator(ui.findTable().findLoadingText().toSelector());
export const rows = (page: Page) => page.locator(ui.findTable().findRows().toSelector());
export const refresh = (page: Page) => button(page.getByRole('main'), 'Refresh').click();
export async function follow(page: Page, id: string) {
  const { row } = await rowReading(table(page), 1, id);
  await row.getByRole('link', { name: id, exact: true }).click();
  await details(page, { 'Cluster ID': id });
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

export async function cells(page: Page, index: number, row: number, values: (string | number | undefined)[]) {
  const root = ui.findTable();
  const grid = table(page).nth(index);
  for (const [i, value] of values.entries()) {
    const part = root
      .findBodyCell(row, i + 1)
      .toSelector()
      .slice(root.toSelector().length)
      .trim();
    await expect(grid.locator(part)).toHaveText(String(value ?? '-'));
  }
}
export async function configuration(page: Page, c: CacheCluster) {
  await details(page, {
    'Cluster ID': c.CacheClusterId!,
    Status: c.CacheClusterStatus!,
    Engine: c.Engine!,
    'Engine version': c.EngineVersion!,
    'Node type': c.CacheNodeType!,
    Nodes: String(c.NumCacheNodes),
    ARN: c.ARN!,
    'Configuration endpoint': c.ConfigurationEndpoint?.Address ?? '-',
    'Configuration port': String(c.ConfigurationEndpoint?.Port ?? '-'),
    'Parameter group': c.CacheParameterGroup!.CacheParameterGroupName!,
    'Parameter apply status': c.CacheParameterGroup!.ParameterApplyStatus!,
  });
  expect(c.CacheNodes!.length).toBeGreaterThan(0);
  for (const [i, n] of c.CacheNodes!.entries())
    await cells(page, 1, i + 1, [
      n.CacheNodeId,
      n.CacheNodeStatus,
      n.CustomerAvailabilityZone,
      n.Endpoint?.Address,
      n.Endpoint?.Port,
      n.ParameterGroupStatus,
    ]);
}
