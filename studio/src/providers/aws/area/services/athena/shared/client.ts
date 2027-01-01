import { AthenaClient } from '@aws-sdk/client-athena';
import { SSOAdminClient } from '@aws-sdk/client-sso-admin';
import { STSClient } from '@aws-sdk/client-sts';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../../lib/aws/request';

/** Sends one command. Build the command outside it, so a refused input fails before the request. */
type Send<Client, T> = (client: Client, options: { abortSignal: AbortSignal }) => Promise<T>;

function clientsOf<Client>(make: (endpoint: string) => Client): (endpoint: string) => Client {
  const clients = new Map<string, Client>();
  return (endpoint) => {
    const held = clients.get(endpoint);
    if (held !== undefined) return held;
    const client = make(endpoint);
    clients.set(endpoint, client);
    return client;
  };
}

// The SDK repeats nothing by itself. A failed read is shown at once with its own Retry.
const athenaReads = clientsOf((endpoint) => createAwsClient(AthenaClient, { endpoint }, { maxAttempts: 1 }));
const athenaWrites = clientsOf((endpoint) => createAwsClient(AthenaClient, { endpoint, singleAttempt: true }));
const sts = clientsOf((endpoint) => createAwsClient(STSClient, { endpoint }, { maxAttempts: 1 }));
const ssoAdmin = clientsOf((endpoint) => createAwsClient(SSOAdminClient, { endpoint }, { maxAttempts: 1 }));

/** One read of Athena. */
export function sendAthena<T>(
  endpoint: string,
  operation: string,
  send: Send<AthenaClient, T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(athenaReads(endpoint), { abortSignal }), signal);
}

/**
 * One write of Athena, which leaves Studio at most once: no retry, no resend after a session refusal and no followed
 * redirect. The SDK gives each command a `ClientRequestToken` of its own where the operation takes one, so make a new
 * command for each submission and leave the token out.
 */
export function sendAthenaOnce<T>(
  endpoint: string,
  operation: string,
  send: Send<AthenaClient, T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(athenaWrites(endpoint), { abortSignal }), signal);
}

/** One read of STS, for the account of a work group's ARN. */
export function sendSts<T>(
  endpoint: string,
  operation: string,
  send: Send<STSClient, T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(sts(endpoint), { abortSignal }), signal);
}

/** One read of IAM Identity Center, for the choice of an instance. */
export function sendSsoAdmin<T>(
  endpoint: string,
  operation: string,
  send: Send<SSOAdminClient, T>,
  signal: AbortSignal,
): Promise<T> {
  return sendRequest(operation, (abortSignal) => send(ssoAdmin(endpoint), { abortSignal }), signal);
}

/** The region Athena's requests are signed for, which a work group's ARN names. */
export function athenaRegion(endpoint: string): Promise<string> {
  return athenaReads(endpoint).config.region();
}

export function unreadable(operation: string, message: string): RequestError {
  return new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER, message });
}
