import { DescribeLogGroupsCommand, ListTagsLogGroupCommand, type LogGroup } from '@aws-sdk/client-cloudwatch-logs';

import { sendLogs } from '../../lib/cloudwatch-logs-client';
import { DESCRIBE_LOG_GROUPS } from '../../lib/log-choices-api';

export { listLogGroups } from '../../lib/log-choices-api';

export const OPERATIONS = {
  describeLogGroups: DESCRIBE_LOG_GROUPS,
  listTagsLogGroup: 'ListTagsLogGroup',
} as const;

export type LogGroupRead = { kind: 'found'; group: LogGroup } | { kind: 'not-found' };

export async function getLogGroup(endpoint: string, name: string, signal: AbortSignal): Promise<LogGroupRead> {
  const answer = await sendLogs(
    endpoint,
    OPERATIONS.describeLogGroups,
    (client, abortSignal) =>
      client.send(new DescribeLogGroupsCommand({ logGroupIdentifiers: [name] }), { abortSignal }),
    signal,
  );
  const [group] = answer.logGroups ?? [];
  return group === undefined ? { kind: 'not-found' } : { kind: 'found', group };
}

export async function listLogGroupTags(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const answer = await sendLogs(
    endpoint,
    OPERATIONS.listTagsLogGroup,
    (client, abortSignal) => client.send(new ListTagsLogGroupCommand({ logGroupName: name }), { abortSignal }),
    signal,
  );
  return answer.tags ?? {};
}
