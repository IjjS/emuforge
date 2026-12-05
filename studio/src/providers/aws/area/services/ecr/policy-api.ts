import {
  DeleteRepositoryPolicyCommand,
  GetRepositoryPolicyCommand,
  SetRepositoryPolicyCommand,
} from '@aws-sdk/client-ecr';

import { RequestError } from '../../../../../lib/aws/request';
import { sendEcr } from './client';

export const GET_REPOSITORY_POLICY = 'GetRepositoryPolicy';
export const SET_REPOSITORY_POLICY = 'SetRepositoryPolicy';
export const DELETE_REPOSITORY_POLICY = 'DeleteRepositoryPolicy';

export type PolicyRead = { kind: 'set'; text: string | undefined } | { kind: 'none' };

export function policyNotFound(error: unknown, signal: AbortSignal, code: string): undefined {
  if (
    !signal.aborted &&
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true &&
    error.failure.code === code
  ) {
    return undefined;
  }
  throw error;
}

export async function readRepositoryPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<PolicyRead> {
  const output = await sendEcr(
    endpoint,
    GET_REPOSITORY_POLICY,
    (client, abortSignal) => client.send(new GetRepositoryPolicyCommand({ repositoryName: name }), { abortSignal }),
    signal,
  ).catch((error: unknown) => policyNotFound(error, signal, 'RepositoryPolicyNotFoundException'));
  if (output === undefined) return { kind: 'none' };
  return { kind: 'set', text: output.policyText };
}

export async function setRepositoryPolicy(
  endpoint: string,
  name: string,
  text: string,
  force: boolean,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendEcr(
    endpoint,
    SET_REPOSITORY_POLICY,
    (client, abortSignal) =>
      client.send(
        new SetRepositoryPolicyCommand({ repositoryName: name, policyText: text, ...(force ? { force: true } : {}) }),
        { abortSignal },
      ),
    signal,
  );
  return output.policyText;
}

export async function deleteRepositoryPolicy(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    DELETE_REPOSITORY_POLICY,
    (client, abortSignal) => client.send(new DeleteRepositoryPolicyCommand({ repositoryName: name }), { abortSignal }),
    signal,
  );
}
