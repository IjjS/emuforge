import { DeleteRegistryPolicyCommand, GetRegistryPolicyCommand, PutRegistryPolicyCommand } from '@aws-sdk/client-ecr';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { sendEcr } from './client';

export const GET_REGISTRY_POLICY = 'GetRegistryPolicy';
export const PUT_REGISTRY_POLICY = 'PutRegistryPolicy';
export const DELETE_REGISTRY_POLICY = 'DeleteRegistryPolicy';

type RegistryPolicyFailure = Extract<RequestFailure, { kind: 'other' }>;
export type RegistryPolicyRead =
  | { kind: 'set'; registryId: string | undefined; policyText: string | undefined }
  | { kind: 'none' };
export type RegistryPolicyDeletion = { kind: 'deleted' } | { kind: 'missing'; failure: RegistryPolicyFailure };

function isRegistryPolicyMissing(
  error: unknown,
  signal: AbortSignal,
): error is RequestError & { failure: RegistryPolicyFailure } {
  return (
    !signal.aborted &&
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true &&
    error.failure.code === 'RegistryPolicyNotFoundException'
  );
}

export async function readRegistryPolicy(endpoint: string, signal: AbortSignal): Promise<RegistryPolicyRead> {
  try {
    const { registryId, policyText } = await sendEcr(
      endpoint,
      GET_REGISTRY_POLICY,
      (client, abortSignal) => client.send(new GetRegistryPolicyCommand({}), { abortSignal }),
      signal,
    );
    return { kind: 'set', registryId, policyText };
  } catch (error) {
    if (isRegistryPolicyMissing(error, signal)) return { kind: 'none' };
    throw error;
  }
}

export async function putRegistryPolicy(endpoint: string, policyText: string, signal: AbortSignal): Promise<void> {
  await sendEcr(
    endpoint,
    PUT_REGISTRY_POLICY,
    (client, abortSignal) => client.send(new PutRegistryPolicyCommand({ policyText }), { abortSignal }),
    signal,
  );
}

export async function deleteRegistryPolicy(endpoint: string, signal: AbortSignal): Promise<RegistryPolicyDeletion> {
  try {
    await sendEcr(
      endpoint,
      DELETE_REGISTRY_POLICY,
      (client, abortSignal) => client.send(new DeleteRegistryPolicyCommand({}), { abortSignal }),
      signal,
    );
    return { kind: 'deleted' };
  } catch (error) {
    if (isRegistryPolicyMissing(error, signal)) return { kind: 'missing', failure: error.failure };
    throw error;
  }
}
