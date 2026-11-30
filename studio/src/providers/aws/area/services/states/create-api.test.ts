import {
  CreateStateMachineCommand,
  DescribeStateMachineCommand,
  ListStateMachinesCommand,
  SFNClient,
  ValidateStateMachineDefinitionCommand,
} from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import { checkDefinition, checkMachineName, createStateMachine } from './create-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const machineArn = (name: string) => `${ACCOUNT}:stateMachine:${name}`;
const ROLE = 'arn:aws:iam::000000000000:role/runner';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/1234';
const DEFINITION = '{\n  "StartAt": "A",\n  "States": { "A": { "Type": "Pass", "End": true } }\n}';

let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SFNClient);
  return { send, endpoint: `http://127.0.0.1:${String(8900 + addresses)}` };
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

describe('the name check', () => {
  it('with the emulator holding no machine sends ListStateMachines of 1 and no DescribeStateMachine: free', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValueOnce({ stateMachines: [] });

    expect(await checkMachineName(endpoint, 'orders', signal())).toBe('free');
    expect(send).toHaveBeenCalledTimes(1);
    const [list] = commands(send);
    expect(list).toBeInstanceOf(ListStateMachinesCommand);
    expect(list?.input).toEqual({ maxResults: 1 });
  });

  it('with a machine given reads the ARN of the name typed, formed from that machine’s; not there is free', async () => {
    const { send, endpoint } = fakeClient();
    send
      .mockResolvedValueOnce({ stateMachines: [{ stateMachineArn: machineArn('alpha'), name: 'alpha' }] })
      .mockRejectedValueOnce(refusal('StateMachineDoesNotExist', 'State Machine Does Not Exist'));

    expect(await checkMachineName(endpoint, 'orders.v2', signal())).toBe('free');
    const [, describe] = commands(send);
    expect(describe).toBeInstanceOf(DescribeStateMachineCommand);
    expect(describe?.input).toEqual({ stateMachineArn: machineArn('orders.v2') });
  });

  it.each(['ACTIVE', 'DELETING'])('a machine found, %s, holds the name', async (status) => {
    const { send, endpoint } = fakeClient();
    send
      .mockResolvedValueOnce({ stateMachines: [{ stateMachineArn: machineArn('orders') }] })
      .mockResolvedValueOnce({ stateMachineArn: machineArn('orders'), status });

    expect(await checkMachineName(endpoint, 'orders', signal())).toBe('held');
  });

  it('ListStateMachines refused rejects with that operation, and nothing more is read', async () => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });

    expect(await failureOf(checkMachineName(endpoint, 'orders', signal()))).toEqual({
      kind: 'not-implemented',
      operation: 'ListStateMachines',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('DescribeStateMachine refused otherwise rejects with that operation: neither free nor held', async () => {
    const { send, endpoint } = fakeClient();
    send
      .mockResolvedValueOnce({ stateMachines: [{ stateMachineArn: machineArn('alpha') }] })
      .mockRejectedValueOnce(refusal('InvalidArn', 'Invalid Arn'));

    expect(await failureOf(checkMachineName(endpoint, 'orders', signal()))).toEqual({
      kind: 'other',
      operation: 'DescribeStateMachine',
      code: 'InvalidArn',
      message: 'Invalid Arn',
    });
  });
});

describe('the check of a definition', () => {
  it('sends ValidateStateMachineDefinition with the text and the type; OK is valid', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValueOnce({ result: 'OK', diagnostics: [] });

    expect(await checkDefinition(endpoint, DEFINITION, 'EXPRESS', signal())).toEqual({ result: 'valid' });
    const [validate] = commands(send);
    expect(validate).toBeInstanceOf(ValidateStateMachineDefinitionCommand);
    expect(validate?.input).toEqual({ definition: DEFINITION, type: 'EXPRESS' });
  });

  it('FAIL gives each diagnostic’s code, message and location in order, and whether the list was cut', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValueOnce({
      result: 'FAIL',
      diagnostics: [
        { severity: 'ERROR', code: 'MISSING_TRANSITION_TARGET', message: 'Missing B', location: '/States/A' },
        { severity: 'ERROR', code: 'SCHEMA_VALIDATION_FAILED', message: 'No StartAt', location: '/StartAt' },
      ],
      truncated: true,
    });

    expect(await checkDefinition(endpoint, '{}', 'STANDARD', signal())).toEqual({
      result: 'invalid',
      diagnostics: [
        { severity: 'ERROR', code: 'MISSING_TRANSITION_TARGET', message: 'Missing B', location: '/States/A' },
        { severity: 'ERROR', code: 'SCHEMA_VALIDATION_FAILED', message: 'No StartAt', location: '/StartAt' },
      ],
      truncated: true,
    });
  });

  it('a refusal carries ValidateStateMachineDefinition', async () => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce(refusal('ValidationException', 'Too long'));

    expect(await failureOf(checkDefinition(endpoint, '{}', 'STANDARD', signal()))).toMatchObject({
      operation: 'ValidateStateMachineDefinition',
      code: 'ValidationException',
    });
  });
});

describe('the create', () => {
  it('sends the name, the definition as entered, the role, the type, and neither encryption nor tags when none', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValueOnce({ stateMachineArn: machineArn('orders'), creationDate: new Date() });

    const arn = await createStateMachine(
      endpoint,
      { name: 'orders', definition: DEFINITION, roleArn: ROLE, type: 'STANDARD', tags: [] },
      signal(),
    );

    expect(arn).toBe(machineArn('orders'));
    const [create] = commands(send);
    expect(create).toBeInstanceOf(CreateStateMachineCommand);
    expect(create?.input).toEqual({ name: 'orders', definition: DEFINITION, roleArn: ROLE, type: 'STANDARD' });
  });

  it('sends a customer managed key with its reuse period when given, and the tags in their order', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValue({ stateMachineArn: machineArn('orders') });

    await createStateMachine(
      endpoint,
      {
        name: 'orders',
        definition: DEFINITION,
        roleArn: ROLE,
        type: 'EXPRESS',
        customerKey: { keyArn: KEY, reusePeriodSeconds: 300 },
        tags: [
          { key: 'team', value: 'core' },
          { key: 'aws:x', value: '' },
        ],
      },
      signal(),
    );
    await createStateMachine(
      endpoint,
      {
        name: 'orders',
        definition: DEFINITION,
        roleArn: ROLE,
        type: 'STANDARD',
        customerKey: { keyArn: KEY },
        tags: [],
      },
      signal(),
    );

    const [withPeriod, withoutPeriod] = commands(send);
    expect(withPeriod?.input).toEqual({
      name: 'orders',
      definition: DEFINITION,
      roleArn: ROLE,
      type: 'EXPRESS',
      encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY, kmsDataKeyReusePeriodSeconds: 300 },
      tags: [
        { key: 'team', value: 'core' },
        { key: 'aws:x', value: '' },
      ],
    });
    expect(withoutPeriod?.input).toMatchObject({
      encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY },
    });
    expect(withoutPeriod?.input).not.toHaveProperty('encryptionConfiguration.kmsDataKeyReusePeriodSeconds');
  });

  it('a refusal carries CreateStateMachine and the emulator’s code and message', async () => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValueOnce(refusal('InvalidDefinition', 'Invalid State Machine Definition'));

    expect(
      await failureOf(
        createStateMachine(
          endpoint,
          { name: 'o', definition: '{}', roleArn: ROLE, type: 'STANDARD', tags: [] },
          signal(),
        ),
      ),
    ).toEqual({
      kind: 'other',
      operation: 'CreateStateMachine',
      code: 'InvalidDefinition',
      message: 'Invalid State Machine Definition',
    });
  });
});
