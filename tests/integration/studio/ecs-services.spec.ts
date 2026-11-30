// ECS's services: the services of a cluster's page S3 and the service's page S4 with its two dialogs, in the built
// app in front of a real engine and emulator (test-criteria.md, issue 575: tasks 1 and 6).
//
// `studio.ecs-update-service-changes-its-count-and-revision`, kept beyond the core scenarios for the reading inside
// the update dialog (issue 740); the other requests of a service are held by `ecs-services.requests.spec.ts`.
//
// A count a line is about is waited for on the page, with a bound, without "Refresh". Each check names what it makes
// with its own prefix `<p>` and removes it when it ends (`EcsSeeded`). Words, direct calls and readers:
// `services/ecs/ecs.ts`.

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { checkPrefix } from './support/service-screens';
import {
  button,
  chooseOption,
  dialogOf,
  EcsSeeded,
  expectFlash,
  expectValue,
  field,
  open,
  serviceDirect,
  servicePath,
  UPDATE,
  UPDATE_SERVICE,
  world,
} from './services/ecs/ecs';

test('studio.ecs-update-service-changes-its-count-and-revision', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const p = checkPrefix(ctx, 'ecsupdate');
  const seeded = new EcsSeeded(ctx, port, p);
  const w = await world(ctx, port);
  const cluster = await seeded.cluster(`${p}-c`);
  const family = `${p}-td`;
  const first = await seeded.definition(family);
  const second = await seeded.definition(family);
  const service = await seeded.service(cluster, `${p}-svc`, first, 1, w);
  await seeded.settled(cluster, service, 1);
  const main = page.getByRole('main');

  await open(page, servicePath(cluster, service), service);
  await button(main, UPDATE_SERVICE).click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog, 'the dialog').toBeVisible();
  await field(dialog, 'Desired tasks').getByRole('textbox').fill('2', ACTION);
  await chooseOption(field(dialog, 'Revision'), second);
  await button(dialog, UPDATE).click(ACTION);
  await expectFlash(page, 'success', `Service ${service} updated.`);
  await expectValue(page, 'Desired tasks', '2');
  await expectValue(page, 'Running tasks', '2');
  await expectValue(page, 'Task definition', second);
  const direct = await serviceDirect(ctx, port, cluster, service);
  expect([direct?.desired, direct?.definition], 'the service, directly').toEqual([2, second]);
});
