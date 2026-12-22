import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { TagEditor, type TagEditorRef } from '../../../components/tag-editor';
import { tagChanges, tagsToRecord, validateTags, type Tag, type TagRules } from '../../../components/tags';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { MACHINE_OPERATIONS, type TagWriteOperation } from '../machine-api';
import { useSaveMachineTags } from '../queries';

// "Manage tags" of a state machine on S3 (issue 86, requirement S3 and "The forms"; design task 6): the machine's tags
// in the area's tag editor, under the area's tag rules with a key starting `aws:` let through, as the emulator accepts
// it. "Save" sends `UntagResource` with the keys removed and `TagResource` with the tags added or changed, each only
// when it has something to send. A refusal of either stays in the dialog with that operation and the emulator's
// reason, what was entered kept; a 501 disables "Save", and the page keeps it so for the next opening.

/** Step Functions takes a key starting `aws:` (requirement, section 1). */
const RULES: TagRules = { allowAwsPrefix: true };

export const NOTHING_CHANGED = 'Nothing has changed.';

/** What the removed keys' partial save says when `TagResource` failed after `UntagResource` was sent. */
const PARTIAL = 'The removed tags were saved. The added and changed tags were not.';

interface ManageTagsDialogProps {
  endpoint: string;
  /** The machine's ARN, as the emulator gave it. */
  arn: string;
  /** The machine's tags as last read when the dialog was opened. */
  initialTags: Readonly<Record<string, string>>;
  /** The write that answered 501 on an earlier save, if any. */
  unavailable: TagWriteOperation | undefined;
  onUnavailable: (operation: TagWriteOperation) => void;
  onSaved: () => void;
  onDismiss: () => void;
}

interface SaveFailure {
  operation: TagWriteOperation;
  reason: RequestFailure;
  partial: boolean;
}

function rowsOf(tags: Readonly<Record<string, string>>): Tag[] {
  return Object.entries(tags).map(([key, value]) => ({ key, value }));
}

export function ManageTagsDialog({
  endpoint,
  arn,
  initialTags,
  unavailable,
  onUnavailable,
  onSaved,
  onDismiss,
}: ManageTagsDialogProps) {
  const pageSignal = usePageSignal();
  const save = useSaveMachineTags(endpoint);
  const busy = useRef(false);
  const editor = useRef<TagEditorRef>(null);
  const [opening] = useState(initialTags);
  const [draft, setDraft] = useState(() => rowsOf(initialTags));
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [unchanged, setUnchanged] = useState(false);
  const [failure, setFailure] = useState<SaveFailure>();

  const shown: SaveFailure | undefined =
    unavailable === undefined
      ? failure
      : { operation: unavailable, reason: { kind: 'not-implemented', operation: unavailable }, partial: false };
  const item = shown === undefined ? undefined : actionFailureItem(shown.reason, shown.operation, endpoint);
  const namesNoOperation =
    shown?.reason.kind === 'emulator-did-not-answer' || shown?.reason.kind === 'engine-did-not-answer';

  async function handleSave() {
    if (busy.current || unavailable !== undefined) return;
    setTried(true);
    setUnchanged(false);
    const validation = validateTags(draft, RULES);
    const firstInvalid = validation.rows.findIndex(({ key, value }) => key !== undefined || value !== undefined);
    if (firstInvalid >= 0) {
      editor.current?.focus(firstInvalid, validation.rows[firstInvalid]?.key === undefined ? 'value' : 'key');
      return;
    }
    if (validation.limit !== undefined) return;
    const changes = tagChanges(opening, tagsToRecord(draft));
    if (changes.remove.length === 0 && Object.keys(changes.put).length === 0) {
      setFailure(undefined);
      setUnchanged(true);
      return;
    }
    const signal = pageSignal();
    busy.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      await save(arn, changes, signal);
    } catch (error) {
      if (signal.aborted) return;
      const fallback = changes.remove.length > 0 ? MACHINE_OPERATIONS.untagResource : MACHINE_OPERATIONS.tagResource;
      const reason = failureOf(error, fallback);
      const operation: TagWriteOperation =
        reason.operation === MACHINE_OPERATIONS.tagResource ? MACHINE_OPERATIONS.tagResource : fallback;
      const partial = operation === MACHINE_OPERATIONS.tagResource && changes.remove.length > 0;
      setFailure({ operation, reason, partial });
      if (reason.kind === 'not-implemented') onUnavailable(operation);
      busy.current = false;
      setPending(false);
      return;
    }
    if (!signal.aborted) onSaved();
  }

  function handleDismiss() {
    if (!busy.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header="Manage tags"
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
              loading={pending}
              disabled={unavailable !== undefined}
              onClick={() => void handleSave()}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {item !== undefined && shown !== undefined && (
          <DialogRefusal occurrence={failure}>
            <Alert type={item.type} header={item.header}>
              {namesNoOperation && `${shown.operation} failed. `}
              {item.content}
              {shown.partial && <Box variant="p">{PARTIAL}</Box>}
            </Alert>
          </DialogRefusal>
        )}
        {unchanged && <Alert type="info">{NOTHING_CHANGED}</Alert>}
        <TagEditor
          ref={editor}
          tags={draft}
          errors={tried ? validateTags(draft, RULES) : undefined}
          disabled={pending}
          onChange={(next) => {
            setUnchanged(false);
            setDraft(next);
          }}
        />
      </SpaceBetween>
    </AreaModal>
  );
}
