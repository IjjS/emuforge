import {
  DeleteImportedKeyMaterialCommand,
  ListKeyRotationsCommand,
  type KeyMetadata,
  type RotationsListEntry,
} from '@aws-sdk/client-kms';

import { RequestError, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendKms } from './api';
import { isPrimary } from './replica-api';

// The key material KMS holds of a key whose material is imported. DescribeKey says what the key is now; the records of
// ListKeyRotations with ALL_KEY_MATERIAL say which versions there are. The two are separate answers and can disagree:
// no record ever stands in for the key's state, and none is corrected, merged or left out where it is shown.

export const MATERIAL_OPERATIONS = {
  list: 'ListKeyRotations',
  delete: 'DeleteImportedKeyMaterial',
} as const;

/** The records asked for at a time, by the table and by every read to the end. */
export const MATERIAL_PAGE_SIZE = 2;

/** One record of a version of the key material, as it was returned. */
export type KeyMaterial = RotationsListEntry;

function readMaterialPage(
  endpoint: string,
  keyId: string,
  marker: string | undefined,
  signal: AbortSignal,
  region: string | undefined,
) {
  return sendKms(
    endpoint,
    MATERIAL_OPERATIONS.list,
    (client, abortSignal) =>
      client.send(
        new ListKeyRotationsCommand({
          KeyId: keyId,
          IncludeKeyMaterial: 'ALL_KEY_MATERIAL',
          Limit: MATERIAL_PAGE_SIZE,
          Marker: marker,
        }),
        { abortSignal },
      ),
    signal,
    region,
  );
}

/** One page of the records of a key's material, those without an ID and repeated ones included. */
export async function listKeyMaterials(
  endpoint: string,
  keyId: string,
  marker: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<TokenPage<KeyMaterial>> {
  const answer = await readMaterialPage(endpoint, keyId, marker, signal, region);
  const items = answer.Rotations ?? [];
  return answer.Truncated && answer.NextMarker ? { items, next: answer.NextMarker } : { items };
}

/**
 * Every record of a key's material, for a decision that needs all of them. A list that says it goes on without a way
 * to follow it fails: a part of the records decides nothing.
 */
export async function listAllKeyMaterials(
  endpoint: string,
  keyId: string,
  signal: AbortSignal,
  region?: string,
): Promise<KeyMaterial[]> {
  const materials: KeyMaterial[] = [];
  const followed = new Set<string>();
  let marker: string | undefined;
  for (;;) {
    const answer = await readMaterialPage(endpoint, keyId, marker, signal, region);
    materials.push(...(answer.Rotations ?? []));
    if (!answer.Truncated) return materials;
    marker = answer.NextMarker;
    if (!marker || followed.has(marker)) {
      throw new RequestError({ kind: 'other', operation: MATERIAL_OPERATIONS.list, code: UNREADABLE_ANSWER });
    }
    followed.add(marker);
  }
}

/** Deletes one version of the imported material in `region`, or what the key holds when no ID tells versions apart. */
export async function deleteImportedKeyMaterial(
  endpoint: string,
  keyId: string,
  materialId: string | undefined,
  signal: AbortSignal,
  region?: string,
): Promise<void> {
  await sendKms(
    endpoint,
    MATERIAL_OPERATIONS.delete,
    (client, abortSignal) =>
      client.send(
        new DeleteImportedKeyMaterialCommand({
          KeyId: keyId,
          ...(materialId === undefined ? {} : { KeyMaterialId: materialId }),
        }),
        { abortSignal },
      ),
    signal,
    region,
  );
}

/** Whether the key's material is imported. */
export function isExternal(metadata: KeyMetadata): boolean {
  return metadata.Origin === 'EXTERNAL';
}

/** Whether KMS keeps records of the key's material. It refuses ALL_KEY_MATERIAL for imported material of other kinds. */
export function hasMaterialRecords(metadata: KeyMetadata): boolean {
  return isExternal(metadata) && metadata.KeySpec === 'SYMMETRIC_DEFAULT';
}

/** Whether the key is a multi-Region key that is not the primary, which takes no rotation write. */
export function isReplica(metadata: KeyMetadata): boolean {
  return metadata.MultiRegion === true && !isPrimary(metadata);
}

/**
 * Whether DescribeKey shows that the key holds imported material. Its state does not: a key can be Enabled without any.
 * A symmetric key names its current material; another kind only says how its material expires.
 */
export function holdsImportedMaterial(metadata: KeyMetadata): boolean {
  if (!isExternal(metadata)) return false;
  if (metadata.CurrentKeyMaterialId) return true;
  return !hasMaterialRecords(metadata) && metadata.ExpirationModel !== undefined;
}

/** Whether a key in `state` gives up its imported material. */
export function stateTakesMaterialDeletion(state: string | undefined): boolean {
  return state === 'Enabled' || state === 'Disabled';
}

/** Whether imported material of the key can be deleted now. */
export function takesMaterialDeletion(metadata: KeyMetadata): boolean {
  return stateTakesMaterialDeletion(metadata.KeyState) && holdsImportedMaterial(metadata);
}

/** A version of the key material that its ID tells apart. */
export type IdentifiedMaterial = KeyMaterial & { KeyMaterialId: string };

/**
 * The versions that can be deleted by ID: the imported current and non-current ones, each once. None for a key that
 * takes no deletion, and none when no record has an ID, which leaves the deletion to the key alone.
 */
export function deletableMaterials(metadata: KeyMetadata, materials: readonly KeyMaterial[]): IdentifiedMaterial[] {
  if (!takesMaterialDeletion(metadata) || !hasMaterialRecords(metadata)) return [];
  const versions = new Map<string, IdentifiedMaterial>();
  for (const material of materials) {
    const { KeyMaterialId: id, KeyMaterialState: state, ImportState } = material;
    if (!id || ImportState !== 'IMPORTED' || (state !== 'CURRENT' && state !== 'NON_CURRENT')) continue;
    if (!versions.has(id) || state === 'CURRENT') versions.set(id, { ...material, KeyMaterialId: id });
  }
  return [...versions.values()];
}

/** The IDs of the versions waiting for a rotation, without the one that is already current. */
export function pendingMaterialIds(metadata: KeyMetadata, materials: readonly KeyMaterial[]): string[] {
  const ids = materials.flatMap(({ KeyMaterialId: id, KeyMaterialState: state, ImportState }) =>
    id && state === 'PENDING_ROTATION' && ImportState !== 'PENDING_IMPORT' && id !== metadata.CurrentKeyMaterialId
      ? [id]
      : [],
  );
  return [...new Set(ids)];
}

/** The one version an on-demand rotation of imported material would make current, when the key takes the rotation. */
export function materialToRotateTo(metadata: KeyMetadata, materials: readonly KeyMaterial[]): string | undefined {
  if (!hasMaterialRecords(metadata) || isReplica(metadata)) return undefined;
  if (metadata.KeyState !== 'Enabled' || !metadata.CurrentKeyMaterialId) return undefined;
  const pending = pendingMaterialIds(metadata, materials);
  return pending.length === 1 ? pending[0] : undefined;
}

/**
 * Whether the rotation to `staged` is complete: it is the key's current material, its record says so, and the completed
 * rotations hold one of it that they did not hold in `before`.
 */
export function materialRotationConfirmed(
  staged: string,
  before: readonly RotationsListEntry[],
  now: { metadata: KeyMetadata; materials: readonly KeyMaterial[]; completed: readonly RotationsListEntry[] },
): boolean {
  const datesOf = (rotations: readonly RotationsListEntry[]) =>
    rotations.flatMap(({ KeyMaterialId, RotationDate }) =>
      KeyMaterialId === staged && RotationDate !== undefined ? [RotationDate.getTime()] : [],
    );
  const earlier = new Set(datesOf(before));
  return (
    now.metadata.CurrentKeyMaterialId === staged &&
    now.materials.some(
      ({ KeyMaterialId, KeyMaterialState }) => KeyMaterialId === staged && KeyMaterialState === 'CURRENT',
    ) &&
    datesOf(now.completed).some((date) => !earlier.has(date))
  );
}
