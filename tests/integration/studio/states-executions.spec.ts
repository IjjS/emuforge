// Step Functions' Start execution S5 and an execution's page S6, in the built app in front of a real engine and
// emulator (test-criteria.md, issue 86: tasks 3 and 5).
//
// `studio.states-express-machine-start-shows-result`, `studio.states-failed-execution-shows-error-and-redrive`.
// The file's other checks were moved to request checks and unit tests (issue 741).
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
  alertsIn,
  CHOICE_DEFINITION,
  chooseRole,
  codeOf,
  CREATE_PATH,
  CREATE_STATE_MACHINE,
  endedDirect,
  executionDirect,
  executionPath,
  executionScreen,
  expectFlash,
  expectStatus,
  expectValue,
  EXPRESS_EXECUTIONS,
  EXPRESS_RESULT_NOTE,
  FAIL_CAUSE,
  FAIL_ERROR,
  fillInput,
  formScreen,
  historyRows,
  historyDirect,
  machineDirect,
  wordOf,
  machineScreen,
  machinesNamed,
  open,
  openMachine,
  redriven,
  START_EXECUTION,
  startPath,
  startScreen,
  StatesSeeded,
} from './services/states/states';

test.use({ timezoneId: SEOUL.timeZone });

/** A control of a page's header, a button or a link (an action with an address draws as a link), by its text. */
function control(page: Page, name: string) {
  const main = page.getByRole('main');
  return main.getByRole('button', { name, exact: true }).or(main.getByRole('link', { name, exact: true })).first();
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
      expect((await machineDirect(ctx, port, arn)).type, 'the machine, directly').toBe('EXPRESS');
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

test('studio.states-failed-execution-shows-error-and-redrive', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnagain');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const arn = await seeded.machine(`${p}-again`, CHOICE_DEFINITION, role);
  const failed = await seeded.run(arn, 'f-1', { fail: true });
  expect({ error: failed.error, cause: failed.cause }, "`f-1` ended with the definition's error and cause").toEqual({
    error: FAIL_ERROR,
    cause: FAIL_CAUSE,
  });
  const s = executionScreen(page);

  await lines.line(
    "Open the execution from the machine's page → Studio's word for the status the emulator reports of `f-1`, the error `Boom`, the cause `On purpose`, the input, and a history ending with the type the direct history ends with",
    async () => {
      await openMachine(page, arn);
      await machineScreen(page).executionLink('f-1').click(ACTION);
      await expect(page).toHaveURL(addressOf(executionPath(failed.executionArn)));
      await expectStatus(page, wordOf('execution status', failed.status), 15_000);
      const alert = alertsIn(s.main).filter({ hasText: FAIL_ERROR });
      await expect(alert, 'the error').toHaveCount(1);
      await expect(alert, 'the cause').toContainText(FAIL_CAUSE);
      expect(JSON.parse(await codeOf(page, 'Input')), 'the input').toEqual({ fail: true });
      const direct = await historyDirect(ctx, port, failed.executionArn);
      expect(direct.length, 'the emulator reports a history').toBeGreaterThan(0);
      expect((await historyTypes(page)).at(-1), 'the history ends as the direct history does').toBe(direct.at(-1)?.type);
    },
  );

  await lines.line(
    'Press "Redrive" → "Execution f-1 redriven."; without "Refresh" the page ends with Studio\'s word for the status the emulator reports again, with the redrive count 1 and a redrive time, and the history shown holds every type the direct history holds; the emulator reports the redrive count 1',
    async () => {
      await s.redrive.click(ACTION);
      await expectFlash(page, 'success', redriven('f-1'));
      await expect.poll(() => executionDirect(ctx, port, failed.executionArn).then((e) => e.redriveCount), { message: 'the redrive count, directly', timeout: 15_000 }).toBe(1);
      await expectValue(page, 'Redrive count', '1');
      const again = await endedDirect(ctx, port, failed.executionArn);
      await expectStatus(page, wordOf('execution status', again.status), 30_000);
      await expectValue(page, 'Redrive time', ':');
      const types = [...new Set((await historyDirect(ctx, port, failed.executionArn)).map((event) => event.type))];
      expect(types.length, 'the emulator reports a history').toBeGreaterThan(0);
      await expect
        .poll(async () => { const shown = await historyTypes(page); return types.filter((type) => !shown.includes(type)); }, {
          message: 'the types of the direct history the history shown does not hold',
          timeout: 20_000,
        })
        .toEqual([]);
    },
  );

  lines.end();
});

