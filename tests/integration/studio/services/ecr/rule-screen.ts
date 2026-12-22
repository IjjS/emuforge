import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';
import { formField, openSelect } from '../../support/form-choices';
import { ACTION } from '../../support/frame';
import { rowsOf, tableOf, READ_BOUND_MS, type Row } from './ecr';

export const TITLE = 'Pull through cache rules';
export const PATH = '/aws/ecr/pull-through-cache-rules';
export const PREFIX = 'ECR repository prefix';
const wrapper = createWrapper();
const empty = wrapper.findTable().findEmptySlot().toSelector();
const next = wrapper.findPagination().findNextPageButton().toSelector();

export async function chooseArn(scope: Locator, name: string, arn: string) {
  const list = await openSelect(formField(scope, name));
  await list.loadUntil(arn);
  await list.choose(arn);
}

// The list has no prefix filter. Stop only on the exact stored prefix or a settled last page.
export async function ruleRow(page: Page, prefix: string): Promise<Row | undefined> {
  const table = tableOf(page.getByRole('main'), TITLE);
  const more = page.locator(next);
  let previous: string | undefined;
  for (let i = 0; i < 400; i++) {
    let rows: Row[] = [];
    await expect
      .poll(
        async () => {
          rows = await rowsOf(table);
          if (rows.length) return !!rows[0]?.[PREFIX] && rows[0][PREFIX] !== previous;
          return /^No (more )?pull through cache rules/.test(
            (await page.locator(empty).allInnerTexts()).join('').trim(),
          );
        },
        { timeout: READ_BOUND_MS, message: 'a settled page of rules' },
      )
      .toBe(true);
    const match = rows.find((row) => row[PREFIX] === prefix);
    if (match || !rows.length || (await more.isDisabled())) return match;
    previous = rows[0]![PREFIX];
    await more.click(ACTION);
  }
  throw new Error('The rules list did not end');
}
