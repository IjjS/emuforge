import { ACMClient, ListCertificatesCommand, type ListCertificatesCommandInput } from '@aws-sdk/client-acm';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';

export const LIST_CERTIFICATES = 'ListCertificates';

const clients = new Map<string, ACMClient>();

export function acmClient(endpoint: string): ACMClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(ACMClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

/** Read one certificate page with the caller's input as given. Without `Includes` the emulator leaves key types out. */
export function listCertificates(endpoint: string, input: ListCertificatesCommandInput, signal: AbortSignal) {
  const command = new ListCertificatesCommand(input);
  return sendRequest(LIST_CERTIFICATES, (abortSignal) => acmClient(endpoint).send(command, { abortSignal }), signal);
}
