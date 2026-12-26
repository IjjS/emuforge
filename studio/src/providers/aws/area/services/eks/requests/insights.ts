import {
  DescribeInsightCommand,
  DescribeInsightsRefreshCommand,
  ListInsightsCommand,
  StartInsightsRefreshCommand,
  type DescribeInsightsRefreshResponse,
  type Insight,
  type InsightSummary,
  type StartInsightsRefreshResponse,
} from '@aws-sdk/client-eks';

import type { TokenPage } from '../../../components/use-token-listing';
import { OPERATIONS, readRecord, sendEks, unreadable, type RecordRead } from './client';

export type InsightRow = InsightSummary & { id: string };
export type InsightRecord = Insight & { id: string };
export type InsightsRefresh = Pick<DescribeInsightsRefreshResponse, 'message' | 'status' | 'startedAt' | 'endedAt'>;
export type StartedInsightsRefresh = Pick<StartInsightsRefreshResponse, 'message' | 'status'>;

const INSIGHTS_PAGE_SIZE = 2;

export async function listInsights(
  endpoint: string,
  clusterName: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<InsightRow>> {
  const command = new ListInsightsCommand({
    clusterName,
    maxResults: INSIGHTS_PAGE_SIZE,
    ...(token === undefined ? {} : { nextToken: token }),
  });
  const { insights, nextToken } = await sendEks(
    endpoint,
    OPERATIONS.listInsights,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return {
    items: (insights ?? []).flatMap((insight) => (insight.id ? [{ ...insight, id: insight.id }] : [])),
    ...(nextToken ? { next: nextToken } : {}),
  };
}

export async function describeInsight(
  endpoint: string,
  clusterName: string,
  id: string,
  signal: AbortSignal,
): Promise<RecordRead<InsightRecord, 'insight'>> {
  const command = new DescribeInsightCommand({ clusterName, id });
  const read = await readRecord(
    endpoint,
    OPERATIONS.describeInsight,
    'insight',
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  if (!read.found) return read;
  const { insight } = read.value;
  if (insight?.id !== id) {
    throw unreadable(OPERATIONS.describeInsight, 'The response did not identify the requested insight.');
  }
  return { found: true, value: { ...insight, id } };
}

/** The cluster's last refresh. A missing `refresh` means none was ever recorded. */
export async function describeInsightsRefresh(
  endpoint: string,
  clusterName: string,
  signal: AbortSignal,
): Promise<RecordRead<InsightsRefresh, 'refresh'>> {
  const command = new DescribeInsightsRefreshCommand({ clusterName });
  const read = await readRecord(
    endpoint,
    OPERATIONS.describeInsightsRefresh,
    'refresh',
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  if (!read.found) return read;
  const { message, status, startedAt, endedAt } = read.value;
  return { found: true, value: { message, status, startedAt, endedAt } };
}

export async function startInsightsRefresh(
  endpoint: string,
  clusterName: string,
  signal: AbortSignal,
): Promise<StartedInsightsRefresh> {
  const command = new StartInsightsRefreshCommand({ clusterName });
  const { message, status } = await sendEks(
    endpoint,
    OPERATIONS.startInsightsRefresh,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return { message, status };
}
