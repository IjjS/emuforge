import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect } from '../../support/check';
import { ACTION, heading } from '../../support/frame';
import { resourceKinds } from '../../support/aws-entries';
import { formField, openSelect } from '../../support/form-choices';
import type { Data } from './direct';

export function screens(page: Page) {
  const ui = createWrapper(),
    main = page.getByRole('main'),
    modal = page.locator(ui.findModal().toSelector());
  const rows = page.locator(ui.findTable().findRows().toSelector());
  const flash = page.locator(ui.findFlashbar().findItemsByType('success').toSelector());
  const title = (name: string) => expect(heading(page, name)).toBeVisible({ timeout: 20000 });
  const button = (name: string, scope = main) => scope.getByRole('button', { name }).click(ACTION);
  const value = (index: number) =>
    page.locator(ui.findKeyValuePairs().findItems().get(index).findValue().toSelector()).first();
  async function list() {
    await page.goto('/aws/firehose');
    await resourceKinds(page).getByRole('link', { name: 'Delivery streams' }).click(ACTION);
    await title('Delivery streams');
  }
  async function detail(d: Data) {
    await list();
    const name = d.DeliveryStreamName;
    const row = rows.filter({ has: page.getByRole('link', { name }) });
    for (const text of [d.DeliveryStreamStatus, 'Direct PUT', 'Amazon S3']) await expect(row).toContainText(text);
    await row.getByRole('link', { name }).click(ACTION);
    await title(name);
    await expect(value(1)).toHaveText(d.DeliveryStreamStatus);
    await expect(value(2)).toHaveText('Direct PUT → Amazon S3');
    await expect(value(3)).toHaveText(d.VersionId);
    // The ARN spans its own KeyValuePairs block after the three compact fields.
    const arn = ui.findKeyValuePairs().findItems().get(1);
    await expect(page.locator(arn.findLabel().toSelector()).nth(1)).toHaveText('Delivery stream ARN');
    await expect(page.locator(arn.findValue().toSelector()).nth(1)).toContainText(d.DeliveryStreamARN);
  }
  async function changed(d: Data) {
    await title(d.DeliveryStreamName);
    await expect(value(3)).toHaveText(d.VersionId);
    await expect(main.getByRole('group', { name: 'Target' })).toContainText(
      d.Destinations[0].ExtendedS3DestinationDescription.Prefix,
    );
  }
  async function choose(label: string, option: string) {
    const menu = await openSelect(formField(main, label));
    await menu.loadUntil(option);
    await menu.choose(option);
  }
  return {
    main,
    modal,
    button,
    title,
    flash,
    rows,
    list,
    detail,
    changed,
    choose,
    recordId: modal.locator(
      ui
        .findTable()
        .findBodyCell(1, 2)
        .toSelector()
        .replace(/^body /, ''),
    ),
  };
}
