import {
  DescribeExecutionCommand,
  GetExecutionHistoryCommand,
  RedriveExecutionCommand,
  StopExecutionCommand,
  type HistoryEvent,
} from '@aws-sdk/client-sfn';

import { RequestError } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendStates } from './clients';

// The calls of an execution's page, S6 (issue 86, design tasks 3 and 5), through the engine: `DescribeExecution`, its
// history a page of `GetExecutionHistory` at a time on the API's own token, oldest first, and the two changes
// `StopExecution` and `RedriveExecution`. Every value is the emulator's, as it came; an absent member is absent. A
// failure rejects with the shared `RequestError` naming its operation; an execution the emulator does not hold, or an
// ARN it refuses, is "not found" with the emulator's message.

/** The operations of an execution's page, as a failure names them. */
export const EXECUTION_OPERATIONS = {
  describeExecution: 'DescribeExecution',
  getExecutionHistory: 'GetExecutionHistory',
  stopExecution: 'StopExecution',
  redriveExecution: 'RedriveExecution',
} as const;

/** The events a page of `GetExecutionHistory` asks for. */
export const HISTORY_PAGE_SIZE = 25;

/** An execution as `DescribeExecution` gives it; an absent member is absent. */
export interface Execution {
  arn: string;
  name?: string;
  /** The state machine's ARN, as the emulator gave it. */
  stateMachineArn?: string;
  status?: string;
  startDate?: Date;
  stopDate?: Date;
  /** The input and the output exactly as the emulator stores them. */
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
  redriveCount?: number;
  redriveDate?: Date;
  redriveStatus?: string;
  redriveStatusReason?: string;
  versionArn?: string;
  aliasArn?: string;
}

/** The read of one execution: found, or not found with the emulator's message. */
export type ExecutionRead = { kind: 'found'; execution: Execution } | { kind: 'not-found'; message?: string };

/** One event of an execution's history; an absent member is absent. */
export interface HistoryRow {
  id: number;
  type?: string;
  timestamp?: Date;
  /** The state's name, for an event that names one. */
  stateName?: string;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
}

/** What "Stop" sends besides the ARN: the optional error and cause. */
export interface StopReason {
  error?: string;
  cause?: string;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The codes the emulator answers for an execution it does not hold and for an ARN it refuses. */
const NOT_FOUND_CODES: ReadonlySet<string> = new Set(['ExecutionDoesNotExist', 'InvalidArn']);

/** `DescribeExecution` of the execution `arn`. */
export async function describeExecution(endpoint: string, arn: string, signal: AbortSignal): Promise<ExecutionRead> {
  let output;
  try {
    output = await sendStates(
      endpoint,
      EXECUTION_OPERATIONS.describeExecution,
      (client, abortSignal) => client.send(new DescribeExecutionCommand({ executionArn: arn }), { abortSignal }),
      signal,
    );
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other' && NOT_FOUND_CODES.has(error.failure.code)) {
      const { message } = error.failure;
      return message === undefined ? { kind: 'not-found' } : { kind: 'not-found', message };
    }
    throw error;
  }
  const execution: Execution = { arn: text(output.executionArn) ?? arn };
  const name = text(output.name);
  if (name !== undefined) execution.name = name;
  const stateMachineArn = text(output.stateMachineArn);
  if (stateMachineArn !== undefined) execution.stateMachineArn = stateMachineArn;
  const status = text(output.status);
  if (status !== undefined) execution.status = status;
  if (output.startDate !== undefined) execution.startDate = output.startDate;
  if (output.stopDate !== undefined) execution.stopDate = output.stopDate;
  const input = text(output.input);
  if (input !== undefined) execution.input = input;
  const result = text(output.output);
  if (result !== undefined) execution.output = result;
  const error = text(output.error);
  if (error !== undefined) execution.error = error;
  const cause = text(output.cause);
  if (cause !== undefined) execution.cause = cause;
  if (typeof output.redriveCount === 'number') execution.redriveCount = output.redriveCount;
  if (output.redriveDate !== undefined) execution.redriveDate = output.redriveDate;
  const redriveStatus = text(output.redriveStatus);
  if (redriveStatus !== undefined) execution.redriveStatus = redriveStatus;
  const redriveStatusReason = text(output.redriveStatusReason);
  if (redriveStatusReason !== undefined) execution.redriveStatusReason = redriveStatusReason;
  const versionArn = text(output.stateMachineVersionArn);
  if (versionArn !== undefined) execution.versionArn = versionArn;
  const aliasArn = text(output.stateMachineAliasArn);
  if (aliasArn !== undefined) execution.aliasArn = aliasArn;
  return { kind: 'found', execution };
}

/** What each event's details member carries, whichever of the many kinds of event it is. */
type EventDetails = Readonly<Record<string, unknown>>;

/** The details members of `event`, each an object of one kind of event. */
function detailsOf(event: HistoryEvent): EventDetails[] {
  return Object.entries(event as object)
    .filter(([key, value]) => key.endsWith('EventDetails') && typeof value === 'object' && value !== null)
    .map(([, value]) => value as EventDetails);
}

function firstText(details: readonly EventDetails[], member: string): string | undefined {
  for (const one of details) {
    const found = text(one[member]);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The event as a row: its ID, type and time, the state it names, and the input, output, error and cause it carries. */
function historyRow(event: HistoryEvent): HistoryRow | undefined {
  if (typeof event.id !== 'number') return undefined;
  const row: HistoryRow = { id: event.id };
  const type = text(event.type);
  if (type !== undefined) row.type = type;
  if (event.timestamp !== undefined) row.timestamp = event.timestamp;
  const stateName =
    text(event.stateEnteredEventDetails?.name) ??
    text(event.stateExitedEventDetails?.name) ??
    text(event.evaluationFailedEventDetails?.state);
  if (stateName !== undefined) row.stateName = stateName;
  const details = detailsOf(event);
  const input = firstText(details, 'input');
  if (input !== undefined) row.input = input;
  const output = firstText(details, 'output');
  if (output !== undefined) row.output = output;
  const error = firstText(details, 'error');
  if (error !== undefined) row.error = error;
  const cause = firstText(details, 'cause');
  if (cause !== undefined) row.cause = cause;
  return row;
}

/** `GetExecutionHistory` of one page of the execution `arn`, oldest first: the token of the page before, if any. */
export async function getExecutionHistory(
  endpoint: string,
  arn: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<HistoryRow>> {
  const output = await sendStates(
    endpoint,
    EXECUTION_OPERATIONS.getExecutionHistory,
    (client, abortSignal) =>
      client.send(
        new GetExecutionHistoryCommand({
          executionArn: arn,
          maxResults: HISTORY_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.events ?? []).flatMap((event): HistoryRow[] => {
    const row = historyRow(event);
    return row === undefined ? [] : [row];
  });
  const next = text(output.nextToken);
  return next === undefined ? { items } : { items, next };
}

/** `StopExecution` of the execution `arn`, with the error and the cause each only when given. */
export async function stopExecution(
  endpoint: string,
  arn: string,
  { error, cause }: StopReason,
  signal: AbortSignal,
): Promise<void> {
  await sendStates(
    endpoint,
    EXECUTION_OPERATIONS.stopExecution,
    (client, abortSignal) =>
      client.send(
        new StopExecutionCommand({
          executionArn: arn,
          ...(error === undefined || error === '' ? {} : { error }),
          ...(cause === undefined || cause === '' ? {} : { cause }),
        }),
        { abortSignal },
      ),
    signal,
  );
}

/** `RedriveExecution` of the execution `arn`. */
export async function redriveExecution(endpoint: string, arn: string, signal: AbortSignal): Promise<void> {
  await sendStates(
    endpoint,
    EXECUTION_OPERATIONS.redriveExecution,
    (client, abortSignal) => client.send(new RedriveExecutionCommand({ executionArn: arn }), { abortSignal }),
    signal,
  );
}
