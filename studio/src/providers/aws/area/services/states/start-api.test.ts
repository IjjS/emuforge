import {
  DescribeExecutionCommand,
  StartExecutionCommand,
  StartSyncExecutionCommand,
  SFNClient,
} from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import { checkExecutionName, executionArnOf, isEmulatorTimeout, startExecution, startSyncExecution } from './start-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const MACHINE = `${ACCOUNT}:stateMachine:orders`;
const executionArn = (name: string) => `${ACCOUNT}:execution:orders:${name}`;

let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SFNClient);
  return { send, endpoint: `http://127.0.0.1:${String(8800 + addresses)}` };
}
const signal = () => new AbortController().signal;
const refusal = (code: string, message: string, status = 400) => ({
  name: code,
  $fault: 'client',
  message,
  $metadata: { httpStatusCode: status },
});
const commands = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map(([command]) => command as { input: unknown });

async function failureOf(promise: Promise<unknown>) {
  const error = await promise.catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(RequestError);
  return (error as RequestError).failure;
}

beforeEach(() => {
  vi.mocked(createAwsClient).mockReset();
});

describe('the name check of a Standard machine', () => {
  it('forms the execution ARN from the machine’s, with :stateMachine: read as :execution: and the name after it', () => {
    expect(executionArnOf(MACHINE, 'run-1')).toBe(executionArn('run-1'));
    expect(executionArnOf(MACHINE, 'a.b')).toBe(executionArn('a.b'));
  });

  it('sends DescribeExecution of that ARN; ExecutionDoesNotExist is free', async () => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce(refusal('ExecutionDoesNotExist', 'Execution Does Not Exist'));

    expect(await checkExecutionName(endpoint, MACHINE, 'run-1', signal())).toBe('free');
    const [describe] = commands(send);
    expect(describe).toBeInstanceOf(DescribeExecutionCommand);
    expect(describe?.input).toEqual({ executionArn: executionArn('run-1') });
  });

  it('an execution found holds the name', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValueOnce({ executionArn: executionArn('run-1'), status: 'SUCCEEDED' });

    expect(await checkExecutionName(endpoint, MACHINE, 'run-1', signal())).toBe('held');
  });

  it.each([
    ['another refusal', refusal('InvalidArn', 'Invalid Arn'), { kind: 'other', code: 'InvalidArn' }],
    ['501', { $metadata: { httpStatusCode: 501 } }, { kind: 'not-implemented' }],
    ['access denied', refusal('AccessDeniedException', 'no', 403), { kind: 'access-denied' }],
  ])('%s rejects with DescribeExecution named, the name neither free nor held', async (_, error, shown) => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce(error);

    const failure = await failureOf(checkExecutionName(endpoint, MACHINE, 'run-1', signal()));
    expect(failure).toMatchObject({ operation: 'DescribeExecution', ...shown });
  });
});

describe('the starts', () => {
  it('a Standard start sends StartExecution with the ARN, the name only when given and the input as entered', async () => {
    const { send, endpoint } = fakeClient();
    send
      .mockResolvedValueOnce({ executionArn: executionArn('run-1'), startDate: new Date('2026-11-29T10:00:00Z') })
      .mockResolvedValueOnce({ executionArn: executionArn('uuid') })
      .mockResolvedValueOnce({ executionArn: executionArn('uuid-2') });

    const started = await startExecution(
      endpoint,
      { machineArn: MACHINE, name: 'run-1', input: '{ "a": 1 }' },
      signal(),
    );
    expect(started).toEqual({ arn: executionArn('run-1'), startDate: new Date('2026-11-29T10:00:00Z') });
    await startExecution(endpoint, { machineArn: MACHINE, input: '[1,2]' }, signal());
    await startExecution(endpoint, { machineArn: MACHINE, name: '', input: '"s"' }, signal());

    const [named, unnamed, empty] = commands(send);
    expect(named).toBeInstanceOf(StartExecutionCommand);
    expect(named?.input).toEqual({ stateMachineArn: MACHINE, name: 'run-1', input: '{ "a": 1 }' });
    expect(unnamed?.input).toEqual({ stateMachineArn: MACHINE, input: '[1,2]' });
    expect(empty?.input).toEqual({ stateMachineArn: MACHINE, input: '"s"' });
  });

  it('an Express start sends StartSyncExecution with the same members and gives the answer’s result', async () => {
    const { send, endpoint } = fakeClient();
    const startDate = new Date('2026-11-29T10:00:00Z');
    const stopDate = new Date('2026-11-29T10:00:01Z');
    send
      .mockResolvedValueOnce({
        executionArn: executionArn('run-1'),
        name: 'run-1',
        status: 'SUCCEEDED',
        startDate,
        stopDate,
        output: '{"a":1}',
      })
      .mockResolvedValueOnce({
        executionArn: executionArn('run-2'),
        status: 'FAILED',
        startDate,
        stopDate,
        error: 'Boom',
        cause: 'On purpose',
      });

    const ok = await startSyncExecution(endpoint, { machineArn: MACHINE, name: 'run-1', input: '{}' }, signal());
    expect(ok).toEqual({
      arn: executionArn('run-1'),
      name: 'run-1',
      status: 'SUCCEEDED',
      startDate,
      stopDate,
      output: '{"a":1}',
    });
    const failed = await startSyncExecution(endpoint, { machineArn: MACHINE, input: '{}' }, signal());
    expect(failed).toEqual({
      arn: executionArn('run-2'),
      status: 'FAILED',
      startDate,
      stopDate,
      error: 'Boom',
      cause: 'On purpose',
    });

    const [first, second] = commands(send);
    expect(first).toBeInstanceOf(StartSyncExecutionCommand);
    expect(first?.input).toEqual({ stateMachineArn: MACHINE, name: 'run-1', input: '{}' });
    expect(second?.input).toEqual({ stateMachineArn: MACHINE, input: '{}' });
  });

  it.each([
    ['StartExecution', startExecution],
    ['StartSyncExecution', startSyncExecution],
  ])('a refusal of %s carries its operation’s name', async (operation, start) => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce(refusal('InvalidExecutionInput', 'Invalid input'));

    expect(await failureOf(start(endpoint, { machineArn: MACHINE, input: '{}' }, signal()))).toEqual({
      kind: 'other',
      operation,
      code: 'InvalidExecutionInput',
      message: 'Invalid input',
    });
  });
});

describe("the engine's EmulatorTimeout", () => {
  it('is told apart from every other failure', async () => {
    const { send, endpoint } = fakeClient();
    send
      .mockRejectedValueOnce(refusal('EmulatorTimeout', 'The emulator did not answer in 60 seconds.', 504))
      .mockRejectedValueOnce(refusal('EmulatorUnavailable', 'The emulator is not answering.', 502))
      .mockRejectedValueOnce(refusal('ExecutionLimitExceeded', 'Too many', 400))
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const failures = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      failures.push(await failureOf(startSyncExecution(endpoint, { machineArn: MACHINE, input: '{}' }, signal())));
    }
    expect(failures.map(isEmulatorTimeout)).toEqual([true, false, false, false, false]);
    expect(failures[0]).toMatchObject({ kind: 'emulator-did-not-answer', operation: 'StartSyncExecution' });
  });
});
