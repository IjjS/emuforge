import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { AreaModal } from '../../../../components/area-modal';

export interface ActionDialogState {
  pending: boolean;
  blocked: boolean;
  feedback: ReactNode;
  onDismiss: () => void;
}

export function ActionDialog({
  pending,
  blocked,
  feedback,
  onDismiss,
  onConfirm,
  header,
  action,
  children,
}: ActionDialogState & {
  onConfirm: () => void;
  header: string;
  action: string;
  children: ReactNode;
}) {
  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween size="xs" direction="horizontal">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={blocked && !pending} loading={pending} onClick={onConfirm}>
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {feedback}
        {children}
      </SpaceBetween>
    </AreaModal>
  );
}
