import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText, type ValueKind } from '../../../components/value-text';
import type { Snapshot } from '../snapshot-api';
import { volumeSizeText } from '../volume-format';

interface SnapshotDeleteDialogProps {
  snapshot: Snapshot;
  pending: boolean;
  failure: FlashItem | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function SnapshotDeleteDialog({ snapshot, pending, failure, onConfirm, onDismiss }: SnapshotDeleteDialogProps) {
  const { id, volumeId, size, description } = snapshot;
  // What tells this snapshot from another, each only when the emulator returned it.
  const details: { label: string; kind: ValueKind; value: string | undefined }[] = [
    { label: 'Description', kind: 'text', value: description },
    { label: 'Size', kind: 'fixed', value: volumeSizeText(size) },
    { label: 'Source volume ID', kind: 'name', value: volumeId },
  ];
  return (
    <ConfirmDialog
      visible
      header="Delete snapshot?"
      body={
        <>
          <ValueText kind="name" value={id} /> is deleted from the local emulator. This cannot be undone.
          {details.map(
            ({ label, kind, value }) =>
              value !== undefined && (
                <Box key={label} variant="span" display="block" margin={{ top: 'xxs' }}>
                  {label}: <ValueText kind={kind} value={value} />
                </Box>
              ),
          )}
          {failure !== undefined && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <DialogRefusal as="span" occurrence={failure}>
                <StatusIndicator type="error">{failure.header}</StatusIndicator> {failure.content}
              </DialogRefusal>
            </Box>
          )}
        </>
      }
      word={id}
      action="Delete snapshot"
      pending={pending}
      pendingText="Deleting snapshot"
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
