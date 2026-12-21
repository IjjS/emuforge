import {
  GetEmailIdentityCommand,
  ListEmailIdentitiesCommand,
  SESv2Client,
  type GetEmailIdentityResponse,
  type IdentityInfo,
} from '@aws-sdk/client-sesv2';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';

const clients = new Map<string, SESv2Client>();

export function sesClient(endpoint: string): SESv2Client {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SESv2Client, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}

export const OPERATIONS = {
  listEmailIdentities: 'ListEmailIdentities',
  getEmailIdentity: 'GetEmailIdentity',
} as const;

export type EmailIdentityRow = IdentityInfo & { IdentityName: string };
export type EmailIdentityRead = { found: true; identity: GetEmailIdentityResponse } | { found: false };

export type SenderKind = 'fixed-address' | 'local-part' | 'unavailable';

export function senderKind(identityType: string | undefined): SenderKind {
  switch (identityType) {
    case 'EMAIL_ADDRESS':
      return 'fixed-address';
    case 'DOMAIN':
    case 'MANAGED_DOMAIN':
      return 'local-part';
    default:
      return 'unavailable';
  }
}

export async function listEmailIdentities(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<EmailIdentityRow>> {
  const command = new ListEmailIdentitiesCommand({
    PageSize: 25,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    OPERATIONS.listEmailIdentities,
    (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.EmailIdentities ?? []).filter((identity): identity is EmailIdentityRow =>
      Boolean(identity.IdentityName),
    ),
    ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }),
  };
}

export async function getEmailIdentity(
  endpoint: string,
  name: string,
  signal: AbortSignal,
): Promise<EmailIdentityRead> {
  const command = new GetEmailIdentityCommand({ EmailIdentity: name });
  try {
    const identity = await sendRequest(
      OPERATIONS.getEmailIdentity,
      (abortSignal) => sesClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    return { found: true, identity };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true &&
      error.failure.code === 'NotFoundException'
    ) {
      return { found: false };
    }
    throw error;
  }
}
