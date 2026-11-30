// Step Functions' Edit state machine S4, in the built app in front of a real engine and emulator (test-criteria.md,
// issue 86: task 4 and its failure).
//
// `studio.states-edit-definition-and-role`, `studio.states-edit-encryption`.
//
// Each check names its roles, keys and machines with its own prefix `<p>` and deletes them when it ends
// (`StatesSeeded`). Words, direct calls and readers: `services/states/states.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix } from './support/service-screens';
import {
  alertsIn,
  AWS_OWNED_KEY,
  chooseKey,
  chooseRole,
  CUSTOMER_KEY,
  EDIT,
  editPath,
  expectFlash,
  expectValue,
  formScreen,
  machineDirect,
  machinePath,
  open,
  openMachine,
  PASS_DEFINITION,
  required,
  saved,
  selectShown,
  sfn,
  StatesSeeded,
} from './services/states/states';

/** Opens S4 of the machine `arn` named `name` and waits until its definition holds the machine's. */
async function openEdit(page: Page, arn: string, name: string): Promise<void> {
  await open(page, editPath(arn), `${EDIT} ${name}`);
  await expect(formScreen(page).definition, 'the definition field').toBeVisible({ timeout: 15_000 });
  await expect(formScreen(page).definition, 'the definition read').not.toHaveValue('', { timeout: 15_000 });
}

/** Presses "Save" and waits for S3 with "State machine {name} saved.". */
async function saveAndReturn(page: Page, arn: string, name: string): Promise<void> {
  await formScreen(page).save.click(ACTION);
  await expect(page).toHaveURL(addressOf(machinePath(arn)), { timeout: 20_000 });
  await expectFlash(page, 'success', saved(name));
}

test('studio.states-edit-definition-and-role', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfned');
  const seeded = new StatesSeeded(ctx, port, p);
  const r1 = { name: `${p}-r1`, arn: await seeded.plainRole(`${p}-r1`) };
  const r2 = { name: `${p}-r2`, arn: await seeded.plainRole(`${p}-r2`) };
  const name = `${p}-ed`;
  const arn = await seeded.machine(name, PASS_DEFINITION, r1.arn);
  const changed = ['{', '  "StartAt": "P",', '  "States": {', '    "P": { "Type": "Pass", "Result": { "v": 2 }, "End": true }', '  }', '}'].join('\n');
  const f = formScreen(page);

  await lines.line('Press "Edit" on the machine\'s page → the definition holds the text as the emulator stores it, `<p>-r1` is chosen', async () => {
    await openMachine(page, arn);
    await page.getByRole('main').getByRole('link', { name: EDIT, exact: true }).or(page.getByRole('main').getByRole('button', { name: EDIT, exact: true })).first().click(ACTION);
    await expect(page).toHaveURL(addressOf(editPath(arn)));
    const stored = (await machineDirect(ctx, port, arn))?.definition;
    await expect(f.definition, 'the definition as stored').toHaveValue(stored ?? '', { timeout: 15_000 });
    await expect(selectShown(f.roleField), '`<p>-r1` chosen').toContainText(r1.name, { timeout: 15_000 });
  });

  await lines.line(
    'Change the definition to a `Pass` state with the result `{"v":2}`, written over several lines, choose `<p>-r2`, save → the machine\'s page with "State machine `<p>-ed` saved." and a revision ID; the emulator reports the definition exactly as entered and the role `<p>-r2`',
    async () => {
      await openEdit(page, arn, name);
      await f.definition.fill(changed, ACTION);
      await chooseRole(page, r2.arn, r2.name);
      await saveAndReturn(page, arn, name);
      const machine = await machineDirect(ctx, port, arn);
      expect(machine?.definition, 'the definition, directly').toBe(changed);
      expect(machine?.roleArn, 'the role, directly').toBe(r2.arn);
      expect(machine?.revisionId, 'the emulator gives a revision ID').toBeTruthy();
      await expectValue(page, 'Revision ID', machine?.revisionId ?? '');
    },
  );

  await lines.line(
    'Edit again, change the definition to `{}` and save → the form stays with what was entered and shows `UpdateStateMachine` and the emulator\'s reason; the emulator still reports the definition with `{"v":2}`',
    async () => {
      // The emulator's reason, asked of a machine of the check's own made for it, so the one under test is not touched.
      const probe = await seeded.machine(`${p}-ed-probe`, PASS_DEFINITION, r1.arn);
      const refused = await sfn(ctx, port, 'UpdateStateMachine', { stateMachineArn: probe, definition: '{}' });
      expect(refused.status, 'the emulator refuses the definition `{}`').not.toBe(200);
      await openEdit(page, arn, name);
      await f.definition.fill('{}', ACTION);
      await f.save.click(ACTION);
      const alert = alertsIn(f.main).filter({ hasText: 'UpdateStateMachine' });
      await expect(alert, 'the refusal naming UpdateStateMachine').toHaveCount(1, { timeout: 15_000 });
      await expect(alert, "the emulator's reason").toContainText(required(refused.message, 'reason for UpdateStateMachine'));
      await expect(page).toHaveURL(addressOf(editPath(arn)));
      await expect(f.definition, 'the definition stays').toHaveValue('{}');
      expect((await machineDirect(ctx, port, arn))?.definition, 'the definition, directly').toBe(changed);
    },
  );

  lines.end();
});

test('studio.states-edit-encryption', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnkey');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const key = await seeded.key(`${p}-k`);
  const name = `${p}-key`;
  const arn = await seeded.machine(name, PASS_DEFINITION, role);
  const f = formScreen(page);

  await lines.line(
    'Edit, choose "Customer managed KMS key" and the key, save → "State machine `<p>-key` saved."; the emulator reports the encryption `CUSTOMER_MANAGED_KMS_KEY` with the key\'s ARN, and the definition it had',
    async () => {
      await openEdit(page, arn, name);
      await f.encryption(CUSTOMER_KEY).check(ACTION);
      await chooseKey(page, key, `${p}-k`);
      await saveAndReturn(page, arn, name);
      const machine = await machineDirect(ctx, port, arn);
      expect(machine?.encryptionConfiguration?.type, 'the encryption, directly').toBe('CUSTOMER_MANAGED_KMS_KEY');
      expect(machine?.encryptionConfiguration?.kmsKeyId, "the key's ARN, directly").toBe(key);
      expect(machine?.definition, 'the definition, directly').toBe(PASS_DEFINITION);
      await expectValue(page, 'Encryption', CUSTOMER_KEY);
    },
  );

  await lines.line('Edit, choose "AWS owned key", save → the emulator reports `AWS_OWNED_KEY`', async () => {
    await openEdit(page, arn, name);
    await f.encryption(AWS_OWNED_KEY).check(ACTION);
    await saveAndReturn(page, arn, name);
    expect((await machineDirect(ctx, port, arn))?.encryptionConfiguration?.type, 'the encryption, directly').toBe('AWS_OWNED_KEY');
  });

  lines.end();
});
