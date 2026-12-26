import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { CopyValue } from '../../../components/copy-value';
import { DateText, NONE } from '../activity/parts';
import { IDENTITY_COLUMNS } from '../detail/columns';
import type { RegistrationReceipt } from '../requests/clusters';

interface DismissDialogProps {
  visible: boolean;
  onCancel: () => void;
  onDismiss: () => void;
}

/** Asked before the only copy of the activation code goes. It names neither value. */
function DismissDialog({ visible, onCancel, onDismiss }: DismissDialogProps) {
  return (
    <AreaModal
      visible={visible}
      header="Dismiss activation details?"
      closeAriaLabel="Close dialog"
      onDismiss={onCancel}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="primary" onClick={onDismiss}>
              Dismiss
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      The activation code cannot be shown again after this. The registration stays.
    </AreaModal>
  );
}

/** The activation details of the registration that led here. Hiding keeps them, dismissing drops them for good. */
export function ActivationReceipt({ receipt, onDismiss }: { receipt: RegistrationReceipt; onDismiss: () => void }) {
  const [shown, setShown] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="The activation code is returned only at registration. Save it before leaving this page."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setShown(!shown)}>
                {shown ? 'Hide activation details' : 'Show activation details'}
              </Button>
              <Button variant="link" onClick={() => setConfirming(true)}>
                Dismiss activation details
              </Button>
            </SpaceBetween>
          }
        >
          Activation details
        </Header>
      }
    >
      <KeyValuePairs
        {...IDENTITY_COLUMNS}
        items={[
          {
            label: 'Activation ID',
            value: shown ? (
              <CopyValue label="Activation ID" kind="name" value={receipt.activationId} none={NONE} />
            ) : (
              'Hidden'
            ),
          },
          {
            label: 'Activation code',
            value: shown ? (
              <CopyValue label="Activation code" kind="name" value={receipt.activationCode} none={NONE} />
            ) : (
              'Hidden'
            ),
          },
          { label: 'Activation expires', value: <DateText date={receipt.activationExpiry} /> },
        ]}
      />
      <DismissDialog visible={confirming} onCancel={() => setConfirming(false)} onDismiss={onDismiss} />
    </Container>
  );
}
