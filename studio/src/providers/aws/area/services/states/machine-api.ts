import {
  DescribeStateMachineCommand,
  ListExecutionsCommand,
  type ExecutionStatus,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from '@aws-sdk/client-sfn';

import { RequestError } from '../../../../../lib/aws/request';
import type { tagChanges } from '../../components/tags';
import type { TokenPage } from '../../components/use-token-listing';
import { sendStates } from './clients';

// The calls of a state machine's page, S3 (issue 86, design tasks 1 and 6), through the engine: `DescribeStateMachine`,
// its executions a page of `ListExecutions` at a time on the API's own token, its tags and their save. Every value is
// the emulator's, as it came; an absent member is absent. A failure rejects with the shared `RequestError` naming its
// operation; a machine the emulator does not hold, or an ARN it refuses, is "not found" with the emulator's message.

/** The operations of a state machine's page, as a failure names them. */
export const MACHINE_OPERATIONS = {
  describeStateMachine: 'DescribeStateMachine',
  listExecutions: 'ListExecutions',
  listTagsForResource: 'ListTagsForResource',
  tagResource: 'TagResource',
  untagResource: 'UntagResource',
} as const;

/** One of the two writes of a tag save. */
export type TagWriteOperation = typeof MACHINE_OPERATIONS.untagResource | typeof MACHINE_OPERATIONS.tagResource;

/** The executions a page of `ListExecutions` asks for. */
export const EXECUTIONS_PAGE_SIZE = 25;

/** A machine's encryption: its type, and the key's ARN and the reuse period only when the emulator gives them. */
export interface MachineEncryption {
  type?: string;
  kmsKeyId?: string;
  reusePeriodSeconds?: number;
}

/** A state machine as `DescribeStateMachine` gives it. */
export interface StateMachine {
  arn: string;
  name?: string;
  status?: string;
  /** The definition exactly as the emulator stores it. */
  definition?: string;
  roleArn?: string;
  type?: string;
  creationDate?: Date;
  loggingLevel?: string;
  tracingEnabled?: boolean;
  encryption?: MachineEncryption;
  revisionId?: string;
}

/** The read of one machine: found, or not found with the emulator's message. */
export type MachineRead = { kind: 'found'; machine: StateMachine } | { kind: 'not-found'; message?: string };

/** One row of a machine's executions; an absent member is absent. */
export interface ExecutionRow {
  arn: string;
  name?: string;
  status?: string;
  startDate?: Date;
  stopDate?: Date;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The codes the emulator answers for a machine it does not hold and for an ARN it refuses. */
const NOT_FOUND_CODES: ReadonlySet<string> = new Set(['StateMachineDoesNotExist', 'InvalidArn']);

/** `DescribeStateMachine` of the machine `arn`. */
export async function describeStateMachine(endpoint: string, arn: string, signal: AbortSignal): Promise<MachineRead> {
  let output;
  try {
    output = await sendStates(
      endpoint,
      MACHINE_OPERATIONS.describeStateMachine,
      (client, abortSignal) => client.send(new DescribeStateMachineCommand({ stateMachineArn: arn }), { abortSignal }),
      signal,
    );
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other' && NOT_FOUND_CODES.has(error.failure.code)) {
      const { message } = error.failure;
      return message === undefined ? { kind: 'not-found' } : { kind: 'not-found', message };
    }
    throw error;
  }
  const machine: StateMachine = { arn: text(output.stateMachineArn) ?? arn };
  const name = text(output.name);
  if (name !== undefined) machine.name = name;
  const status = text(output.status);
  if (status !== undefined) machine.status = status;
  if (typeof output.definition === 'string') machine.definition = output.definition;
  const roleArn = text(output.roleArn);
  if (roleArn !== undefined) machine.roleArn = roleArn;
  const type = text(output.type);
  if (type !== undefined) machine.type = type;
  if (output.creationDate !== undefined) machine.creationDate = output.creationDate;
  const level = text(output.loggingConfiguration?.level);
  if (level !== undefined) machine.loggingLevel = level;
  if (typeof output.tracingConfiguration?.enabled === 'boolean') {
    machine.tracingEnabled = output.tracingConfiguration.enabled;
  }
  const encryption = output.encryptionConfiguration;
  if (encryption !== undefined) {
    const shown: MachineEncryption = {};
    const encryptionType = text(encryption.type);
    if (encryptionType !== undefined) shown.type = encryptionType;
    const key = text(encryption.kmsKeyId);
    if (key !== undefined) shown.kmsKeyId = key;
    if (typeof encryption.kmsDataKeyReusePeriodSeconds === 'number') {
      shown.reusePeriodSeconds = encryption.kmsDataKeyReusePeriodSeconds;
    }
    machine.encryption = shown;
  }
  const revisionId = text(output.revisionId);
  if (revisionId !== undefined) machine.revisionId = revisionId;
  return { kind: 'found', machine };
}

/** `ListExecutions` of one page of the machine `arn`: the status chosen, none for all; the token of the page before. */
export async function listExecutions(
  endpoint: string,
  arn: string,
  status: ExecutionStatus | undefined,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ExecutionRow>> {
  const output = await sendStates(
    endpoint,
    MACHINE_OPERATIONS.listExecutions,
    (client, abortSignal) =>
      client.send(
        new ListExecutionsCommand({
          stateMachineArn: arn,
          maxResults: EXECUTIONS_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
          ...(status === undefined ? {} : { statusFilter: status }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.executions ?? []).flatMap((execution): ExecutionRow[] => {
    const executionArn = text(execution.executionArn);
    if (executionArn === undefined) return [];
    const row: ExecutionRow = { arn: executionArn };
    const name = text(execution.name);
    if (name !== undefined) row.name = name;
    const rowStatus = text(execution.status);
    if (rowStatus !== undefined) row.status = rowStatus;
    if (execution.startDate !== undefined) row.startDate = execution.startDate;
    if (execution.stopDate !== undefined) row.stopDate = execution.stopDate;
    return [row];
  });
  const next = text(output.nextToken);
  return next === undefined ? { items } : { items, next };
}

/** `ListTagsForResource` of the machine `arn`: its tags as a record, in the order the emulator gave them. */
export async function listMachineTags(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const output = await sendStates(
    endpoint,
    MACHINE_OPERATIONS.listTagsForResource,
    (client, abortSignal) => client.send(new ListTagsForResourceCommand({ resourceArn: arn }), { abortSignal }),
    signal,
  );
  const tags: Record<string, string> = {};
  for (const tag of output.tags ?? []) {
    if (typeof tag.key === 'string') tags[tag.key] = tag.value ?? '';
  }
  return tags;
}

/**
 * A tag save: `UntagResource` with the keys removed, then `TagResource` with the tags added or changed, each sent
 * only when it has something to send. A refusal rejects with the `RequestError` of the call that failed, which names
 * its operation; when `TagResource` fails after `UntagResource` was sent, the removed keys are already gone.
 */
export async function saveMachineTags(
  endpoint: string,
  arn: string,
  { remove, put }: ReturnType<typeof tagChanges>,
  signal: AbortSignal,
): Promise<void> {
  if (remove.length > 0) {
    await sendStates(
      endpoint,
      MACHINE_OPERATIONS.untagResource,
      (client, abortSignal) =>
        client.send(new UntagResourceCommand({ resourceArn: arn, tagKeys: remove }), { abortSignal }),
      signal,
    );
  }
  const tags = Object.entries(put).map(([key, value]) => ({ key, value }));
  if (tags.length === 0) return;
  await sendStates(
    endpoint,
    MACHINE_OPERATIONS.tagResource,
    (client, abortSignal) => client.send(new TagResourceCommand({ resourceArn: arn, tags }), { abortSignal }),
    signal,
  );
}
