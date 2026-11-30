// Step Functions' Create state machine S2, in the built app in front of a real engine and emulator (test-criteria.md,
// issue 86: task 2 and its failures).
//
// `studio.states-create-standard-machine-with-tags`, `studio.states-create-existing-name-is-refused`,
// `studio.states-create-refused-definition`, `studio.states-create-encrypted-with-customer-key`.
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
  ACTIVE,
  alertsIn,
  AWS_OWNED_KEY,
  chooseKey,
  chooseRole,
  closeSelect,
  codeOf,
  CREATE_PATH,
  CREATE_STATE_MACHINE,
  created,
  CUSTOMER_KEY,
  DEFINITION_VALID,
  expectFlash,
  expectValue,
  fieldError,
  formScreen,
  indented,
  listScreen,
  machineDirect,
  machinePath,
  machinesNamed,
  nameHeld,
  offeredOption,
  open,
  PASS_DEFINITION,
  required,
  sfn,
  shownTags,
  STANDARD,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  StatesSeeded,
  tagsDirect,
  TRUSTS_STEP_FUNCTIONS,
  TWO_PROBLEMS,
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

/** Problems with S2 still holding `name` and `definition`. */
async function formKeeps(page: Page, name: string, definition: string): Promise<string[]> {
  const f = formScreen(page);
  const problems: string[] = [];
  if ((await f.name.inputValue()) !== name) problems.push(`the name reads ${await f.name.inputValue()}`);
  if ((await f.definition.inputValue()) !== definition) problems.push('the definition changed');
  return problems;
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
      await expectValue(page, 'Status', ACTIVE);
      await expectValue(page, 'Role ARN', trusted.arn);
      await expectValue(page, 'Encryption', AWS_OWNED_KEY);
      await expect.poll(() => shownTags(page), { message: 'the tags shown', timeout: 15_000 }).toEqual(['team=core']);
      const stored = (await machineDirect(ctx, port, arn))?.definition ?? '';
      expect(await codeOf(page, 'Definition'), 'the definition indented for reading').toBe(indented(stored));
    },
  );

  await lines.line(
    "The emulator reports the machine `STANDARD`, `ACTIVE`, with the role's ARN, a definition that parses to the one entered, the encryption `AWS_OWNED_KEY` and the tag `team` = `core`",
    async () => {
      expect(arn, 'the machine was made').not.toBe('');
      const machine = await machineDirect(ctx, port, arn);
      expect(machine?.type).toBe('STANDARD');
      expect(machine?.status).toBe('ACTIVE');
      expect(machine?.roleArn).toBe(trusted.arn);
      expect(JSON.parse(machine?.definition ?? 'null'), 'the definition').toEqual(JSON.parse(definition));
      expect(machine?.encryptionConfiguration?.type, 'the encryption').toBe('AWS_OWNED_KEY');
      expect(await tagsDirect(ctx, port, arn), 'the tags').toEqual({ team: 'core' });
    },
  );

  lines.end();
});

test('studio.states-create-existing-name-is-refused', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfntk');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = { name: `${p}-role`, arn: await seeded.plainRole(`${p}-role`) };
  const name = `${p}-taken`;
  const taken = await seeded.machine(name, PASS_DEFINITION, role.arn);
  const before = await machineDirect(ctx, port, taken);

  await lines.line(
    'On Create state machine enter the name `<p>-taken`, the same definition and the same role, and create → the name\'s field says "A state machine named `<p>-taken` already exists. Creating it again would return the existing one." and the form stays with what was entered; the emulator still reports one machine of that name, with the creation time it had',
    async () => {
      await openCreate(page);
      await fillCreate(page, name, PASS_DEFINITION, role);
      await formScreen(page).create.click(ACTION);
      await expect(fieldError(page, 'Name'), "the name's field").toHaveText(nameHeld(name), { timeout: 15_000 });
      await expect(page).toHaveURL(addressOf(CREATE_PATH));
      expect(await formKeeps(page, name, PASS_DEFINITION), 'the form keeps what was entered').toEqual([]);
      const named = await machinesNamed(ctx, port, name);
      expect(named.map((row) => row.stateMachineArn), 'one machine of that name').toEqual([taken]);
      expect(named[0]?.creationDate, 'its creation time').toBe(before?.creationDate);
    },
  );

  lines.end();
});

test('studio.states-create-refused-definition', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnbad');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = { name: `${p}-role`, arn: await seeded.plainRole(`${p}-role`) };
  const name = `${p}-bad`;
  const definition = '{"StartAt":"A","States":{"A":{"Type":"Pass","Next":"B"}}}';
  const validation = await sfn(ctx, port, 'ValidateStateMachineDefinition', { definition, type: 'STANDARD' });
  const diagnostics = (validation.body.diagnostics ?? []) as { code?: string; message?: string; location?: string }[];
  expect(validation.body.result, 'the emulator fails the definition').toBe('FAIL');
  expect(diagnostics.map((d) => d.code), "the emulator's diagnostics").toEqual(['MISSING_TRANSITION_TARGET', 'MISSING_END_STATE']);
  const f = formScreen(page);

  await lines.line(
    'On Create state machine enter the name `<p>-bad`, the definition and the role, press "Check definition" → "The emulator found 2 problems in the definition." with each diagnostic\'s code (`MISSING_TRANSITION_TARGET`, `MISSING_END_STATE`), its message and its location, as the emulator gives them',
    async () => {
      await openCreate(page);
      await fillCreate(page, name, definition, role);
      await f.checkDefinition.click(ACTION);
      await expect(f.main.getByText(TWO_PROBLEMS, { exact: true }), `"${TWO_PROBLEMS}"`).toBeVisible({ timeout: 15_000 });
      const items = f.problems.getByRole('listitem');
      await expect(items, 'two problems listed').toHaveCount(diagnostics.length);
      for (const [i, d] of diagnostics.entries()) {
        const shown = ((await items.nth(i).textContent()) ?? '').replace(/\s+/g, ' ');
        for (const part of [d.code, d.message, d.location]) {
          if (part !== undefined) expect(shown, `problem ${i + 1} shown`).toContain(part.replace(/\s+/g, ' '));
        }
      }
    },
  );

  await lines.line(
    "Create → the form stays with what was entered and shows `CreateStateMachine` and the emulator's reason; the emulator reports no machine `<p>-bad`",
    async () => {
      await f.create.click(ACTION);
      const alert = alertsIn(f.main).filter({ hasText: 'CreateStateMachine' });
      await expect(alert, 'the refusal naming CreateStateMachine').toHaveCount(1, { timeout: 15_000 });
      await expect(page).toHaveURL(addressOf(CREATE_PATH));
      expect(await formKeeps(page, name, definition), 'the form keeps what was entered').toEqual([]);
      const refused = await sfn(ctx, port, 'CreateStateMachine', { name: `${p}-bad-probe`, definition, roleArn: role.arn });
      expect(refused.status, 'the emulator refuses the definition').not.toBe(200);
      await expect(alert, "the emulator's reason").toContainText(required(refused.message, 'reason for CreateStateMachine'));
      expect(await machinesNamed(ctx, port, name), 'no machine `<p>-bad`').toEqual([]);
    },
  );

  await lines.line('Change the definition → the diagnostics are gone', async () => {
    await expect(f.problems, 'the problems before the change').toBeVisible();
    await f.definition.fill(PASS_DEFINITION, ACTION);
    await expect(f.problems, 'the problems after the change').toHaveCount(0);
    await expect(f.main.getByText(TWO_PROBLEMS, { exact: true }), 'the count of problems after the change').toHaveCount(0);
  });

  lines.end();
});

test('studio.states-create-encrypted-with-customer-key', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnenc');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = { name: `${p}-role`, arn: await seeded.plainRole(`${p}-role`) };
  const key = await seeded.key(`${p}-sfn`);
  const name = `${p}-enc`;
  let arn = '';

  await lines.line(
    'On Create state machine enter the name `<p>-enc`, a Pass definition and the role, choose "Customer managed KMS key", choose the key from the emulator\'s keys and the reuse period 300, and create → the machine\'s page shows "Customer managed KMS key", the key\'s ARN and "300 seconds"',
    async () => {
      await openCreate(page);
      const f = formScreen(page);
      await fillCreate(page, name, PASS_DEFINITION, role);
      await f.encryption(CUSTOMER_KEY).check(ACTION);
      await chooseKey(page, key, `${p}-sfn`);
      await f.reusePeriod.fill('300', ACTION);
      await f.create.click(ACTION);
      await expect(page).toHaveURL(/\/aws\/states\/state-machines\/machine\//, { timeout: 20_000 });
      const made = await machinesNamed(ctx, port, name);
      expect(made.length, 'the emulator holds the machine').toBe(1);
      arn = made[0]!.stateMachineArn;
      await expectFlash(page, 'success', created(name));
      await expectValue(page, 'Encryption', CUSTOMER_KEY);
      await expectValue(page, 'KMS key ARN', key);
      await expectValue(page, 'Data key reuse period', '300 seconds');
    },
  );

  await lines.line("The emulator reports the machine with the encryption `CUSTOMER_MANAGED_KMS_KEY`, the key's ARN and the reuse period 300", async () => {
    expect(arn, 'the machine was made').not.toBe('');
    const encryption = (await machineDirect(ctx, port, arn))?.encryptionConfiguration;
    // The emulator may add members of its own (1.0.828 adds `__type`); the three asked for are compared.
    expect(encryption, 'the encryption').toMatchObject({
      type: 'CUSTOMER_MANAGED_KMS_KEY',
      kmsKeyId: key,
      kmsDataKeyReusePeriodSeconds: 300,
    });
  });

  lines.end();
});
