import { UpdateStateMachineCommand } from '@aws-sdk/client-sfn';

import { sendStates } from './clients';

// The call of "Edit state machine", S4 (issue 86, design task 4), through the engine, and what a save sends: only what
// differs from the machine as `DescribeStateMachine` gave it when the form opened. The emulator refuses an encryption
// change without a definition, so the definition goes, as it stands, whenever the encryption changes. A failure rejects
// with the shared `RequestError` naming its operation.

/** The operation of S4's save, as a failure names it. */
export const UPDATE_OPERATIONS = {
  updateStateMachine: 'UpdateStateMachine',
} as const;

/** A state machine's encryption as a save sends it. */
export type EncryptionSetting =
  { type: 'AWS_OWNED_KEY' } | { type: 'CUSTOMER_MANAGED_KMS_KEY'; keyArn: string; reusePeriodSeconds?: number };

/** The three things S4 edits, as the form holds them or as the machine had them. */
export interface EditableValues {
  /** The definition's text. */
  definition: string;
  /** The role's ARN; none when the machine's read gave none. */
  roleArn: string | undefined;
  encryption: EncryptionSetting;
}

/** What a save sends besides the machine's ARN. */
export interface MachineChanges {
  definition?: string;
  roleArn?: string;
  encryption?: EncryptionSetting;
}

function sameEncryption(a: EncryptionSetting, b: EncryptionSetting): boolean {
  if (a.type === 'AWS_OWNED_KEY' || b.type === 'AWS_OWNED_KEY') return a.type === b.type;
  return a.keyArn === b.keyArn && a.reusePeriodSeconds === b.reusePeriodSeconds;
}

/**
 * What differs between `start`, the machine as the form opened with it, and `now`, the form. The definition is part of
 * it when its text differs and also whenever the encryption differs (as `now` holds it). The role counts only once one
 * is chosen. An empty result is "nothing changed".
 */
export function changesOf(start: EditableValues, now: EditableValues): MachineChanges {
  const changes: MachineChanges = {};
  const encryption = !sameEncryption(start.encryption, now.encryption);
  if (encryption || now.definition !== start.definition) changes.definition = now.definition;
  if (now.roleArn !== undefined && now.roleArn !== start.roleArn) changes.roleArn = now.roleArn;
  if (encryption) changes.encryption = now.encryption;
  return changes;
}

/** Whether `changes` holds nothing to send. */
export function isUnchanged(changes: MachineChanges): boolean {
  return changes.definition === undefined && changes.roleArn === undefined && changes.encryption === undefined;
}

/** `UpdateStateMachine` of the machine `arn` with `changes` alone. */
export async function updateStateMachine(
  endpoint: string,
  arn: string,
  changes: MachineChanges,
  signal: AbortSignal,
): Promise<void> {
  const { definition, roleArn, encryption } = changes;
  await sendStates(
    endpoint,
    UPDATE_OPERATIONS.updateStateMachine,
    (client, abortSignal) =>
      client.send(
        new UpdateStateMachineCommand({
          stateMachineArn: arn,
          ...(definition === undefined ? {} : { definition }),
          ...(roleArn === undefined ? {} : { roleArn }),
          ...(encryption === undefined
            ? {}
            : {
                encryptionConfiguration:
                  encryption.type === 'AWS_OWNED_KEY'
                    ? { type: 'AWS_OWNED_KEY' }
                    : {
                        type: 'CUSTOMER_MANAGED_KMS_KEY',
                        kmsKeyId: encryption.keyArn,
                        ...(encryption.reusePeriodSeconds === undefined
                          ? {}
                          : { kmsDataKeyReusePeriodSeconds: encryption.reusePeriodSeconds }),
                      },
              }),
        }),
        { abortSignal },
      ),
    signal,
  );
}
