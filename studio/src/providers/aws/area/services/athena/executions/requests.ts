import {
  BatchGetQueryExecutionCommand,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  GetQueryRuntimeStatisticsCommand,
  ListQueryExecutionsCommand,
  StopQueryExecutionCommand,
  type ColumnInfo,
  type Datum,
  type QueryExecution,
  type QueryExecutionStatus,
  type QueryRuntimeStatistics,
  type Row,
} from '@aws-sdk/client-athena';

import type { TokenPage } from '../../../components/use-token-listing';
import { joinBatch, type BatchRow } from '../shared/batch';
import { sendAthena, sendAthenaOnce, unreadable } from '../shared/client';
import { pageInput, tokenPage, type PageRequest } from '../shared/pages';
import type { QueryDraft } from '../shared/visit';

export const LIST_QUERY_EXECUTIONS = 'ListQueryExecutions';
export const BATCH_GET_QUERY_EXECUTION = 'BatchGetQueryExecution';
export const GET_QUERY_EXECUTION = 'GetQueryExecution';
export const STOP_QUERY_EXECUTION = 'StopQueryExecution';
export const GET_QUERY_RUNTIME_STATISTICS = 'GetQueryRuntimeStatistics';
export const GET_QUERY_RESULTS = 'GetQueryResults';

/** What a list shows of an execution. It holds no SQL and no diagnostics, which only the execution's own page shows. */
export interface ExecutionSummary {
  id: string;
  workGroup: string | undefined;
  state: string | undefined;
  submittedAt: Date | undefined;
  durationMillis: number | undefined;
  scannedBytes: number | undefined;
}

export type ExecutionDetail = QueryExecution & { QueryExecutionId: string };

/** The IDs of one group's executions, a page at a time, in the emulator's order. */
export async function listQueryExecutions(
  endpoint: string,
  { workGroup, ...page }: PageRequest & { workGroup: string },
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const command = new ListQueryExecutionsCommand({ WorkGroup: workGroup, ...pageInput(page) });
  const answer = await sendAthena(
    endpoint,
    LIST_QUERY_EXECUTIONS,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage(answer.QueryExecutionIds ?? [], answer.NextToken);
}

/** The summary of each of `ids`, one page of them, in their order. An ID without one keeps its row and the reason. */
export async function batchGetQueryExecution(
  endpoint: string,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<BatchRow<ExecutionSummary>[]> {
  const command = new BatchGetQueryExecutionCommand({ QueryExecutionIds: [...ids] });
  const answer = await sendAthena(
    endpoint,
    BATCH_GET_QUERY_EXECUTION,
    (client, options) => client.send(command, options),
    signal,
  );
  const summaries = (answer.QueryExecutions ?? []).flatMap(
    ({ QueryExecutionId: id, WorkGroup: workGroup, Status: status, Statistics: statistics }) =>
      id === undefined
        ? []
        : [
            {
              id,
              workGroup,
              state: status?.State,
              submittedAt: status?.SubmissionDateTime,
              durationMillis: statistics?.TotalExecutionTimeInMillis,
              scannedBytes: statistics?.DataScannedInBytes,
            },
          ],
  );
  const unprocessed = (answer.UnprocessedQueryExecutionIds ?? []).map((refusal) => ({
    id: refusal.QueryExecutionId,
    code: refusal.ErrorCode,
    message: refusal.ErrorMessage,
  }));
  return joinBatch(ids, summaries, ({ id }) => id, unprocessed);
}

export async function getQueryExecution(endpoint: string, id: string, signal: AbortSignal): Promise<ExecutionDetail> {
  const command = new GetQueryExecutionCommand({ QueryExecutionId: id });
  const { QueryExecution: execution } = await sendAthena(
    endpoint,
    GET_QUERY_EXECUTION,
    (client, options) => client.send(command, options),
    signal,
  );
  if (execution?.QueryExecutionId !== id) {
    throw unreadable(GET_QUERY_EXECUTION, 'The response did not identify the requested query execution.');
  }
  return { ...execution, QueryExecutionId: id };
}

/** An accepted stop says nothing of the state that follows: the execution can still end by itself. */
export async function stopQueryExecution(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  const command = new StopQueryExecutionCommand({ QueryExecutionId: id });
  await sendAthenaOnce(endpoint, STOP_QUERY_EXECUTION, (client, options) => client.send(command, options), signal);
}

export async function getQueryRuntimeStatistics(
  endpoint: string,
  id: string,
  signal: AbortSignal,
): Promise<QueryRuntimeStatistics> {
  const command = new GetQueryRuntimeStatisticsCommand({ QueryExecutionId: id });
  const { QueryRuntimeStatistics: statistics } = await sendAthena(
    endpoint,
    GET_QUERY_RUNTIME_STATISTICS,
    (client, options) => client.send(command, options),
    signal,
  );
  if (statistics === undefined) {
    throw unreadable(GET_QUERY_RUNTIME_STATISTICS, 'The response held no runtime statistics.');
  }
  return statistics;
}

/** `rows` is what the emulator returns when no type is asked for. */
export type ResultMode = 'rows' | 'manifest';

/** One page of results as returned: every row, a heading row included, and an absent count told from a zero. */
export interface ResultPage {
  updateCount: number | undefined;
  columns: ColumnInfo[];
  rows: Row[];
  next?: string;
}

export async function getQueryResults(
  endpoint: string,
  { id, mode, ...page }: PageRequest & { id: string; mode: ResultMode },
  signal: AbortSignal,
): Promise<ResultPage> {
  const command = new GetQueryResultsCommand({
    QueryExecutionId: id,
    ...pageInput(page),
    ...(mode === 'manifest' && { QueryResultType: 'DATA_MANIFEST' }),
  });
  const answer = await sendAthena(
    endpoint,
    GET_QUERY_RESULTS,
    (client, options) => client.send(command, options),
    signal,
  );
  const { items: rows, ...next } = tokenPage(answer.ResultSet?.Rows ?? [], answer.NextToken);
  return {
    updateCount: answer.UpdateCount,
    columns: answer.ResultSet?.ResultSetMetadata?.ColumnInfo ?? [],
    rows,
    ...next,
  };
}

/** Whether a stop can still change what becomes of an execution in `state`. */
export function canStopQueryExecution(state: string | undefined): boolean {
  return state === 'QUEUED' || state === 'RUNNING';
}

/**
 * An unsent copy of the query for the editor, whatever became of the execution. It has only what the read returned: a
 * missing catalog, database or parameter stays missing. `undefined` without the SQL or the work group.
 */
export function queryExecutionDraft({
  Query: sql,
  WorkGroup: workGroup,
  QueryExecutionContext: context,
  ExecutionParameters: parameters,
}: QueryExecution): Extract<QueryDraft, { kind: 'execution' }> | undefined {
  if (!sql || !workGroup) return undefined;
  return {
    kind: 'execution',
    workGroup,
    sql,
    ...(context?.Catalog !== undefined && { catalog: context.Catalog }),
    ...(context?.Database !== undefined && { database: context.Database }),
    ...(parameters !== undefined && { parameters: [...parameters] }),
  };
}

export type ExecutionPhase = 'waiting' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'unknown';

const PHASES: ReadonlyMap<string | undefined, ExecutionPhase> = new Map([
  ['QUEUED', 'waiting'],
  ['RUNNING', 'running'],
  ['SUCCEEDED', 'succeeded'],
  ['FAILED', 'failed'],
  ['CANCELLED', 'cancelled'],
]);

export function executionPhase(state: string | undefined): ExecutionPhase {
  return PHASES.get(state) ?? 'unknown';
}

/** Whether the emulator said why the execution is in its state. */
export function hasDiagnostics(status: QueryExecutionStatus | undefined): boolean {
  return Boolean(status?.StateChangeReason) || status?.AthenaError !== undefined;
}

/** A value of a result row. `missing` is a position the row does not have, which is not a NULL it reports. */
export type ResultCell = { kind: 'text'; text: string } | { kind: 'empty' | 'null' | 'missing' };

export function resultCell(datum: Datum | undefined): ResultCell {
  if (datum === undefined) return { kind: 'missing' };
  const { VarCharValue: text } = datum;
  if (text === undefined) return { kind: 'null' };
  return text === '' ? { kind: 'empty' } : { kind: 'text', text };
}
