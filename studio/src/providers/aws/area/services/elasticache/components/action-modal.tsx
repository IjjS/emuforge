import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';

export interface ActionDialogState {
  pending: boolean;
  blocked: boolean;
  feedback: ReactNode;
  onDismiss: () => void;
}

interface ActionModalProps extends ActionDialogState {
  header: ReactNode;
  action: string;
  onConfirm: () => void;
  children: ReactNode;
}

export function ActionModal({
  header,
  action,
  pending,
  blocked,
  feedback,
  onDismiss,
  onConfirm,
  children,
}: ActionModalProps) {
  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close dialog"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={blocked || pending} loading={pending} onClick={onConfirm}>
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

export function ReplicationGroup({ name }: { name: string | undefined }) {
  return name ? (
    <Box variant="span">
      Replication group <NameText name={name} />
    </Box>
  ) : null;
}
