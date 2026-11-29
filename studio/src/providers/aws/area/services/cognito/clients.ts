import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../lib/aws/request';

// The one client of Cognito Identity Provider per engine endpoint, and the send every call of the service goes
// through with its operation's name (issue 134, design section 1).

const clients = new Map<string, CognitoIdentityProviderClient>();

function cognitoClient(endpoint: string): CognitoIdentityProviderClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(CognitoIdentityProviderClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/**
 * One request of `operation` to Cognito Identity Provider at the engine `endpoint`: `send` is handed the client and the
 * signal to send its command with. A failed request rejects with its `RequestError`, an aborted one with the signal's
 * reason.
 */
export function sendCognito<T>(
  endpoint: string,
  operation: string,
  send: (client: CognitoIdentityProviderClient, abortSignal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(cognitoClient(endpoint), abortSignal), signal);
}
