import { ImportKeyMaterialCommand, type ExpirationModelType, type KeyMetadata } from '@aws-sdk/client-kms';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { sendKms } from './api';
import {
  hasMaterialRecords,
  isReplica,
  pendingMaterialIds,
  type IdentifiedMaterial,
  type KeyMaterial,
} from './material-api';
import { promotionConfirmed, relatedKeys, type RelatedKey } from './replica-api';

// The import of key material that was wrapped outside Studio. The import token and the wrapped material go from the
// two files into one request and nowhere else: an answer gives back identifiers alone, and a failure only its kind,
// because the emulator's own text could repeat what was sent.

export const IMPORT_KEY_MATERIAL = 'ImportKeyMaterial';

export const IMPORT_NOT_IMPLEMENTED = `${IMPORT_KEY_MATERIAL} — Not implemented by the emulator`;
export const IMPORT_ACCESS_DENIED = `Access denied for ${IMPORT_KEY_MATERIAL}.`;
const CHECK_INPUTS = 'Check the files, key and Region.';
export const IMPORT_FAILED = `${IMPORT_KEY_MATERIAL} failed. ${CHECK_INPUTS}`;

/** The bytes of the two prepared files. */
export interface PreparedPackage {
  importToken: Uint8Array;
  wrappedMaterial: Uint8Array;
}

export type MaterialExpiry =
  | { model: Extract<ExpirationModelType, 'KEY_MATERIAL_DOES_NOT_EXPIRE'> }
  | { model: Extract<ExpirationModelType, 'KEY_MATERIAL_EXPIRES'>; validTo: Date };

/** What the package is imported as. */
export type ImportTarget =
  /** No import type: a first import, a recovery, or the same material again. */
  | { mode: 'default' }
  /** The first version, or another one that waits for a rotation. */
  | { mode: 'new'; description: string }
  /** A version there is, by its ID. No description leaves the one it has. */
  | { mode: 'existing'; materialId: string; description?: string | undefined };

export type ImportMode = ImportTarget['mode'];

/** What an accepted import returned. Only a symmetric key's answer names the material. */
export interface ImportedMaterial {
  keyId: string | undefined;
  materialId: string | undefined;
}

/** The kind of `failure` in fixed words, without the text or the code that was returned. */
function withoutReturnedText({ kind }: RequestFailure): RequestFailure {
  const operation = IMPORT_KEY_MATERIAL;
  switch (kind) {
    case 'not-implemented':
    case 'engine-did-not-answer':
      return { kind, operation };
    case 'access-denied':
      return { kind, operation, message: IMPORT_ACCESS_DENIED };
    case 'emulator-did-not-answer':
      return { kind, operation, message: '' };
    case 'other':
      return { kind, operation, code: CHECK_INPUTS };
  }
}

/** An import that failed for no reason Studio can name, such as a file that can no longer be read. */
export function importFailed(): RequestError {
  return new RequestError({ kind: 'other', operation: IMPORT_KEY_MATERIAL, code: CHECK_INPUTS });
}

function targetInput(target: ImportTarget) {
  switch (target.mode) {
    case 'default':
      return {};
    case 'new':
      return {
        ImportType: 'NEW_KEY_MATERIAL',
        ...(target.description === '' ? {} : { KeyMaterialDescription: target.description }),
      } as const;
    case 'existing':
      return {
        ImportType: 'EXISTING_KEY_MATERIAL',
        KeyMaterialId: target.materialId,
        ...(target.description === undefined ? {} : { KeyMaterialDescription: target.description }),
      } as const;
  }
}

/** Imports the prepared package into the key in `region`, once. */
export async function importKeyMaterial(
  endpoint: string,
  keyId: string,
  prepared: PreparedPackage,
  target: ImportTarget,
  expiry: MaterialExpiry,
  signal: AbortSignal,
  region?: string,
): Promise<ImportedMaterial> {
  try {
    const { KeyId, KeyMaterialId } = await sendKms(
      endpoint,
      IMPORT_KEY_MATERIAL,
      (client, abortSignal) =>
        client.send(
          new ImportKeyMaterialCommand({
            KeyId: keyId,
            ImportToken: prepared.importToken,
            EncryptedKeyMaterial: prepared.wrappedMaterial,
            ExpirationModel: expiry.model,
            ...(expiry.model === 'KEY_MATERIAL_EXPIRES' ? { ValidTo: expiry.validTo } : {}),
            ...targetInput(target),
          }),
          { abortSignal },
        ),
      signal,
      region,
    );
    return { keyId: KeyId, materialId: KeyMaterialId };
  } catch (error) {
    signal.throwIfAborted();
    throw error instanceof RequestError ? new RequestError(withoutReturnedText(error.failure)) : importFailed();
  }
}

const DESCRIPTION_LIMIT = 256;

export const MATERIAL_DESCRIPTION_RULE = `Up to ${String(DESCRIPTION_LIMIT)} characters: letters, digits, spaces and : / _ . -`;

/**
 * What is wrong with a description as it would be sent. The emulator refuses an empty one, so a version keeps `held`
 * until it gets another: there is no request that takes a description away.
 */
export function materialDescriptionError(description: string, held: string): string | undefined {
  if (description === held) return undefined;
  if (description === '') return 'A description can be replaced but not removed. Enter another one.';
  return description.length <= DESCRIPTION_LIMIT && /^[A-Za-z0-9 \t:/_.-]*$/.test(description)
    ? undefined
    : MATERIAL_DESCRIPTION_RULE;
}

/** Whether the emulator imports material of the key's spec. It answers 501 for every ML-DSA and ML-KEM key. */
export function importsKeySpec({ KeySpec }: KeyMetadata): boolean {
  return !/^ML_(?:DSA|KEM)_/.test(KeySpec ?? '');
}

/**
 * Whether the key is an Enabled symmetric replica. Which version it takes is for its primary to say, so its description
 * alone never decides on an import: `replicaImport` does, from both keys.
 */
export function takesPrimaryMaterial(metadata: KeyMetadata): boolean {
  return metadata.KeyState === 'Enabled' && isReplica(metadata) && hasMaterialRecords(metadata);
}

/** Why the key's own description lets it take no import now, `undefined` when it does. */
export function importRefusal(metadata: KeyMetadata): string | undefined {
  if (!importsKeySpec(metadata)) return `${IMPORT_NOT_IMPLEMENTED}.`;
  const { KeyState: state } = metadata;
  if (state !== 'PendingImport' && state !== 'Enabled') {
    return `The key must be PendingImport or Enabled. It is ${state ?? 'in an unknown state'}.`;
  }
  if (takesPrimaryMaterial(metadata)) {
    return 'An Enabled symmetric replica takes only the material its primary selects.';
  }
  return undefined;
}

/** The versions an import can update by ID, each once. One whose material is gone takes a default import instead. */
export function updatableMaterials(materials: readonly KeyMaterial[]): IdentifiedMaterial[] {
  const versions = new Map<string, IdentifiedMaterial>();
  for (const material of materials) {
    const { KeyMaterialId: id, KeyMaterialState: state, ImportState } = material;
    if (!id || ImportState === 'PENDING_IMPORT') continue;
    if (!versions.has(id) || state === 'CURRENT') versions.set(id, { ...material, KeyMaterialId: id });
  }
  return [...versions.values()];
}

/** What a package can be imported as. Only a symmetric key that is no replica tells its versions apart. */
export function importModes(metadata: KeyMetadata, materials: readonly KeyMaterial[]): readonly ImportMode[] {
  if (!hasMaterialRecords(metadata) || isReplica(metadata)) return ['default'];
  return metadata.KeyState === 'Enabled' && updatableMaterials(materials).length > 0
    ? ['default', 'new', 'existing']
    : ['default', 'new'];
}

/** A key and every record of its material, read in its own Region. */
export interface RegionalMaterial {
  metadata: KeyMetadata;
  materials: readonly KeyMaterial[];
}

/** The one version of the primary that an import into its replica is about. */
export interface MaterialTarget {
  /** The Region of the primary. */
  region: string;
  materialId: string;
  /** What the version is on the primary. */
  state: 'CURRENT' | 'PENDING_ROTATION';
}

/** What an Enabled symmetric replica takes now. Only the first three are imports, and never two of them at once. */
export type ReplicaImport =
  /** New material for the target, in place of the other pending versions `displaced`. */
  | { action: 'stage'; target: MaterialTarget; displaced: readonly string[] }
  /** A default import of the target, which the primary uses and the replica has pending. */
  | { action: 'sync'; target: MaterialTarget }
  /** A default import of the material both keys use, with nothing else pending. */
  | { action: 'reimport'; target: MaterialTarget }
  /** The primary's next version is pending on the replica too, so the next step is the primary's. */
  | { action: 'wait'; target: MaterialTarget }
  | { action: 'none'; reason: string };

/** The primary that `metadata` names, `undefined` when it names none. */
export function primaryOf(metadata: KeyMetadata): RelatedKey | undefined {
  return relatedKeys(metadata).find(({ role }) => role === 'primary');
}

/** The IDs of the CURRENT records, each once, and `undefined` for one without an ID. */
function currentRecordIds(materials: readonly KeyMaterial[]): (string | undefined)[] {
  const current = materials.filter(({ KeyMaterialState }) => KeyMaterialState === 'CURRENT');
  return [...new Set(current.map(({ KeyMaterialId }) => KeyMaterialId))];
}

/** Whether a version waits for a rotation that no ID tells apart. */
function hasUnnamedPending(materials: readonly KeyMaterial[]): boolean {
  return materials.some(
    ({ KeyMaterialId, KeyMaterialState, ImportState }) =>
      !KeyMaterialId && KeyMaterialState === 'PENDING_ROTATION' && ImportState !== 'PENDING_IMPORT',
  );
}

const noTarget = (reason: string): ReplicaImport => ({ action: 'none', reason });

/**
 * The one import `replica` takes, from a complete and fresh read of both keys. The primary's current version comes
 * before its pending one, and evidence that is missing, disagrees or names several versions selects nothing.
 */
export function replicaImport(replica: RegionalMaterial, primary: RegionalMaterial): ReplicaImport {
  // The keys as they are after a promotion of `primary`: both Enabled, each naming the other in its role.
  if (!promotionConfirmed(replica.metadata, primary.metadata)) {
    return noTarget('Both keys must be Enabled and name each other as primary and replica.');
  }
  if (!hasMaterialRecords(replica.metadata) || !hasMaterialRecords(primary.metadata)) {
    return noTarget('Both keys must be symmetric with imported material.');
  }
  const region = primaryOf(primary.metadata)?.region;
  const used = primary.metadata.CurrentKeyMaterialId;
  const held = replica.metadata.CurrentKeyMaterialId;
  if (region === undefined || !used || !held) return noTarget('Both keys must return a current material ID.');
  const [listed, ...others] = currentRecordIds(primary.materials);
  if (listed !== used || others.length > 0) {
    return noTarget('The material records of the primary do not agree with its current material ID.');
  }
  if (hasUnnamedPending(replica.materials)) return noTarget('This replica lists pending material without an ID.');

  const waiting = pendingMaterialIds(replica.metadata, replica.materials);
  const current: MaterialTarget = { region, materialId: used, state: 'CURRENT' };
  if (held !== used) {
    return waiting.includes(used)
      ? { action: 'sync', target: current }
      : { action: 'stage', target: current, displaced: waiting };
  }
  if (hasUnnamedPending(primary.materials)) return noTarget('The primary lists pending material without an ID.');
  const [next, ...more] = pendingMaterialIds(primary.metadata, primary.materials);
  if (more.length > 0) return noTarget('The primary lists more than one pending version.');
  if (next === undefined) {
    return waiting.length === 0
      ? { action: 'reimport', target: current }
      : noTarget('This replica lists pending material that the primary does not.');
  }
  const target: MaterialTarget = { region, materialId: next, state: 'PENDING_ROTATION' };
  return waiting.includes(next) ? { action: 'wait', target } : { action: 'stage', target, displaced: waiting };
}

/** Whether the version `target` is still the one the primary selects and is pending on the replica. */
export function stagingConfirmed(target: MaterialTarget, replica: RegionalMaterial, primary: RegionalMaterial) {
  const now = replicaImport(replica, primary);
  return (
    (now.action === 'wait' || now.action === 'sync') &&
    now.target.materialId === target.materialId &&
    now.target.region === target.region
  );
}

/** The current material the replica shares with its primary, `undefined` while they differ or one returns none. */
export function syncedMaterial(replica: RegionalMaterial, primary: RegionalMaterial): string | undefined {
  const { CurrentKeyMaterialId: held } = replica.metadata;
  const same = held !== undefined && held === primary.metadata.CurrentKeyMaterialId;
  return same && promotionConfirmed(replica.metadata, primary.metadata) ? held : undefined;
}
