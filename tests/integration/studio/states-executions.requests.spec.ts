// Request checks of Step Functions' executions (issue 741, test-criteria/states.md, "Request scenarios of Step
// Functions", the file of `start-api.ts`, `execution-api.ts` and `queries.ts`' `isRunning`; readings SF1, SF2, SF4,
// SF5, SF6, SF11, SF15). Each check names what it makes with its own prefix and removes it when it ends
// (`StatesSeeded`). A check that waits for an execution to end waits for Studio's `isRunning` of
// `describeExecution`'s read to be false, within a bound; a status or a message a line compares is read from the
// emulator in the run, and the page sizes are Studio's, read from its modules.

import { EnvError } from './support/check';
import { expect, test, type StudioCode } from './support/request-check';
import { checkPrefix } from './support/service-screens';
import { waitFor } from './support/wait';
import {
  CHOICE_DEFINITION,
  endedDirect,
  everyPage,
  executionApi,
  executionDirect,
  executionsDirect,
  FAIL_CAUSE,
  FAIL_ERROR,
  givesToken,
  historyDirect,
  machineApi,
  millis,
  queries,
  refusalMessage,
  startApi,
  statesFormat,
  StatesSeeded,
  WAIT_DEFINITION,
  type ExecutionRead,
  type StudioExecution,
} from './services/states/states-requests';

/** The bound of a wait for an execution to end. */
const ENDED_BOUND_MS = 30_000;

/** The most executions a check runs before it gives up on a second page. */
const MOST_EXECUTIONS = 200;

/** `describeExecution`'s read of `arn` once Studio's `isRunning` of it is false and `settled` holds of it. */
async function ended(
  studio: StudioCode,
  arn: string,
  settled: (execution: StudioExecution) => boolean | Promise<boolean> = () => true,
): Promise<StudioExecution> {
  const api = await executionApi(studio);
  const { isRunning } = await queries(studio);
  let last: ExecutionRead | undefined;
  const found = await waitFor(ENDED_BOUND_MS, async () => {
    last = await api.describeExecution(studio.endpoint, arn, studio.signal);
    return last.kind === 'found' && !isRunning(last) && (await settled(last.execution)) ? last.execution : undefined;
  });
  if (found === undefined)
    throw new Error(`isRunning of describeExecution's read of ${arn} was not false within ${String(ENDED_BOUND_MS / 1000)} s: ${JSON.stringify(last)}`);
  return found;
}

test('studio.states-request-start-and-read-an-execution', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-start');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const start = await startApi(studio);
  const api = await executionApi(studio);
  const machineCalls = await machineApi(studio);
  const format = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  // Enough Pass states that the history has more events than a page of Studio's.
  const states: Record<string, object> = {};
  for (let n = 0; n < api.HISTORY_PAGE_SIZE; n++)
    states[`P${String(n)}`] = n + 1 < api.HISTORY_PAGE_SIZE ? { Type: 'Pass', Next: `P${String(n + 1)}` } : { Type: 'Pass', End: true };
  const machine = await seeded.machine(`${prefix}-machine`, JSON.stringify({ StartAt: 'P0', States: states }), role);
  const input = '{"said":"hello"}';

  expect(await start.checkExecutionName(studio.endpoint, machine, 'named', studio.signal), 'a name not used (SF1, SF2)').toBe('free');
  const named = await start.startExecution(studio.endpoint, { machineArn: machine, name: 'named', input }, studio.signal);
  expect(named.arn, 'an ARN').not.toBe('');
  const parts = format.executionName(named.arn);
  expect({ name: parts?.name, machineArn: parts?.machineArn }, 'executionName: the name sent and the machine (SF5)').toEqual({
    name: 'named',
    machineArn: machine,
  });
  expect(await start.checkExecutionName(studio.endpoint, machine, 'named', studio.signal), 'the name is now used').toBe('held');

  const unnamed = await start.startExecution(studio.endpoint, { machineArn: machine, input }, studio.signal);
  expect(unnamed.arn, 'no name: an ARN of another execution').not.toBe(named.arn);
  expect((await executionDirect(ctx, seeded.port, unnamed.arn)).input, 'which the emulator reports with the input sent').toBe(input);

  const read = await ended(studio, named.arn);
  await ended(studio, unnamed.arn);
  const direct = await executionDirect(ctx, seeded.port, named.arn);
  expect(
    { status: read.status, input: read.input, output: read.output, start: read.startDate?.getTime(), stop: read.stopDate?.getTime() },
    'once isRunning is false (SF15): as the emulator reports it',
  ).toEqual({
    status: direct.status,
    input: direct.input,
    output: direct.output,
    start: millis(direct.startDate),
    stop: millis(direct.stopDate),
  });
  expect(read.input, 'the input sent').toBe(input);
  expect(read.stopDate, 'the emulator gave a stop time').toBeDefined();
  expect(format.executionStatusWord(read.status), 'the word of the status is not the raw value (SF6)').not.toBe(read.status);

  const history = await historyDirect(ctx, seeded.port, named.arn);
  const firstPage = await api.getExecutionHistory(studio.endpoint, named.arn, undefined, studio.signal);
  expect(firstPage.items.length, "no token: as many events as Studio's page size").toBe(api.HISTORY_PAGE_SIZE);
  expect(firstPage.next, 'and a token').toBeTruthy();
  expect(firstPage.items[0]?.input, 'the first with the input sent (SF4)').toBe(input);
  const pages = await everyPage((token) => api.getExecutionHistory(studio.endpoint, named.arn, token, studio.signal));
  expect(
    pages.flat().map((event) => event.id),
    'the pages hold the events the emulator reports, in its order of IDs',
  ).toEqual(history.map((event) => event.id));
  expect(history.length, 'more events than a page').toBeGreaterThan(api.HISTORY_PAGE_SIZE);
  expect(
    firstPage.items.map((event) => event.id),
    'oldest first',
  ).toEqual([...firstPage.items.map((event) => event.id)].sort((a, b) => a - b));

  for (const asked of [named.arn.replace(/:[^:]+$/, ':none'), 'not-an-arn']) {
    const message = await refusalMessage(ctx, seeded.port, 'DescribeExecution', { executionArn: asked });
    expect(await api.describeExecution(studio.endpoint, asked, studio.signal), `${asked}: not found (SF1)`).toEqual({
      kind: 'not-found',
      message,
    });
  }

  const listed = await machineCalls.listExecutions(studio.endpoint, machine, undefined, undefined, studio.signal);
  const rows = await executionsDirect(ctx, seeded.port, machine);
  expect(rows.map((row) => row.executionArn).sort(), 'the emulator lists the two executions').toEqual([named.arn, unnamed.arn].sort());
  expect(
    listed.items.map((row) => ({
      arn: row.arn,
      name: row.name,
      status: row.status,
      start: row.startDate?.getTime(),
      stop: row.stopDate?.getTime(),
    })),
    'listExecutions with no status: the two, in the order and as ListExecutions asked directly gives them',
  ).toEqual(
    rows.map((row) => ({
      arn: row.executionArn,
      name: row.name,
      status: row.status,
      start: millis(row.startDate),
      stop: millis(row.stopDate),
    })),
  );
});

test('studio.states-request-list-executions', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-executions');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await machineApi(studio);
  const format = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const machine = await seeded.machine(`${prefix}-machine`, CHOICE_DEFINITION, role);
  const failed = (await seeded.run(machine, 'failed', { fail: true })).executionArn;
  const started = [failed];
  while (!(await givesToken(ctx, seeded.port, 'ListExecutions', { stateMachineArn: machine, maxResults: api.EXECUTIONS_PAGE_SIZE }))) {
    if (started.length >= MOST_EXECUTIONS)
      throw new EnvError(`a direct ListExecutions of ${String(api.EXECUTIONS_PAGE_SIZE)} gives no token after ${String(MOST_EXECUTIONS)} executions`);
    started.push((await seeded.run(machine, `ok-${String(started.length).padStart(3, '0')}`, { fail: false })).executionArn);
  }

  const pages = await everyPage((token) => api.listExecutions(studio.endpoint, machine, undefined, token, studio.signal));
  expect(pages[0]?.length, "no status, no token: as many executions as Studio's page size").toBe(api.EXECUTIONS_PAGE_SIZE);
  expect(pages.length, 'and a token').toBeGreaterThan(1);
  expect(
    pages
      .flat()
      .map((row) => row.arn)
      .sort(),
    'the pages hold every execution the check started, each once',
  ).toEqual([...started].sort());

  const reported = await executionsDirect(ctx, seeded.port, machine);
  const failedStatus = reported.find((row) => row.executionArn === failed)?.status;
  if (failedStatus === undefined) throw new EnvError('the emulator does not list the failed execution');
  expect(reported.filter((row) => row.status === failedStatus).length, 'the emulator reports that status of one').toBe(1);
  const narrowed = await everyPage((token) => api.listExecutions(studio.endpoint, machine, failedStatus, token, studio.signal));
  expect(narrowed.flat().map((row) => row.arn), 'the status of the failed one: that execution alone').toEqual([failed]);

  const unused = format.EXECUTION_STATUSES.find((status) => !reported.some((row) => row.status === status));
  if (unused === undefined) throw new Error("every status of Studio's filter is reported of an execution");
  expect(
    (await api.listExecutions(studio.endpoint, machine, unused, undefined, studio.signal)).items,
    'a status the emulator reports of none of them: no execution',
  ).toEqual([]);
});

test('studio.states-request-stop-and-redrive', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-stop');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const api = await executionApi(studio);
  const { isRunning } = await queries(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const waiting = await seeded.machine(`${prefix}-waiting`, WAIT_DEFINITION, role);
  const choosing = await seeded.machine(`${prefix}-choosing`, CHOICE_DEFINITION, role);
  const first = await seeded.start(waiting, 'w-1', {});
  const second = await seeded.start(waiting, 'w-2', {});
  const failed = (await seeded.run(choosing, 'f-1', { fail: true })).executionArn;
  const history = async (arn: string) =>
    (await everyPage((token) => api.getExecutionHistory(studio.endpoint, arn, token, studio.signal))).flat();

  expect(isRunning(await api.describeExecution(studio.endpoint, first, studio.signal)), 'the waiting execution is running (SF15)').toBe(true);

  await api.stopExecution(studio.endpoint, first, { error: 'Stopped', cause: 'By the check' }, studio.signal);
  const stopped = await ended(studio, first);
  expect({ error: stopped.error, cause: stopped.cause }, 'stopped with an error and a cause: that error and cause (SF11)').toEqual({
    error: 'Stopped',
    cause: 'By the check',
  });
  expect(stopped.status, 'and the status the emulator reports').toBe((await executionDirect(ctx, seeded.port, first)).status);

  await api.stopExecution(studio.endpoint, second, {}, studio.signal);
  const bare = await endedDirect(ctx, seeded.port, second);
  expect(bare.error ?? '', 'stopped with neither: the emulator reports it ended with no error').toBe('');
  expect(bare.status, 'in the status of the first stopped').toBe(stopped.status);

  const read = await ended(studio, failed);
  expect({ error: read.error, cause: read.cause }, "the failed execution: the definition's error and cause").toEqual({
    error: FAIL_ERROR,
    cause: FAIL_CAUSE,
  });
  const before = await history(failed);
  expect(
    { error: before.at(-1)?.error, cause: before.at(-1)?.cause },
    'the last event of its history: that error and cause (SF4)',
  ).toEqual({ error: FAIL_ERROR, cause: FAIL_CAUSE });

  await api.redriveExecution(studio.endpoint, failed, studio.signal);
  const redriven = await ended(studio, failed, async () => ((await executionDirect(ctx, seeded.port, failed)).redriveCount ?? 0) > 0);
  const direct = await executionDirect(ctx, seeded.port, failed);
  expect(
    { count: redriven.redriveCount, date: redriven.redriveDate?.getTime() },
    'redriven: the redrive count and time the emulator reports',
  ).toEqual({ count: direct.redriveCount, date: millis(direct.redriveDate) });
  expect(direct.redriveDate, 'the emulator gave a redrive time').toBeDefined();
  expect((await history(failed)).length, 'and the history holds more events than before').toBeGreaterThan(before.length);
});

test('studio.states-request-start-an-express-execution', async ({ ctx, studio }) => {
  const prefix = checkPrefix(ctx, 'sf-rq-express');
  const seeded = new StatesSeeded(ctx, ctx.emulatorPort, prefix);
  const start = await startApi(studio);
  const { executionStatusWord } = await statesFormat(studio);
  const role = await seeded.trustedRole(`${prefix}-role`);
  const machine = await seeded.machine(`${prefix}-express`, CHOICE_DEFINITION, role, { type: 'EXPRESS' });

  const passing = '{"fail":false,"said":"hello"}';
  const succeeded = await start.startSyncExecution(studio.endpoint, { machineArn: machine, name: 'ok', input: passing }, studio.signal);
  expect(JSON.parse(succeeded.output ?? 'null'), 'an input the definition succeeds on: the output it gives for it').toEqual(
    JSON.parse(passing),
  );
  expect(succeeded.startDate, 'a start time').toBeDefined();
  expect(succeeded.stopDate, 'a stop time').toBeDefined();
  expect(succeeded.error, 'and no error').toBeUndefined();

  const failed = await start.startSyncExecution(studio.endpoint, { machineArn: machine, input: '{"fail":true}' }, studio.signal);
  expect({ error: failed.error, cause: failed.cause }, 'an input it fails on: the error and the cause the definition names').toEqual({
    error: FAIL_ERROR,
    cause: FAIL_CAUSE,
  });

  expect(succeeded.status, 'the emulator gave a status').toBeTruthy();
  expect(failed.status, 'and another for the failed one').not.toBe(succeeded.status);
  const words = [executionStatusWord(succeeded.status), executionStatusWord(failed.status)];
  expect(words[0], 'a word that is not the raw value (SF6)').not.toBe(succeeded.status);
  expect(words[1], 'a word that is not the raw value (SF6)').not.toBe(failed.status);
  expect(words[1], 'two words').not.toBe(words[0]);
});
