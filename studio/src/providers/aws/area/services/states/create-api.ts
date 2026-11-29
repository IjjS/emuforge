import {
  CreateStateMachineCommand,
  DescribeStateMachineCommand,
  ListStateMachinesCommand,
  type StateMachineType,
  ValidateStateMachineDefinitionCommand,
} from '@aws-sdk/client-sfn';

import { RequestError } from '../../../../../lib/aws/request';
import type { Tag } from '../../components/tags';
import { sendStates } from './clients';

// The calls of "Create state machine", S2 (issue 86, design task 2), through the engine: the name check, the check of
// a definition and the create. The emulator answers a create of a name it holds, with the same definition and role,
// with the existing machine as though it were made, so the form checks the name first, by an ARN formed from one the
// emulator gave (requirement, "A name already held"). A failure rejects with the shared `RequestError` naming its
// operation.

/** The operations of S2, as a failure names them. */
export const CREATE_OPERATIONS = {
  listStateMachines: 'ListStateMachines',
  describeStateMachine: 'DescribeStateMachine',
  validateStateMachineDefinition: 'ValidateStateMachineDefinition',
  createStateMachine: 'CreateStateMachine',
} as const;

/** What the name check found: the name is free, or a machine of that name is held (active or deleting). */
export type NameCheck = 'free' | 'held';

const MACHINE_PART = ':stateMachine:';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Whether the emulator holds a state machine named `name`: `ListStateMachines` of one machine; when it holds none the
 * name is free. Otherwise that machine's ARN with its ending `:stateMachine:{its name}` replaced by
 * `:stateMachine:{name}` is read with `DescribeStateMachine`: `StateMachineDoesNotExist` is free, a machine found is
 * held. Either read refused rejects with its `RequestError`, and the name is neither.
 */
export async function checkMachineName(endpoint: string, name: string, signal: AbortSignal): Promise<NameCheck> {
  const list = await sendStates(
    endpoint,
    CREATE_OPERATIONS.listStateMachines,
    (client, abortSignal) => client.send(new ListStateMachinesCommand({ maxResults: 1 }), { abortSignal }),
    signal,
  );
  const given = (list.stateMachines ?? []).map((machine) => text(machine.stateMachineArn)).find(Boolean);
  if (given === undefined) {
    return 'free';
  }
  // A name holds no `:`, so the machine's part is the first `:stateMachine:` of the ARN.
  const at = given.indexOf(MACHINE_PART);
  const arn = `${at < 0 ? given : given.slice(0, at)}${MACHINE_PART}${name}`;
  try {
    await sendStates(
      endpoint,
      CREATE_OPERATIONS.describeStateMachine,
      (client, abortSignal) => client.send(new DescribeStateMachineCommand({ stateMachineArn: arn }), { abortSignal }),
      signal,
    );
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'StateMachineDoesNotExist'
    ) {
      return 'free';
    }
    throw error;
  }
  return 'held';
}

/** One diagnostic of a `FAIL`, each member as the emulator gave it. */
export interface Diagnostic {
  severity?: string;
  code?: string;
  message?: string;
  location?: string;
}

/** The answer of a check: valid, or the diagnostics in the emulator's order and whether their list was cut. */
export type DefinitionCheck =
  { result: 'valid' } | { result: 'invalid'; diagnostics: Diagnostic[]; truncated: boolean };

/** `ValidateStateMachineDefinition` of `definition` as typed, for a machine of `type`. */
export async function checkDefinition(
  endpoint: string,
  definition: string,
  type: StateMachineType,
  signal: AbortSignal,
): Promise<DefinitionCheck> {
  const output = await sendStates(
    endpoint,
    CREATE_OPERATIONS.validateStateMachineDefinition,
    (client, abortSignal) =>
      client.send(new ValidateStateMachineDefinitionCommand({ definition, type }), { abortSignal }),
    signal,
  );
  if (output.result === 'OK') {
    return { result: 'valid' };
  }
  const diagnostics = (output.diagnostics ?? []).map((diagnostic) => {
    const shown: Diagnostic = {};
    const severity = text(diagnostic.severity);
    if (severity !== undefined) shown.severity = severity;
    const code = text(diagnostic.code);
    if (code !== undefined) shown.code = code;
    const message = text(diagnostic.message);
    if (message !== undefined) shown.message = message;
    const location = text(diagnostic.location);
    if (location !== undefined) shown.location = location;
    return shown;
  });
  return { result: 'invalid', diagnostics, truncated: output.truncated === true };
}

/** A customer managed key and its reuse period, when one was given. */
export interface CustomerKey {
  keyArn: string;
  reusePeriodSeconds?: number;
}

/** What "Create" sends. */
export interface NewStateMachine {
  name: string;
  /** The definition exactly as entered. */
  definition: string;
  roleArn: string;
  type: StateMachineType;
  /** Only with a customer managed key; none for an AWS owned key. */
  customerKey?: CustomerKey;
  tags: readonly Tag[];
}

/** `CreateStateMachine` of `machine`; the new machine's ARN as the emulator gave it. */
export async function createStateMachine(
  endpoint: string,
  machine: NewStateMachine,
  signal: AbortSignal,
): Promise<string> {
  const { customerKey, tags } = machine;
  const output = await sendStates(
    endpoint,
    CREATE_OPERATIONS.createStateMachine,
    (client, abortSignal) =>
      client.send(
        new CreateStateMachineCommand({
          name: machine.name,
          definition: machine.definition,
          roleArn: machine.roleArn,
          type: machine.type,
          ...(customerKey === undefined
            ? {}
            : {
                encryptionConfiguration: {
                  type: 'CUSTOMER_MANAGED_KMS_KEY',
                  kmsKeyId: customerKey.keyArn,
                  ...(customerKey.reusePeriodSeconds === undefined
                    ? {}
                    : { kmsDataKeyReusePeriodSeconds: customerKey.reusePeriodSeconds }),
                },
              }),
          ...(tags.length === 0 ? {} : { tags: tags.map(({ key, value }) => ({ key, value })) }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return output.stateMachineArn ?? '';
}
