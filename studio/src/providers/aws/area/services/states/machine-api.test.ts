import {
  DescribeStateMachineCommand,
  ListExecutionsCommand,
  ListTagsForResourceCommand,
  SFNClient,
  TagResourceCommand,
  UntagResourceCommand,
} from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { describeStateMachine, listExecutions, listMachineTags, saveMachineTags } from './machine-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const ARN = `${ACCOUNT}:stateMachine:orders`;
const ROLE = 'arn:aws:iam::000000000000:role/runner';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/1234';
const CREATED = new Date('2026-11-29T10:00:00Z');

let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SFNClient);
  return { send };
}
function freshEndpoint(): string {
  return `http://127.0.0.1:${String(8700 + addresses)}`;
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

describe('describeStateMachine', () => {
  it('sends the ARN and gives every member the answer holds', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({
      stateMachineArn: ARN,
      name: 'orders',
      status: 'ACTIVE',
      definition: '{"StartAt":"A"}',
      roleArn: ROLE,
      type: 'STANDARD',
      creationDate: CREATED,
      loggingConfiguration: { level: 'OFF', includeExecutionData: false },
      tracingConfiguration: { enabled: false },
      encryptionConfiguration: {
        type: 'CUSTOMER_MANAGED_KMS_KEY',
        kmsKeyId: KEY,
        kmsDataKeyReusePeriodSeconds: 300,
      },
      revisionId: 'rev-1',
    });
    const read = await describeStateMachine(freshEndpoint(), ARN, signal());
    const command = send.mock.calls[0]?.[0] as DescribeStateMachineCommand;
    expect(command).toBeInstanceOf(DescribeStateMachineCommand);
    expect(command.input).toEqual({ stateMachineArn: ARN });
    expect(read).toEqual({
      kind: 'found',
      machine: {
        arn: ARN,
        name: 'orders',
        status: 'ACTIVE',
        definition: '{"StartAt":"A"}',
        roleArn: ROLE,
        type: 'STANDARD',
        creationDate: CREATED,
        loggingLevel: 'OFF',
        tracingEnabled: false,
        encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY, reusePeriodSeconds: 300 },
        revisionId: 'rev-1',
      },
    });
  });

  it('gives the key, the reuse period and the revision ID only when set', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({
      stateMachineArn: ARN,
      name: 'orders',
      encryptionConfiguration: { type: 'AWS_OWNED_KEY' },
    });
    const read = await describeStateMachine(freshEndpoint(), ARN, signal());
    expect(read.kind).toBe('found');
    if (read.kind !== 'found') return;
    expect(read.machine.encryption).toEqual({ type: 'AWS_OWNED_KEY' });
    expect(read.machine).not.toHaveProperty('revisionId');
    expect(read.machine).not.toHaveProperty('roleArn');
  });

  it.each([
    ['StateMachineDoesNotExist', `State Machine Does Not Exist: '${ARN}'`],
    ['InvalidArn', "Invalid Arn: 'Invalid ARN prefix: not-an-arn'"],
  ])('%s is "not found" with the emulator message kept', async (code, message) => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal(code, message));
    await expect(describeStateMachine(freshEndpoint(), ARN, signal())).resolves.toEqual({
      kind: 'not-found',
      message,
    });
  });

  it('another refusal is no "not found" and carries DescribeStateMachine', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal('ValidationException', 'Bad'));
    await expect(describeStateMachine(freshEndpoint(), ARN, signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'DescribeStateMachine', code: 'ValidationException', message: 'Bad' },
    });
  });

  it('a 501 carries DescribeStateMachine', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
    await expect(describeStateMachine(freshEndpoint(), ARN, signal())).rejects.toMatchObject({
      failure: { kind: 'not-implemented', operation: 'DescribeStateMachine' },
    });
  });
});

describe('listExecutions', () => {
  it('asks for 25 with the ARN and the token, and a status only when one is chosen', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({ executions: [] });
    const endpoint = freshEndpoint();
    await listExecutions(endpoint, ARN, undefined, undefined, signal());
    await listExecutions(endpoint, ARN, 'FAILED', 'page-2', signal());
    const first = send.mock.calls[0]?.[0] as ListExecutionsCommand;
    const second = send.mock.calls[1]?.[0] as ListExecutionsCommand;
    expect(first).toBeInstanceOf(ListExecutionsCommand);
    expect(first.input).toEqual({ stateMachineArn: ARN, maxResults: 25 });
    expect(second.input).toEqual({ stateMachineArn: ARN, maxResults: 25, nextToken: 'page-2', statusFilter: 'FAILED' });
  });

  it('gives each row its ARN, name, status, start and stop time, an absent member absent, and the next token', async () => {
    const { send } = fakeClient();
    const start = new Date('2026-11-29T10:00:00Z');
    const stop = new Date('2026-11-29T10:00:01Z');
    const execution = `${ACCOUNT}:execution:orders:ok`;
    send.mockResolvedValueOnce({
      executions: [
        { executionArn: execution, name: 'ok', status: 'SUCCEEDED', startDate: start, stopDate: stop },
        { executionArn: `${ACCOUNT}:execution:orders:run`, name: 'run', status: 'RUNNING', startDate: start },
      ],
      nextToken: 'next',
    });
    const page = await listExecutions(freshEndpoint(), ARN, undefined, undefined, signal());
    expect(page).toEqual({
      items: [
        { arn: execution, name: 'ok', status: 'SUCCEEDED', startDate: start, stopDate: stop },
        { arn: `${ACCOUNT}:execution:orders:run`, name: 'run', status: 'RUNNING', startDate: start },
      ],
      next: 'next',
    });
    expect(page.items[1]).not.toHaveProperty('stopDate');
  });

  it('a refusal carries ListExecutions', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal('InvalidToken', 'Invalid Token'));
    await expect(listExecutions(freshEndpoint(), ARN, undefined, 'bad', signal())).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'ListExecutions', code: 'InvalidToken' },
    });
  });
});

describe('tags', () => {
  it('reads ListTagsForResource by the ARN as a record', async () => {
    const { send } = fakeClient();
    send.mockResolvedValueOnce({ tags: [{ key: 'a', value: '1' }, { key: 'c' }] });
    await expect(listMachineTags(freshEndpoint(), ARN, signal())).resolves.toEqual({ a: '1', c: '' });
    const command = send.mock.calls[0]?.[0] as ListTagsForResourceCommand;
    expect(command).toBeInstanceOf(ListTagsForResourceCommand);
    expect(command.input).toEqual({ resourceArn: ARN });
  });

  it('a save sends UntagResource with the keys removed first, then TagResource with the tags put', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({});
    await saveMachineTags(freshEndpoint(), ARN, { remove: ['a'], put: { b: '3', c: '' } }, signal());
    const [untag, tag] = send.mock.calls.map((call) => call[0] as UntagResourceCommand | TagResourceCommand);
    expect(untag).toBeInstanceOf(UntagResourceCommand);
    expect(untag?.input).toEqual({ resourceArn: ARN, tagKeys: ['a'] });
    expect(tag).toBeInstanceOf(TagResourceCommand);
    expect(tag?.input).toEqual({
      resourceArn: ARN,
      tags: [
        { key: 'b', value: '3' },
        { key: 'c', value: '' },
      ],
    });
  });

  it('sends each call only when it has something to send', async () => {
    const { send } = fakeClient();
    send.mockResolvedValue({});
    const endpoint = freshEndpoint();
    await saveMachineTags(endpoint, ARN, { remove: [], put: { b: '3' } }, signal());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(TagResourceCommand);
    send.mockClear();
    await saveMachineTags(endpoint, ARN, { remove: ['a'], put: {} }, signal());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(UntagResourceCommand);
  });

  it('a refusal of either call names its operation', async () => {
    const { send } = fakeClient();
    send.mockRejectedValueOnce(refusal('ValidationException', 'No'));
    const endpoint = freshEndpoint();
    await expect(saveMachineTags(endpoint, ARN, { remove: ['a'], put: { b: '1' } }, signal())).rejects.toMatchObject({
      failure: { operation: 'UntagResource' },
    });
    send.mockResolvedValueOnce({}).mockRejectedValueOnce(refusal('ResourceNotFound', 'Gone'));
    await expect(saveMachineTags(endpoint, ARN, { remove: ['a'], put: { b: '1' } }, signal())).rejects.toMatchObject({
      failure: { operation: 'TagResource', code: 'ResourceNotFound' },
    });
    send.mockRejectedValueOnce(refusal('ListFail', 'x'));
    await expect(listMachineTags(endpoint, ARN, signal())).rejects.toMatchObject({
      failure: { operation: 'ListTagsForResource' },
    });
  });
});

describe('every call', () => {
  it.each([
    ['describeStateMachine', (endpoint: string, at: AbortSignal) => describeStateMachine(endpoint, ARN, at)],
    ['listExecutions', (endpoint: string, at: AbortSignal) => listExecutions(endpoint, ARN, undefined, undefined, at)],
    ['listMachineTags', (endpoint: string, at: AbortSignal) => listMachineTags(endpoint, ARN, at)],
    [
      'saveMachineTags',
      (endpoint: string, at: AbortSignal) => saveMachineTags(endpoint, ARN, { remove: ['a'], put: {} }, at),
    ],
  ])('%s ends at once when its signal aborts', async (_, call) => {
    fakeClient();
    const controller = new AbortController();
    const pending = call(freshEndpoint(), controller.signal);
    const reason = new Error('Page left');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});
