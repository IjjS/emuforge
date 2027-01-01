import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Page } from '@playwright/test';
import { test, expect, startStack } from './support';
import { ACTION } from './support/frame';
import { formField, openSelect } from './support/form-choices';
import { world, absent } from './services/athena/direct';

function screen(page: Page) {
  const ui = createWrapper(),
    main = page.getByRole('main'),
    rows = page.locator(ui.findTable().findRows().toSelector()),
    modal = page.locator(ui.findModal().toSelector());
  const link = (name: string) => main.getByRole('link', { name }).click(ACTION);
  const press = (name: string | RegExp) => main.getByRole('button', { name }).click(ACTION);
  const fill = (label: string, value: string) => formField(main, label).getByRole('textbox').fill(value, ACTION);
  async function confirm(word: string, action: string) {
    await modal.getByRole('textbox').fill(word, ACTION);
    await modal.getByRole('button', { name: action }).click(ACTION);
    await expect(modal).toBeHidden();
  }
  return { ui, main, rows, modal, link, press, fill, confirm };
}
test('studio.athena-run-query', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx, { ownEmulator: true })).emulatorPort);
  await w.bucket();
  await w.group(w.name, { Configuration: w.output });
  const external = await w.seed('SELECT 1'),
    sql = "SELECT '" + w.name + "' AS marker";
  const { main, rows, link, press, fill, confirm } = screen(page);
  await page.goto('/aws/athena/query-executions?workGroup=' + w.name);
  await expect(rows).toContainText([external]);
  await link('Run query');
  await fill('SQL', sql);
  await press('Review query');
  await confirm('run', 'Run query');
  await page.waitForURL('**/query-executions/item/**', ACTION);
  const ids = await w.history();
  expect(ids).toHaveLength(2);
  expect(ids).toContain(external);
  const id = ids.find((x) => x !== external)!;
  expect(new URL(page.url()).pathname).toBe('/aws/athena/query-executions/item/v' + id);
  const q = await w.finish(id);
  expect(q).toMatchObject({ Query: sql, WorkGroup: w.name, QueryExecutionId: id });
  const location = q.ResultConfiguration!.OutputLocation!;
  expect(location.startsWith(w.location)).toBe(true);
  await press(/^Refresh$/);
  await expect(main).toContainText(location);
  await press('Show SQL');
  await expect(main).toContainText(sql);
  await press('Show results');
  const result = (await w.a.getQueryResults({ QueryExecutionId: id })).ResultSet!.Rows!;
  expect(result.at(-1)!.Data![0]!.VarCharValue).toBe(w.name);
  await expect(rows).toContainText(result.map((r) => r.Data![0]!.VarCharValue!));
  expect((await w.history()).sort()).toEqual([external, id].sort());
});
test('studio.athena-manage-work-group', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx, { ownEmulator: true })).emulatorPort);
  await w.bucket();
  const external = await w.group(w.name + 'other');
  const { main, ui, modal, rows, link, press, fill, confirm } = screen(page);
  await page.goto('/aws/athena/work-groups');
  await expect(rows).toContainText([external]);
  await link('Create work group');
  await fill('Name', w.name);
  await (await openSelect(formField(main, 'Output bucket'))).choose(w.name);
  await press('Create work group');
  await page.waitForURL('**/work-groups/item/v' + w.name, ACTION);
  await expect(main).toContainText(w.location);
  expect(await w.detail()).toMatchObject({ Name: w.name, Configuration: w.output });
  await link('Edit');
  const description = 'Updated ' + w.name;
  await fill('Description - optional', description);
  await press('Save changes');
  await page.waitForURL('**/work-groups/item/v' + w.name, ACTION);
  await expect(main.getByRole('link', { name: 'Edit' })).toBeVisible();
  await expect(main).toContainText(description);
  expect(await w.detail()).toMatchObject({ Description: description, Configuration: w.output });
  await press('Add or overwrite tags');
  const fields = modal.getByRole('textbox');
  await fields.nth(0).fill('owner', ACTION);
  await fields.nth(1).fill(w.name, ACTION);
  await modal.getByRole('button', { name: 'Save tags' }).click(ACTION);
  await expect(modal).toBeHidden();
  await expect(rows).toContainText(['owner']);
  await expect(rows).toContainText([w.name]);
  expect(await w.tags()).toEqual([{ Key: 'owner', Value: w.name }]);
  await rows.getByRole('checkbox', { name: 'Select tag owner' }).check(ACTION);
  await press('Remove tags');
  await confirm(w.name, 'Remove tags');
  await expect(page.locator(ui.findTable().findEmptySlot().toSelector())).toContainText('No tags found');
  expect(await w.tags()).toEqual([]);
  await press('Delete');
  await confirm(w.name, 'Delete');
  await expect(rows).toContainText([external]);
  await expect(rows.getByRole('link', { name: w.name, exact: true })).toHaveCount(0);
  await absent(w.detail());
  expect((await w.a.listWorkGroups({})).WorkGroups!.map((g) => g.Name)).not.toContain(w.name);
});
