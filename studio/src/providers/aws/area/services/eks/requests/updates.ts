import {
  CancelUpdateCommand,
  DescribeUpdateCommand,
  ListUpdatesCommand,
  UpdateClusterVersionCommand,
  type Update,
  type UpdateClusterVersionRequest,
} from '@aws-sdk/client-eks';

import type { TokenPage } from '../../../components/use-token-listing';
import { LIST_PAGE_SIZE, OPERATIONS, readRecord, sendEks, unreadable, type RecordRead } from './client';

export type UpdateRecord = Update & { id: string };
/** `rollbackConfig` is left out: the emulator accepts it and shows it nowhere. */
export type UpdateClusterVersionInput = Omit<UpdateClusterVersionRequest, 'clientRequestToken' | 'rollbackConfig'>;

export function submittedUpdate(operation: string, update: Update | undefined): UpdateRecord {
  if (!update?.id) throw unreadable(operation, 'The response did not identify the update.');
  return { ...update, id: update.id };
}

function requestedUpdate(operation: string, update: Update | undefined, id: string): UpdateRecord {
  if (update?.id !== id) throw unreadable(operation, 'The response did not identify the requested update.');
  return { ...update, id };
}

/** The IDs of the cluster's own updates, in the emulator's order, which is not one of time. A page holds 25 at most. */
export async function listUpdates(
  endpoint: string,
  name: string,
  token: string | undefined,
  signal: AbortSignal,
  maxResults = LIST_PAGE_SIZE,
): Promise<TokenPage<string>> {
  const command = new ListUpdatesCommand({
    name,
    maxResults,
    ...(token === undefined ? {} : { nextToken: token }),
  });
  const { updateIds, nextToken } = await sendEks(
    endpoint,
    OPERATIONS.listUpdates,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return { items: updateIds ?? [], ...(nextToken ? { next: nextToken } : {}) };
}

export async function describeUpdate(
  endpoint: string,
  name: string,
  updateId: string,
  signal: AbortSignal,
): Promise<RecordRead<UpdateRecord, 'update'>> {
  const command = new DescribeUpdateCommand({ name, updateId });
  const read = await readRecord(
    endpoint,
    OPERATIONS.describeUpdate,
    'update',
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return read.found
    ? { found: true, value: requestedUpdate(OPERATIONS.describeUpdate, read.value.update, updateId) }
    : read;
}

export async function updateClusterVersion(
  endpoint: string,
  input: UpdateClusterVersionInput,
  signal: AbortSignal,
): Promise<UpdateRecord> {
  const command = new UpdateClusterVersionCommand(input);
  const { update } = await sendEks(
    endpoint,
    OPERATIONS.updateClusterVersion,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return submittedUpdate(OPERATIONS.updateClusterVersion, update);
}

export async function cancelUpdate(
  endpoint: string,
  name: string,
  updateId: string,
  signal: AbortSignal,
): Promise<UpdateRecord> {
  const command = new CancelUpdateCommand({ name, updateId });
  const { update } = await sendEks(
    endpoint,
    OPERATIONS.cancelUpdate,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return requestedUpdate(OPERATIONS.cancelUpdate, update, updateId);
}
