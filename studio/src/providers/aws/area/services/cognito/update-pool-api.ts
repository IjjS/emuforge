import {
  DescribeUserPoolCommand,
  UpdateUserPoolCommand,
  type UserPoolType,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import { sendCognito } from './clients';
import { DESCRIBE_USER_POOL } from './pool-api';
import type { PoolSaveInput } from './pool-save';

// `UpdateUserPool` and the read a save of S4 makes directly before it (issue 134, requirement "A save"). That read is
// a call of the save's own, outside every query: it is sent anew each time and its answer goes nowhere but the save.

export const UPDATE_USER_POOL = 'UpdateUserPool';

/** What the read of a save gave: the pool as `DescribeUserPool` answered it, every member kept, or that it is gone. */
export type SaveRead = { kind: 'found'; source: UserPoolType } | { kind: 'not-found' };

/** Reads the pool `poolId` for a save. A refusal but `ResourceNotFoundException` rejects with its `RequestError`. */
export async function readPoolForSave(endpoint: string, poolId: string, signal: AbortSignal): Promise<SaveRead> {
  try {
    const answer = await sendCognito(
      endpoint,
      DESCRIBE_USER_POOL,
      (client, abortSignal) => client.send(new DescribeUserPoolCommand({ UserPoolId: poolId }), { abortSignal }),
      signal,
    );
    return answer.UserPool === undefined ? { kind: 'not-found' } : { kind: 'found', source: answer.UserPool };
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

/** Sends `UpdateUserPool` for the pool `poolId` with `input`. A refusal rejects with its `RequestError`. */
export async function updateUserPool(
  endpoint: string,
  poolId: string,
  input: PoolSaveInput,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateUserPoolCommand({ ...input, UserPoolId: poolId });
  await sendCognito(endpoint, UPDATE_USER_POOL, (client, abortSignal) => client.send(command, { abortSignal }), signal);
}
