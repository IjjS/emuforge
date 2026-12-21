import { LambdaClient } from '@aws-sdk/client-lambda';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';

const clients = new Map<string, LambdaClient>();
const singleAttemptClients = new Map<string, LambdaClient>();

function lambdaClient(endpoint: string, singleAttempt: boolean): LambdaClient {
  const cache = singleAttempt ? singleAttemptClients : clients;
  let client = cache.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(LambdaClient, { endpoint }, singleAttempt ? { maxAttempts: 1 } : undefined);
    cache.set(endpoint, client);
  }
  return client;
}

/** One Lambda request through the engine at the given endpoint. */
export function sendLambda<T>(
  endpoint: string,
  operation: string,
  send: (client: LambdaClient, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
  singleAttempt = false,
): Promise<T> {
  return sendRequest(operation, (abort) => send(lambdaClient(endpoint, singleAttempt), abort), signal);
}
