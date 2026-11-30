import { expect, startStack, test } from './support';
import { connectedAt, expectLine, notStartedOn } from './support/aws-area';
import { ACTION, addressOf, SIDE_NAVIGATION } from './support/frame';
import {
  clusterFixture, seedSnapshot, SNAPSHOT_ID, SNAPSHOTS, xmlField,
} from './services/rds/cluster-actions';
import {
  addInstancePath, button, clusterDirect, clusterPath, CLUSTERS_PATH, dialogOf,
  emptyOf, expectCell, expectFlash, expectNoRow, expectValueIs, field, open, rds, reportsNoCluster, restingCluster,
  rowOf, selectRow, tableOf,
} from './services/rds/rds';

test('studio.rds-restore-an-orphaned-cluster-snapshot', async ({ ctx, page }) => {
  const { emulatorPort: port } = await startStack(ctx);
  const { prefix, cluster } = await clusterFixture(ctx, port, 'rdsrestore');
  const id = prefix + '-snap';
  const restored = prefix + '-restored';
  await seedSnapshot(ctx, port, cluster.id, id);
  expect((await rds(ctx, port, 'DeleteDBCluster', {
    DBClusterIdentifier: cluster.id, SkipFinalSnapshot: 'true',
  })).status).toBe(200);
  expect(await reportsNoCluster(ctx, port, cluster.id)).toBe(true);
  await open(page, CLUSTERS_PATH, 'DB clusters');
  const main = page.getByRole('main');
  // The page's own link: the side navigation, inside `main`, holds an entry of the same name (issue 650).
  await main
    .getByRole('link', { name: 'DB cluster snapshots' })
    .and(page.locator(`:not(${SIDE_NAVIGATION} *)`))
    .click(ACTION);
  await expect(page).toHaveURL(addressOf(SNAPSHOTS));
  const table = tableOf(main, 'DB cluster snapshots');
  await expectCell(table, SNAPSHOT_ID, id, 'Source DB cluster', cluster.id);
  await selectRow(table, SNAPSHOT_ID, id);
  await button(main, 'Restore').click(ACTION);
  const dialog = dialogOf(page);
  await field(dialog, 'DB cluster identifier').getByRole('textbox').fill(restored, ACTION);
  await button(dialog, 'Restore').click(ACTION);
  await expect(page).toHaveURL(addressOf(clusterPath(restored)));
  await expectFlash(page, 'success', 'Restoring DB cluster ' + restored);
  // The status is the emulator's: the page shows the one it reports once the restored cluster is at rest.
  const resting = await restingCluster(ctx, port, restored);
  if (resting === null) throw new Error('the emulator did not come to report ' + restored + ' at rest');
  await expectValueIs(page, 'Status', resting.status);
  const empty = emptyOf(tableOf(main, 'DB instances'));
  await expect(empty).toContainText('No DB instances');
  await expect(empty.getByRole('button', { name: 'Add DB instance' }).or(
    empty.getByRole('link', { name: 'Add DB instance' }),
  )).toHaveAttribute('href', addInstancePath(restored));
  expect(await clusterDirect(ctx, port, restored)).toMatchObject({ id: restored, engine: cluster.engine, status: resting.status, members: [] });
});

test('studio.rds-cluster-snapshots-follow-an-emulator-restart', async ({ ctx, page }) => {
  test.setTimeout(480_000);
  const { emulator, emulatorPort: port } = await startStack(ctx, { ownEmulator: true });
  const { prefix, cluster } = await clusterFixture(ctx, port, 'rdssnaprestart');
  const id = prefix + '-snap';
  await seedSnapshot(ctx, port, cluster.id, id);
  await open(page, SNAPSHOTS, 'DB cluster snapshots');
  const table = tableOf(page.getByRole('main'), 'DB cluster snapshots');
  await rowOf(table, SNAPSHOT_ID, id);
  await emulator!.stop();
  await expectLine(page, notStartedOn(port));
  await emulator!.startAgain();
  await expectLine(page, connectedAt(port), 60_000);
  await expect(emptyOf(table)).toContainText('No DB cluster snapshots', { timeout: 60_000 });
  await expectNoRow(table, SNAPSHOT_ID, id);
  const answer = await rds(ctx, port, 'DescribeDBClusterSnapshots', { SnapshotType: 'manual' });
  expect(answer.status).toBe(200);
  expect(xmlField(answer.root, 'DescribeDBClusterSnapshotsResult', 'DBClusterSnapshots')?.children).toEqual([]);
});
