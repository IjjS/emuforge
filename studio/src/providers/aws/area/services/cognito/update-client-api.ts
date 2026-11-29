import {
  DescribeUserPoolClientCommand,
  UpdateUserPoolClientCommand,
  type UserPoolClientType,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import { sendCognito } from './clients';
import type { ClientSaveInput } from './client-save';
import { DESCRIBE_USER_POOL_CLIENT } from './clients-api';

// `UpdateUserPoolClient` and the read a save of S11 makes directly before it (issue 134, requirement "A save"). That
// read is a call of the save's own, outside every query: it is sent anew each time and its answer goes nowhere but the
// save.

export const UPDATE_USER_POOL_CLIENT = 'UpdateUserPoolClient';

/** What the read of a save gave: the client as `DescribeUserPoolClient` answered it, every member kept, or gone. */
export type ClientSaveRead = { kind: 'found'; source: UserPoolClientType } | { kind: 'not-found' };

/** Reads the client for a save. A refusal but `ResourceNotFoundException` rejects with its `RequestError`. */
export async function readClientForSave(
  endpoint: string,
  poolId: string,
  clientId: string,
  signal: AbortSignal,
): Promise<ClientSaveRead> {
  try {
    const answer = await sendCognito(
      endpoint,
      DESCRIBE_USER_POOL_CLIENT,
      (client, abortSignal) =>
        client.send(new DescribeUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }), { abortSignal }),
      signal,
    );
    return answer.UserPoolClient === undefined
      ? { kind: 'not-found' }
      : { kind: 'found', source: answer.UserPoolClient };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ResourceNotFoundException'
    ) {
      return { kind: 'not-found' };
    }
    throw error;
  }
}

/** Sends `UpdateUserPoolClient` for the client with `input`. A refusal rejects with its `RequestError`. */
export async function updateUserPoolClient(
  endpoint: string,
  poolId: string,
  clientId: string,
  input: ClientSaveInput,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateUserPoolClientCommand({ ...input, UserPoolId: poolId, ClientId: clientId });
  await sendCognito(
    endpoint,
    UPDATE_USER_POOL_CLIENT,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}
