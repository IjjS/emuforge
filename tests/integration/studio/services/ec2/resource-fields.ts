import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';
import { expect } from '../../support/check';
import { ACTION } from '../../support/frame';
import { button, rowsOf } from './ec2';

// Earlier checks can leave terminated instances visible. Advance only once each page's last option has appeared.
export async function chooseSource(field: Locator, id: string, pages: string[][]) {
  const select = createWrapper().findSelect();
  const locate = (part: { toSelector(): string }) => field.locator(part.toSelector().replace(/^body /, ''));
  await locate(select.findTrigger()).click(ACTION);
  for (const ids of pages) {
    if (ids.includes(id)) break;
    await expect(locate(select.findDropdown().findOptionByValue(ids.at(-1)!))).toBeVisible();
    await button(field, 'Load more').click(ACTION);
  }
  await locate(select.findDropdown().findOptionByValue(id)).click(ACTION);
}

// Read the ID from Studio's success message, never from an unrelated inventory row.
export async function createdId(page: Page, pattern: RegExp) {
  const successes = page.locator(createWrapper().findFlashbar().findItemsByType('success').toSelector());
  const matches = (await successes.allTextContents()).flatMap((text) => pattern.exec(text)?.[1] ?? []);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

// Other resources may share the account. Require the external row throughout and the new row gone after deletion.
export async function checkInventory(table: Locator, column: string, external: string, removed?: string) {
  await expect
    .poll(
      async () =>
        (await rowsOf(table))
          .map((row) => row[column])
          .filter((id) => id === external || (removed !== undefined && id === removed)),
      { timeout: 30000 },
    )
    .toEqual([external]);
}
