import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { spaceScaledM, spaceScaledXs } from '@cloudscape-design/design-tokens';
import { useState, type ReactNode } from 'react';

import { AreaModal, type AreaModalProps } from '../../../../components/area-modal';
import { useClearOfFooter } from './use-clear-of-footer';

const DISCONNECTED = 'Not connected. Reconnect to submit.';
const RECOVERING = 'Not available yet. Check the status and fields of this dialog.';

const ROW = { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', rowGap: spaceScaledXs } as const;
/** Keeps the room of the reason while there is none, so that the footer does not grow over the field in use. */
const NOTE = { flex: '0 1 36ch', minBlockSize: '1lh', textAlign: 'end' } as const;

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

  const { content, contentEvents, footer } = useClearOfFooter();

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
        <div ref={footer} style={{ ...ROW, alignItems: 'center', columnGap: spaceScaledM }}>
          {/* Not a live region: the lost connection is announced where the page or the dialog's content says it. */}
          <div style={NOTE}>
            {unavailable && disconnected && <StatusIndicator type="warning">{DISCONNECTED}</StatusIndicator>}
          </div>
          {/* Without room for both, the submit is above Cancel, so its tooltip, which opens upwards, leaves Cancel free. */}
          <div style={{ ...ROW, flexWrap: 'wrap-reverse', columnGap: spaceScaledXs }}>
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
          </div>
        </div>
      }
    >
      <div ref={content} {...contentEvents}>
        <SpaceBetween size="m">{children}</SpaceBetween>
      </div>
    </AreaModal>
  );
}
