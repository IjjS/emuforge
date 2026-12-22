import {
  DeleteSigningConfigurationCommand,
  GetSigningConfigurationCommand,
  PutSigningConfigurationCommand,
  type SigningRule,
} from '@aws-sdk/client-ecr';
import { ListSigningProfilesCommand, SignerClient } from '@aws-sdk/client-signer';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const GET_SIGNING = 'GetSigningConfiguration';
export const PUT_SIGNING = 'PutSigningConfiguration';
export const DELETE_SIGNING = 'DeleteSigningConfiguration';
export const LIST_SIGNING_PROFILES = 'ListSigningProfiles';

const SIGNING_PROFILES_PAGE_SIZE = 25;

export type SigningRead =
  { kind: 'absent' } | { kind: 'present'; registryId: string | undefined; rules: SigningRule[] };

type SigningMissingFailure = Extract<RequestFailure, { kind: 'other' }> & {
  code: 'SigningConfigurationNotFoundException';
  sessionRefused?: never;
};
export type SigningDeletion = { kind: 'deleted' } | { kind: 'missing'; failure: SigningMissingFailure };

export interface SigningProfileChoice {
  arn: string;
  name?: string | undefined;
  platformId?: string | undefined;
  platformDisplayName?: string | undefined;
  status?: string | undefined;
}

export function isSigningConfigurationMissing(failure: RequestFailure): failure is SigningMissingFailure {
  return (
    failure.kind === 'other' &&
    failure.sessionRefused !== true &&
    failure.code === 'SigningConfigurationNotFoundException'
  );
}

export async function readSigning(endpoint: string, signal: AbortSignal): Promise<SigningRead> {
  try {
    const result = await sendEcr(
      endpoint,
      GET_SIGNING,
      (client, abortSignal) => client.send(new GetSigningConfigurationCommand({}), { abortSignal }),
      signal,
    );
    return { kind: 'present', registryId: result.registryId, rules: result.signingConfiguration?.rules ?? [] };
  } catch (error) {
    if (!signal.aborted && error instanceof RequestError && isSigningConfigurationMissing(error.failure)) {
      return { kind: 'absent' };
    }
    throw error;
  }
}

export async function putSigning(endpoint: string, rules: SigningRule[], signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    PUT_SIGNING,
    (client, abortSignal) =>
      client.send(new PutSigningConfigurationCommand({ signingConfiguration: { rules } }), { abortSignal }),
    signal,
  );
}

export async function deleteSigning(endpoint: string, signal: AbortSignal): Promise<SigningDeletion> {
  try {
    await sendEcr(
      endpoint,
      DELETE_SIGNING,
      (client, abortSignal) => client.send(new DeleteSigningConfigurationCommand({}), { abortSignal }),
      signal,
    );
    return { kind: 'deleted' };
  } catch (error) {
    if (!signal.aborted && error instanceof RequestError && isSigningConfigurationMissing(error.failure)) {
      return { kind: 'missing', failure: error.failure };
    }
    throw error;
  }
}

const signerClients = new Map<string, SignerClient>();

function signerClient(endpoint: string): SignerClient {
  let client = signerClients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(SignerClient, { endpoint });
    signerClients.set(endpoint, client);
  }
  return client;
}

export async function listSigningProfiles(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<SigningProfileChoice>> {
  const output = await sendRequest(
    LIST_SIGNING_PROFILES,
    (abortSignal) =>
      signerClient(endpoint).send(
        new ListSigningProfilesCommand({
          maxResults: SIGNING_PROFILES_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: (output.profiles ?? []).flatMap(({ arn, profileName, platformId, platformDisplayName, status }) =>
      arn === undefined ? [] : [{ arn, name: profileName, platformId, platformDisplayName, status }],
    ),
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}
