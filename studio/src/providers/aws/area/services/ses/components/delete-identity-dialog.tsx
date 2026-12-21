import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { NameText } from '../../../components/name-text';
import { deleteEmailIdentity, SETTINGS_OPERATIONS } from '../settings-api';
import { useSettingsWrite } from './settings';

export function DeleteIdentityDialog({
  name,
  endpoint,
  onDeleted,
  onUnavailable,
  onDismiss,
}: {
  name: string;
  endpoint: string | undefined;
  onDeleted: () => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}) {
  const [typed, setTyped] = useState('');
  const write = useSettingsWrite(
    endpoint,
    SETTINGS_OPERATIONS.delete,
    'Could not delete the email identity',
    onDeleted,
    onUnavailable,
  );
  const canConfirm = typed === 'delete' && !write.unavailable;

  function handleConfirm() {
    if (canConfirm) void write.run((origin, signal) => deleteEmailIdentity(origin, name, signal));
  }

  function handleDismiss() {
    if (!write.inFlight.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header="Delete email identity"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={write.pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={write.pending} disabled={!canConfirm} onClick={handleConfirm}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          Delete <NameText name={name} /> from your local emulator? This cannot be undone.
        </Box>
        {write.feedback}
        <FormField label="To confirm, type “delete” in the field.">
          <Input
            value={typed}
            readOnly={write.pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) handleConfirm();
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
