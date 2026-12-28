import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useRef, useState, type ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { LINE_BREAK } from '../../../components/name-segment';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { holdsTagKey, type ResourceTag } from '../resource-tag-api';
import { RefusalAlert } from './db-snapshot-refusal';

interface DialogProps {
  /** The kind and the identifier of the resource. */
  target: ReactNode;
  pending: boolean;
  refusal: FlashItem | undefined;
  onDismiss: () => void;
}

interface FrameProps extends DialogProps {
  header: string;
  action: string;
  pendingText: string;
  /** Why there is nothing to send yet. */
  reason?: string | undefined;
  onSubmit: () => void;
  children: ReactNode;
}

function TagDialogFrame({
  header,
  action,
  pendingText,
  reason,
  pending,
  refusal,
  onSubmit,
  onDismiss,
  children,
}: Omit<FrameProps, 'target'>) {
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };
  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingText={pendingText}
              disabled={!pending && reason !== undefined}
              {...(reason === undefined ? {} : { disabledReason: reason })}
              onClick={onSubmit}
            >
              {action}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {refusal !== undefined && <RefusalAlert refusal={refusal} />}
        {children}
      </SpaceBetween>
    </AreaModal>
  );
}

interface SaveTagDialogProps extends DialogProps {
  /** The tags as last read, kept while they are read again: an added key is not one of them. */
  tags: readonly ResourceTag[];
  /** The tag whose value is edited, as last read; without it a tag is added. */
  edited?: ResourceTag | undefined;
  onSave: (tag: Required<ResourceTag>) => void;
}

/** "Add tag" and "Edit value". A key is fixed once it exists; a value is sent exactly as entered. */
export function SaveTagDialog({ target, tags, edited, pending, refusal, onSave, onDismiss }: SaveTagDialogProps) {
  const [newKey, setNewKey] = useState('');
  const start = edited === undefined ? '' : edited.value;
  // No value while the edited tag has none and none was entered.
  const [value, setValue] = useState(start);
  const [tried, setTried] = useState(false);
  const keyRef = useRef<InputProps.Ref>(null);

  const key = edited?.key ?? newKey;
  const unchanged = edited !== undefined && value === start;
  let keyError: string | undefined;
  if (key === '') {
    keyError = 'Enter a key.';
  } else if (edited === undefined && holdsTagKey(tags, key)) {
    keyError = 'This key is already used. Edit its value instead.';
  }

  const handleSubmit = () => {
    if (pending || unchanged || value === undefined) return;
    if (keyError === undefined) {
      onSave({ key, value });
    } else {
      setTried(true);
      keyRef.current?.focus();
    }
  };
  const handleKeyDown: NonNullable<InputProps['onKeyDown']> = ({ detail }) => {
    if (detail.key === 'Enter' && !detail.isComposing) handleSubmit();
  };
  const valueField = {
    value: value ?? '',
    readOnly: pending,
    autoComplete: false,
    spellcheck: false,
    onChange: ({ detail }: { detail: InputProps.ChangeDetail }) =>
      // Clearing the field of a tag without a value is no value again; the empty string has a control of its own.
      setValue(start === undefined && detail.value === '' ? undefined : detail.value),
  };

  return (
    <TagDialogFrame
      header={edited === undefined ? 'Add tag' : 'Edit value'}
      action={edited === undefined ? 'Add tag' : 'Save changes'}
      pendingText="Saving tag"
      reason={unchanged ? 'Change the value first.' : undefined}
      pending={pending}
      refusal={refusal}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      <Box variant="p">
        {edited === undefined ? (
          <>Add a tag to {target}.</>
        ) : (
          <>
            Edit the value of <NameText name={edited.key} /> on {target}.
          </>
        )}
      </Box>
      {edited === undefined && (
        <FormField label="Key" errorText={tried ? keyError : undefined}>
          <Input
            ref={keyRef}
            value={newKey}
            readOnly={pending}
            autoComplete={false}
            spellcheck={false}
            onChange={({ detail }) => setNewKey(detail.value)}
            onKeyDown={handleKeyDown}
          />
        </FormField>
      )}
      <SpaceBetween size="xs">
        <FormField
          label="Value"
          description={start === undefined ? 'No value returned.' : 'Leave blank to save an empty string.'}
        >
          {/* A one-line field would drop the line breaks of a value that holds them. */}
          {start !== undefined && LINE_BREAK.test(start) ? (
            <Textarea {...valueField} rows={3} />
          ) : (
            <Input {...valueField} disabled={start === undefined && value === ''} onKeyDown={handleKeyDown} />
          )}
        </FormField>
        {start === undefined && (
          <Checkbox
            checked={value === ''}
            description="Send an empty string."
            readOnly={pending}
            onChange={({ detail }) => setValue(detail.checked ? '' : undefined)}
          >
            Empty string
          </Checkbox>
        )}
      </SpaceBetween>
    </TagDialogFrame>
  );
}

/** "Remove tag" of one key, confirmed by naming the key and the resource. */
export function RemoveTagDialog({
  target,
  tagKey,
  onConfirm,
  ...frame
}: DialogProps & { tagKey: string; onConfirm: () => void }) {
  return (
    <TagDialogFrame
      {...frame}
      header="Remove tag"
      action="Remove tag"
      pendingText="Removing tag"
      onSubmit={() => {
        if (!frame.pending) onConfirm();
      }}
    >
      <Box variant="p">
        Remove tag <NameText name={tagKey} /> from {target}?
      </Box>
    </TagDialogFrame>
  );
}
