// ECS's task definition revisions: S9's deregister and delete, in the built app in front of a real engine and
// emulator (issue 610, test-criteria/ecs.md). The core scenario "changing and deleting reflected in the emulator";
// what the requests of S7, S8 and S9 send and read is held by `ecs-task-definitions.requests.spec.ts`.
//
// The revisions are registered directly with the check's prefix `<p>` and removed when it ends (`EcsSeeded`). A
// status the emulator reports is compared through Studio's own `statusText`. Words, direct calls and readers:
// `services/ecs/ecs.ts`.

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { checkPrefix } from './support/service-screens';
import {
  button,
  chooseOption,
  confirmWith,
  definitionDirect,
  DELETE,
  DEREGISTER,
  dialogOf,
  EcsSeeded,
  emptyOf,
  expectFlash,
  expectNoRow,
  expectRow,
  expectValue,
  familyPath,
  open,
  revisionPath,
  REVISIONS,
  revisionsDirect,
  rowsOf,
  selectOf,
  studioStatusText,
  tableOf,
} from './services/ecs/ecs';

test('studio.ecs-deregister-and-delete-a-revision', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const p = checkPrefix(ctx, 'ecsrevision');
  const seeded = new EcsSeeded(ctx, port, p);
  const family = `${p}-td`;
  const older = await seeded.definition(family);
  const newer = await seeded.definition(family);
  const statusText = await studioStatusText(ctx);
  const main = page.getByRole('main');

  await open(page, revisionPath(family, older.slice(older.lastIndexOf(':') + 1)), older);
  await button(main, DEREGISTER).click(ACTION);
  const dialog = dialogOf(page);
  await expect(dialog, 'the deregister dialog').toBeVisible();
  await button(dialog, DEREGISTER).click(ACTION);
  await expectFlash(page, 'success', `Revision ${older} deregistered.`);
  await expectValue(page, 'Status', 'Inactive');
  await expect(button(main, DELETE), '"Delete" offered').toBeVisible();
  await expect(button(main, DEREGISTER), 'in place of "Deregister"').toHaveCount(0);
  expect(
    statusText((await definitionDirect(ctx, port, older))?.status),
    'the emulator describes the revision as inactive',
  ).toBe('Inactive');

  await button(main, DELETE).click(ACTION);
  await confirmWith(page, 'delete', DELETE);
  await expect(page).toHaveURL(addressOf(familyPath(family)), { timeout: 30_000 });
  await expect(heading(page, family), "the family's page").toBeVisible({ timeout: 20_000 });
  await expectFlash(page, 'success', `Deletion of revision ${older} requested.`);

  const revisions = tableOf(main, REVISIONS);
  await chooseOption(main, 'ACTIVE');
  await expectRow(revisions, 'Revision', newer);
  await expectNoRow(revisions, 'Revision', older);
  await chooseOption(main, 'INACTIVE');
  await expect(selectOf(main), 'the status chosen').toContainText('Inactive');
  await expect
    .poll(
      async () => {
        const rows = await rowsOf(revisions);
        if (rows.length === 0 && (await emptyOf(revisions).count()) === 0) return 'loading';
        const shown = rows.map((row) => row.Revision);
        if (shown.includes(newer)) return 'the active list';
        return shown.includes(older) ? 'shown' : 'absent';
      },
      { message: `no row ${older} in the "Inactive" list`, timeout: 30_000 },
    )
    .toBe('absent');

  for (const status of ['ACTIVE', 'INACTIVE']) {
    expect(await revisionsDirect(ctx, port, family, status), `the emulator lists ${older} under no status (${status})`).not.toContain(
      older,
    );
  }
  expect(
    statusText((await definitionDirect(ctx, port, newer))?.status),
    'and still describes the newer revision as active',
  ).toBe('Active');
});
