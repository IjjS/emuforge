// Step Functions' state machine page S3 and the deletes from S1 and S3, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 86: tasks 1 and 6).
//
// `studio.states-machine-page-shows-details-and-executions`, `studio.states-manage-tags`,
// `studio.states-delete-machine-from-the-list`, `studio.states-delete-machine-from-its-page`,
// `studio.states-delete-machine-with-running-execution-is-deleting`.
//
// Each check names its roles and machines with its own prefix `<p>`; when it ends every running execution of its
// machines is stopped and every machine under `<p>` deleted (`StatesSeeded`). Words, direct calls and readers:
// `services/states/states.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { appeared, checkPrefix, SEOUL, watchText } from './support/service-screens';
import {
  ACTIVE,
  AWS_OWNED_KEY,
  CHOICE_DEFINITION,
  chooseOption,
  codeOf,
  dateText,
  DELETE,
  deleted,
  DELETING,
  DELETING_REASON,
  DELETING_SENTENCE,
  dialogOf,
  emptyText,
  executionPath,
  executionRows,
  executionsDirect,
  EDIT,
  expectFlash,
  expectValue,
  FAILED,
  findMachineRow,
  indented,
  listScreen,
  machineDirect,
  machinePath,
  machineScreen,
  MANAGE_TAGS,
  NO_EXECUTIONS_WITH_STATUS,
  OFF,
  open,
  openMachine,
  PASS_DEFINITION,
  rowsOf,
  RUNNING,
  SAVE,
  shownTags,
  STANDARD,
  START_EXECUTION,
  STATE_MACHINE_NOT_FOUND,
  STATE_MACHINES,
  STATE_MACHINES_PATH,
  StatesSeeded,
  SUCCEEDED,
  tagEditor,
  tagRow,
  tagsDirect,
  tagsSaved,
  WAIT_DEFINITION,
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

/** Waits up to 5 seconds until the emulator holds no machine `arn`; whether it is gone. */
async function goneWithin5s(ctx: Parameters<typeof machineDirect>[0], port: number, arn: string): Promise<boolean> {
  const until = Date.now() + 5_000;
  for (;;) {
    if ((await machineDirect(ctx, port, arn)) === null) return true;
    if (Date.now() > until) return false;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

test('studio.states-machine-page-shows-details-and-executions', async ({ ctx, page }) => {
  test.setTimeout(300_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnruns');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.trustedRole(`${p}-role`);
  const name = `${p}-runs`;
  const arn = await seeded.machine(name, CHOICE_DEFINITION, role, { tags: { a: '1' } });
  const bad = await seeded.run(arn, 'bad', { fail: true });
  expect(bad.status, '`bad` failed').toBe('FAILED');
  const oks = Array.from({ length: 25 }, (_, i) => `ok-${String(i + 1).padStart(2, '0')}`);
  for (const ok of oks) expect((await seeded.run(arn, ok, { fail: false })).status, `${ok} succeeded`).toBe('SUCCEEDED');
  const listed = await executionsDirect(ctx, port, arn);
  const arnOf = new Map(listed.map((row) => [row.name, row.executionArn]));
  const machine = await machineDirect(ctx, port, arn);
  const s = machineScreen(page);
  const shownPage = async () => (await executionRows(page)).map((row) => row.Name);

  await lines.line(
    'Open the machine from State machines → its ARN, "Standard", "Active", the role\'s ARN, the creation time, "AWS owned key", the logging level "Off", tracing "Off", the tag `a` = `1` and the definition indented for reading, as the emulator reports them',
    async () => {
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      expect(await findMachineRow(page, name), 'the row on S1').not.toBeNull();
      await listScreen(page).link(name).click(ACTION);
      await expect(page).toHaveURL(addressOf(machinePath(arn)));
      await expectValue(page, 'ARN', arn);
      await expectValue(page, 'Type', STANDARD);
      await expectValue(page, 'Status', ACTIVE);
      await expectValue(page, 'Role ARN', role);
      await expectValue(page, 'Creation time', dateText(machine?.creationDate));
      await expectValue(page, 'Encryption', AWS_OWNED_KEY);
      await expectValue(page, 'Logging level', OFF);
      await expectValue(page, 'Tracing', OFF);
      await expect.poll(() => shownTags(page), { message: 'the tags shown', timeout: 15_000 }).toEqual(['a=1']);
      expect(await codeOf(page, 'Definition'), 'the definition indented for reading').toBe(indented(machine?.definition ?? ''));
    },
  );

  await lines.line(
    'Its executions → the first page shows `ok-25` down to `ok-01`, newest first, each "Succeeded" with a start and a stop time; the next page shows `bad` "Failed"; each name leads to its execution\'s page',
    async () => {
      await openMachine(page, arn);
      const first = await executionRows(page);
      expect(first.map((row) => row.Name), 'the first page').toEqual([...oks].reverse());
      for (const row of first) {
        expect(row.Status, `${row.Name ?? ''}'s status`).toBe(SUCCEEDED);
        expect(row['Start time'], `${row.Name ?? ''}'s start time`).toMatch(/\d{2}:\d{2}:\d{2}/);
        expect(row['Stop time'], `${row.Name ?? ''}'s stop time`).toMatch(/\d{2}:\d{2}:\d{2}/);
      }
      for (const ok of oks) {
        await expect(s.executionLink(ok), `${ok}'s link`).toHaveAttribute('href', executionPath(arnOf.get(ok) ?? ''));
      }
      await s.next.click(ACTION);
      await expect.poll(shownPage, { message: 'the next page', timeout: 20_000 }).toEqual(['bad']);
      expect((await executionRows(page))[0]?.Status, "`bad`'s status").toBe(FAILED);
      await expect(s.executionLink('bad'), "`bad`'s link").toHaveAttribute('href', executionPath(bad.executionArn));
      await s.executionLink('bad').click(ACTION);
      await expect(page, "`bad`'s page").toHaveURL(addressOf(executionPath(bad.executionArn)));
    },
  );

  await lines.line(
    'Choose the status "Failed" → `bad` alone; "Timed out" → "No executions with this status"; all again → the first page as before',
    async () => {
      await openMachine(page, arn);
      await expect.poll(shownPage, { message: 'the first page', timeout: 20_000 }).toEqual([...oks].reverse());
      await chooseOption(s.executions, 'FAILED');
      await expect.poll(shownPage, { message: 'the executions of "Failed"', timeout: 20_000 }).toEqual(['bad']);
      await chooseOption(s.executions, 'TIMED_OUT');
      await expect.poll(shownPage, { message: 'the executions of "Timed out"', timeout: 20_000 }).toEqual([]);
      await expect.poll(() => emptyText(s.executions), { message: 'the empty text of "Timed out"' }).toBe(NO_EXECUTIONS_WITH_STATUS);
      await chooseOption(s.executions, 'all');
      await expect.poll(shownPage, { message: 'all statuses again', timeout: 20_000 }).toEqual([...oks].reverse());
    },
  );

  lines.end();
});

test('studio.states-manage-tags', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfntags');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const name = `${p}-tags`;
  const arn = await seeded.machine(name, PASS_DEFINITION, role, { tags: { a: '1', b: '2' } });

  await lines.line(
    'Manage tags: remove `a`, change `b` to `3`, add `c` with an empty value, save → "Tags of `<p>-tags` saved." and the page shows `b` = `3` and `c`; the emulator reports exactly `b` = `3` and `c` = ``',
    async () => {
      await openMachine(page, arn);
      await expect.poll(() => shownTags(page), { message: 'the tags before the change', timeout: 15_000 }).toEqual(['a=1', 'b=2']);
      await control(page, MANAGE_TAGS).click(ACTION);
      const dialog = dialogOf(page);
      const editor = tagEditor(dialog);
      await expect(editor.rows, 'the rows of the tag editor').toHaveCount(2);
      await editor.remove(await tagRow(dialog, 'a')).click(ACTION);
      await expect(editor.rows, 'the rows after removing `a`').toHaveCount(1);
      await editor.value(await tagRow(dialog, 'b')).fill('3', ACTION);
      await editor.add.click(ACTION);
      await expect(editor.rows, 'the rows after "Add tag"').toHaveCount(2);
      await editor.key(2).fill('c', ACTION);
      await dialog.getByRole('button', { name: SAVE, exact: true }).click(ACTION);
      await expectFlash(page, 'success', tagsSaved(name));
      await expect(dialogOf(page), 'the dialog after the save').toHaveCount(0);
      // An empty value is drawn as "-", the area's word for an absent value.
      await expect.poll(() => shownTags(page), { message: 'the tags after the save', timeout: 15_000 }).toEqual(['b=3', 'c=-']);
      expect(await tagsDirect(ctx, port, arn), 'the tags, directly').toEqual({ b: '3', c: '' });
    },
  );

  lines.end();
});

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
      expect(await goneWithin5s(ctx, port, arn), 'the emulator holds no `<p>-gone` within 5 seconds').toBe(true);
    },
  );

  lines.end();
});

test('studio.states-delete-machine-from-its-page', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfndp');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const name = `${p}-leave`;
  const arn = await seeded.machine(name, PASS_DEFINITION, role);

  await lines.line(
    'Press "Delete" there, type its name and confirm → State machines opens with "State machine `<p>-leave` deleted." and "State machine not found" is not shown on the way; the emulator reports no machine `<p>-leave` within 5 seconds',
    async () => {
      await openMachine(page, arn);
      await watchText(page, STATE_MACHINE_NOT_FOUND);
      await control(page, DELETE).click(ACTION);
      await confirmDelete(page, name);
      await expect(page).toHaveURL(addressOf(STATE_MACHINES_PATH), { timeout: 15_000 });
      await expectFlash(page, 'success', deleted(name));
      expect(await appeared(page, STATE_MACHINE_NOT_FOUND), '"State machine not found" on the way').toBe(false);
      expect(await goneWithin5s(ctx, port, arn), 'the emulator holds no `<p>-leave` within 5 seconds').toBe(true);
    },
  );

  lines.end();
});

test('studio.states-delete-machine-with-running-execution-is-deleting', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnbusy');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const name = `${p}-busy`;
  const arn = await seeded.machine(name, WAIT_DEFINITION, role, { tags: { k: 'v' } });
  const running = await seeded.start(arn, 'w-1', {});
  // The cleanup stops `w-1` itself: a machine being deleted may be missing from the list `StatesSeeded` reads.
  ctx.own({ dispose: () => seeded.stop(running) });

  await lines.line(
    'Delete `<p>-busy` from its page → State machines with "State machine `<p>-busy` deleted."; the emulator reports it `DELETING`',
    async () => {
      await openMachine(page, arn);
      await control(page, DELETE).click(ACTION);
      await confirmDelete(page, name);
      await expect(page).toHaveURL(addressOf(STATE_MACHINES_PATH), { timeout: 15_000 });
      await expectFlash(page, 'success', deleted(name));
      expect((await machineDirect(ctx, port, arn))?.status, 'the machine, directly').toBe('DELETING');
    },
  );

  await lines.line(
    'Open its page → "Deleting" with "The state machine is being deleted. The emulator removes it once its running executions stop."; "Start execution" and "Edit" cannot be pressed and say "The state machine is being deleted.", "Manage tags" cannot be pressed, the tags are said not to be shown while it is deleting; `w-1` is listed "Running"',
    async () => {
      await openMachine(page, arn);
      await expectValue(page, 'Status', DELETING);
      await expect(page.getByRole('main'), 'the deleting sentence').toContainText(DELETING_SENTENCE, { timeout: 15_000 });
      for (const name of [START_EXECUTION, EDIT]) {
        await expect(control(page, name), `"${name}" cannot be pressed`).toBeDisabled();
        await expect(control(page, name), `the reason of "${name}"`).toHaveAccessibleDescription(DELETING_REASON);
      }
      await expect(control(page, MANAGE_TAGS), '"Manage tags" cannot be pressed').toBeDisabled();
      const tags = machineScreen(page).tags;
      expect(await rowsOf(tags), 'no tag is shown').toEqual([]);
      await expect.poll(() => emptyText(tags), { message: "the tags' place" }).toMatch(/not shown while the state machine is being deleted/);
      const rows = await executionRows(page);
      expect(rows.map((row) => [row.Name, row.Status]), 'the executions').toEqual([['w-1', RUNNING]]);
    },
  );

  lines.end();
});
