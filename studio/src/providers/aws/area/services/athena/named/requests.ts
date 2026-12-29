// Athena's requests for named queries, callable outside React with an engine endpoint and a signal.

import {
  BatchGetNamedQueryCommand,
  CreateNamedQueryCommand,
  DeleteNamedQueryCommand,
  GetNamedQueryCommand,
  ListNamedQueriesCommand,
  UpdateNamedQueryCommand,
  type NamedQuery,
} from '@aws-sdk/client-athena';

import type { TokenPage } from '../../../components/use-token-listing';
import { joinBatch, type BatchRow } from '../shared/batch';
import { sendAthena, sendAthenaOnce, unreadable } from '../shared/client';
import { pageInput, tokenPage, type PageRequest } from '../shared/pages';

export const LIST_NAMED_QUERIES = 'ListNamedQueries';
export const BATCH_GET_NAMED_QUERY = 'BatchGetNamedQuery';
export const GET_NAMED_QUERY = 'GetNamedQuery';
export const CREATE_NAMED_QUERY = 'CreateNamedQuery';
export const UPDATE_NAMED_QUERY = 'UpdateNamedQuery';
export const DELETE_NAMED_QUERY = 'DeleteNamedQuery';

/** What a list shows of a query, as returned. It leaves the SQL out. */
export interface NamedQuerySummary {
  id: string;
  name: string | undefined;
  database: string | undefined;
  workGroup: string | undefined;
  /** Empty once it was cleared, absent when the query never had one. */
  description: string | undefined;
}

export interface NamedQueryDetail extends NamedQuerySummary {
  sql: string | undefined;
}

export interface NewNamedQuery {
  name: string;
  sql: string;
  /** The emulator records no catalog with it. */
  database: string;
  workGroup: string;
  /** Leave it out for none: an empty one is refused on creation. */
  description?: string | undefined;
}

export interface NamedQueryUpdate {
  id: string;
  /** Required with every update, as is the SQL, changed or not. */
  name: string;
  sql: string;
  /** Leave it out to keep the current one. An empty one clears it. */
  description?: string | undefined;
}

function summaryOf(id: string, query: NamedQuery): NamedQuerySummary {
  return {
    id,
    name: query.Name,
    database: query.Database,
    workGroup: query.WorkGroup,
    description: query.Description,
  };
}

/** The IDs of one group's queries. Without a group the emulator lists `primary` alone, so name one. */
export async function listNamedQueries(
  endpoint: string,
  workGroup: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const command = new ListNamedQueriesCommand({ WorkGroup: workGroup, ...pageInput(request) });
  const answer = await sendAthena(
    endpoint,
    LIST_NAMED_QUERIES,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage(answer.NamedQueryIds ?? [], answer.NextToken);
}

/** The queries of 1 to 50 IDs, each ID with its summary or the reason it has none, in the order asked. */
export async function batchGetNamedQuery(
  endpoint: string,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<BatchRow<NamedQuerySummary>[]> {
  const command = new BatchGetNamedQueryCommand({ NamedQueryIds: [...ids] });
  const answer = await sendAthena(
    endpoint,
    BATCH_GET_NAMED_QUERY,
    (client, options) => client.send(command, options),
    signal,
  );
  const found = (answer.NamedQueries ?? []).flatMap((query) =>
    query.NamedQueryId === undefined ? [] : [summaryOf(query.NamedQueryId, query)],
  );
  const unprocessed = (answer.UnprocessedNamedQueryIds ?? []).map(({ NamedQueryId, ErrorCode, ErrorMessage }) => ({
    id: NamedQueryId,
    code: ErrorCode,
    message: ErrorMessage,
  }));
  return joinBatch(ids, found, ({ id }) => id, unprocessed);
}

/** A query that is gone is refused with a generic code. Show the refusal, never "not found". */
export async function getNamedQuery(endpoint: string, id: string, signal: AbortSignal): Promise<NamedQueryDetail> {
  const command = new GetNamedQueryCommand({ NamedQueryId: id });
  const { NamedQuery: query } = await sendAthena(
    endpoint,
    GET_NAMED_QUERY,
    (client, options) => client.send(command, options),
    signal,
  );
  if (query?.NamedQueryId !== id) {
    throw unreadable(GET_NAMED_QUERY, 'The response did not identify the requested named query.');
  }
  return { ...summaryOf(id, query), sql: query.QueryString };
}

/** Saves a query without running it, and gives its ID. */
export async function createNamedQuery(
  endpoint: string,
  { name, sql, database, workGroup, description }: NewNamedQuery,
  signal: AbortSignal,
): Promise<string> {
  const command = new CreateNamedQueryCommand({
    Name: name,
    QueryString: sql,
    Database: database,
    WorkGroup: workGroup,
    ...(description !== undefined && { Description: description }),
  });
  const { NamedQueryId: id } = await sendAthenaOnce(
    endpoint,
    CREATE_NAMED_QUERY,
    (client, options) => client.send(command, options),
    signal,
  );
  if (!id) throw unreadable(CREATE_NAMED_QUERY, 'The response did not identify the new named query.');
  return id;
}

export async function updateNamedQuery(
  endpoint: string,
  { id, name, sql, description }: NamedQueryUpdate,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateNamedQueryCommand({
    NamedQueryId: id,
    Name: name,
    QueryString: sql,
    ...(description !== undefined && { Description: description }),
  });
  await sendAthenaOnce(endpoint, UPDATE_NAMED_QUERY, (client, options) => client.send(command, options), signal);
}

export async function deleteNamedQuery(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteNamedQueryCommand({ NamedQueryId: id });
  await sendAthenaOnce(endpoint, DELETE_NAMED_QUERY, (client, options) => client.send(command, options), signal);
}
