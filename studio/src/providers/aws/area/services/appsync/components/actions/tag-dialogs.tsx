import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import { useRef, useState } from 'react';

import { NameText } from '../../../../components/name-text';
import { checkTagRows, type TagRow } from '../../../../lib/tag-rows';
import { ActionDialog, type ActionDialogState } from './action-dialog';

export function SaveTagDialog({
  initial,
  tags,
  onConfirm,
  ...dialog
}: ActionDialogState & {
  initial: TagRow | undefined;
  tags: Record<string, string>;
  onConfirm: (tag: TagRow) => void;
}) {
  const [tag, setTag] = useState(initial ?? { key: '', value: '' });
  const [attempted, setAttempted] = useState(false);
  const keyInput = useRef<InputProps.Ref>(null);
  const valueInput = useRef<InputProps.Ref>(null);
  const duplicate = initial === undefined && Object.hasOwn(tags, tag.key) ? tag.key : undefined;
  const { errors, valueErrors } = checkTagRows([tag], duplicate, { blankRows: true, awsPrefix: true, lengths: true });
  const keyError = errors[0];
  const valueError = valueErrors[0];
  const blocked = dialog.blocked || (initial !== undefined && initial.value === tag.value);

  function handleSave() {
    if (blocked || dialog.pending) return;
    setAttempted(true);
    if (keyError !== undefined || valueError !== undefined) {
      (keyError !== undefined ? keyInput.current : valueInput.current)?.focus();
      return;
    }
    onConfirm(tag);
  }

  return (
    <ActionDialog
      {...dialog}
      header={initial ? 'Edit tag' : 'Add tag'}
      action="Save tag"
      blocked={blocked}
      onConfirm={handleSave}
    >
      <FormField label="Key" errorText={attempted ? keyError : undefined}>
        {initial ? (
          <NameText name={initial.key} none="Empty" />
        ) : (
          <Input
            ref={keyInput}
            value={tag.key}
            readOnly={dialog.pending}
            onChange={({ detail }) => setTag({ ...tag, key: detail.value })}
          />
        )}
      </FormField>
      <FormField label="Value - optional" errorText={attempted ? valueError : undefined}>
        <Input
          ref={valueInput}
          value={tag.value}
          readOnly={dialog.pending}
          onChange={({ detail }) => setTag({ ...tag, value: detail.value })}
        />
      </FormField>
    </ActionDialog>
  );
}

export function RemoveTagDialog({
  id,
  tagKey,
  onConfirm,
  ...dialog
}: ActionDialogState & { id: string; tagKey: string; onConfirm: () => void }) {
  return (
    <ActionDialog {...dialog} header="Remove tag?" action="Remove" onConfirm={onConfirm}>
      <KeyValuePairs
        columns={2}
        items={[
          { label: 'Key', value: <NameText name={tagKey} none="Empty" /> },
          { label: 'API ID', value: <NameText name={id} /> },
        ]}
      />
      <Box variant="p">This removes the tag from the API in your local emulator.</Box>
    </ActionDialog>
  );
}
