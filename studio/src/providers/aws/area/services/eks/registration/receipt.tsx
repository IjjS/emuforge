import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { CopyValue } from '../../../components/copy-value';
import { DateText, NONE } from '../activity/parts';
import type { RegistrationReceipt } from '../requests/clusters';

/** The activation details of the registration that led here. Hiding keeps them, dismissing drops them for good. */
export function ActivationReceipt({ receipt, onDismiss }: { receipt: RegistrationReceipt; onDismiss: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="The activation code is returned only at registration. Save it before leaving this page."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={onDismiss}>
                Dismiss activation details
              </Button>
              <Button onClick={() => setShown(!shown)}>
                {shown ? 'Hide activation details' : 'Show activation details'}
              </Button>
            </SpaceBetween>
          }
        >
          Activation details
        </Header>
      }
    >
      <KeyValuePairs
        columns={3}
        minColumnWidth={200}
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
    </Container>
  );
}
