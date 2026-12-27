import { FirehoseClient } from '@aws-sdk/client-firehose';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';

export const OPERATIONS = {
  listDeliveryStreams: 'ListDeliveryStreams',
  describeDeliveryStream: 'DescribeDeliveryStream',
  createDeliveryStream: 'CreateDeliveryStream',
  updateDestination: 'UpdateDestination',
  deleteDeliveryStream: 'DeleteDeliveryStream',
  listTagsForDeliveryStream: 'ListTagsForDeliveryStream',
  tagDeliveryStream: 'TagDeliveryStream',
  untagDeliveryStream: 'UntagDeliveryStream',
  startDeliveryStreamEncryption: 'StartDeliveryStreamEncryption',
  stopDeliveryStreamEncryption: 'StopDeliveryStreamEncryption',
  putRecord: 'PutRecord',
  putRecordBatch: 'PutRecordBatch',
} as const;

type Send<T> = (client: FirehoseClient, abortSignal: AbortSignal) => Promise<T>;

function clientOf(clients: Map<string, FirehoseClient>, endpoint: string, singleAttempt: boolean): FirehoseClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    // The SDK must not send any write a second time by itself. A repeated create or update reports a refusal of the
    // caller's own first request.
    client = createAwsClient(FirehoseClient, { endpoint, singleAttempt }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

const clients = new Map<string, FirehoseClient>();
const recordClients = new Map<string, FirehoseClient>();

export function sendFirehose<T>(endpoint: string, operation: string, send: Send<T>, signal: AbortSignal): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(clientOf(clients, endpoint, false), abortSignal), signal);
}

/**
 * For the two puts alone. A record leaves Studio at most once: no retry, no resend after a session refusal and no
 * followed redirect, since the emulator keeps a record twice when it is sent twice.
 */
export function sendRecordsOnce<T>(
  endpoint: string,
  operation: string,
  send: Send<T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(clientOf(recordClients, endpoint, true), abortSignal), signal);
}

export function unreadable(operation: string, message: string): RequestError {
  return new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER, message });
}
