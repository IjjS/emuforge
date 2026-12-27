import { test, expect, startStack } from './support';
import { ACTION } from './support/frame';
import { formField, openMultiselect } from './support/form-choices';
import { world } from './services/eks/direct';
import { screens } from './services/eks/screens';

test('studio.eks-list', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort);
  const managed = await w.seed({ ...(await w.base()).input, tags: { source: w.name } });
  const registered = await w.register({ source: w.name + '-external' }, w.name + '-external');
  const ui = screens(page);
  for (const record of [managed, registered]) {
    await ui.detail(record.name!);
    await expect(ui.main).toContainText(record.status!);
    await expect(ui.main).toContainText(record.arn!);
    if (record === managed) await ui.main.getByRole('tab', { name: 'Tags' }).click(ACTION);
    await expect(ui.rows).toHaveCount(1);
    await expect(ui.rows).toContainText('source');
    await expect(ui.rows).toContainText(record.tags!.source);
  }
});

test('studio.eks-create', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort);
  const { input, VpcId } = await w.base();
  w.track();
  const ui = screens(page);
  await ui.list();
  await ui.main.getByRole('link', { name: 'Create cluster' }).click(ACTION);
  await ui.title('Create cluster');
  await ui.main.getByRole('textbox', { name: 'Cluster name' }).fill(w.name, ACTION);
  await ui.choose('Cluster role', input.roleArn);
  await ui.choose('VPC', VpcId);
  const menu = await openMultiselect(formField(ui.main, 'Subnets'));
  for (const id of input.resourcesVpcConfig.subnetIds) await menu.choose(id);
  await menu.close();
  await ui.button('Create cluster');
  await ui.accepted('Creation requested for ' + w.name);
  await ui.title(w.name);
  const record = await w.active();
  expect(record.roleArn).toBe(input.roleArn);
  expect(record.resourcesVpcConfig?.subnetIds?.slice().sort()).toEqual(
    input.resourcesVpcConfig.subnetIds.slice().sort(),
  );
});

test('studio.eks-edit', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort);
  await w.seed({ ...(await w.base()).input, deletionProtection: false });
  const ui = screens(page);
  await ui.detail(w.name);
  await ui.main.getByRole('link', { name: 'Edit cluster' }).click(ACTION);
  await ui.choose('Deletion protection', 'true');
  await ui.button('Save changes');
  await ui.title(w.name);
  const { updateIds } = await w.eks.listUpdates({ name: w.name });
  expect(updateIds).toHaveLength(1);
  const id = updateIds![0];
  await ui.accepted('Update ' + id + ' requested for ' + w.name);
  await expect(ui.main).toContainText(id);
  await w.success(id);
  expect((await w.active()).deletionProtection).toBe(true);
});

test('studio.eks-change-version', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx)).emulatorPort);
  const { version, next } = await w.versions();
  await w.seed({ ...(await w.base()).input, version });
  const clusterName = w.name;
  const id = (await w.eks.listInsights({ clusterName })).insights![0].id!;
  const { insight } = await w.eks.describeInsight({ clusterName, id });
  const ui = screens(page);
  await ui.detail(clusterName);
  await ui.main.getByRole('tab', { name: 'Updates and insights' }).click(ACTION);
  await ui.firstInsight.click(ACTION);
  const finding = ui.main.getByRole('group', { name: 'Insight ' + id });
  for (const value of [id, insight!.name, insight!.insightStatus?.status, insight!.description])
    await expect(finding).toContainText(value!);
  await ui.button('Change version');
  await ui.choose('New version', next, ui.modal);
  await ui.button('Change version', ui.modal);
  await ui.accepted('requested for ' + clusterName);
  const updateId = (await w.eks.listUpdates({ name: clusterName })).updateIds![0];
  const detail = ui.main.getByRole('group', { name: 'Update ' + updateId, exact: true });
  await expect(detail).toContainText(updateId);
  const update = await w.success(updateId);
  expect((await w.active()).version).toBe(next);
  await ui.button('Refresh updates');
  await expect(detail).toContainText(update.status!);
  await expect(detail).toContainText(update.type!);
  await ui.main.getByRole('tab', { name: 'Configuration' }).click(ACTION);
  await ui.main.getByRole('button', { name: 'Refresh', exact: true }).click(ACTION);
  await expect(ui.main).toContainText(next);
});

test('studio.eks-delete', async ({ ctx, page }) => {
  const w = world(ctx, (await startStack(ctx, { ownEmulator: true })).emulatorPort);
  await w.seed((await w.base()).input);
  const ui = screens(page);
  await ui.detail(w.name);
  await ui.button('Delete cluster');
  await ui.modal.getByRole('textbox', { name: 'To confirm' }).fill(w.name, ACTION);
  await ui.button('Delete cluster', ui.modal);
  await ui.title('Clusters');
  await ui.accepted('Deletion requested for ' + w.name);
  await w.gone();
  await ui.button('Refresh');
  await expect(ui.empty).toContainText('No clusters');
  await expect(ui.rows).toHaveCount(0);
});
