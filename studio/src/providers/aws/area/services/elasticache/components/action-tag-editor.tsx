import type { Tag } from '@aws-sdk/client-elasticache';
import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import { useState } from 'react';

import { NameText } from '../../../components/name-text';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import { hasTagKey } from '../actions-api';
import { ActionModal, type ActionDialogState } from './action-modal';

interface ActionTagEditorProps extends ActionDialogState {
  editing: boolean;
  initial: TagRow;
  tags: readonly Tag[];
  onConfirm: (tag: TagRow) => void;
}

export function ActionTagEditor({ editing, initial, tags, onConfirm, ...dialog }: ActionTagEditorProps) {
  const [tag, setTag] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const validation = checkTagRows([tag], undefined, { blankRows: true });

  return (
    <ActionModal
      {...dialog}
      header={
        editing ? (
          <>
            Edit tag <NameText name={initial.key} />
          </>
        ) : (
          'Add tag'
        )
      }
      action="Save tag"
      onConfirm={() => {
        setAttempted(true);
        if (!dialog.blocked && !dialog.pending && validation.firstInvalid === undefined) onConfirm(tag);
      }}
    >
      {!editing && (
        <FormField label="Key" errorText={attempted ? validation.errors[0] : undefined}>
          <Input
            value={tag.key}
            readOnly={dialog.pending}
            onChange={({ detail }) => setTag({ ...tag, key: detail.value })}
          />
        </FormField>
      )}
      {(editing || hasTagKey(tags, tag.key)) && (
        <Box>
          Replace the value for <NameText name={tag.key} />
        </Box>
      )}
      <FormField label="Value - optional">
        <Input
          value={tag.value}
          readOnly={dialog.pending}
          onChange={({ detail }) => setTag({ ...tag, value: detail.value })}
        />
      </FormField>
    </ActionModal>
  );
}
