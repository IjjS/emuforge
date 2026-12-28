import type { KeyMetadata } from '@aws-sdk/client-kms';

import { failureOf } from '../../../../components/use-token-listing';
import {
  importFailed,
  importKeyMaterial,
  IMPORT_KEY_MATERIAL,
  primaryOf,
  stagingConfirmed,
  syncedMaterial,
  type ImportTarget,
  type MaterialExpiry,
  type MaterialTarget,
  type PreparedPackage,
} from '../../import-api';
import {
  deleteImportedKeyMaterial,
  hasMaterialRecords,
  listAllKeyMaterials,
  MATERIAL_OPERATIONS,
  materialRotationConfirmed,
} from '../../material-api';
import { readParticipants, type KeyChange, type Participant, type Readback } from '../../reconcile';
import { changeKeyRotation, getKeyRotationStatus, listAllKeyRotations, ROTATION_OPERATIONS } from '../../rotation-api';
import type { KeyPlace } from '../replicas/regional-change';
import { readReplicaPair, type ReplicaReading } from './use-replica-material';

/** An accepted import into a replica, and the primary's version it was meant for. */
export interface SelectedImport {
  action: 'stage' | 'sync';
  target: MaterialTarget;
}

/** The regional key whose material a change is about, and how the page follows it. */
export interface MaterialPlace {
  source: Participant;
  /** The Region of `source` by name. */
  home: string;
  /** Reads the material records and the rotations the page shows again, from their first page. */
  refresh: () => void;
  observeRelated: KeyPlace['observeRelated'];
  /** Holds an accepted import whose complete readback did not show its material, or takes an earlier one away. */
  holdUnverified: (selected: SelectedImport | undefined) => void;
}

/**
 * Reads the key with DescribeKey beside what `also` reads, and judges the two together. A key that is missing or could
 * not be described leaves the change unverified at once, whatever the other reads would say and however long they take.
 */
async function readWithKey<T>(
  endpoint: string,
  { source, home }: MaterialPlace,
  signal: AbortSignal,
  also: Promise<T>,
  judge: (metadata: KeyMetadata, answer: T) => Readback,
): Promise<Readback> {
  const other = also.then(
    (answer) => ({ answer }),
    (error: unknown) => ({ failure: failureOf(error, MATERIAL_OPERATIONS.list) }),
  );
  const described: { metadata?: KeyMetadata } = {};
  const readback = await readParticipants(endpoint, [source], signal, (metadata) => {
    described.metadata = metadata;
    return { outcome: 'pending' };
  });
  if (described.metadata === undefined) return readback;
  const settled = await other;
  signal.throwIfAborted();
  if ('failure' in settled) {
    const { failure } = settled;
    return { outcome: 'unverified', reads: [{ operation: failure.operation, region: home, failure }] };
  }
  return judge(described.metadata, settled.answer);
}

/**
 * Reads the key and its records once after a write that says nothing of its effect. What the write left behind is for
 * the reads to say, so the result names the state returned and claims nothing of the material.
 */
function readState(place: MaterialPlace, metadata: KeyMetadata, accepted: () => string): KeyChange['read'] {
  const { keyId, region } = place.source;
  const records = hasMaterialRecords(metadata);
  return (endpoint, signal) =>
    readWithKey(
      endpoint,
      place,
      signal,
      records ? listAllKeyMaterials(endpoint, keyId, signal, region) : Promise.resolve([]),
      ({ KeyState }) => ({
        outcome: 'confirmed',
        message: `${accepted()} KMS returns the key as ${KeyState ?? 'having no state'}.`,
      }),
    );
}

/** DeleteImportedKeyMaterial of one version, or of the key alone. The key can stay Enabled or wait for an import. */
export function deletionChange(
  place: MaterialPlace,
  metadata: KeyMetadata,
  configuration: string,
  materialId: string | undefined,
): KeyChange {
  const { keyId, region } = place.source;
  const requested = 'Material deletion requested.';
  return {
    operation: MATERIAL_OPERATIONS.delete,
    configuration,
    requested,
    regions: [region],
    send: (endpoint, signal) => deleteImportedKeyMaterial(endpoint, keyId, materialId, signal, region),
    read: readState(place, metadata, () => requested),
    refresh: place.refresh,
  };
}

/** The two files prepared outside Studio, as they were chosen. */
export interface PackageFiles {
  importToken: File;
  wrappedMaterial: File;
}

async function readPackage({ importToken, wrappedMaterial }: PackageFiles): Promise<PreparedPackage> {
  try {
    const [token, material] = await Promise.all([importToken.arrayBuffer(), wrappedMaterial.arrayBuffer()]);
    return { importToken: new Uint8Array(token), wrappedMaterial: new Uint8Array(material) };
  } catch {
    throw importFailed();
  }
}

/** What is imported, and until when it is valid. */
export interface ImportSettings {
  target: ImportTarget;
  expiry: MaterialExpiry;
}

/**
 * ImportKeyMaterial of one prepared package. An accepted change is kept for its readback, so sending it lets go of
 * the files: neither the readback nor a retry of it can reach them. `readback` is told what to say of the acceptance.
 */
function packageChange(
  { source, refresh, holdUnverified }: MaterialPlace,
  configuration: string,
  { target, expiry }: ImportSettings,
  files: PackageFiles,
  readback: (accepted: () => string) => KeyChange['read'],
): KeyChange {
  const { keyId, region } = source;
  const requested = 'Import requested.';
  let unsent: PackageFiles | undefined = files;
  let returnedId: string | undefined;
  return {
    operation: IMPORT_KEY_MATERIAL,
    configuration,
    requested,
    regions: [region],
    send: async (endpoint, signal) => {
      const taken = unsent;
      unsent = undefined;
      if (taken === undefined) throw importFailed();
      const prepared = await readPackage(taken);
      const { materialId } = await importKeyMaterial(endpoint, keyId, prepared, target, expiry, signal, region);
      returnedId = materialId;
      holdUnverified(undefined);
    },
    read: readback(() =>
      returnedId === undefined ? requested : `${requested} KMS returned material ID ${returnedId}.`,
    ),
    refresh,
  };
}

/** An import that this key alone decides on and shows. */
export function importChange(
  place: MaterialPlace,
  metadata: KeyMetadata,
  configuration: string,
  settings: ImportSettings,
  files: PackageFiles,
): KeyChange {
  return packageChange(place, configuration, settings, files, (accepted) => readState(place, metadata, accepted));
}

/** What a complete `reading` confirms of `selected`, `undefined` when it does not. */
export function confirmedImport({ action, target }: SelectedImport, reading: ReplicaReading): string | undefined {
  if (reading.outcome !== 'complete' || reading.primary === undefined) return undefined;
  const { replica, primary } = reading;
  if (action === 'stage') {
    return stagingConfirmed(target, replica, primary)
      ? `Material ${target.materialId} is pending on this replica.`
      : undefined;
  }
  const shared = syncedMaterial(replica, primary);
  return shared === undefined ? undefined : `This replica and its primary now use material ${shared}.`;
}

/**
 * An import into an Enabled symmetric replica, read back from both keys. A complete reading ends the change whatever it
 * shows, so the next import is decided from it. An import for `selected` that it does not confirm is held on the page.
 */
export function replicaImportChange(
  place: MaterialPlace,
  metadata: KeyMetadata,
  configuration: string,
  settings: ImportSettings,
  files: PackageFiles,
  selected: SelectedImport | undefined,
): KeyChange {
  return packageChange(place, configuration, settings, files, (accepted) => async (endpoint, signal) => {
    const reading = await readReplicaPair(endpoint, place, primaryOf(metadata), signal);
    if (reading.outcome === 'incomplete') return { outcome: 'unverified', reads: reading.reads };
    if (selected === undefined) {
      const { KeyState } = reading.replica.metadata;
      return {
        outcome: 'confirmed',
        message: `${accepted()} KMS returns the key as ${KeyState ?? 'having no state'}.`,
      };
    }
    const confirmed = confirmedImport(selected, reading);
    if (confirmed === undefined) place.holdUnverified(selected);
    return { outcome: 'confirmed', message: confirmed === undefined ? accepted() : `${accepted()} ${confirmed}` };
  });
}

/** The 501 of a rotation is about imported material alone. */
export const MATERIAL_ROTATION = {
  operation: ROTATION_OPERATIONS.rotate,
  configuration: 'EXTERNAL',
} as const;

/** RotateKeyOnDemand to the version `staged`, complete only when it is current and a completed rotation says so. */
export function rotationChange(
  place: MaterialPlace,
  staged: string,
  before: Parameters<typeof materialRotationConfirmed>[1],
): KeyChange {
  const { keyId, region } = place.source;
  return {
    ...MATERIAL_ROTATION,
    requested: 'On-demand rotation requested.',
    regions: [region],
    send: (endpoint, signal) => changeKeyRotation(endpoint, keyId, 'rotate', signal, region),
    read: (endpoint, signal) =>
      readWithKey(
        endpoint,
        place,
        signal,
        Promise.all([
          listAllKeyMaterials(endpoint, keyId, signal, region),
          listAllKeyRotations(endpoint, keyId, signal, region),
          getKeyRotationStatus(endpoint, keyId, signal, region),
        ]),
        (metadata, [materials, completed]) => {
          if (materialRotationConfirmed(staged, before, { metadata, materials, completed })) {
            return {
              outcome: 'confirmed',
              message: `On-demand rotation completed. The current material is ${staged}.`,
            };
          }
          const current = metadata.CurrentKeyMaterialId;
          return {
            outcome: 'pending',
            observed:
              current === staged
                ? 'The staged material is current. Its completed rotation is not listed yet.'
                : `The current material is ${current ?? 'not returned'}.`,
          };
        },
      ),
    refresh: place.refresh,
  };
}
