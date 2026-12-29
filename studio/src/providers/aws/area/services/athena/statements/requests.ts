import {
  CreatePreparedStatementCommand,
  DeletePreparedStatementCommand,
  GetPreparedStatementCommand,
  ListPreparedStatementsCommand,
  UpdatePreparedStatementCommand,
  type PreparedStatement,
  type PreparedStatementSummary,
} from '@aws-sdk/client-athena';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';
import { sendAthena, sendAthenaOnce, unreadable } from '../shared/client';
import { pageInput, tokenPage, type PageRequest } from '../shared/pages';

export const LIST_PREPARED_STATEMENTS = 'ListPreparedStatements';
export const GET_PREPARED_STATEMENT = 'GetPreparedStatement';
export const CREATE_PREPARED_STATEMENT = 'CreatePreparedStatement';
export const UPDATE_PREPARED_STATEMENT = 'UpdatePreparedStatement';
export const DELETE_PREPARED_STATEMENT = 'DeletePreparedStatement';

/** What identifies a statement. Another group can hold one of the same name, and names differ by case. */
export interface StatementId {
  WorkGroup: string;
  StatementName: string;
}

/** What a write saves. A description is left out when there is none to send, as the emulator refuses an empty one. */
export interface StatementInput extends StatementId {
  QueryStatement: string;
  Description?: string;
}

/** A statement as listed, its time absent when none was returned. */
export type ListedStatement = PreparedStatementSummary & { StatementName: string };

/** One statement with its SQL, as returned. */
export type StatementDetail = PreparedStatement & { StatementName: string };

const isNamed = (statement: PreparedStatementSummary): statement is ListedStatement => Boolean(statement.StatementName);

/** Whether `name` is one the emulator takes for a new statement. */
export function isStatementName(name: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_@:]{1,255}$/.test(name);
}

/** Whether a failed `getPreparedStatement` says that the group holds no such statement. */
export function isStatementMissing(failure: RequestFailure): boolean {
  return failure.kind === 'other' && failure.code === 'ResourceNotFoundException';
}

/**
 * The SQL that runs a statement. Without the quotes, a name with a colon fails after its query was accepted. No name
 * the emulator takes holds a quotation mark.
 */
export function executeCommand(name: string): string {
  return `EXECUTE "${name}"`;
}

export async function listPreparedStatements(
  endpoint: string,
  workGroup: string,
  request: PageRequest,
  signal: AbortSignal,
): Promise<TokenPage<ListedStatement>> {
  const command = new ListPreparedStatementsCommand({ WorkGroup: workGroup, ...pageInput(request) });
  const answer = await sendAthena(
    endpoint,
    LIST_PREPARED_STATEMENTS,
    (client, options) => client.send(command, options),
    signal,
  );
  return tokenPage((answer.PreparedStatements ?? []).filter(isNamed), answer.NextToken);
}

export async function getPreparedStatement(
  endpoint: string,
  { WorkGroup, StatementName }: StatementId,
  signal: AbortSignal,
): Promise<StatementDetail> {
  const command = new GetPreparedStatementCommand({ WorkGroup, StatementName });
  const { PreparedStatement: statement } = await sendAthena(
    endpoint,
    GET_PREPARED_STATEMENT,
    (client, options) => client.send(command, options),
    signal,
  );
  if (statement?.StatementName !== StatementName || (statement.WorkGroupName ?? WorkGroup) !== WorkGroup) {
    throw unreadable(GET_PREPARED_STATEMENT, 'The response did not identify the requested prepared statement.');
  }
  return { ...statement, StatementName };
}

/** Saves the SQL without running it. */
export async function createPreparedStatement(
  endpoint: string,
  input: StatementInput,
  signal: AbortSignal,
): Promise<void> {
  const command = new CreatePreparedStatementCommand(input);
  await sendAthenaOnce(endpoint, CREATE_PREPARED_STATEMENT, (client, options) => client.send(command, options), signal);
}

/** The SQL is required even when it did not change. A description left out is kept, and none can be cleared. */
export async function updatePreparedStatement(
  endpoint: string,
  input: StatementInput,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdatePreparedStatementCommand(input);
  await sendAthenaOnce(endpoint, UPDATE_PREPARED_STATEMENT, (client, options) => client.send(command, options), signal);
}

export async function deletePreparedStatement(
  endpoint: string,
  { WorkGroup, StatementName }: StatementId,
  signal: AbortSignal,
): Promise<void> {
  const command = new DeletePreparedStatementCommand({ WorkGroup, StatementName });
  await sendAthenaOnce(endpoint, DELETE_PREPARED_STATEMENT, (client, options) => client.send(command, options), signal);
}
