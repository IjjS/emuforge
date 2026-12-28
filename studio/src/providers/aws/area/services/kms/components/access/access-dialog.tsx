import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useState, type ReactNode } from 'react';

import { AreaModal, type AreaModalProps } from '../../../../components/area-modal';

const DISCONNECTED = 'Not connected. Reconnect to submit.';
const RECOVERING = 'Not available yet. Check the status and fields of this dialog.';

export function AccessDialog({
  title,
  submitLabel,
  size,
  pending,
  disabled,
  disconnected = false,
  onDismiss,
  onSubmit,
  children,
}: {
  title: string;
  submitLabel: string;
  size?: AreaModalProps['size'];
  pending: boolean;
  disabled: boolean;
  /** Nothing can be submitted until the connection is back, which the footer says. */
  disconnected?: boolean;
  onDismiss: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  // A natively disabled button drops its focus to the body, where Escape does nothing. From a lost connection until the
  // submit can be used again, over the reads that a reconnection starts, a reason keeps it focusable.
  const [recovering, setRecovering] = useState(disconnected);
  const recovers = disconnected || (recovering && disabled);
  if (recovering !== recovers) setRecovering(recovers);
  const unavailable = !pending && (disabled || disconnected);

  function handleDismiss() {
    if (!pending) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={title}
      {...(size === undefined ? {} : { size })}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <>
          {/* Not a live region: what the dialog holds announces the lost connection. */}
          {unavailable && disconnected && (
            <Box textAlign="right" margin={{ bottom: 'xs' }}>
              <StatusIndicator type="warning">{DISCONNECTED}</StatusIndicator>
            </Box>
          )}
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" disabled={pending} onClick={handleDismiss}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={unavailable}
                {...(unavailable && recovers ? { disabledReason: disconnected ? DISCONNECTED : RECOVERING } : {})}
                loading={pending}
                onClick={onSubmit}
              >
                {submitLabel}
              </Button>
            </SpaceBetween>
          </Box>
        </>
      }
    >
      <SpaceBetween size="m">{children}</SpaceBetween>
    </AreaModal>
  );
}
