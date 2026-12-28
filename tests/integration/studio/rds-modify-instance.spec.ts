import { expect, startStack, test } from './support';
import { ACTION, addressOf, BREADCRUMB_ITEMS } from './support/frame';
import { expectModifyResult, openModify } from './services/rds/modify';
import {
  button,
  DELETE,
  expectNoRow,
  expectValueIs,
  instanceDirect,
  restingInstance,
  instancePath,
  INSTANCES_PATH,
  rdsPrefix,
  RdsSeeded,
  rowOf,
  runPassword,
  tableOf,
} from './services/rds/rds';

test('studio.rds-modify-and-rename-a-db-instance', async ({ ctx, page }) => {
  const { emulatorPort: port } = await startStack(ctx);
  const prefix = rdsPrefix(ctx, 'rdsedit');
  const seeded = new RdsSeeded(ctx, port, prefix);
  const original = await seeded.instance({
    id: `${prefix}-original`, engine: 'postgres', instanceClass: 'db.t3.micro',
    storage: 20, masterUsername: 'dbadmin', password: runPassword(), protection: true,
  });
  const renamed = `${prefix}-renamed`;
  await page.goto(INSTANCES_PATH);
  const main = page.getByRole('main');
  const table = tableOf(main, 'DB instances');
  await rowOf(table, 'DB identifier', original);
  await table.getByRole('link', { name: original, exact: true }).click(ACTION);
  await expect(page).toHaveURL(addressOf(instancePath(original)));
  const form = await openModify(page);
  await form.identifier.fill(renamed, ACTION);
  await form.chooseClass('db.t3.small');
  await form.storage.fill('30', ACTION);
  await form.password.fill(runPassword(), ACTION);
  await form.protection.uncheck(ACTION);
  await form.save.click(ACTION);
  await expect(page).toHaveURL(addressOf(instancePath(renamed)));
  await expectModifyResult(page, renamed);
  // The status is the emulator's: the page shows the one it reports once the renamed instance is at rest.
  const resting = await restingInstance(ctx, port, renamed);
  if (resting === null) throw new Error(`the emulator did not come to report ${renamed} at rest`);
  await expectValueIs(page, 'Status', resting.status);
  await expectValueIs(page, 'Class', 'db.t3.small');
  await expectValueIs(page, 'Allocated storage', '30 GiB');
  await expectValueIs(page, 'Deletion protection', 'Off');
  await expect(button(main, DELETE)).toBeEnabled();

  const parent = page.locator(BREADCRUMB_ITEMS).nth(-2);
  await expect(parent).toHaveText('DB instances');
  await parent.click(ACTION);
  await expect(page).toHaveURL(addressOf(INSTANCES_PATH));
  await rowOf(table, 'DB identifier', renamed);
  await expectNoRow(table, 'DB identifier', original);
  expect(await instanceDirect(ctx, port, renamed)).toMatchObject({
    id: renamed, status: resting.status, instanceClass: 'db.t3.small', storage: '30', protection: false,
  });
  expect(await instanceDirect(ctx, port, original)).toBeNull();
});
