import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Box from '@cloudscape-design/components/box';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { nameIdentity } from '../../../components/name-identity';
import { NameText } from '../../../components/name-text';
import { tagChanges, tagsToRecord } from '../../../components/tags';
import type { TagRow } from '../../../lib/tag-rows';
import { useClusterTags, type EksWrite } from '../queries';
import { EksReadFailure } from '../requests/read-failure';
import type { ClusterTags } from '../requests/tags';
import { ActionDialog } from './action-dialog';
import { checkTags } from './models';

interface EditTagsDialogProps {
  connection: AreaConnection;
  arn: string;
  write: Pick<EksWrite<ClusterTags, void>, 'pending' | 'failure'>;
  /** The changed and new pairs alone. */
  onSave: (tags: ClusterTags) => void;
  onDismiss: () => void;
}

/** Edit the tags as they are when the dialog opens. A saved key stays: only its value changes here. */
export function EditTagsDialog({ connection, arn, write, onSave, onDismiss }: EditTagsDialogProps) {
  const read = useClusterTags(connection.engineOrigin, arn);
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map());
  const [added, setAdded] = useState<readonly TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const keys = useRef(new Map<number, InputProps.Ref>());

  const saved = Object.entries(read.value ?? {});
  const rows = [...saved.map(([key, value]) => ({ key, value: values.get(key) ?? value })), ...added];
  const check = checkTags(rows);
  const changed = tagChanges(read.value ?? {}, tagsToRecord(check.tags)).put;

  let blocked: string | undefined;
  if (read.value === undefined) blocked = 'The tags are not loaded.';
  else if (added.length === 0 && Object.keys(changed).length === 0) blocked = 'Add a tag or change a value to save.';

  function handleSubmit() {
    setTried(true);
    if (check.firstInvalid === undefined) onSave(changed);
    else keys.current.get(check.firstInvalid)?.focus();
  }

  function changeAdded(index: number, changes: Partial<TagRow>) {
    setAdded((current) => current.map((row, at) => (at === index - saved.length ? { ...row, ...changes } : row)));
  }

  return (
    <ActionDialog
      header="Edit tags"
      action="Save tags"
      pendingText="Saving tags"
      failedTitle="Could not save the tags."
      write={write}
      blocked={blocked}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {read.failure !== undefined ? (
        <EksReadFailure failure={read.failure} connection={connection} resource="tags" onRetry={read.refresh} />
      ) : read.value === undefined ? (
        <StatusIndicator type="loading">Loading tags</StatusIndicator>
      ) : (
        <AttributeEditor
          items={rows}
          empty="No tags"
          addButtonText="Add tag"
          removeButtonText="Remove"
          removeButtonAriaLabel={(row) => `Remove row ${String(rows.indexOf(row) + 1)}`}
          disableAddButton={write.pending}
          additionalInfo={saved.length > 0 ? 'To remove a saved tag, select it in the Tags table.' : undefined}
          isItemRemovable={(row) => !write.pending && rows.indexOf(row) >= saved.length}
          onAddButtonClick={() => setAdded((current) => [...current, { key: '', value: '' }])}
          onRemoveButtonClick={({ detail }) =>
            setAdded((current) => current.filter((_, index) => index !== detail.itemIndex - saved.length))
          }
          definition={[
            {
              label: 'Key',
              control: (row, index) => (
                <Input
                  ref={(input) => {
                    if (input === null) keys.current.delete(index);
                    else keys.current.set(index, input);
                  }}
                  ariaLabel={`Key ${String(index + 1)}`}
                  value={row.key}
                  readOnly={write.pending || index < saved.length}
                  autoComplete={false}
                  spellcheck={false}
                  onChange={({ detail }) => changeAdded(index, { key: detail.value })}
                />
              ),
              errorText: (_, index) => (tried ? check.errors[index] : undefined),
            },
            {
              label: 'Value - optional',
              control: (row, index) => (
                <Input
                  ariaLabel={index < saved.length ? `Value of ${nameIdentity(row.key)}` : `Value ${String(index + 1)}`}
                  value={row.value}
                  readOnly={write.pending}
                  autoComplete={false}
                  spellcheck={false}
                  onChange={({ detail }) => {
                    if (index < saved.length) setValues((current) => new Map(current).set(row.key, detail.value));
                    else changeAdded(index, { value: detail.value });
                  }}
                />
              ),
            },
          ]}
        />
      )}
    </ActionDialog>
  );
}

interface RemoveTagsDialogProps {
  name: string;
  keys: readonly string[];
  write: Pick<EksWrite<readonly string[], void>, 'pending' | 'failure'>;
  onRemove: () => void;
  onDismiss: () => void;
}

export function RemoveTagsDialog({ name, keys, write, onRemove, onDismiss }: RemoveTagsDialogProps) {
  return (
    <ActionDialog
      header="Remove tags"
      action="Remove tags"
      pendingText="Removing tags"
      failedTitle="Could not remove the tags."
      write={write}
      onSubmit={onRemove}
      onDismiss={onDismiss}
    >
      <div>
        Remove {keys.length === 1 ? 'this tag' : 'these tags'} from <NameText name={name} /> in your local emulator?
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
