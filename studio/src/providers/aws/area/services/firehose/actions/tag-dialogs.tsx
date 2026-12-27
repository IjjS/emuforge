import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import { useRef, useState } from 'react';

import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { MAX_TAGS, type Tag } from '../../../components/tags';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { useTagStream, useUntagStream } from '../queries';
import { ActionDialog } from './action-dialog';

interface EditTagsDialogProps {
  name: string;
  /** The tags of the shown page as they were when the dialog opened. */
  saved: readonly Tag[];
  write: ReturnType<typeof useTagStream>;
  /** Why the stream takes no change now. */
  blocked: string | undefined;
  onAccepted: () => void;
  onDismiss: () => void;
}

/** Change the values of the shown tags and add others. Only what differs is sent, in the order shown. */
export function EditTagsDialog({ name, saved, write, blocked, onAccepted, onDismiss }: EditTagsDialogProps) {
  const [rows, setRows] = useState<readonly TagRow[]>(saved.length === 0 ? [{ key: '', value: '' }] : saved);
  const [tried, setTried] = useState(false);
  const inputs = useRef(new Map<string, InputProps.Ref>());
  const check = checkTagRows(rows, undefined, { awsPrefix: true, blankRows: true, lengths: true });
  const changed = rows.filter((row, at) => row.value !== saved[at]?.value);
  const { pending } = write;

  function handleSubmit() {
    setTried(true);
    const { firstInvalid } = check;
    if (firstInvalid === undefined) {
      write.submit(changed, (_, here) => here && onAccepted());
      return;
    }
    const part = check.errors[firstInvalid] === undefined ? 'value' : 'key';
    inputs.current.get(`${String(firstInvalid)}-${part}`)?.focus();
  }

  function field(row: TagRow, at: number, part: keyof TagRow, label: string) {
    const id = `${String(at)}-${part}`;
    return (
      <Input
        ref={(input) => {
          if (input === null) inputs.current.delete(id);
          else inputs.current.set(id, input);
        }}
        ariaLabel={label}
        value={row[part]}
        readOnly={pending || (part === 'key' && at < saved.length)}
        autoComplete={false}
        spellcheck={false}
        onChange={({ detail }) =>
          setRows(rows.map((each, index) => (index === at ? { ...each, [part]: detail.value } : each)))
        }
      />
    );
  }

  return (
    <ActionDialog
      size="large"
      header={
        <>
          Edit tags of <NameText name={name} />
        </>
      }
      action="Save tags"
      pendingText="Saving tags"
      write={write}
      blocked={blocked ?? (changed.length === 0 ? 'Add a tag or change a value to save.' : undefined)}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      <AttributeEditor
        items={rows}
        empty="No tags"
        addButtonText="Add tag"
        removeButtonText="Remove"
        removeButtonAriaLabel={(row) => `Remove row ${String(rows.indexOf(row) + 1)}`}
        disableAddButton={pending || rows.length >= MAX_TAGS}
        additionalInfo="Use up to 50 tags. Keys cannot start with aws:. A new tag replaces the value of a saved tag with the same key."
        isItemRemovable={(row) => !pending && rows.indexOf(row) >= saved.length}
        onAddButtonClick={() => setRows([...rows, { key: '', value: '' }])}
        onRemoveButtonClick={({ detail }) => setRows(rows.filter((_, at) => at !== detail.itemIndex))}
        definition={[
          {
            label: 'Key',
            control: (row, at) => field(row, at, 'key', `Key ${String(at + 1)}`),
            errorText: (_, at) => (tried ? check.errors[at] : undefined),
          },
          {
            label: 'Value - optional',
            control: (row, at) =>
              field(
                row,
                at,
                'value',
                at < saved.length ? `Value of ${nameIdentity(row.key)}` : `Value ${String(at + 1)}`,
              ),
            errorText: (_, at) => (tried ? check.valueErrors[at] : undefined),
          },
        ]}
      />
    </ActionDialog>
  );
}

interface RemoveTagsDialogProps {
  name: string;
  keys: readonly string[];
  write: ReturnType<typeof useUntagStream>;
  /** Why the stream takes no change now. */
  blocked: string | undefined;
  onAccepted: () => void;
  onDismiss: () => void;
}

export function RemoveTagsDialog({ name, keys, write, blocked, onAccepted, onDismiss }: RemoveTagsDialogProps) {
  return (
    <ActionDialog
      header="Remove tags"
      action="Remove tags"
      pendingText="Removing tags"
      write={write}
      blocked={blocked}
      onSubmit={() => write.submit(keys, (_, here) => here && onAccepted())}
      onDismiss={onDismiss}
    >
      <div>
        Remove the selected tags from <NameText name={name} /> in your local emulator?
      </div>
      <Box variant="div">
        <ul>
          {keys.map((key) => (
            <li key={key}>
              <NameText name={key} />
            </li>
          ))}
        </ul>
      </Box>
    </ActionDialog>
  );
}
