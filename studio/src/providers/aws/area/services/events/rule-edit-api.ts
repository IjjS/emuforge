import { PutRuleCommand } from '@aws-sdk/client-eventbridge';

import { sendEvents } from './clients';
import { getRule } from './rule-api';
import { PUT_RULE } from './rule-create-api';
import { editRuleInput, type RuleForm } from './rule-form';

export type RuleSave = { kind: 'saved' } | { kind: 'gone'; message?: string };

export async function saveRule(
  endpoint: string,
  bus: string,
  name: string,
  form: RuleForm,
  signal: AbortSignal,
): Promise<RuleSave> {
  const read = await getRule(endpoint, bus, name, signal);
  if (read.kind === 'not-found') {
    return read.message === undefined ? { kind: 'gone' } : { kind: 'gone', message: read.message };
  }
  const input = editRuleInput(form, bus, name, read.rule);
  await sendEvents(
    endpoint,
    PUT_RULE,
    (client, abortSignal) => client.send(new PutRuleCommand(input), { abortSignal }),
    signal,
  );
  return { kind: 'saved' };
}
