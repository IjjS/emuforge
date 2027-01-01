import type { KeyMetadata } from '@aws-sdk/client-kms';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../../components/emulator-line';
import {
  hasMaterialRecords,
  hasUnidentifiedPending,
  isExternal,
  isReplica,
  MATERIAL_OPERATIONS,
  materialToRotateTo,
  pendingMaterialIds,
} from '../../material-api';
import { connectionFailure, useRotationMaterial } from '../../queries';
import type { KeyChanges } from '../../reconcile';
import { relatedKeys, type RelatedKey } from '../../replica-api';
import { ROTATION_OPERATIONS } from '../../rotation-api';
import { MATERIAL_ROTATION, rotationChange, type MaterialPlace } from '../material/material-change';

/** What the page knows of the key and its accepted changes, for a rotation its origin or its role decides on. */
export interface RotatedKey {
  /** The key as DescribeKey last returned it. */
  metadata: KeyMetadata | undefined;
  place: MaterialPlace;
  changes: KeyChanges;
  /** Another number reads what the rotations show again from the first page. */
  revision: number;
  /** The key's description is being read again, or another change of the key is not read back yet. */
  busy: boolean;
}

export interface MaterialRotation {
  /** Why the key takes no automatic rotation here, whatever its settings. */
  automaticReason: string | undefined;
  /** Set for a key whose material is imported, which the page's own readback confirms the rotation of. */
  onDemand: { reason: string | undefined; pending: boolean; rotate: () => void } | undefined;
  /** Why the key takes no on-demand rotation at all. */
  replicaReason: string | undefined;
  /** The versions a rotation is between, for a key whose imported material can be rotated. */
  versions:
    | { current: string | undefined; staged: readonly string[]; reading: boolean; failure: RequestFailure | undefined }
    | undefined;
  /** The replicas of such a key, none of which a rotation of the primary gives any material. */
  replicas: readonly RelatedKey[];
  retry: () => void;
}

const NO_UNIQUE_TARGET = 'No unique material target available.';
export const STAGE_FIRST = 'Stage new material before rotating this key.';

/** What a key's role and origin allow of its rotation. A generated key that is no replica is not limited here. */
export function useMaterialRotation(connection: AreaConnection, rotated: RotatedKey | undefined): MaterialRotation {
  const [retried, setRetried] = useState(false);
  const metadata = rotated?.metadata;
  const replica = metadata !== undefined && isReplica(metadata);
  const external = metadata !== undefined && isExternal(metadata);
  const rotatable = external && !replica && hasMaterialRecords(metadata);
  const offline = connectionFailure(connection, MATERIAL_OPERATIONS.list);
  const evidence = useRotationMaterial(
    connection.engineOrigin,
    rotated?.place.source.keyId ?? '',
    rotatable && (offline === undefined || retried),
    rotated?.revision ?? 0,
    rotated?.place.source.region,
  );
  const failure = evidence.failure ?? (retried ? undefined : offline);
  const retry = () => {
    setRetried(true);
    evidence.retry();
  };
  if (rotated === undefined || metadata === undefined) {
    return {
      automaticReason: undefined,
      onDemand: undefined,
      replicaReason: undefined,
      versions: undefined,
      replicas: [],
      retry,
    };
  }

  const related = relatedKeys(metadata);
  const primaryRegion = related.find(({ role }) => role === 'primary')?.region;
  const replicaReason = replica
    ? `Only the primary key takes this action.${primaryRegion === undefined ? '' : ` Open the key in ${primaryRegion}.`}`
    : undefined;
  const automaticReason =
    replicaReason ??
    (external ? 'KMS rotates only material it generates. The material of this key is imported.' : undefined);
  if (!external) {
    return { automaticReason, onDemand: undefined, replicaReason, versions: undefined, replicas: [], retry };
  }

  const { place, changes, busy } = rotated;
  const { answer } = evidence;
  const waiting = answer === undefined ? [] : pendingMaterialIds(metadata, answer.materials);
  const staged = answer === undefined ? undefined : materialToRotateTo(metadata, answer.materials);
  const targetReason =
    waiting.length > 1
      ? NO_UNIQUE_TARGET
      : waiting.length === 1 && answer !== undefined && hasUnidentifiedPending(answer.materials)
        ? `${NO_UNIQUE_TARGET} Another pending version has no ID.`
        : STAGE_FIRST;
  const reason =
    replicaReason ??
    (rotatable ? undefined : 'Only a symmetric encryption key rotates imported material.') ??
    (changes.isUnavailable(MATERIAL_ROTATION)
      ? `Not implemented by the emulator (${ROTATION_OPERATIONS.rotate}).`
      : undefined) ??
    changes.held ??
    (metadata.KeyState === 'Enabled'
      ? undefined
      : `The key must be Enabled. It is ${metadata.KeyState ?? 'in an unknown state'}.`) ??
    (changes.disconnected ? 'Reconnect to the emulator to use this action.' : undefined) ??
    (busy ? 'Wait for Studio to confirm the current key state.' : undefined) ??
    (failure !== undefined ? 'Retry the read of the key material first.' : undefined) ??
    (answer === undefined ? 'Wait for Studio to read the key material.' : undefined) ??
    (staged === undefined ? targetReason : undefined);
  return {
    automaticReason,
    replicaReason,
    onDemand: {
      reason,
      pending: changes.pending === ROTATION_OPERATIONS.rotate,
      rotate: () => {
        if (reason !== undefined || staged === undefined || answer === undefined) return;
        // No dialog asks for it, so a refusal goes to the page's flash.
        void changes.submit(rotationChange(place, staged, answer.completed), {
          isOpen: () => false,
          close: () => undefined,
        });
      },
    },
    versions: rotatable
      ? { current: metadata.CurrentKeyMaterialId, staged: waiting, reading: answer === undefined, failure }
      : undefined,
    replicas: rotatable ? related.filter(({ role }) => role === 'replica') : [],
    retry,
  };
}
