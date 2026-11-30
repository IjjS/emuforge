// Step Functions' state machines list S1 and the pages of a machine or an execution the emulator does not hold, in
// the built app in front of a real engine and emulator (test-criteria.md, issue 86: task 1 and its failures).
//
// `studio.states-machines-made-outside-are-listed`, `studio.states-machine-list-pages`,
// `studio.states-missing-machine-and-execution-are-not-found`.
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
  emptyText,
  EXECUTION_NOT_FOUND,
  executionArnOf,
  executionPath,
  executionRows,
  EXPRESS,
  findMachineRow,
  listScreen,
  listSettled,
  machinePath,
  machineScreen,
  machinesDirect,
  NO_EXECUTIONS,
  open,
  openMachine,
  PASS_DEFINITION,
  required,
  rowsOf,
  sfn,
  STANDARD,
  STATE_MACHINE_NOT_FOUND,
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

test('studio.states-machine-list-pages', async ({ ctx, page }) => {
  const stack = await startStack(ctx, { ownEmulator: true });
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnpg');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const names = Array.from({ length: 26 }, (_, i) => `${p}-pg-${String(i).padStart(2, '0')}`);
  for (const name of names) await seeded.machine(name, PASS_DEFINITION, role);
  const others = (await machinesDirect(ctx, port)).filter((row) => !names.includes(row.name));
  expect(others.map((row) => row.name), 'the own emulator holds no other machine').toEqual([]);

  await lines.line(
    'Open State machines → the first page shows `<p>-pg-00` to `<p>-pg-24` in that order; the next page shows `<p>-pg-25` alone; going back shows the first 25 again',
    async () => {
      const s = listScreen(page);
      const shown = async () => (await rowsOf(s.table)).map((row) => row.Name);
      await open(page, STATE_MACHINES_PATH, STATE_MACHINES);
      await listSettled(page);
      expect(await shown(), 'the first page').toEqual(names.slice(0, 25));
      await s.next.click(ACTION);
      await expect.poll(shown, { message: 'the next page', timeout: 20_000 }).toEqual([names[25]]);
      await s.previous.click(ACTION);
      await expect.poll(shown, { message: 'the first page again', timeout: 20_000 }).toEqual(names.slice(0, 25));
    },
  );

  lines.end();
});

test('studio.states-missing-machine-and-execution-are-not-found', async ({ ctx, page }) => {
  const stack = await startStack(ctx);
  const port = stack.emulatorPort;
  const lines = new Lines(ctx);
  const p = checkPrefix(ctx, 'sfnnf');
  const seeded = new StatesSeeded(ctx, port, p);
  const role = await seeded.plainRole(`${p}-role`);
  const here = await seeded.machine(`${p}-here`, PASS_DEFINITION, role);
  const nowhere = here.replace(/:stateMachine:.*$/, `:stateMachine:${p}-nowhere`);
  const main = page.getByRole('main');
  /** The emulator's message for `DescribeStateMachine` of `arn`, asked directly. */
  const machineMessage = async (arn: string) => {
    const answer = await sfn(ctx, port, 'DescribeStateMachine', { stateMachineArn: arn });
    expect(answer.status, `the emulator refuses ${arn}`).not.toBe(200);
    return answer.message ?? '';
  };

  await lines.line(
    'Open the page of that ARN → "State machine not found" with the emulator\'s message naming the ARN; open the page of the address segment `not-an-arn` → "State machine not found" with the emulator\'s message',
    async () => {
      const message = await machineMessage(nowhere);
      expect(message, "the emulator's message names the ARN").toContain(nowhere);
      await page.goto(machinePath(nowhere));
      await expect(main.getByText(STATE_MACHINE_NOT_FOUND, { exact: true }).first(), `"${STATE_MACHINE_NOT_FOUND}"`).toBeVisible({ timeout: 15_000 });
      await expect(main.getByText(message, { exact: true }), "the emulator's message").toBeVisible();

      const refused = await machineMessage('not-an-arn');
      await page.goto(machinePath('not-an-arn'));
      await expect(main.getByText(STATE_MACHINE_NOT_FOUND, { exact: true }).first(), `"${STATE_MACHINE_NOT_FOUND}" for not-an-arn`).toBeVisible({ timeout: 15_000 });
      await expect(main.getByText(required(refused, 'message for not-an-arn'), { exact: true }), "the emulator's message for not-an-arn").toBeVisible();
    },
  );

  await lines.line(
    "Open the execution page of `<p>-here`'s ARN with `:stateMachine:` read as `:execution:` and `:none` after it → \"Execution not found\" with the emulator's message",
    async () => {
      const arn = executionArnOf(here, 'none');
      const answer = await sfn(ctx, port, 'DescribeExecution', { executionArn: arn });
      expect(answer.code, 'the emulator holds no such execution').toBe('ExecutionDoesNotExist');
      await page.goto(executionPath(arn));
      await expect(main.getByText(EXECUTION_NOT_FOUND, { exact: true }).first(), `"${EXECUTION_NOT_FOUND}"`).toBeVisible({ timeout: 15_000 });
      await expect(main.getByText(answer.message ?? '', { exact: true }), "the emulator's message").toBeVisible();
    },
  );

  await lines.line('Open `<p>-here`\'s page → its executions say "No executions"', async () => {
    await openMachine(page, here);
    expect(await executionRows(page), 'no execution row').toEqual([]);
    await expect.poll(() => emptyText(machineScreen(page).executions), { message: 'the executions\' empty text' }).toBe(NO_EXECUTIONS);
  });

  lines.end();
});
