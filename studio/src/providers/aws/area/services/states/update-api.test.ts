import { SFNClient, UpdateStateMachineCommand } from '@aws-sdk/client-sfn';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import { changesOf, isUnchanged, updateStateMachine, type EditableValues } from './update-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const ARN = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
const ROLE_1 = 'arn:aws:iam::000000000000:role/one';
const ROLE_2 = 'arn:aws:iam::000000000000:role/two';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/1234';
const DEFINITION = '{\n  "StartAt": "A",\n  "States": { "A": { "Type": "Pass", "End": true } }\n}';
const CHANGED = '{"StartAt":"B","States":{"B":{"Type":"Pass","End":true}}}';

const START: EditableValues = { definition: DEFINITION, roleArn: ROLE_1, encryption: { type: 'AWS_OWNED_KEY' } };

let addresses = 0;
function fakeClient() {
  addresses += 1;
  const send = vi.fn();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as SFNClient);
  return { send, endpoint: `http://127.0.0.1:${String(8950 + addresses)}` };
}
const signal = () => new AbortController().signal;

beforeEach(() => {
  vi.mocked(createAwsClient).mockReset();
});

describe('what differs', () => {
  it('is only the definition when only it changed', () => {
    expect(changesOf(START, { ...START, definition: CHANGED })).toEqual({ definition: CHANGED });
  });

  it('is only the role when only it changed', () => {
    expect(changesOf(START, { ...START, roleArn: ROLE_2 })).toEqual({ roleArn: ROLE_2 });
  });

  it('is both when both changed', () => {
    expect(changesOf(START, { ...START, definition: CHANGED, roleArn: ROLE_2 })).toEqual({
      definition: CHANGED,
      roleArn: ROLE_2,
    });
  });

  it('holds the definition as it stands with the encryption whenever the encryption changed', () => {
    const encryption = { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: KEY } as const;
    expect(changesOf(START, { ...START, encryption })).toEqual({ definition: DEFINITION, encryption });
    expect(changesOf(START, { ...START, definition: CHANGED, encryption })).toEqual({
      definition: CHANGED,
      encryption,
    });
    const keyed = { ...START, encryption };
    expect(changesOf(keyed, { ...keyed, encryption: { type: 'AWS_OWNED_KEY' } })).toEqual({
      definition: DEFINITION,
      encryption: { type: 'AWS_OWNED_KEY' },
    });
    expect(changesOf(keyed, { ...keyed, encryption: { ...encryption, reusePeriodSeconds: 120 } })).toEqual({
      definition: DEFINITION,
      encryption: { ...encryption, reusePeriodSeconds: 120 },
    });
  });

  it('is nothing when nothing changed, an encryption as it was included', () => {
    const keyed: EditableValues = {
      ...START,
      encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: KEY, reusePeriodSeconds: 300 },
    };
    expect(isUnchanged(changesOf(START, { ...START }))).toBe(true);
    expect(isUnchanged(changesOf(keyed, { ...keyed, encryption: { ...keyed.encryption } }))).toBe(true);
    expect(isUnchanged(changesOf(START, { ...START, roleArn: undefined }))).toBe(true);
    expect(isUnchanged({ roleArn: ROLE_2 })).toBe(false);
  });
});

describe('a save', () => {
  it('sends UpdateStateMachine with the machine’s ARN and what differs alone', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValue({});

    await updateStateMachine(endpoint, ARN, { definition: CHANGED }, signal());
    await updateStateMachine(endpoint, ARN, { roleArn: ROLE_2 }, signal());

    const [first, second] = send.mock.calls.map(([command]) => command as UpdateStateMachineCommand);
    expect(first).toBeInstanceOf(UpdateStateMachineCommand);
    expect(first?.input).toEqual({ stateMachineArn: ARN, definition: CHANGED });
    expect(second?.input).toEqual({ stateMachineArn: ARN, roleArn: ROLE_2 });
  });

  it('sends the key’s ARN and the reuse period only when set, and an AWS owned key as that type alone', async () => {
    const { send, endpoint } = fakeClient();
    send.mockResolvedValue({});

    await updateStateMachine(
      endpoint,
      ARN,
      { definition: DEFINITION, encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: KEY } },
      signal(),
    );
    await updateStateMachine(
      endpoint,
      ARN,
      {
        definition: DEFINITION,
        encryption: { type: 'CUSTOMER_MANAGED_KMS_KEY', keyArn: KEY, reusePeriodSeconds: 120 },
      },
      signal(),
    );
    await updateStateMachine(
      endpoint,
      ARN,
      { definition: DEFINITION, encryption: { type: 'AWS_OWNED_KEY' } },
      signal(),
    );

    const inputs = send.mock.calls.map(([command]) => (command as UpdateStateMachineCommand).input);
    expect(inputs[0]).toEqual({
      stateMachineArn: ARN,
      definition: DEFINITION,
      encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY },
    });
    expect(inputs[1]).toEqual({
      stateMachineArn: ARN,
      definition: DEFINITION,
      encryptionConfiguration: { type: 'CUSTOMER_MANAGED_KMS_KEY', kmsKeyId: KEY, kmsDataKeyReusePeriodSeconds: 120 },
    });
    expect(inputs[2]).toEqual({
      stateMachineArn: ARN,
      definition: DEFINITION,
      encryptionConfiguration: { type: 'AWS_OWNED_KEY' },
    });
  });

  it('a refusal carries UpdateStateMachine and the emulator’s code and message', async () => {
    const { send, endpoint } = fakeClient();
    send.mockRejectedValue({
      name: 'StateMachineDeleting',
      $fault: 'client',
      message: 'The state machine is being deleted.',
      $metadata: { httpStatusCode: 400 },
    });

    const error: unknown = await updateStateMachine(endpoint, ARN, { roleArn: ROLE_2 }, signal()).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(RequestError);
    expect((error as RequestError).failure).toEqual({
      kind: 'other',
      operation: 'UpdateStateMachine',
      code: 'StateMachineDeleting',
      message: 'The state machine is being deleted.',
    });
  });
});
