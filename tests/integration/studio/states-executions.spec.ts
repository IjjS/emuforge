// Step Functions' Start execution S5 and an execution's page S6, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 86: tasks 3 and 5).
//
// `studio.states-express-machine-start-shows-result`, `studio.states-start-standard-execution-and-see-it-end`,
// `studio.states-start-existing-execution-name-is-refused`, `studio.states-task-state-sends-to-queue`,
// `studio.states-failed-execution-shows-error-and-redrive`, `studio.states-stop-running-execution`.
//
// Each check names its roles, queues and machines with its own prefix `<p>`; when it ends every running execution of
// its machines is stopped and every machine and queue under `<p>` deleted (`StatesSeeded`). Words, direct calls and
// readers: `services/states/states.ts`.

import type { Page } from '@playwright/test';

import { expect, startStack, test } from './support';
import { ACTION, addressOf } from './support/frame';
import { Lines } from './support/lines';
import { checkPrefix, SEOUL } from './support/service-screens';
import {
  ABORTED,
  alertsIn,
  CHOICE_DEFINITION,
  chooseRole,
  codeOf,
  CREATE_PATH,
  CREATE_STATE_MACHINE,
  dialogOf,
  editPath,
  endedDirect,
  executionArnOf,
  executionDirect,
  executionNameUsed,
  executionPath,
  executionScreen,
  executionsDirect,
  expectFlash,
  expectStatus,
  expectValue,
  EXPRESS_EXECUTIONS,
  EXPRESS_RESULT_NOTE,
  FAIL_CAUSE,
  FAIL_ERROR,
  FAILED,
  fieldError,
  fillInput,
  formScreen,
  historyRows,
  machineDirect,
  machinePath,
  machineScreen,
  machinesNamed,
  messagesDirect,
  open,
  openMachine,
  PASS_DEFINITION,
  redriven,
  required,
  RUNNING,
  saved,
  sfn,
  START_EXECUTION,
  started,
  startPath,
  startScreen,
  StatesSeeded,
  STOP,
  stopped,
  SUCCEEDED,
  WAIT_DEFINITION,
} from './services/states/states';

test.use({ timezoneId: SEOUL.timeZone });

/** A control of a page's header, a button or a link (an action with an address draws as a link), by its text. */
function control(page: Page, name: string) {
  const main = page.getByRole('main');
  return main.getByRole('button', { name, exact: true }).or(main.getByRole('link', { name, exact: true })).first();
}

/** Opens S5 of the machine `arn` and waits for its form. */
async function openStart(page: Page, arn: string): Promise<void> {
  await open(page, startPath(arn), START_EXECUTION);
  await expect(startScreen(page).input, 'the input field').toBeVisible({ timeout: 15_000 });
}

/** Creates the machine `name` on S2 with `definition` and the role, of `type`; its ARN as the emulator lists it. */
async function createOnS2(
  page: Page,
  ctx: Parameters<typeof machinesNamed>[0],
  port: number,
  name: string,
  definition: string,
  role: { arn: string; name: string },
  type: 'Standard' | 'Express' = 'Standard',
): Promise<string> {
  await open(page, CREATE_PATH, CREATE_STATE_MACHINE);
  const f = formScreen(page);
  await f.name.fill(name, ACTION);
  await f.type(type).check(ACTION);
  await f.definition.fill(definition, ACTION);
  await chooseRole(page, role.arn, role.name);
  await f.create.click(ACTION);
  await expect(page).toHaveURL(/\/aws\/states\/state-machines\/machine\//, { timeout: 20_000 });
  const made = await machinesNamed(ctx, port, name);
  expect(made.length, `the emulator holds ${name}`).toBe(1);
  return made[0]!.stateMachineArn;
}

/** The event types of S6's history as shown on its page. */
async function historyTypes(page: Page): Promise<string[]> {
  return (await historyRows(page)).map((row) => row.Type ?? '');
}

/** S5's Express result: the heading of its container, below the form ("Execution {name}: {status}"). */
function resultHeading(page: Page) {
  return page.getByRole('main').getByRole('heading', { level: 2 }).filter({ hasText: /^Execution try-1:/ });
}

test('studio.states-express-machine-start-shows-result', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnfast');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = { name: `${p}-role`, arn: await seeded.plainRole(`${p}-role`) };
  const name = `${p}-fast`;
  let arn = '';
  const s = startScreen(page);

  await lines.line(
    'Create `<p>-fast` choosing "Express", a choice definition and the role → the machine\'s page says "The emulator lists no executions of an Express state machine. Start one to see its result." in the executions\' place; the emulator reports the machine `EXPRESS`',
    async () => {
      expect(await machinesNamed(ctx, port, name), 'no machine of that name yet').toEqual([]);
      arn = await createOnS2(page, ctx, port, name, CHOICE_DEFINITION, role, 'Express');
      await expect(page.getByRole('main'), "the executions' place").toContainText(EXPRESS_EXECUTIONS, { timeout: 15_000 });
      expect((await machineDirect(ctx, port, arn))?.type, 'the machine, directly').toBe('EXPRESS');
    },
  );

  await lines.line(
    'Press "Start execution", enter the name `try-1` and the input `{"fail":false}`, start → below the form "Execution try-1: Succeeded" with its start and stop times and its output, and "This result is shown once: the emulator keeps no Express execution to read again."; the name and the input are still in the form',
    async () => {
      expect(arn, 'the machine was made').not.toBe('');
      await openMachine(page, arn);
      await control(page, START_EXECUTION).click(ACTION);
      await expect(page).toHaveURL(addressOf(startPath(arn)));
      await expect(s.input, 'the input field').toBeVisible({ timeout: 15_000 });
      await s.name.fill('try-1', ACTION);
      await fillInput(page, '{"fail":false}');
      await s.start.click(ACTION);
      await expect(resultHeading(page), 'the result').toHaveText(/^Execution try-1:\s*Succeeded$/, { timeout: 30_000 });
      await expect(s.main, 'the note of the result').toContainText(EXPRESS_RESULT_NOTE);
      await expectValue(page, 'Start time', ':');
      await expectValue(page, 'Stop time', ':');
      expect(JSON.parse(await codeOf(page, 'Output')), 'the output').toEqual({ fail: false });
      await expect(s.name, 'the name stays').toHaveValue('try-1');
      await expect(s.input, 'the input stays').toHaveValue('{"fail":false}');
    },
  );

  await lines.line('Change the input to `{"fail":true}` and start → the result says "Failed" with the error `Boom` and the cause `On purpose`', async () => {
    await fillInput(page, '{"fail":true}');
    await s.start.click(ACTION);
    await expect(resultHeading(page), 'the result').toHaveText(/^Execution try-1:\s*Failed$/, { timeout: 30_000 });
    const alert = alertsIn(s.main).filter({ hasText: FAIL_ERROR });
    await expect(alert, 'the error').toHaveCount(1);
    await expect(alert, 'the cause').toContainText(FAIL_CAUSE);
  });

  lines.end();
});

test('studio.states-start-standard-execution-and-see-it-end', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnwalk');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const name = `${p}-walk`;
  // A Wait of 10 seconds (the pm's decision of 2026-11-30), so S6 reads "Running" after the start on a slow machine too.
  const states: Record<string, object> = { W: { Type: 'Wait', Seconds: 10, Next: 'P01' } };
  for (let i = 1; i <= 13; i++) {
    const id = `P${String(i).padStart(2, '0')}`;
    states[id] = i === 13 ? { Type: 'Pass', End: true } : { Type: 'Pass', Next: `P${String(i + 1).padStart(2, '0')}` };
  }
  const arn = await seeded.machine(name, JSON.stringify({ StartAt: 'W', States: states }), role);
  const executionArn = executionArnOf(arn, 'walk-1');
  const s = executionScreen(page);

  await lines.line(
    'From the machine\'s page press "Start execution", enter the name `walk-1` and the input `{"n":1}`, start → the execution\'s page opens with "Execution walk-1 started.", "Running", and the machine\'s name leading to its page',
    async () => {
      await openMachine(page, arn);
      await control(page, START_EXECUTION).click(ACTION);
      await expect(page).toHaveURL(addressOf(startPath(arn)));
      await expect(startScreen(page).input, 'the input field').toBeVisible({ timeout: 15_000 });
      await startScreen(page).name.fill('walk-1', ACTION);
      await fillInput(page, '{"n":1}');
      await startScreen(page).start.click(ACTION);
      await expect(page).toHaveURL(addressOf(executionPath(executionArn)), { timeout: 20_000 });
      await expectFlash(page, 'success', started('walk-1'));
      await expectStatus(page, RUNNING, 5_000);
      const machineLink = s.main.getByRole('link', { name, exact: true }).first();
      await expect(machineLink, "the machine's name").toHaveAttribute('href', machinePath(arn));
    },
  );

  await lines.line(
    'Without pressing "Refresh" → within 30 seconds the page says "Succeeded" with a stop time and the output; the history\'s first page shows 25 events oldest first, starting with `ExecutionStarted` carrying the input; the next page ends with `ExecutionSucceeded`',
    async () => {
      await expectStatus(page, SUCCEEDED, 30_000);
      await expectValue(page, 'Stop time', ':');
      expect(JSON.parse(await codeOf(page, 'Output')), 'the output').toEqual({ n: 1 });
      const first = await historyRows(page);
      expect(first.length, 'the first page of the history').toBe(25);
      expect(first.map((row) => Number(row.ID)), 'oldest first').toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
      expect(first[0]?.Type, 'the first event').toBe('ExecutionStarted');
      expect((first[0]?.Details ?? '').replace(/\s+/g, ''), 'the first event carries the input').toContain('"n":1');
      await s.next.click(ACTION);
      await expect.poll(async () => (await historyTypes(page)).at(-1), { message: 'the next page ends', timeout: 20_000 }).toBe('ExecutionSucceeded');
    },
  );

  await lines.line('"Redrive" cannot be pressed and says "Execution is SUCCEEDED and cannot be redriven"; "Stop" is not offered', async () => {
    const reason = (await sfn(ctx, port, 'DescribeExecution', { executionArn })).body.redriveStatusReason;
    expect(reason, "the emulator's reason").toBe('Execution is SUCCEEDED and cannot be redriven');
    await expect(s.redrive, '"Redrive" cannot be pressed').toBeDisabled();
    await expect(s.redrive, 'the reason of "Redrive"').toHaveAccessibleDescription('Execution is SUCCEEDED and cannot be redriven');
    await expect(s.stop, '"Stop"').toHaveCount(0);
  });

  await lines.line('The emulator reports the execution `walk-1` succeeded with the input `{"n":1}`', async () => {
    const execution = await executionDirect(ctx, port, executionArn);
    expect(execution?.status).toBe('SUCCEEDED');
    expect(JSON.parse(execution?.input ?? 'null'), 'the input').toEqual({ n: 1 });
  });

  lines.end();
});

test('studio.states-start-existing-execution-name-is-refused', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnonce');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const arn = await seeded.machine(`${p}-once`, PASS_DEFINITION, role);
  await seeded.run(arn, 'run-1', { a: 1 });
  const s = startScreen(page);

  await lines.line(
    'Start an execution named `run-1` with the input `{"a":2}` → the name\'s field says "This state machine already has an execution named run-1. Starting it again would return that execution." and the form stays; the emulator lists one execution of the machine',
    async () => {
      await openStart(page, arn);
      await s.name.fill('run-1', ACTION);
      await fillInput(page, '{"a":2}');
      await s.start.click(ACTION);
      await expect(fieldError(page, 'Name - optional'), "the name's field").toHaveText(executionNameUsed('run-1'), { timeout: 15_000 });
      await expect(page).toHaveURL(addressOf(startPath(arn)));
      await expect(s.name, 'the name stays').toHaveValue('run-1');
      await expect(s.input, 'the input stays').toHaveValue('{"a":2}');
      expect((await executionsDirect(ctx, port, arn)).map((row) => row.name), 'the executions, directly').toEqual(['run-1']);
    },
  );

  await lines.line(
    "Delete the machine outside and wait until the emulator no longer holds it; start with no name → the form stays with what was entered and shows `StartExecution` and the emulator's reason, and no execution page opens",
    async () => {
      await seeded.deleteMachine(arn);
      await expect.poll(() => machineDirect(ctx, port, arn), { message: 'the machine is gone', timeout: 15_000 }).toBeNull();
      await s.name.fill('', ACTION);
      await s.start.click(ACTION);
      const alert = alertsIn(s.main).filter({ hasText: 'StartExecution' });
      await expect(alert, 'the refusal naming StartExecution').toHaveCount(1, { timeout: 15_000 });
      const refused = await sfn(ctx, port, 'StartExecution', { stateMachineArn: arn, input: '{"a":2}' });
      expect(refused.status, 'the emulator refuses the start').not.toBe(200);
      await expect(alert, "the emulator's reason").toContainText(required(refused.message, 'reason for StartExecution'));
      await expect(page).toHaveURL(addressOf(startPath(arn)));
      await expect(s.input, 'the input stays').toHaveValue('{"a":2}');
    },
  );

  lines.end();
});

test('studio.states-task-state-sends-to-queue', async ({ ctx, page }) => {
  test.setTimeout(240_000);
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfntask');
  const seeded = new StatesSeeded(ctx, port, p);
  const queue = await seeded.queue(`${p}-out`);
  const send = { name: `${p}-send`, arn: await seeded.trustedRole(`${p}-send`) };
  await seeded.allow(send.name, 'send', { Effect: 'Allow', Action: 'sqs:SendMessage', Resource: queue.arn });
  const other = { name: `${p}-other`, arn: await seeded.plainRole(`${p}-other`) };
  const name = `${p}-task`;
  const definition = JSON.stringify({
    StartAt: 'Send',
    States: {
      Send: {
        Type: 'Task',
        Resource: 'arn:aws:states:::sqs:sendMessage',
        Parameters: { QueueUrl: queue.url, MessageBody: { from: 'studio' } },
        End: true,
      },
    },
  });
  let arn = '';
  const messages = async () => (await messagesDirect(ctx, port, queue.url)).map((body) => JSON.parse(body) as unknown);

  /** From S3 of the machine: "Start execution", start with no name; waits for S6. */
  const startFromMachine = async () => {
    await openMachine(page, arn);
    await control(page, START_EXECUTION).click(ACTION);
    await expect(startScreen(page).input, 'the input field').toBeVisible({ timeout: 15_000 });
    await startScreen(page).start.click(ACTION);
    await expect(page).toHaveURL(/\/aws\/states\/executions\/execution\//, { timeout: 20_000 });
  };

  await lines.line(
    'Create `<p>-task`, Standard, whose one `Task` state sends `{"from":"studio"}` to the queue, with `<p>-send`; start it with no name → the execution\'s page ends "Succeeded" without "Refresh"; the queue, read outside, holds one message `{"from":"studio"}`',
    async () => {
      arn = await createOnS2(page, ctx, port, name, definition, send);
      await startFromMachine();
      await expectStatus(page, SUCCEEDED, 30_000);
      await expect.poll(messages, { message: 'the queue, read outside', timeout: 15_000 }).toEqual([{ from: 'studio' }]);
    },
  );

  await lines.line(
    'Edit the machine\'s role to `<p>-other`, save, start again → the execution\'s page ends "Failed" with the error `States.TaskFailed` and the emulator\'s cause, and its history shows the task\'s failure; the queue, read outside, holds no second message',
    async () => {
      expect(arn, 'the machine was made').not.toBe('');
      await open(page, editPath(arn), `Edit ${name}`);
      await expect(formScreen(page).definition, 'the edit form').toBeVisible({ timeout: 15_000 });
      await chooseRole(page, other.arn, other.name);
      await formScreen(page).save.click(ACTION);
      await expect(page).toHaveURL(addressOf(machinePath(arn)), { timeout: 20_000 });
      await expectFlash(page, 'success', saved(name));
      expect((await machineDirect(ctx, port, arn))?.roleArn, 'the role, directly').toBe(other.arn);
      await startFromMachine();
      await expectStatus(page, FAILED, 30_000);
      const shownArn = decodeURIComponent(page.url().split('/execution/')[1] ?? '');
      const execution = await endedDirect(ctx, port, shownArn);
      expect(execution.error, 'the error, directly').toBe('States.TaskFailed');
      const alert = alertsIn(executionScreen(page).main).filter({ hasText: 'States.TaskFailed' });
      await expect(alert, 'the error').toHaveCount(1);
      await expect(alert, "the emulator's cause").toContainText(required(execution.cause, 'cause of the failed task'));
      await expect.poll(() => historyTypes(page), { message: 'the history', timeout: 15_000 }).toContain('TaskFailed');
      expect(await messages(), 'the queue, read outside').toEqual([{ from: 'studio' }]);
    },
  );

  lines.end();
});

test('studio.states-failed-execution-shows-error-and-redrive', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnagain');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const arn = await seeded.machine(`${p}-again`, CHOICE_DEFINITION, role);
  const failed = await seeded.run(arn, 'f-1', { fail: true });
  expect(failed.status, '`f-1` failed').toBe('FAILED');
  const s = executionScreen(page);

  await lines.line(
    'Open the execution from the machine\'s page → "Failed", the error `Boom`, the cause `On purpose`, the input, and a history ending with `ExecutionFailed`',
    async () => {
      await openMachine(page, arn);
      await machineScreen(page).executionLink('f-1').click(ACTION);
      await expect(page).toHaveURL(addressOf(executionPath(failed.executionArn)));
      await expectStatus(page, FAILED, 15_000);
      const alert = alertsIn(s.main).filter({ hasText: FAIL_ERROR });
      await expect(alert, 'the error').toHaveCount(1);
      await expect(alert, 'the cause').toContainText(FAIL_CAUSE);
      expect(JSON.parse(await codeOf(page, 'Input')), 'the input').toEqual({ fail: true });
      expect((await historyTypes(page)).at(-1), 'the history ends').toBe('ExecutionFailed');
    },
  );

  await lines.line(
    'Press "Redrive" → "Execution f-1 redriven."; without "Refresh" the page ends "Failed" again, with the redrive count 1 and a redrive time, and the history holds `ExecutionRedriven`; the emulator reports the redrive count 1',
    async () => {
      await s.redrive.click(ACTION);
      await expectFlash(page, 'success', redriven('f-1'));
      await expect.poll(() => executionDirect(ctx, port, failed.executionArn).then((e) => e?.redriveCount), { message: 'the redrive count, directly', timeout: 15_000 }).toBe(1);
      await expectValue(page, 'Redrive count', '1');
      await expectStatus(page, FAILED, 30_000);
      await expectValue(page, 'Redrive time', ':');
      await expect.poll(() => historyTypes(page), { message: 'the history', timeout: 20_000 }).toContain('ExecutionRedriven');
    },
  );

  lines.end();
});

test('studio.states-stop-running-execution', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnlong');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const arn = await seeded.machine(`${p}-long`, WAIT_DEFINITION, role);
  const running = await seeded.start(arn, 'w-1', {});
  const s = executionScreen(page);

  await lines.line(
    'Open the execution → "Running"; press "Stop", enter the error `Halt` and the cause `By hand`, confirm → "Execution w-1 stopped." and the page says "Aborted" with that error and cause; "Stop" is no longer offered',
    async () => {
      await open(page, executionPath(running), 'w-1');
      await expectStatus(page, RUNNING, 15_000);
      await s.stop.click(ACTION);
      const dialog = dialogOf(page);
      await expect(dialog, 'the stop dialog').toBeVisible();
      await dialog.getByRole('textbox', { name: 'Error' }).fill('Halt', ACTION);
      await dialog.getByRole('textbox', { name: 'Cause' }).fill('By hand', ACTION);
      await dialog.getByRole('button', { name: STOP, exact: true }).click(ACTION);
      await expectFlash(page, 'success', stopped('w-1'));
      await expectStatus(page, ABORTED, 15_000);
      const alert = alertsIn(s.main).filter({ hasText: 'Halt' });
      await expect(alert, 'the error').toHaveCount(1);
      await expect(alert, 'the cause').toContainText('By hand');
      await expect(s.stop, '"Stop"').toHaveCount(0);
    },
  );

  await lines.line('The emulator reports the execution aborted with the error `Halt` and the cause `By hand`', async () => {
    const execution = await executionDirect(ctx, port, running);
    expect([execution?.status, execution?.error, execution?.cause]).toEqual(['ABORTED', 'Halt', 'By hand']);
  });

  lines.end();
});

