import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { FlashItem } from '../../../components/page-flash';

/** The state of the change a dialog confirms. */
export interface AddressDialogStatus {
  pending: boolean;
  failure: FlashItem | undefined;
  onDismiss: () => void;
}

interface AddressDialogProps extends AddressDialogStatus {
  header: string;
  action: string;
  /** What the dialog asks for is given. */
  ready?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}

/** The frame of the dialogs that change an address's association. */
export function AddressDialog({
  header,
  action,
  ready = true,
  pending,
  failure,
  onConfirm,
  onDismiss,
  children,
}: AddressDialogProps) {
  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close dialog"
      onDismiss={() => {
        if (!pending) onDismiss();
      }}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} disabled={!ready || pending} onClick={onConfirm}>
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {children}
        {failure !== undefined && (
          <DialogRefusal occurrence={failure}>
            <Alert type={failure.type} header={failure.header}>
              {failure.content}
            </Alert>
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
