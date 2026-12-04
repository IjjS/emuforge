// Step Functions' state machines list S1 and the pages of a machine or an execution the emulator does not hold, in
// the built app in front of a real engine and emulator (test-criteria.md, issue 86: task 1 and its failures).
//
// `studio.states-machines-made-outside-are-listed`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its roles and machines with its own prefix `<p>` and deletes them when it ends (`StatesSeeded`).
// S1 lists every machine of the emulator in name order, so a check finds its rows by going through the pages; the
// pages check runs on its own emulator, so every row is its own. Words, direct calls and readers:
// `services/states/states.ts`.

import { EnvError, expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, SEOUL } from './support/service-screens';
import {
  dateText,
  EXPRESS,
  findMachineRow,
  listScreen,
  machinePath,
  machinesDirect,
  open,
  PASS_DEFINITION,
  rowsOf,
  STANDARD,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  StatesSeeded,
} from './services/states/states';

test.use({ timezoneId: SEOUL.timeZone });

test('studio.states-machines-made-outside-are-listed', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnls');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const standard = await seeded.machine(`${p}-ls-a`, PASS_DEFINITION, role);
  const express = await seeded.machine(`${p}-ls-B`, PASS_DEFINITION, role, { type: 'EXPRESS' });
  const reported = await machinesDirect(ctx, port);
  const a = reported.find((row) => row.stateMachineArn === standard);
  const b = reported.find((row) => row.stateMachineArn === express);
  if (a === undefined || b === undefined) throw new EnvError('the emulator does not list both machines');

  await lines.line(
    'Open State machines → each has a row with its name, its type ("Standard", "Express") and its creation time, as the emulator reports them, `<p>-ls-B` before `<p>-ls-a` (the emulator\'s order)',
    async () => {
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      const rowB = await findMachineRow(page, `${p}-ls-B`);
      expect(rowB, "`<p>-ls-B`'s row").toEqual({ Name: `${p}-ls-B`, Type: EXPRESS, 'Creation time': dateText(b.creationDate) });
      // Both on one page or `<p>-ls-a` on a later one: in either case after `<p>-ls-B`.
      const onPage = (await rowsOf(listScreen(page).table)).map((row) => row.Name);
      const rowA = onPage.includes(`${p}-ls-a`)
        ? (await rowsOf(listScreen(page).table)).find((row) => row.Name === `${p}-ls-a`)
        : await findMachineRow(page, `${p}-ls-a`);
      expect(rowA, "`<p>-ls-a`'s row").toEqual({ Name: `${p}-ls-a`, Type: STANDARD, 'Creation time': dateText(a.creationDate) });
      if (onPage.includes(`${p}-ls-a`)) {
        expect(onPage.indexOf(`${p}-ls-B`), '`<p>-ls-B` before `<p>-ls-a`').toBeLessThan(onPage.indexOf(`${p}-ls-a`));
      }
      const names = reported.map((row) => row.name);
      expect(names.indexOf(`${p}-ls-B`), "the emulator's order").toBeLessThan(names.indexOf(`${p}-ls-a`));
    },
  );

  await lines.line("Follow `<p>-ls-a`'s name → its page opens at the address of its ARN and is titled `<p>-ls-a`", async () => {
    await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
    expect(await findMachineRow(page, `${p}-ls-a`), 'the row on S1').not.toBeNull();
    await listScreen(page).link(`${p}-ls-a`).click(ACTION);
    await expect(page).toHaveURL(addressOf(machinePath(standard)));
    await expect(heading(page, `${p}-ls-a`), 'the page titled `<p>-ls-a`').toBeVisible();
  });

  lines.end();
});

