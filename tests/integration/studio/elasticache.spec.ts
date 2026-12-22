import { expect, expectLine, startStack, test } from './support';
import { formField, openMultiselect } from './support/form-choices';
import { rowReading } from './support/service-screens';
import { given, marked, nodeIds, nodeType, tags } from './services/elasticache/direct';
import {
  button,
  cells,
  choose,
  configuration,
  details,
  empty,
  follow,
  list,
  loading,
  modal,
  modalHeader,
  refresh,
  rows,
  success,
  table,
} from './services/elasticache/screen';

test('studio.elasticache-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const c = await g.create({ NumCacheNodes: 2, Tags: tags });
  const pairs = await g.readTags(c.ARN!);
  expect(pairs).toEqual(tags);
  const group = await g.group();
  await page.goto('/aws/elasticache');
  await page
    .getByRole('region', { name: 'Amazon ElastiCache', exact: true })
    .getByRole('link', { name: 'Cache clusters', exact: true })
    .click();
  for (const id of group.MemberClusters!) {
    const { row } = await rowReading(table(page), 1, id);
    await expect(row.getByRole('link', { name: id, exact: true })).toBeVisible();
    const index = await row.evaluate((el) => (el as HTMLTableRowElement).sectionRowIndex + 1);
    const member = await g.describe(id);
    await cells(page, 0, index, [
      id,
      member.CacheClusterStatus,
      member.Engine,
      member.EngineVersion,
      member.CacheNodeType,
      member.NumCacheNodes,
      group.ReplicationGroupId,
    ]);
  }
  await follow(page, g.id);
  await configuration(page, c);
  // The key and both inline action buttons share the row header.
  for (const [i, pair] of pairs.entries()) {
    await cells(page, 2, i + 1, [pair.Key + 'Edit tagRemove tag', pair.Value]);
  }
});

test('studio.elasticache-create', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const v = await g.latest('redis');
  const name = g.track();
  await page.goto(list);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Create cache cluster', exact: true }).click();
  await main.getByRole('textbox', { name: 'Cluster ID', exact: true }).fill('Ef' + name.slice(2));
  await choose(main, 'Engine', v.Engine!);
  await choose(main, 'Engine version', v.EngineVersion!);
  await main.getByRole('textbox', { name: 'Node type', exact: true }).fill(nodeType);
  await button(main, 'Create cache cluster').click();
  await expect(page).toHaveURL(new RegExp(list + '/cluster/[^/]+$'));
  const c = await g.ready(name);
  expect(c.Engine).toBe(v.Engine);
  expect(c.EngineVersion === v.EngineVersion || c.EngineVersion!.startsWith(v.EngineVersion + '.')).toBe(true);
  expect(c.CacheNodes).toHaveLength(1);
  await expect(page).toHaveURL(new RegExp(list + '/cluster/' + c.CacheClusterId + '$'));
  await success(page, 'Creation requested for ' + c.CacheClusterId + '.');
  await refresh(page);
  await configuration(page, c);
});
test('studio.elasticache-change', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const v = await g.latest();
  const pg = await g.parameter(v.CacheParameterGroupFamily!);
  const before = await g.create({ NumCacheNodes: 2, EngineVersion: v.EngineVersion });
  await page.goto(list);
  await follow(page, g.id);
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'Modify', exact: true }).click();
  await choose(main, 'Parameter group', pg);
  await button(main, 'Save changes').click();
  await success(page, 'Changes requested for ' + g.id + '.');
  const changed = await g.ready();
  expect(changed.CacheParameterGroup!.CacheParameterGroupName).toBe(pg);
  const ids = marked(changed);
  expect(ids).toEqual(nodeIds(before));
  await details(page, { 'Cluster ID': g.id });
  await refresh(page);
  await configuration(page, changed);
  const rebootIds = button(main, 'Copy Node needing reboot');
  await expect(rebootIds).toHaveCount(ids.length);
  await button(main, 'Reboot nodes').click();
  const dialog = modal(page);
  await expect(modalHeader(page)).toHaveText('Reboot nodes');
  const options = await openMultiselect(formField(dialog, 'Cache nodes'));
  for (const id of ids) await options.option(id).click();
  await options.close();
  await button(dialog, 'Review reboot').click();
  await expect(modalHeader(page)).toHaveText(
    'Reboot nodes ' + ids.join(', ') + ' on ' + g.id + ' in your local emulator?',
  );
  await button(dialog, 'Reboot nodes').click();
  await expect(dialog).toBeHidden();
  await success(page, 'Reboot requested for ' + ids.join(', ') + ' on ' + g.id + '.');
  const done = await g.ready();
  expect(marked(done)).toEqual([]);
  expect(done.CacheParameterGroup!.CacheParameterGroupName).toBe(pg);
  await refresh(page);
  await configuration(page, done);
  await expect(rebootIds).toHaveCount(0);
});
test('studio.elasticache-delete', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const g = given(ctx, stack.emulatorPort);
  const other = g.id + '-keep';
  await g.create({}, other);
  await g.create();
  await page.goto(list);
  await follow(page, g.id);
  await button(page.getByRole('main'), 'Delete').click();
  const dialog = modal(page);
  await expect(modalHeader(page)).toHaveText('Delete cache cluster ' + g.id + '?');
  await dialog.getByRole('textbox', { name: 'Type ' + g.id + ' to confirm.', exact: true }).fill(g.id);
  await button(dialog, 'Delete').click();
  await expect(dialog).toBeHidden();
  await success(page, 'Deletion requested for ' + g.id + '.');
  await g.absent();
  await rowReading(table(page), 1, other);
  await refresh(page);
  await rowReading(table(page), 1, other);
  await expect(loading(page)).toBeHidden();
  await expect(rows(page).getByRole('link', { name: g.id, exact: true })).toHaveCount(0);
  expect((await g.describe(other)).CacheClusterId).toBe(other);
});
test('studio.elasticache-restart', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const g = given(ctx, emulator.port);
  await g.create();
  await page.goto(list);
  await rowReading(table(page), 1, g.id);
  await emulator.stop();
  g.removed.add(g.id);
  await emulator.startAgain();
  await expectLine(page, /Connected/, 60000);
  const fresh = given(ctx, emulator.port);
  expect((await fresh.client.describeCacheClusters({})).CacheClusters ?? []).toEqual([]);
  await refresh(page);
  await expect(empty(page)).toContainText('No cache clusters', { timeout: 60000 });
  await expect(rows(page)).toHaveCount(0);
});
