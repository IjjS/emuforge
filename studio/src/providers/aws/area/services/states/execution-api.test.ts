import {
  DescribeExecutionCommand,
  GetExecutionHistoryCommand,
  RedriveExecutionCommand,
  SFNClient,
  StopExecutionCommand,
} from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { describeExecution, getExecutionHistory, redriveExecution, stopExecution } from './execution-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const MACHINE = `${ACCOUNT}:stateMachine:orders`;
const ARN = `${ACCOUNT}:execution:orders:run-1`;
const START = new Date('2026-11-29T10:00:00Z');
const STOP = new Date('2026-11-29T10:00:02Z');

let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SFNClient);
  return { send };
}
function freshEndpoint(): string {
  return `http://127.0.0.1:${String(8900 + addresses)}`;
}
const signal = () => new AbortController().signal;
const refusal = (code: string, message: string, status = 400) => ({
  name: code,
  $fault: 'client',
  message,
  $metadata: { httpStatusCode: status },
});

beforeEach(() => {
  vi.mocked(createAwsClient).mockReset();
});

describe('describeExecution', () => {
  it('sends the ARN and gives every member the answer holds', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({
      executionArn: ARN,
      stateMachineArn: MACHINE,
      name: 'run-1',
      status: 'FAILED',
      startDate: START,
      stopDate: STOP,
      input: '{"a":1}',
      output: '{"b":2}',
      error: 'Boom',
      cause: 'It broke',
      redriveCount: 2,
      redriveDate: STOP,
      redriveStatus: 'REDRIVABLE',
      redriveStatusReason: 'Ready',
      stateMachineVersionArn: `${MACHINE}:3`,
      stateMachineAliasArn: `${MACHINE}:live`,
    });
    const read = await describeExecution(freshEndpoint(), ARN, signal());
    const command = send.mock.calls[0]?.[0] as DescribeExecutionCommand;
    expect(command).toBeInstanceOf(DescribeExecutionCommand);
    expect(command.input).toEqual({ executionArn: ARN });
    expect(read).toEqual({
      kind: 'found',
      execution: {
        arn: ARN,
        stateMachineArn: MACHINE,
        name: 'run-1',
        status: 'FAILED',
        startDate: START,
        stopDate: STOP,
        input: '{"a":1}',
        output: '{"b":2}',
        error: 'Boom',
        cause: 'It broke',
        redriveCount: 2,
        redriveDate: STOP,
        redriveStatus: 'REDRIVABLE',
        redriveStatusReason: 'Ready',
        versionArn: `${MACHINE}:3`,
        aliasArn: `${MACHINE}:live`,
      },
    });
  });

  it('gives each member only when the answer has it', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({ executionArn: ARN, status: 'RUNNING', startDate: START, input: '{}' });
    const read = await describeExecution(freshEndpoint(), ARN, signal());
    expect(read).toEqual({
      kind: 'found',
      execution: { arn: ARN, status: 'RUNNING', startDate: START, input: '{}' },
    });
  });

  it.each([
    ['ExecutionDoesNotExist', `Execution Does Not Exist: '${ARN}'`],
    ['InvalidArn', "Invalid Arn: 'Invalid ARN prefix: not-an-arn'"],
  ])('%s is "not found" with the emulator message kept', async (code, message) => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal(code, message));
    await expect(describeExecution(freshEndpoint(), ARN, signal())).resolves.toEqual({ kind: 'not-found', message });
  });

  it('another refusal and a 501 carry DescribeExecution', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal('ValidationException', 'Bad'));
    await expect(describeExecution(freshEndpoint(), ARN, signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'DescribeExecution', code: 'ValidationException' },
    });
    send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
    await expect(describeExecution(freshEndpoint(), ARN, signal())).rejects.toMatchObject({
      failure: { kind: 'not-implemented', operation: 'DescribeExecution' },
    });
  });
});

describe('getExecutionHistory', () => {
  it('asks for 25 with the ARN and the token only when given', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({ events: [] });
    const endpoint = freshEndpoint();
    await getExecutionHistory(endpoint, ARN, undefined, signal());
    await getExecutionHistory(endpoint, ARN, 'page-2', signal());
    const first = send.mock.calls[0]?.[0] as GetExecutionHistoryCommand;
    const second = send.mock.calls[1]?.[0] as GetExecutionHistoryCommand;
    expect(first).toBeInstanceOf(GetExecutionHistoryCommand);
    expect(first.input).toEqual({ executionArn: ARN, maxResults: 25 });
    expect(second.input).toEqual({ executionArn: ARN, maxResults: 25, nextToken: 'page-2' });
  });

  it('gives each event its ID, type, time, state name, input, output, error and cause, and the next token', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({
      events: [
        {
          id: 1,
          type: 'ExecutionStarted',
          timestamp: START,
          executionStartedEventDetails: { input: '{"a":1}', roleArn: 'arn:aws:iam::000000000000:role/r' },
        },
        { id: 2, type: 'PassStateEntered', timestamp: START, stateEnteredEventDetails: { name: 'Hello', input: '{}' } },
        {
          id: 3,
          type: 'PassStateExited',
          timestamp: START,
          stateExitedEventDetails: { name: 'Hello', output: '{"x":1}' },
        },
        {
          id: 4,
          type: 'TaskFailed',
          timestamp: STOP,
          taskFailedEventDetails: { error: 'Boom', cause: 'It broke', resource: 'x', resourceType: 'y' },
        },
        { id: 5, type: 'ExecutionAborted' },
      ],
      nextToken: 'next',
    });
    const page = await getExecutionHistory(freshEndpoint(), ARN, undefined, signal());
    expect(page).toEqual({
      items: [
        { id: 1, type: 'ExecutionStarted', timestamp: START, input: '{"a":1}' },
        { id: 2, type: 'PassStateEntered', timestamp: START, stateName: 'Hello', input: '{}' },
        { id: 3, type: 'PassStateExited', timestamp: START, stateName: 'Hello', output: '{"x":1}' },
        { id: 4, type: 'TaskFailed', timestamp: STOP, error: 'Boom', cause: 'It broke' },
        { id: 5, type: 'ExecutionAborted' },
      ],
      next: 'next',
    });
  });

  it('has no token on the last page, and a refusal carries GetExecutionHistory', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({ events: [{ id: 1, type: 'ExecutionStarted' }] });
    const page = await getExecutionHistory(freshEndpoint(), ARN, undefined, signal());
    expect(page).not.toHaveProperty('next');
    send.mockRejectedValueOnce(refusal('InvalidToken', 'Invalid Token'));
    await expect(getExecutionHistory(freshEndpoint(), ARN, 'bad', signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'GetExecutionHistory', code: 'InvalidToken' },
    });
  });
});

describe('stopExecution and redriveExecution', () => {
  it('a stop sends the ARN, with the error and the cause each only when given', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({});
    const endpoint = freshEndpoint();
    await stopExecution(endpoint, ARN, {}, signal());
    await stopExecution(endpoint, ARN, { error: 'Why', cause: '' }, signal());
    await stopExecution(endpoint, ARN, { error: 'Why', cause: 'Because' }, signal());
    const inputs = send.mock.calls.map((call) => {
      const command = call[0] as StopExecutionCommand;
      expect(command).toBeInstanceOf(StopExecutionCommand);
      return command.input;
    });
    expect(inputs).toEqual([
      { executionArn: ARN },
      { executionArn: ARN, error: 'Why' },
      { executionArn: ARN, error: 'Why', cause: 'Because' },
    ]);
  });

  it('a redrive sends the ARN', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({});
    await redriveExecution(freshEndpoint(), ARN, signal());
    const command = send.mock.calls[0]?.[0] as RedriveExecutionCommand;
    expect(command).toBeInstanceOf(RedriveExecutionCommand);
    expect(command.input).toEqual({ executionArn: ARN });
  });

  it('a refusal carries its operation', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal('ExecutionDoesNotExist', 'Gone'));
    await expect(stopExecution(freshEndpoint(), ARN, {}, signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'StopExecution', code: 'ExecutionDoesNotExist' },
    });
    send.mockRejectedValueOnce(refusal('ExecutionNotRedrivable', 'No'));
    await expect(redriveExecution(freshEndpoint(), ARN, signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'RedriveExecution', code: 'ExecutionNotRedrivable' },
    });
  });
});

describe('every call', () => {
  it.each([
    ['describeExecution', (endpoint: string, at: AbortSignal) => describeExecution(endpoint, ARN, at)],
    ['getExecutionHistory', (endpoint: string, at: AbortSignal) => getExecutionHistory(endpoint, ARN, undefined, at)],
    ['stopExecution', (endpoint: string, at: AbortSignal) => stopExecution(endpoint, ARN, {}, at)],
    ['redriveExecution', (endpoint: string, at: AbortSignal) => redriveExecution(endpoint, ARN, at)],
  ])('%s ends at once when its signal aborts', async (_, call) => {
    fakeClient();
    const controller = new AbortController();
    const pending = call(freshEndpoint(), controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});
