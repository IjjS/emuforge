// ECS's clusters: the list S1, the create form S2 and the cluster's page S3, in the built app in front of a real
// engine and emulator (test-criteria.md, issue 575: tasks 1 and 5).
//
// `studio.ecs-cluster-made-outside-is-listed-with-its-tasks` (the core scenario of listing, issue 740) and
// `studio.ecs-clusters-follow-an-emulator-restart` (tier `full`, `own-emulator`); a cluster's other requests are
// held by `ecs-clusters.requests.spec.ts`.
//
// Each check names what it makes with its own prefix `<p>` and removes it when it ends (`EcsSeeded`). Words, direct
// calls and readers: `services/ecs/ecs.ts`.

import { expect, expectLine, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { checkPrefix } from './support/service-screens';
import {
  button,
  clusterPath,
  CLUSTERS_H1,
  CLUSTERS_PATH,
  EcsSeeded,
  emptyOf,
  expectNoRow,
  expectRow,
  findClusterRow,
  NO_CLUSTERS,
  open,
  REFRESH,
  TABLE,
  tableOf,
  taskIdsDirect,
  world,
} from './services/ecs/ecs';

test('studio.ecs-cluster-made-outside-is-listed-with-its-tasks', async ({ ctx, page }) => {
  test.setTimeout(240_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const p = checkPrefix(ctx, 'ecslisted');
  const seeded = new EcsSeeded(ctx, port, p);
  const w = await world(ctx, port);
  const cluster = await seeded.cluster(`${p}-c`);
  const definition = await seeded.definition(`${p}-td`);
  const task = await seeded.runningTask(cluster, definition, w);
  const main = page.getByRole('main');

  await open(page, CLUSTERS_PATH, CLUSTERS_H1);
  const row = await findClusterRow(page, cluster);
  expect([row.Status, row['Running tasks']], "the cluster's status and running tasks").toEqual(['Active', '1']);
  await main.getByRole('link', { name: cluster, exact: true }).click(ACTION);
  await expect(page).toHaveURL(addressOf(clusterPath(cluster)));
  await expect(heading(page, cluster)).toBeVisible();
  const tasks = tableOf(main, 'Tasks');
  const shown = await expectRow(tasks, 'Task', task);
  expect([shown['Last status'], shown['Task definition']], "the task's last status and definition").toEqual([
    'Running',
    definition,
  ]);
  expect(await taskIdsDirect(ctx, port, cluster, 'RUNNING'), "the emulator's ListTasks").toEqual([task]);
});

test('studio.ecs-clusters-follow-an-emulator-restart', async ({ ctx, page }) => {
  test.setTimeout(240_000);
  const stack = await startStack(ctx, { ownEmulator: true });
  const emulator = stack.emulator!;
  const p = checkPrefix(ctx, 'ecsrestart');
  const seeded = new EcsSeeded(ctx, emulator.port, p);
  const cluster = await seeded.cluster(`${p}-c`);
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();

  await open(page, CLUSTERS_PATH, CLUSTERS_H1);
  await expectRow(table, 'Name', cluster);
  await emulator.stop();
  await emulator.startAgain();
  await expectLine(page, /Connected/, 60_000);
  await button(main, REFRESH).click(ACTION);
  await expect(emptyOf(table).getByText(NO_CLUSTERS, { exact: true }), `"${NO_CLUSTERS}"`).toBeVisible({
    timeout: 60_000,
  });
  await expectNoRow(table, 'Name', cluster);
});
