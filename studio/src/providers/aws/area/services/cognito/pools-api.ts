import { DeleteUserPoolCommand, ListUserPoolsCommand } from '@aws-sdk/client-cognito-identity-provider';

import type { TokenPage } from '../../components/use-token-listing';
import { sendCognito } from './clients';

// S1's two calls (issue 134, design task 1 and task 5): the pools a page at a time, and the delete of one.

export const LIST_USER_POOLS = 'ListUserPools';
export const DELETE_USER_POOL = 'DeleteUserPool';
export const POOLS_PAGE_SIZE = 25;

/** A row of `ListUserPools`: what the list read gives of a pool, an absent member absent. */
export interface PoolRow {
  id: string;
  name?: string;
  created?: Date;
  lastModified?: Date;
}

/** One page of pools, in the emulator's order, read with `token` (none for the first page). */
export async function listUserPools(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<PoolRow>> {
  const command = new ListUserPoolsCommand({
    MaxResults: POOLS_PAGE_SIZE,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendCognito(
    endpoint,
    LIST_USER_POOLS,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const items = (answer.UserPools ?? []).flatMap(({ Id, Name, CreationDate, LastModifiedDate }) =>
    Id === undefined || Id === ''
      ? []
      : [
          {
            id: Id,
            ...(Name === undefined ? {} : { name: Name }),
            ...(CreationDate === undefined ? {} : { created: CreationDate }),
            ...(LastModifiedDate === undefined ? {} : { lastModified: LastModifiedDate }),
          },
        ],
  );
  return answer.NextToken === undefined || answer.NextToken === ''
    ? { items }
    : { items, next: answer.NextToken };
}

/** Deletes the pool `poolId`. */
export async function deleteUserPool(endpoint: string, poolId: string, signal: AbortSignal): Promise<void> {
  await sendCognito(
    endpoint,
    DELETE_USER_POOL,
    (client, abortSignal) => client.send(new DeleteUserPoolCommand({ UserPoolId: poolId }), { abortSignal }),
    signal,
  );
}
