import { PutTargetsCommand, type PutTargetsResultEntry, type Target } from '@aws-sdk/client-eventbridge';

import { RequestError } from '../../../../../lib/aws/request';
import { sendEvents } from './clients';
import { listRuleTargets } from './rule-api';
import { editTargetInput, type TargetDraft } from './target-form';

export const PUT_TARGETS = 'PutTargets';

export class PutTargetsError extends RequestError {
  constructor(readonly entries: readonly PutTargetsResultEntry[]) {
    super({
      kind: 'other',
      operation: PUT_TARGETS,
      code: entries[0]?.ErrorCode ?? 'Failed entries',
      ...(entries[0]?.ErrorMessage === undefined ? {} : { message: entries[0].ErrorMessage }),
    });
  }
}

export async function putRuleTargets(
  endpoint: string,
  bus: string,
  name: string,
  targets: Target[],
  signal: AbortSignal,
) {
  const answer = await sendEvents(
    endpoint,
    PUT_TARGETS,
    (client, abortSignal) =>
      client.send(new PutTargetsCommand({ EventBusName: bus, Rule: name, Targets: targets }), { abortSignal }),
    signal,
  );
  if (answer.FailedEntryCount || answer.FailedEntries?.length) {
    throw new PutTargetsError(answer.FailedEntries ?? []);
  }
}

export async function saveTarget(
  endpoint: string,
  bus: string,
  rule: string,
  draft: TargetDraft,
  signal: AbortSignal,
): Promise<{ kind: 'saved' } | { kind: 'gone' }> {
  const targets = await listRuleTargets(endpoint, bus, rule, signal);
  const read = targets.find(({ Id }) => Id === draft.id);
  if (read === undefined) return { kind: 'gone' };
  await putRuleTargets(endpoint, bus, rule, [editTargetInput(draft, read)], signal);
  return { kind: 'saved' };
}
