import {
  DisableKeyRotationCommand,
  EnableKeyRotationCommand,
  GetKeyRotationStatusCommand,
  ListKeyRotationsCommand,
  RotateKeyOnDemandCommand,
  type RotationsListEntry,
} from '@aws-sdk/client-kms';

import { RequestError, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendKms } from './api';

export const ROTATION_OPERATIONS = {
  status: 'GetKeyRotationStatus',
  history: 'ListKeyRotations',
  enable: 'EnableKeyRotation',
  disable: 'DisableKeyRotation',
  rotate: 'RotateKeyOnDemand',
} as const;

export type RotationAction = 'enable' | 'disable' | 'rotate';

const rotationCommands = {
  enable: EnableKeyRotationCommand,
  disable: DisableKeyRotationCommand,
  rotate: RotateKeyOnDemandCommand,
};

export function getKeyRotationStatus(endpoint: string, keyId: string, signal: AbortSignal, region?: string) {
  return sendKms(
    endpoint,
    ROTATION_OPERATIONS.status,
    (client, abortSignal) => client.send(new GetKeyRotationStatusCommand({ KeyId: keyId }), { abortSignal }),
    signal,
    region,
  );
}

export async function listKeyRotations(
  endpoint: string,
  keyId: string,
  marker: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<TokenPage<RotationsListEntry>> {
  const response = await sendKms(
    endpoint,
    ROTATION_OPERATIONS.history,
    (client, abortSignal) =>
      client.send(new ListKeyRotationsCommand({ KeyId: keyId, Marker: marker }), { abortSignal }),
    signal,
    region,
  );
  const items = response.Rotations ?? [];
  return response.Truncated && response.NextMarker ? { items, next: response.NextMarker } : { items };
}

/** Every completed rotation of the key, for a decision that needs all of them. */
export async function listAllKeyRotations(
  endpoint: string,
  keyId: string,
  signal: AbortSignal,
  region?: string,
): Promise<RotationsListEntry[]> {
  const rotations: RotationsListEntry[] = [];
  const followed = new Set<string>();
  let marker: string | undefined;
  do {
    const page: TokenPage<RotationsListEntry> = await listKeyRotations(endpoint, keyId, marker, signal, region);
    rotations.push(...page.items);
    marker = page.next;
    if (marker !== undefined && followed.has(marker)) {
      throw new RequestError({ kind: 'other', operation: ROTATION_OPERATIONS.history, code: UNREADABLE_ANSWER });
    }
    if (marker !== undefined) followed.add(marker);
  } while (marker !== undefined);
  return rotations;
}

export async function changeKeyRotation(
  endpoint: string,
  keyId: string,
  action: RotationAction,
  signal: AbortSignal,
  region?: string,
) {
  const Command = rotationCommands[action];
  await sendKms(
    endpoint,
    ROTATION_OPERATIONS[action],
    async (client, abortSignal) => {
      await client.send(new Command({ KeyId: keyId }), { abortSignal });
    },
    signal,
    region,
  );
}
