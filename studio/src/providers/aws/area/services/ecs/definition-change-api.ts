import {
  DeleteTaskDefinitionsCommand,
  DeregisterTaskDefinitionCommand,
  type TaskDefinition,
} from '@aws-sdk/client-ecs';

import { count, sendEcs, text } from './api';
import { DEFINITION_OPERATIONS } from './definition-api';
import { NONE } from './format';

export interface DeleteOutcome {
  deleted: string[];
  failures: { value: string; reason: string }[];
}

const DEFINITION_MARKER = 'task-definition/';

function revisionFromArn(arn: string): string | undefined {
  const marker = arn.lastIndexOf(DEFINITION_MARKER);
  return marker === -1 ? undefined : text(arn.slice(marker + DEFINITION_MARKER.length));
}

function deletedValue({ taskDefinitionArn, family, revision }: TaskDefinition): string[] {
  const fromArn = taskDefinitionArn === undefined ? undefined : revisionFromArn(taskDefinitionArn);
  if (fromArn !== undefined) {
    return [fromArn];
  }
  return text(family) !== undefined && count(revision) !== undefined ? [`${family}:${revision}`] : [];
}

export async function deregisterRevision(
  endpoint: string,
  family: string,
  revision: number,
  signal: AbortSignal,
): Promise<void> {
  await sendEcs(
    endpoint,
    DEFINITION_OPERATIONS.deregisterTaskDefinition,
    (client, abortSignal) =>
      client.send(new DeregisterTaskDefinitionCommand({ taskDefinition: `${family}:${revision}` }), { abortSignal }),
    signal,
  );
}

export async function deleteRevisions(
  endpoint: string,
  values: readonly string[],
  signal: AbortSignal,
): Promise<DeleteOutcome> {
  const output = await sendEcs(
    endpoint,
    DEFINITION_OPERATIONS.deleteTaskDefinitions,
    (client, abortSignal) =>
      client.send(new DeleteTaskDefinitionsCommand({ taskDefinitions: [...values] }), { abortSignal }),
    signal,
  );
  return {
    deleted: (output.taskDefinitions ?? []).flatMap(deletedValue),
    failures: (output.failures ?? []).map(({ arn, reason }) => ({
      value: arn === undefined ? NONE : (revisionFromArn(arn) ?? arn),
      reason: reason ?? NONE,
    })),
  };
}
