import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { expect, startStack, test } from './support';
import { modalDialog } from './support/service-screens';
import { functionPage, openFunction } from './services/lambda/lambda-page';
import { success } from './services/lambda/lambda-releases';
import { permission, policyFixture, type Statement } from './services/lambda/lambda-policy';

async function shown(page: Page, statement: Statement) {
  const heading = page.getByRole('heading', { name: statement.Sid, exact: true });
  await expect(heading).toBeVisible();
  const card = page.locator(createWrapper('[role="tabpanel"]').findContainer().toSelector()).filter({ has: heading });
  for (const value of [statement.Effect, statement.Action, statement.Resource]) await expect(card).toContainText(value);
  if (typeof statement.Principal === 'string') {
    await expect(card).toContainText(statement.Principal);
  } else {
    for (const [kind, value] of Object.entries(statement.Principal)) {
      await expect(card.getByText(kind, { exact: true })).toBeVisible();
      await expect(card).toContainText(value);
    }
  }
  for (const [operator, conditions] of Object.entries(statement.Condition ?? {})) {
    await expect(card).toContainText(operator);
    for (const [key, value] of Object.entries(conditions)) {
      await expect(card).toContainText(key);
      await expect(card.getByText(String(value), { exact: true })).toBeVisible();
    }
  }
}

test('studio.lambda-function-permissions', async ({ ctx, page }) => {
  await startStack(ctx);
  const fn = await policyFixture(ctx, 'pol-ui');
  const { statements } = await fn.add({ ...permission('external'), SourceAccount: '210987654321' });
  const original = statements[0];
  const service = { ...permission('bucket', 's3.amazonaws.com'), SourceArn: 'arn:aws:s3:::' + fn.prefix };
  const expected = await (await fn.reference())(service);

  await openFunction(page, fn.name);
  await functionPage(page, fn.name).tab('Permissions').click();
  await shown(page, original);
  const panel = page.getByRole('tabpanel');
  const modal = modalDialog(page);
  await panel.getByRole('button', { name: 'Add permission', exact: true }).click();
  await modal.getByRole('textbox', { name: 'Statement ID', exact: true }).fill(service.StatementId);
  await modal.getByRole('textbox', { name: 'Principal', exact: true }).fill(service.Principal);
  await modal.getByRole('textbox', { name: 'Source ARN', exact: true }).fill(service.SourceArn);
  await modal.getByRole('button', { name: 'Add permission', exact: true }).click();
  await expect(success(page)).toContainText('Added statement ' + service.StatementId + '.');
  await shown(page, expected);
  await shown(page, original);
  expect((await fn.read()).statements).toEqual([original, expected]);

  async function remove(id: string) {
    await panel.getByRole('button', { name: 'Remove permission ' + id, exact: true }).click();
    await expect(modal).toContainText(id);
    await modal.getByRole('button', { name: 'Remove permission', exact: true }).click();
    await expect(success(page)).toContainText('Removed statement ' + id + '.');
    await expect(panel.getByRole('heading', { name: id, exact: true })).toHaveCount(0);
  }

  await remove(expected.Sid);
  await shown(page, original);
  await expect(panel.getByRole('button', { name: /^Remove permission / })).toHaveCount(1);
  expect((await fn.read()).statements).toEqual([original]);
  await remove(original.Sid);
  await expect(panel).toContainText('This function has no resource-based policy.');
  await fn.absent();
});
