import {
  DeregisterPullTimeUpdateExclusionCommand,
  ListPullTimeUpdateExclusionsCommand,
  RegisterPullTimeUpdateExclusionCommand,
} from '@aws-sdk/client-ecr';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const EXCLUSIONS_PAGE_SIZE = 25;
export const LIST_EXCLUSIONS = 'ListPullTimeUpdateExclusions';
export const REGISTER_EXCLUSION = 'RegisterPullTimeUpdateExclusion';
export const REMOVE_EXCLUSION = 'DeregisterPullTimeUpdateExclusion';

export async function listExclusions(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<string>> {
  const output = await sendEcr(
    endpoint,
    LIST_EXCLUSIONS,
    (client, abortSignal) =>
      client.send(
        new ListPullTimeUpdateExclusionsCommand({
          maxResults: EXCLUSIONS_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: output.pullTimeUpdateExclusions ?? [],
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}

export async function registerExclusion(endpoint: string, principalArn: string, signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    REGISTER_EXCLUSION,
    (client, abortSignal) => client.send(new RegisterPullTimeUpdateExclusionCommand({ principalArn }), { abortSignal }),
    signal,
  );
}

type RemovalResult = { kind: 'removed' } | { kind: 'not-found'; failure: Extract<RequestFailure, { kind: 'other' }> };

export async function removeExclusion(
  endpoint: string,
  principalArn: string,
  signal: AbortSignal,
): Promise<RemovalResult> {
  try {
    await sendEcr(
      endpoint,
      REMOVE_EXCLUSION,
      (client, abortSignal) =>
        client.send(new DeregisterPullTimeUpdateExclusionCommand({ principalArn }), { abortSignal }),
      signal,
    );
    return { kind: 'removed' };
  } catch (error) {
    if (
      !signal.aborted &&
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ExclusionNotFoundException'
    ) {
      return { kind: 'not-found', failure: error.failure };
    }
    throw error;
  }
}
