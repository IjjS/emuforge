// Step Functions' state machine page S3 and the deletes from S1 and S3, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 86: tasks 1 and 6).
//
// `studio.states-delete-machine-from-the-list`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its roles and machines with its own prefix `<p>`; when it ends every running execution of its
// machines is stopped and every machine under `<p>` deleted (`StatesSeeded`). Words, direct calls and readers:
// `services/states/states.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, SEOUL } from './support/service-screens';
import { waitFor } from './support/wait';
import {
  DELETE,
  deleted,
  dialogOf,
  expectFlash,
  findMachineRow,
  listScreen,
  machineListed,
  open,
  PASS_DEFINITION,
  rowsOf,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  StatesSeeded,
} from './services/states/states';

test.use({ timezoneId: SEOUL.timeZone });

/** A control of S3's header, a button or a link (an action with an address draws as a link), by its text. */
function control(page: Page, name: string) {
  const main = page.getByRole('main');
  return main.getByRole('button', { name, exact: true }).or(main.getByRole('link', { name, exact: true })).first();
}

/** Types the machine's name into the open delete dialog and confirms it. */
async function confirmDelete(page: Page, name: string): Promise<void> {
  const dialog = dialogOf(page);
  await expect(dialog, 'the delete dialog').toBeVisible();
  await expect(dialog, 'the dialog asks for the name').toContainText("To confirm, type the state machine's name.");
  await dialog.getByRole('textbox').fill(name, ACTION);
  await dialog.getByRole('button', { name: DELETE, exact: true }).click(ACTION);
}

/** Waits up to 5 seconds until `ListStateMachines`, asked directly, no longer lists the machine `arn`; whether it is gone. */
async function goneWithin5s(ctx: Parameters<typeof machineListed>[0], port: number, arn: string): Promise<boolean> {
  return (await waitFor(5_000, async () => ((await machineListed(ctx, port, arn)) ? undefined : true))) === true;
}

test('studio.states-delete-machine-from-the-list', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfndl');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const name = `${p}-gone`;
  const arn = await seeded.machine(name, PASS_DEFINITION, role);

  await lines.line(
    'Select its row on State machines, press "Delete" → the dialog asks for its name; type it and confirm → "State machine `<p>-gone` deleted." and the row is gone; the emulator reports no machine `<p>-gone` within 5 seconds',
    async () => {
      const s = listScreen(page);
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      expect(await findMachineRow(page, name), 'the row on S1').not.toBeNull();
      await s.radio(name).click(ACTION);
      await s.del.click(ACTION);
      await confirmDelete(page, name);
      await expectFlash(page, 'success', deleted(name));
      await expect
        .poll(async () => (await rowsOf(s.table)).some((row) => row.Name === name), { message: 'the row after the delete', timeout: 15_000 })
        .toBe(false);
      expect(await goneWithin5s(ctx, port, arn), 'ListStateMachines, asked directly, does not list `<p>-gone` within 5 seconds').toBe(true);
    },
  );

  lines.end();
});

