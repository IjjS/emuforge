import { StartQueryExecutionCommand, type StartQueryExecutionCommandInput } from '@aws-sdk/client-athena';

import { sendAthenaOnce, unreadable } from '../shared/client';

export const START_QUERY_EXECUTION = 'StartQueryExecution';

/** One run of a query. The SDK adds the token of the submission. */
export type QueryRunInput = Pick<
  StartQueryExecutionCommandInput,
  'QueryExecutionContext' | 'ResultConfiguration' | 'ExecutionParameters' | 'ResultReuseConfiguration'
> & { QueryString: string; WorkGroup: string };

/** Runs a query and gives the ID of its execution. Being accepted says nothing of how the query ends. */
export async function startQueryExecution(
  endpoint: string,
  input: QueryRunInput,
  signal: AbortSignal,
): Promise<string> {
  const command = new StartQueryExecutionCommand(input);
  const { QueryExecutionId: id } = await sendAthenaOnce(
    endpoint,
    START_QUERY_EXECUTION,
    (client, options) => client.send(command, options),
    signal,
  );
  if (!id) throw unreadable(START_QUERY_EXECUTION, 'The response did not identify the query execution.');
  return id;
}
