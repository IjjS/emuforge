import Box from '@cloudscape-design/components/box';
import StatusIndicator from '@cloudscape-design/components/status-indicator';

import { ConfirmDialog } from '../../../components/confirm-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { ValueText } from '../../../components/value-text';
import type { AddressDialogStatus } from './address-dialog';

interface AddressReleaseDialogProps extends AddressDialogStatus {
  publicIp: string | undefined;
  allocationId: string;
  onConfirm: () => void;
}

export function AddressReleaseDialog({
  publicIp,
  allocationId,
  pending,
  failure,
  onConfirm,
  onDismiss,
}: AddressReleaseDialogProps) {
  return (
    <ConfirmDialog
      visible
      header="Release address?"
      body={
        <>
          Releasing <ValueText kind="fixed" value={publicIp} none="this address" /> gives it up for good. Type{' '}
          <ValueText kind="name" value={allocationId} /> to confirm.
          {failure !== undefined && (
            <Box variant="span" display="block" margin={{ top: 's' }}>
              <DialogRefusal as="span" occurrence={failure}>
                <StatusIndicator type="error">{failure.header}</StatusIndicator> {failure.content}
              </DialogRefusal>
            </Box>
          )}
        </>
      }
      word={allocationId}
      action="Release address"
      pending={pending}
      onConfirm={onConfirm}
      onDismiss={onDismiss}
    />
  );
}
