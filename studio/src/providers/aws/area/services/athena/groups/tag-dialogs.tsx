import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useRef, useState, type ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { DiscardDialog } from '../../../components/discard-dialog';
import { NameText } from '../../../components/name-text';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { useSaveTags, useUntagResource } from './queries';
import { unavailableReason } from './refusals';
import { LIST_TAGS_FOR_RESOURCE, tagChanges, type TagSaveResult } from './requests';
import { WriteRefusal } from './write-refusal';

const GUIDANCE =
  'A matching key replaces its saved value. Use 1 to 128 characters for a key, each key once, and up to 256 for a value.';

function Keys({ children, keys }: { children: ReactNode; keys: readonly string[] }) {
  return (
    <div>
      {children}
      <ul>
        {keys.map((key) => (
          <li key={key}>
            <NameText name={key} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Why a save was held back. Nothing was sent, and the lists of keys right below it say what it is about. */
function HeldNotice({ occurrence, hasChanges }: { occurrence: TagSaveResult; hasChanges: boolean }) {
  return (
    <DialogRefusal occurrence={occurrence}>
      {hasChanges ? (
        <Alert type="warning" header="Tags not saved yet">
          A key you entered is already saved with another value. Check the keys that get a new value, then save again.
        </Alert>
      ) : (
        <Alert type="info" header="Nothing to save">
          Every tag you entered is already saved with this value.
        </Alert>
      )}
    </DialogRefusal>
  );
}

interface AddTagsDialogProps {
  name: string;
  arn: string;
  /** The tags shown when the dialog opened. */
  saved: readonly TagRow[];
  write: ReturnType<typeof useSaveTags>;
  onAccepted: () => void;
  onDismiss: () => void;
}

/**
 * Adds tags and overwrites saved ones. A tag that is saved as entered is not sent. `saved` is one page, so a save
 * compares with every tag first, and is held back to warn of a key that only then turns out to be overwritten.
 */
export function AddTagsDialog({ name, arn, saved: shown, write, onAccepted, onDismiss }: AddTagsDialogProps) {
  const formId = useId();
  const field = useRef<TagsFieldRef>(null);
  const [rows, setRows] = useState<TagRow[]>([{ key: '', value: '' }]);
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saved, setSaved] = useState(shown);
  const [held, setHeld] = useState<TagSaveResult>();
  const { pending, failure } = write;
  const isUnsent = failure?.operation === LIST_TAGS_FOR_RESOURCE;
  const check = checkTagRows(rows, undefined, { blankRows: true, lengths: true });
  const { changed, replaced, unchanged } = tagChanges(saved, check.tags);
  const isValid = check.firstInvalid === undefined;
  const blocked =
    unavailableReason(failure) ??
    (rows.length === 0 || (isValid && changed.length === 0) ? 'Add a tag or change a value to save.' : undefined);

  const comparison = (replaced.length > 0 || unchanged.length > 0) && (
    <SpaceBetween size="m">
      {replaced.length > 0 && <Keys keys={replaced}>These keys get a new value:</Keys>}
      {unchanged.length > 0 && <Keys keys={unchanged}>These keys already have this value and are not sent:</Keys>}
    </SpaceBetween>
  );

  function handleSaved(result: TagSaveResult) {
    if (result.kind === 'sent') {
      onAccepted();
    } else {
      setSaved(result.saved);
      setHeld(result);
    }
  }

  function handleSubmit() {
    if (pending || blocked !== undefined) return;
    setTried(true);
    setHeld(undefined);
    if (check.firstInvalid === undefined) {
      write.submit({ arn, entered: check.tags, warned: replaced }, handleSaved);
    } else if (check.errors[check.firstInvalid] === undefined) {
      field.current?.focusValue(check.firstInvalid);
    } else {
      field.current?.focusKey(check.firstInvalid);
    }
  }

  function handleChange(next: TagRow[]) {
    setRows(next);
    setHeld(undefined);
  }

  function handleDismiss() {
    if (pending) return;
    if (rows.some(({ key, value }) => key !== '' || value !== '')) setAsking(true);
    else onDismiss();
  }

  return (
    <>
      <AreaModal
        visible={!asking}
        size="large"
        header={
          <>
            Add or overwrite tags of <NameText name={name} />
          </>
        }
        closeAriaLabel="Close dialog"
        onDismiss={handleDismiss}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" disabled={pending} onClick={handleDismiss}>
                Cancel
              </Button>
              <Button
                variant="primary"
                form={formId}
                formAction="submit"
                loading={pending}
                loadingText="Saving tags"
                disabled={!pending && blocked !== undefined}
                disabledReason={blocked}
              >
                Save tags
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <form
          id={formId}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            handleSubmit();
          }}
        >
          <SpaceBetween size="m">
            {failure !== undefined && (
              <WriteRefusal
                failure={failure}
                what={isUnsent ? 'Load tags' : 'Update tags'}
                hint={isUnsent ? 'Could not load tags to compare with, so nothing was saved.' : undefined}
                isUnsent={isUnsent}
              />
            )}
            {held !== undefined && <HeldNotice occurrence={held} hasChanges={changed.length > 0} />}
            {held !== undefined && comparison}
            <TagsField
              ref={field}
              header="Tags to save"
              numberRemoveButtons
              rows={rows}
              onChange={handleChange}
              errors={tried ? check.errors : undefined}
              valueErrors={tried ? check.valueErrors : undefined}
              readOnly={pending}
              guidance={GUIDANCE}
            />
            {held === undefined && comparison}
          </SpaceBetween>
        </form>
      </AreaModal>
      <DiscardDialog
        visible={asking}
        variant="dialog"
        onAnswer={(answer) => {
          setAsking(false);
          if (answer === 'discard') onDismiss();
        }}
      />
    </>
  );
}

interface RemoveTagsDialogProps {
  name: string;
  arn: string;
  keys: readonly string[];
  write: ReturnType<typeof useUntagResource>;
  onAccepted: () => void;
  onDismiss: () => void;
}

export function RemoveTagsDialog({ name, arn, keys, write, onAccepted, onDismiss }: RemoveTagsDialogProps) {
  const { pending, failure } = write;
  const refusal = failure && <WriteRefusal failure={failure} what="Remove tags" />;
  const isUnavailable = unavailableReason(failure) !== undefined;
  return (
    <ConfirmNameDialog
      visible
      header="Remove tags"
      body={
        <>
          Remove the selected tags from <NameText name={name} /> in the local emulator?
        </>
      }
      label={`Type ${name} to confirm.`}
      name={name}
      action="Remove tags"
      pending={pending}
      pendingText="Removing tags"
      unavailable={isUnavailable ? refusal : undefined}
      feedback={isUnavailable ? undefined : refusal}
      nameCopy={<Keys keys={keys}>Selected keys:</Keys>}
      onConfirm={() => write.submit({ arn, keys }, onAccepted)}
      onDismiss={onDismiss}
    />
  );
}
