import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';

interface SnapshotDeleteDialogProps {
  id: string;
  pending: boolean;
  failure: FlashItem | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function SnapshotDeleteDialog({ id, pending, failure, onConfirm, onDismiss }: SnapshotDeleteDialogProps) {
  return (
    <ConfirmDialog
      visible
      header="Delete snapshot?"
      body={
        <>
          <ValueText kind="name" value={id} /> is deleted from the local emulator. This cannot be undone.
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
