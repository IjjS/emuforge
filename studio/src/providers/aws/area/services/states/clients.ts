import { SFNClient } from '@aws-sdk/client-sfn';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../lib/aws/request';

// The Step Functions client of the screens (issue 86, design "The service's files"): one client per engine address,
// made by the area's factory, so the factory's settings and the engine's session apply to every request. Every
// command goes through the shared `sendRequest` with its operation's name; a service folder maps no failure itself.

const clients = new Map<string, SFNClient>();

function sfnClient(endpoint: string): SFNClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SFNClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** Sends one command of `operation` through the engine's Step Functions client, ending at once when `signal` aborts. */
export function sendStates<T>(
  endpoint: string,
  operation: string,
  send: (client: SFNClient, signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abort) => send(sfnClient(endpoint), abort), signal);
}
