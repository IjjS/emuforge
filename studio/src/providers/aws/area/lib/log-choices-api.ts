import {
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  type LogGroup,
  type LogStream,
} from '@aws-sdk/client-cloudwatch-logs';

import type { TokenPage } from '../components/use-token-listing';
import { sendLogs } from './cloudwatch-logs-client';

export const DESCRIBE_LOG_GROUPS = 'DescribeLogGroups';
export const DESCRIBE_LOG_STREAMS = 'DescribeLogStreams';

const LOG_GROUP_PAGE_SIZE = 25;

export function listLogGroups(
  endpoint: string,
  pattern: string,
  token: string | undefined,
  signal: AbortSignal,
  { namesOnly = false }: { namesOnly?: boolean } = {},
): Promise<TokenPage<LogGroup>> {
  return sendLogs(
    endpoint,
    DESCRIBE_LOG_GROUPS,
    async (client, abortSignal) => {
      let next = token;
      for (;;) {
        abortSignal.throwIfAborted();
        const answer = await client.send(
          new DescribeLogGroupsCommand({
            limit: LOG_GROUP_PAGE_SIZE,
            logGroupNamePattern: pattern === '' ? undefined : pattern,
            nextToken: next,
          }),
          { abortSignal },
        );
        let items = answer.logGroups ?? [];
        next = answer.nextToken;
        if (items.length === 0 && next !== undefined) continue;

        if (pattern !== '' && !namesOnly) {
          // A pattern read omits retention and deletion protection.
          const names = items.flatMap(({ logGroupName }) => logGroupName ?? []);
          if (names.length > 0) {
            abortSignal.throwIfAborted();
            const details = await client.send(
              new DescribeLogGroupsCommand({ logGroupIdentifiers: names.slice(0, LOG_GROUP_PAGE_SIZE) }),
              { abortSignal },
            );
            const byName = new Map((details.logGroups ?? []).map((group) => [group.logGroupName, group]));
            items = items.map((group) =>
              group.logGroupName === undefined ? group : (byName.get(group.logGroupName) ?? group),
            );
          }
        }
        return next === undefined ? { items } : { items, next };
      }
    },
    signal,
  );
}

export async function listLogStreams(
  endpoint: string,
  group: string,
  prefix: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<LogStream>> {
  const answer = await sendLogs(
    endpoint,
    DESCRIBE_LOG_STREAMS,
    (client, abortSignal) =>
      client.send(
        new DescribeLogStreamsCommand({
          logGroupName: group,
          limit: 25,
          nextToken: token,
          ...(prefix === '' ? { orderBy: 'LastEventTime', descending: true } : { logStreamNamePrefix: prefix }),
        }),
        { abortSignal },
      ),
    signal,
  );

  const items = answer.logStreams ?? [];
  return answer.nextToken === undefined ? { items } : { items, next: answer.nextToken };
}
