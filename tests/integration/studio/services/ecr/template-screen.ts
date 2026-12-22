import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';
import { ACTION } from '../../support/frame';
import { formField } from '../../support/form-choices';
import { dateText, expectRows, policyShown, READ_BOUND_MS, rowsOf, sectionOf, tableOf, type Row } from './ecr';
import type { templates } from './template-fixtures';

type Direct = Awaited<ReturnType<ReturnType<typeof templates>['read']>>;
export const TITLE = 'Repository creation templates';
export const PATH = '/aws/ecr/repository-creation-templates';
const ui = createWrapper();
const next = ui.findPagination().findNextPageButton().toSelector();
const empty = ui.findTable().findEmptySlot().toSelector();

export async function findRow(page: Page, prefix: string) {
  const table = tableOf(page.getByRole('main'), TITLE);
  const more = page.locator(next);
  let previous: string | undefined;
  for (let i = 0; i < 400; i++) {
    let rows: Row[] = [];
    await expect
      .poll(
        async () => {
          rows = await rowsOf(table);
          if (rows.length) return !!rows[0]?.Prefix && rows[0].Prefix !== previous;
          return /^No (more )?repository creation templates/.test(
            (await page.locator(empty).allInnerTexts()).join('').trim(),
          );
        },
        { timeout: READ_BOUND_MS, message: 'settled template page' },
      )
      .toBe(true);
    const match = rows.find((row) => row.Prefix === prefix);
    if (match || !rows.length || !(await more.count()) || (await more.isDisabled())) return match;
    previous = rows[0]!.Prefix;
    await more.click(ACTION);
  }
  throw new Error('Template pagination did not end');
}

export async function openRow(page: Page, { template: t }: Direct) {
  expect(await findRow(page, t.prefix!)).toMatchObject({
    Prefix: t.prefix,
    Description: t.description ?? 'Not set',
    'Applied for': t.appliedFor?.join(', ') || 'None',
    'Updated at': dateText(t.updatedAt),
  });
  await tableOf(page.getByRole('main'), TITLE).getByRole('link', { name: t.prefix!, exact: true }).click(ACTION);
}

export async function details(page: Page, { registryId, template: t }: Direct) {
  const main = page.getByRole('main');
  const items = ui.findKeyValuePairs().findItems();
  const first = items.get(1);
  const below = (s: string) => s.slice(first.toSelector().length).trim();
  await expect
    .poll(
      () =>
        page
          .locator(items.toSelector())
          .evaluateAll(
            (nodes, parts) =>
              Object.fromEntries(
                nodes.map((node) => [
                  node.querySelector<HTMLElement>(parts.label)?.innerText.trim(),
                  node.querySelector<HTMLElement>(parts.value)?.innerText.trim().replace(/\s+/g, ' '),
                ]),
              ),
            { label: below(first.findLabel().toSelector()), value: below(first.findValue().toSelector()) },
          ),
      { timeout: READ_BOUND_MS },
    )
    .toMatchObject({
      Prefix: t.prefix,
      'Registry ID': registryId,
      Description: t.description || 'Empty string',
      'Applied for': t.appliedFor!.join(', '),
      'Created at': dateText(t.createdAt),
      'Updated at': dateText(t.updatedAt),
      'Custom role': t.customRoleArn,
      'Image tag mutability': t.imageTagMutability,
      Encryption: t.encryptionConfiguration!.encryptionType,
      'KMS key': t.encryptionConfiguration!.kmsKey,
    });
  await expectRows(
    tableOf(main, 'Exclusion filters'),
    t.imageTagMutabilityExclusionFilters!.map((f) => ({ 'Filter type': f.filterType!, Filter: f.filter! })),
    'stored filters',
  );
  await expectRows(
    tableOf(main, 'Resource tags'),
    t.resourceTags!.map((tag) => ({ Key: tag.Key || 'Empty string', Value: tag.Value || 'Empty string' })),
    'stored tags',
  );
  expect(await policyShown(sectionOf(main, 'Repository policy'))).toBe(t.repositoryPolicy);
  expect(await policyShown(sectionOf(main, 'Lifecycle policy'))).toBe(t.lifecyclePolicy);
}

export function application(main: Locator, value: string) {
  return main.getByRole('checkbox', { name: value + ' Applied for', exact: true });
}
export function filterInputs(main: Locator) {
  return formField(main, 'Exclusion filters').getByRole('textbox', { name: /^(Exclusion filters )?Filter$/ });
}
