import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Recovery } from './services/rds/recovery';
import {
  button,
  confirmWith,
  dialogOf,
  expectCell,
  expectFlash,
  expectValueIs,
  field,
  instancePath,
  open,
  restingInstance,
  rowsOf,
  selectRow,
  tableOf,
} from './services/rds/rds';

test('studio.rds-recover-db-instance', async ({ ctx, page }) => {
  const { emulatorPort } = await startStack(ctx);
  const g = new Recovery(ctx, 'recovery', emulatorPort);
  const source = await g.instance();
  const external = await g.take(source);
  const id = g.prefix + '-taken',
    target = g.prefix + '-restored';
  const path = '/aws/rds/db-snapshots',
    title = 'DB snapshots',
    column = 'DB snapshot name';
  const main = page.getByRole('main'),
    table = tableOf(main, title);
  await open(page, path, title);
  await expectCell(table, column, external.id, 'Source DB instance', source);
  await open(page, instancePath(source), source);
  await button(main, 'Take DB snapshot').click(ACTION);
  const dialog = dialogOf(page);
  await field(dialog, column).getByRole('textbox').fill(id, ACTION);
  g.ownSnapshot(id);
  await button(dialog, 'Take DB snapshot').click(ACTION);
  await expect(page).toHaveURL(addressOf(path));
  await expectCell(table, column, id, 'Source DB instance', source);
  const taken = await g.ready(id);
  expect(taken).toMatchObject({ id, sourceId: source });
  await button(main, 'Refresh').click(ACTION);
  await expectCell(table, column, id, 'Status', taken.status!);
  await selectRow(table, column, id);
  await main.getByRole('link', { name: 'Restore' }).click(ACTION);
  await field(main, 'DB instance identifier').getByRole('textbox').fill(target, ACTION);
  await button(main, 'Restore DB snapshot').click(ACTION);
  await expect(page).toHaveURL(addressOf(instancePath(target)));
  await expectValueIs(page, 'DB identifier', target);
  expect(await restingInstance(ctx, emulatorPort, target)).toMatchObject({ id: target, engine: taken.engine });
  await open(page, path, title);
  await selectRow(table, column, id);
  await button(main, 'Delete').click(ACTION);
  await confirmWith(page, id, 'Delete');
  await expectFlash(page, 'success', 'DB snapshot ' + id + ' deleted.');
  await expect
    .poll(
      async () => {
        const ids = (await rowsOf(table)).map((row) => row[column]);
        return { external: ids.includes(external.id), deleted: ids.includes(id) };
      },
      { timeout: 30000 },
    )
    .toEqual({ external: true, deleted: false });
  const remaining = await g.snapshots();
  expect(remaining.map((x) => x.id)).not.toContain(id);
  expect(remaining).toContainEqual(external);
  expect(await restingInstance(ctx, emulatorPort, target)).toMatchObject({ id: target, engine: taken.engine });
});
