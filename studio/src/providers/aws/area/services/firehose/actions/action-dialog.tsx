import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal, type AreaModalProps } from '../../../components/area-modal';
import { WriteFailure } from './write-failure';
import { unavailableReason } from './unavailable-reason';

interface ActionDialogProps {
  header: ReactNode;
  action: string;
  pendingText: string;
  write: { pending: boolean; failure: RequestFailure | undefined };
  /** Why nothing can be sent now. */
  blocked?: string | undefined;
  /** What to do when no answer came, where the usual advice does not fit. */
  lost?: string | undefined;
  dismissText?: string;
  size?: NonNullable<AreaModalProps['size']>;
  onSubmit: () => void;
  onDismiss: () => void;
  children: ReactNode;
}

/** A dialog that sends one write. It stays open while the write is pending and keeps what was entered on a failure. */
export function ActionDialog({
  header,
  action,
  pendingText,
  write: { pending, failure },
  blocked,
  lost,
  dismissText = 'Cancel',
  size = 'medium',
  onSubmit,
  onDismiss,
  children,
}: ActionDialogProps) {
  const formId = useId();
  const reason = unavailableReason(failure) ?? blocked;

  function handleDismiss() {
    if (!pending) onDismiss();
  }

  return (
    <AreaModal
      visible
      size={size}
      header={header}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              {dismissText}
            </Button>
            <Button
              variant="primary"
              form={formId}
              formAction="submit"
              loading={pending}
              loadingText={pendingText}
              disabled={!pending && reason !== undefined}
              disabledReason={reason}
            >
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending && reason === undefined) onSubmit();
        }}
      >
        <SpaceBetween size="m">
          {failure !== undefined && <WriteFailure failure={failure} lost={lost} />}
          {children}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
