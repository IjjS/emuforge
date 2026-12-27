import type { QueryClient } from '@tanstack/react-query';

import type { ChoiceSource } from '../../components/use-paged-choices';
import { useTokenListing, type TokenListing } from '../../components/use-token-listing';
import { EC2_KEY, EC2_KEYS } from './queries';
import { listSnapshots, SNAPSHOT_OPERATIONS, type Snapshot } from './snapshot-api';
import { listVolumes, VOLUME_OPERATIONS, type Volume, type VolumeAttachment } from './volume-api';
import { volumeSizeText } from './volume-format';
import { volumeSnapshotChoices } from './volume-queries';

export const SNAPSHOT_KEYS = {
  list: [...EC2_KEY, 'snapshots'],
};

export function useSnapshotListing(endpoint: string | undefined): TokenListing<Snapshot> {
  return useTokenListing({
    key: SNAPSHOT_KEYS.list,
    endpoint,
    operation: SNAPSHOT_OPERATIONS.describeSnapshots,
    read: listSnapshots,
  });
}

/**
 * Reads the snapshot list and the snapshot choices of the forms again. Call it after handing over or showing the
 * result of a write that adds or removes snapshots.
 */
export function invalidateSnapshots(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: SNAPSHOT_KEYS.list });
  void client.invalidateQueries({ queryKey: volumeSnapshotChoices(undefined).key });
}

/** The instance and the device of an attachment, whichever of them was returned. */
function attachmentText({ instanceId, device }: VolumeAttachment): string {
  return [instanceId, device].filter(Boolean).join(' ');
}

/** The volumes a snapshot can be taken of. Volumes alike in size, state and zone differ in what they are attached to. */
export function snapshotVolumeChoices(endpoint: string | undefined): ChoiceSource<Volume> {
  return {
    key: EC2_KEYS.choices('snapshot-volumes'),
    endpoint,
    operation: VOLUME_OPERATIONS.describeVolumes,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listVolumes(at, token, signal),
    optionOf: ({ id, size, state, zone, attachments }) => {
      const attached = attachments.map(attachmentText).filter(Boolean);
      return {
        value: id,
        label: id,
        description: [volumeSizeText(size), state, zone].filter(Boolean).join(' · '),
        // Tags, because the closed field cuts a long description and wraps its tags.
        ...(attached.length > 0 && { tags: attached }),
      };
    },
  };
}
