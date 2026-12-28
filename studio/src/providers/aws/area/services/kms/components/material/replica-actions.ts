import type { MaterialTarget, ReplicaImport } from '../../import-api';
import { IMPORT_MATERIAL } from './material-text';

export const NO_TARGET = 'No unique material target available.';

/** A decision that is an import. */
export type OfferedImport = Extract<ReplicaImport, { action: 'stage' | 'sync' | 'reimport' }>;
export type ReplicaAction = OfferedImport['action'];

export const REPLICA_ACTIONS: Readonly<Record<ReplicaAction, string>> = {
  stage: 'Stage replica material',
  sync: 'Sync replica material',
  reimport: IMPORT_MATERIAL,
};

/** The one import action of a replica: what it is called, and what it opens or why it opens nothing. */
export function importAction(
  decision: ReplicaImport | undefined,
  home: string,
): { label: string; action: ReplicaAction | undefined; reason?: string } {
  switch (decision?.action) {
    case 'stage':
    case 'sync':
    case 'reimport':
      return { label: REPLICA_ACTIONS[decision.action], action: decision.action };
    case 'wait':
      return {
        label: REPLICA_ACTIONS.stage,
        action: undefined,
        reason: `${decision.target.materialId} is already pending in ${home}.`,
      };
    default:
      return { label: IMPORT_MATERIAL, action: undefined };
  }
}

export const MATERIAL_DIFFERS = 'Differs from the primary';

/** Whether `action` was selected because the current material of the replica is not the primary's. */
export function materialDiffers(action: ReplicaAction | 'wait', { state }: MaterialTarget): boolean {
  return state === 'CURRENT' && (action === 'stage' || action === 'sync');
}

/** What an import for `target` does to the replica in `home`, and what comes after it. */
export function importGuidance(
  action: ReplicaAction | 'wait',
  { region, state }: MaterialTarget,
  home: string,
): string {
  switch (action) {
    case 'stage':
      return state === 'CURRENT'
        ? `The primary in ${region} uses other material. Stage its current material in ${home}, then sync the replica.`
        : `Stage the next material of the primary in ${region}, wrapped for ${home}, so both keys have it pending.`;
    case 'sync':
      return `Use the current material from ${region} wrapped for ${home}.`;
    case 'reimport':
      return `Both keys use this material. Import the same material, wrapped for ${home}, to change its expiration.`;
    case 'wait':
      return `The next material is pending in both Regions. Rotate the primary in ${region}, then sync this replica.`;
  }
}
