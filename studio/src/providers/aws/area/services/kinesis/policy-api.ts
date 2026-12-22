import {
  DeleteResourcePolicyCommand,
  GetResourcePolicyCommand,
  PutResourcePolicyCommand,
} from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const POLICY_OPERATIONS = {
  read: 'GetResourcePolicy',
  put: 'PutResourcePolicy',
  delete: 'DeleteResourcePolicy',
} as const;

export type ResourcePolicy = { kind: 'none' } | { kind: 'set'; text: string } | { kind: 'unavailable' };

export function isEmptyResourcePolicy(text: string | undefined): boolean {
  return text === '{}';
}

export async function readResourcePolicy(endpoint: string, arn: string, signal: AbortSignal): Promise<ResourcePolicy> {
  const command = new GetResourcePolicyCommand({ ResourceARN: arn });
  const { Policy } = await sendRequest(
    POLICY_OPERATIONS.read,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (Policy === undefined) return { kind: 'unavailable' };
  return isEmptyResourcePolicy(Policy) ? { kind: 'none' } : { kind: 'set', text: Policy };
}

export async function putResourcePolicy(endpoint: string, arn: string, text: string, signal: AbortSignal) {
  const command = new PutResourcePolicyCommand({ ResourceARN: arn, Policy: text });
  await sendRequest(
    POLICY_OPERATIONS.put,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function deleteResourcePolicy(endpoint: string, arn: string, signal: AbortSignal) {
  const command = new DeleteResourcePolicyCommand({ ResourceARN: arn });
  await sendRequest(
    POLICY_OPERATIONS.delete,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
