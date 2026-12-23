import { DeleteUserPoolCommand } from '@aws-sdk/client-cognito-identity-provider';

import { sendCognito } from './clients';

export { LIST_USER_POOLS, POOLS_PAGE_SIZE, listUserPools, type PoolRow } from '../../components/cognito-pools';

export const DELETE_USER_POOL = 'DeleteUserPool';

/** Deletes the pool `poolId`. */
export async function deleteUserPool(endpoint: string, poolId: string, signal: AbortSignal): Promise<void> {
  await sendCognito(
    endpoint,
    DELETE_USER_POOL,
    (client, abortSignal) => client.send(new DeleteUserPoolCommand({ UserPoolId: poolId }), { abortSignal }),
    signal,
  );
}
