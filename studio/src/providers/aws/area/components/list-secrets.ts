import {
  ListSecretsCommand,
  SecretsManagerClient,
  type ListSecretsCommandInput,
} from '@aws-sdk/client-secrets-manager';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';

export const LIST_SECRETS = 'ListSecrets';

const clients = new Map<string, SecretsManagerClient>();

export function secretsManagerClient(endpoint: string): SecretsManagerClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SecretsManagerClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

export function listSecrets(endpoint: string, input: ListSecretsCommandInput, signal: AbortSignal) {
  return sendRequest(
    LIST_SECRETS,
    (abortSignal) => secretsManagerClient(endpoint).send(new ListSecretsCommand(input), { abortSignal }),
    signal,
  );
}
