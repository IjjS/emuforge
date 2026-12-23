import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import { useState } from 'react';

import { NameText } from '../../../../components/name-text';
import { ApiName } from '../read-value';
import { ActionDialog, type ActionDialogState } from './action-dialog';

export function DeleteApiDialog({
  id,
  name,
  onConfirm,
  ...dialog
}: ActionDialogState & { id: string; name: string | undefined; onConfirm: () => void }) {
  const [typed, setTyped] = useState('');
  const blocked = dialog.blocked || typed !== 'delete';

  function handleConfirm() {
    if (!blocked && !dialog.pending) onConfirm();
  }

  return (
    <ActionDialog {...dialog} header="Delete GraphQL API?" action="Delete" blocked={blocked} onConfirm={handleConfirm}>
      <KeyValuePairs
        columns={2}
        items={[
          { label: 'API name', value: <ApiName name={name} /> },
          { label: 'API ID', value: <NameText name={id} /> },
        ]}
      />
      <Box variant="p">
        This removes the API from your local emulator. You can no longer read its resources through this API.
      </Box>
      <FormField label="Type delete to confirm.">
        <Input
          value={typed}
          readOnly={dialog.pending}
          autoComplete={false}
          spellcheck={false}
          onChange={({ detail }) => setTyped(detail.value)}
          onKeyDown={({ detail }) => {
            if (detail.key === 'Enter' && !detail.isComposing) handleConfirm();
          }}
        />
      </FormField>
    </ActionDialog>
  );
}
