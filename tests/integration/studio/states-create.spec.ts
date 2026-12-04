// Step Functions' Create state machine S2, in the built app in front of a real engine and emulator (test-criteria.md,
// issue 86: task 2 and its failures).
//
// `studio.states-create-standard-machine-with-tags`.
// The file's other checks were moved to request checks and unit tests (issue 741).
//
// Each check names its roles, keys and machines with its own prefix `<p>`; every machine under `<p>`, those Studio
// made included, is deleted when it ends (`StatesSeeded`). Words, direct calls and readers:
// `services/states/states.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf, heading } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, SEOUL } from './support/service-screens';
import {
  chooseRole,
  closeSelect,
  codeOf,
  CREATE_PATH,
  CREATE_STATE_MACHINE,
  created,
  DEFINITION_VALID,
  expectFlash,
  expectValue,
  formScreen,
  indented,
  listScreen,
  machineDirect,
  wordOf,
  machinePath,
  machinesNamed,
  offeredOption,
  open,
  shownTags,
  STANDARD,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  StatesSeeded,
  tagsDirect,
  TRUSTS_STEP_FUNCTIONS,
} from './services/states/states';

test.use({ timezoneId: SEOUL.timeZone });

/** Opens S2 and waits for its form. */
async function openCreate(page: Page): Promise<void> {
  await open(page, CREATE_PATH, CREATE_STATE_MACHINE);
  await expect(formScreen(page).definition, 'the definition field').toBeVisible({ timeout: 15_000 });
}

/** Fills S2's name, definition and role. */
async function fillCreate(page: Page, name: string, definition: string, role: { arn: string; name: string }): Promise<void> {
  const f = formScreen(page);
  await f.name.fill(name, ACTION);
  await f.definition.fill(definition, ACTION);
  await chooseRole(page, role.arn, role.name);
}

test('studio.states-create-standard-machine-with-tags', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnmk');
  const seeded = new StatesSeeded(ctx, port, p);
  const trusted = { name: `${p}-sfn`, arn: await seeded.trustedRole(`${p}-sfn`) };
  const plain = { name: `${p}-fn`, arn: await seeded.plainRole(`${p}-fn`) };
  const name = `${p}-make.1`;
  expect(await machinesNamed(ctx, port, name), 'no machine of that name yet').toEqual([]);
  const definition = JSON.stringify({
    StartAt: 'Hello',
    States: { Hello: { Type: 'Pass', Result: { made: 'studio' }, End: true } },
  });
  let arn = '';

  await lines.line(
    'Open Create state machine from State machines → "Standard" is chosen and the definition holds one `Pass` state; in the role choice the option of `<p>-sfn` is described by its ARN and "Trusts Step Functions", the option of `<p>-fn` by its ARN alone',
    async () => {
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      await listScreen(page).create.click(ACTION);
      await expect(page).toHaveURL(addressOf(CREATE_PATH));
      await expect(heading(page, CREATE_STATE_MACHINE)).toBeVisible();
      const f = formScreen(page);
      await expect(f.type('Standard'), '"Standard" is chosen').toBeChecked();
      const start = JSON.parse(await f.definition.inputValue()) as { States: Record<string, { Type: string }> };
      expect(Object.values(start.States).map((state) => state.Type), 'the starting definition').toEqual(['Pass']);

      const sfnOption = await offeredOption(f.roleField, trusted.arn, trusted.name);
      const sfnText = ((await sfnOption.textContent()) ?? '').replace(/\s+/g, ' ');
      expect(sfnText, "`<p>-sfn`'s option").toContain(trusted.arn);
      expect(sfnText, "`<p>-sfn`'s option").toContain(TRUSTS_STEP_FUNCTIONS);
      await closeSelect(f.roleField);
      const fnOption = await offeredOption(f.roleField, plain.arn, plain.name);
      const fnText = ((await fnOption.textContent()) ?? '').replace(/\s+/g, ' ');
      expect(fnText, "`<p>-fn`'s option").toContain(plain.arn);
      expect(fnText, "`<p>-fn`'s option").not.toContain(TRUSTS_STEP_FUNCTIONS);
      await closeSelect(f.roleField);
    },
  );

  await lines.line(
    'Enter the name `<p>-make.1`, keep "Standard", replace the definition with a `Pass` state named `Hello` whose result is `{"made":"studio"}`, choose `<p>-sfn`, add the tag `team` = `core`, press "Check definition" → "The definition is valid."; create → the machine\'s page opens at the address of its ARN with "State machine `<p>-make.1` created." and shows the ARN, "Standard", "Active", the role\'s ARN, "AWS owned key", the tag and the definition indented for reading',
    async () => {
      await openCreate(page);
      const f = formScreen(page);
      await fillCreate(page, name, definition, trusted);
      await f.tags.add.click(ACTION);
      await f.tags.key(1).fill('team', ACTION);
      await f.tags.value(1).fill('core', ACTION);
      await f.checkDefinition.click(ACTION);
      await expect(f.main.getByText(DEFINITION_VALID, { exact: true }), `"${DEFINITION_VALID}"`).toBeVisible({ timeout: 15_000 });
      await f.create.click(ACTION);
      await expect(page).toHaveURL(/\/aws\/states\/state-machines\/machine\//, { timeout: 20_000 });
      const made = await machinesNamed(ctx, port, name);
      expect(made.length, 'the emulator holds the machine').toBe(1);
      arn = made[0]!.stateMachineArn;
      await expect(page).toHaveURL(addressOf(machinePath(arn)));
      await expectFlash(page, 'success', created(name));
      await expectValue(page, 'ARN', arn);
      await expectValue(page, 'Type', STANDARD);
      const reported = await machineDirect(ctx, port, arn);
      await expectValue(page, 'Status', wordOf('machine status', reported.status));
      await expectValue(page, 'Role ARN', trusted.arn);
      await expectValue(page, 'Encryption', wordOf('encryption type', reported.encryptionConfiguration?.type));
      await expect.poll(() => shownTags(page), { message: 'the tags shown', timeout: 15_000 }).toEqual(['team=core']);
      const stored = reported.definition;
      expect(await codeOf(page, 'Definition'), 'the definition indented for reading').toBe(indented(stored));
    },
  );

  await lines.line(
    "The emulator reports the machine with the type the form sent, the role's ARN, a definition that parses to the one entered and the tag `team` = `core`",
    async () => {
      expect(arn, 'the machine was made').not.toBe('');
      const machine = await machineDirect(ctx, port, arn);
      expect(machine.type, 'the type the form sent').toBe('STANDARD');
      expect(machine.roleArn).toBe(trusted.arn);
      expect(JSON.parse(machine.definition), 'the definition').toEqual(JSON.parse(definition));
      expect(await tagsDirect(ctx, port, arn), 'the tags').toEqual({ team: 'core' });
    },
  );

  lines.end();
});

