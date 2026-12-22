import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { GraphqlApi } from '@aws-sdk/client-appsync';
import type { Page, Locator } from '@playwright/test';
import { expect } from '../../support/check';
import { formField, openSelect } from '../../support/form-choices';
import { rowReading } from '../../support/service-screens';

const ui = createWrapper();
export const list = '/aws/appsync/graphql-apis';
export const button = (scope: Locator | Page, name: string) => scope.getByRole('button', { name, exact: true });
export const main = (p: Page) => p.getByRole('main');
export const modal = (p: Page) => p.locator(ui.findModal().toSelector()).filter({ visible: true });
export const table = (p: Page) => p.locator(ui.findTable().toSelector());
export const rows = (p: Page) => p.locator(ui.findTable().findRows().toSelector());
export const empty = (p: Page) => p.locator(ui.findTable().findEmptySlot().toSelector());
export const nameField = (p: Page) => formField(main(p), 'Name').getByRole('textbox', { name: 'Name', exact: true });
export async function choose(p: Page, label: string, value: string) {
  const dropdown = await openSelect(formField(main(p), label));
  await dropdown.option(value).click();
}
export async function success(p: Page, message: string) {
  await expect(p.locator(ui.findFlashbar().findItemsByType('success').toSelector())).toContainText([message]);
}
export async function listed(p: Page, api: GraphqlApi) {
  const { row } = await rowReading(table(p), 2, api.apiId!);
  const link = row.getByRole('link', { name: api.name!, exact: true });
  await expect(link).toHaveAttribute('href', list + '/' + api.apiId);
  return link;
}
export async function detail(p: Page, api: GraphqlApi) {
  await expect(p).toHaveURL(list + '/' + api.apiId);
  await expect(p.locator(ui.findHeader().findHeadingText().toSelector())).toContainText([api.name!]);
  await expect(p.locator(ui.findHeader().findDescription().toSelector())).toContainText([api.apiId!]);
  const keys = new Set([...Object.keys(api.uris ?? {}), ...Object.keys(api.dns ?? {})]);
  const kinds = [...keys].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  expect(kinds.length).toBeGreaterThan(0);
  await expect(main(p).getByRole('heading', { level: 3 })).toContainText(kinds);
  const pairs = ui.findKeyValuePairs().findItems();
  const first = pairs.get(1);
  const suffix = (sel: string) => sel.slice(first.toSelector().length).trim();
  const values = async () =>
    p
      .locator(pairs.toSelector())
      .evaluateAll(
        (nodes, part) =>
          nodes.map((node) => [
            node.querySelector<HTMLElement>(part.label)?.innerText.trim(),
            node.querySelector<HTMLElement>(part.value)?.innerText.trim(),
          ]),
        { label: suffix(first.findLabel().toSelector()), value: suffix(first.findValue().toSelector()) },
      );
  await expect
    .poll(async () => (await values()).filter(([key]) => key?.endsWith(' URI') || key?.endsWith(' DNS')))
    .toEqual(
      kinds.flatMap((k) => [
        [k + ' URI', api.uris?.[k] ?? '-'],
        [k + ' DNS', api.dns?.[k] ?? '-'],
      ]),
    );
  const shown = await values();
  expect(shown).toEqual(
    expect.arrayContaining([
      ['ARN', api.arn],
      ['API type', api.apiType],
      ['Visibility', api.visibility],
      ['Merged API execution role ARN', api.mergedApiExecutionRoleArn ?? '-'],
    ]),
  );
  expect(shown.filter(([key]) => key === 'Authentication type').map(([, v]) => v)).toEqual([
    api.authenticationType,
    ...(api.additionalAuthenticationProviders ?? []).map((a) => a.authenticationType),
  ]);
  if (api.userPoolConfig)
    expect(shown).toEqual(
      expect.arrayContaining([
        ['User pool ID', api.userPoolConfig.userPoolId],
        ['User pool region', api.userPoolConfig.awsRegion],
        ['Default action', api.userPoolConfig.defaultAction],
      ]),
    );
}
function rank(kind: string) {
  return kind === 'GRAPHQL' ? 0 : kind === 'REALTIME' ? 1 : 2;
}
export async function renderedTags(p: Page, tags: Record<string, string>) {
  const entries = Object.entries(tags).sort(([a], [b]) => a.localeCompare(b, 'en'));
  await expect(rows(p)).toHaveCount(entries.length);
  for (const [index, [key, value]] of entries.entries()) {
    await expect(
      p.locator(
        ui
          .findTable()
          .findBodyCell(index + 1, 1)
          .toSelector(),
      ),
    ).toHaveText(key);
    await expect(
      p.locator(
        ui
          .findTable()
          .findBodyCell(index + 1, 2)
          .toSelector(),
      ),
    ).toHaveText(value);
  }
}
