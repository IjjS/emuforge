import type { Tag } from '@aws-sdk/client-acm';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../../components/emulator-line';
import { nameIdentity } from '../../../../components/name-identity';
import { NameText } from '../../../../components/name-text';
import { MAX_TAGS, TAG_LIMIT_MESSAGE } from '../../../../components/tags';
import { ValueText } from '../../../../components/value-text';
import type { TagRow } from '../../../../lib/tag-rows';
import { useResourceRead } from '../queries';
import { AcmReadFailure } from '../read-failure';
import { heldRows, tagEdit, type ChangedTag } from './changes';
import { useDialogWrite } from './use-dialog-write';
import { WriteDialog } from './write-dialog';

/** The three tag operations of a kind of resource. */
export interface TagOperations {
  read: { operation: string; send: (endpoint: string, arn: string, signal: AbortSignal) => Promise<Tag[]> };
  save: {
    operation: string;
    send: (endpoint: string, arn: string, tags: readonly ChangedTag[], signal: AbortSignal) => Promise<void>;
  };
  remove: {
    operation: string;
    send: (endpoint: string, arn: string, key: string, signal: AbortSignal) => Promise<void>;
  };
}

interface TagDialogProps {
  arn: string;
  connection: AreaConnection;
  operations: TagOperations;
  unsupported: boolean;
  onUnsupported: (operation: string) => void;
  onChanged: () => void;
  onDismiss: () => void;
}

/** Edit the tags as they are when the dialog opens. A held key stays: only its value changes here. */
export function EditTagsDialog({
  arn,
  connection,
  operations,
  unsupported,
  onUnsupported,
  onChanged,
  onDismiss,
}: TagDialogProps) {
  const endpoint = connection.engineOrigin;
  const read = useResourceRead(endpoint, arn, operations.read.operation, operations.read.send);
  const { operation, send } = operations.save;
  const { write, run } = useDialogWrite({ operation, endpoint, unsupported, onUnsupported });
  const [edited, setEdited] = useState<readonly TagRow[]>();
  const [tried, setTried] = useState(false);
  const inputs = useRef(new Map<string, InputProps.Ref>());
  const held = heldRows(read.value ?? []);
  const rows = edited ?? held;
  const edit = tagEdit(held, rows);
  const atLimit = rows.length >= MAX_TAGS;

  function handleSubmit() {
    setTried(true);
    if (edit.firstInvalid !== undefined) {
      const part = edit.errors[edit.firstInvalid] === undefined ? 'value' : 'key';
      inputs.current.get(`${String(edit.firstInvalid)}-${part}`)?.focus();
      return;
    }
    void run((at, signal) => send(at, arn, edit.changed, signal), onChanged);
  }

  function field(row: TagRow, index: number, part: keyof TagRow, label: string) {
    const id = `${String(index)}-${part}`;
    return (
      <Input
        ref={(input) => {
          if (input === null) inputs.current.delete(id);
          else inputs.current.set(id, input);
        }}
        ariaLabel={label}
        value={row[part]}
        readOnly={write.pending || (part === 'key' && index < held.length)}
        autoComplete={false}
        spellcheck={false}
        onChange={({ detail }) =>
          setEdited(rows.map((each, at) => (at === index ? { ...each, [part]: detail.value } : each)))
        }
      />
    );
  }

  return (
    <WriteDialog
      header="Edit tags"
      action="Save tags"
      pendingText="Saving tags…"
      failedTitle="Could not update tags."
      write={write}
      notReady={read.value === undefined}
      blocked={
        edit.changed.length === 0 && edit.firstInvalid === undefined
          ? 'Add a tag or change a value to save.'
          : undefined
      }
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {read.failure !== undefined ? (
        <AcmReadFailure failure={read.failure} connection={connection} resource="tags" onRetry={read.refresh} />
      ) : read.value === undefined ? (
        <StatusIndicator type="loading">Loading tags…</StatusIndicator>
      ) : (
        <AttributeEditor
          items={rows}
          empty="No tags yet."
          addButtonText="Add tag"
          removeButtonText="Remove"
          removeButtonAriaLabel={(row) => `Remove row ${String(rows.indexOf(row) + 1)}`}
          disableAddButton={write.pending || atLimit}
          additionalInfo={atLimit ? TAG_LIMIT_MESSAGE : 'Remove a saved tag from the Tags table.'}
          isItemRemovable={(row) => !write.pending && rows.indexOf(row) >= held.length}
          onAddButtonClick={() => setEdited([...rows, { key: '', value: '' }])}
          onRemoveButtonClick={({ detail }) => setEdited(rows.filter((_, index) => index !== detail.itemIndex))}
          definition={[
            {
              label: 'Key',
              control: (row, index) => field(row, index, 'key', `Key ${String(index + 1)}`),
              errorText: (_, index) => (tried ? edit.errors[index] : undefined),
            },
            {
              label: 'Value - optional',
              control: (row, index) =>
                field(
                  row,
                  index,
                  'value',
                  index < held.length ? `Value of ${nameIdentity(row.key)}` : `Value ${String(index + 1)}`,
                ),
              errorText: (_, index) => (tried ? edit.valueErrors[index] : undefined),
            },
          ]}
        />
      )}
    </WriteDialog>
  );
}

export function RemoveTagDialog({
  arn,
  tagKey,
  connection,
  operations,
  unsupported,
  onUnsupported,
  onChanged,
  onDismiss,
}: TagDialogProps & { tagKey: string }) {
  const { operation, send } = operations.remove;
  const { write, run } = useDialogWrite({
    operation,
    endpoint: connection.engineOrigin,
    unsupported,
    onUnsupported,
  });
  return (
    <WriteDialog
      header="Remove tag"
      action="Remove tag"
      pendingText="Removing tag…"
      failedTitle="Could not remove the tag."
      write={write}
      onSubmit={() => void run((at, signal) => send(at, arn, tagKey, signal), onChanged)}
      onDismiss={onDismiss}
    >
      <div>
        Remove tag <NameText name={tagKey} /> from <ValueText kind="address" value={arn} /> in your local emulator?
      </div>
    </WriteDialog>
  );
}
