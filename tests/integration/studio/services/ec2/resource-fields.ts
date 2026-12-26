import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator } from '@playwright/test';
import { expect } from '../../support/check';
import { ACTION } from '../../support/frame';
import { button } from './ec2';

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
