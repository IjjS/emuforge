import { ECRClient } from '@aws-sdk/client-ecr';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../lib/aws/request';

const clients = new Map<string, ECRClient>();

function ecrClient(endpoint: string): ECRClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(ECRClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

export function sendEcr<T>(
  endpoint: string,
  operation: string,
  send: (client: ECRClient, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(ecrClient(endpoint), abortSignal), signal);
}
