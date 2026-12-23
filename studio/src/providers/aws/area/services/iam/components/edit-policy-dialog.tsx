import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import type { TextareaProps } from '@cloudscape-design/components/textarea';
import { useCallback, useRef, useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { documentErrorText, documentTextForDisplay } from '../document-text';
import { failureOf, useCreatePolicyVersion, useManagedPolicyDocument } from '../queries';
import { DocumentEditor } from './document-editor';
import { actionFailureItem } from './failures';
import { MissingPolicyMessage } from './missing-policy-message';
import { NOT_FOUND_TEXT, PolicyDocument } from './policy-document';

// "Edit" of a customer managed policy's document (issue 535, design "Task 6", point 3): the default version's document
// as the emulator returns it, in the area's modal. "Save changes" checks only that the text is one JSON value, then
// sends `CreatePolicyVersion` with `SetAsDefault`. A refusal (a sixth version, a malformed document) stays in the
// dialog with what was typed; the success closes it and is reported in the area's Flashbar. Leaving with a text that
// differs from the one the dialog opened with (Esc, X, a backdrop click, "Cancel") first asks the area's "Discard what
// you entered?", as "Create policy" does; only "Discard" closes.

export interface EditPolicyDialogProps {
  policy: { arn: string; name: string };
  connection: AreaConnection;
  versionCount?: number | undefined;
  policyMissing?: boolean;
  /** Called with the new version's id once the emulator saved it. */
  onSaved: (versionId: string) => void;
  /** Called when the dialog closes: "Cancel", Esc or X with nothing changed (or discarded), or a saved version. */
  onClose: () => void;
}

/** The result shown once a version is saved. */
function savedVersionText(name: string, versionId: string): string {
  return `${name} saved as version ${versionId}, now the default.`;
}

/** The dialog "Edit {name}". */
export function EditPolicyDialog({
  policy,
  connection,
  versionCount,
  policyMissing = false,
  onSaved,
  onClose,
}: EditPolicyDialogProps) {
  const flash = usePageFlash();
  const engineOrigin = connection.engineOrigin;
  const document = useManagedPolicyDocument({ endpoint: engineOrigin, arn: policy.arn, enabled: true });
  const save = useCreatePolicyVersion(engineOrigin);
  const pending = save.isPending;

  // The text as typed, from the document as read once it arrives.
  // `start` is the text the dialog opened with, which "Discard what you entered?" compares against.
  const [text, setText] = useState<string>();
  const [start, setStart] = useState<string>();
  const { read } = document;
  if (text === undefined && read !== undefined && read.kind !== 'not-found' && !document.loading && !document.failure) {
    const initialText = read.kind === 'found' ? documentTextForDisplay(read.text) : '';
    setText(initialText);
    setStart(initialText);
  }
  const [checked, setChecked] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const errorText = checked && text !== undefined ? documentErrorText(text) : undefined;
  const changed = text !== start;

  const [asking, setAsking] = useState(false);
  const restoreDocumentFocus = useRef(false);
  const documentRef = useCallback((field: TextareaProps.Ref | null) => {
    if (field === null || !restoreDocumentFocus.current) return;
    // The editor opens again inside a portal whose focus lock first focuses its Close button.
    const frame = requestAnimationFrame(() => {
      restoreDocumentFocus.current = false;
      field.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const handleDismiss = () => {
    if (pending) {
      return;
    }
    if (changed) {
      setAsking(true);
      return;
    }
    onClose();
  };
  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    if (answer === 'discard') {
      onClose();
      return;
    }
    restoreDocumentFocus.current = true;
    setAsking(false);
  };

  const handleSave = () => {
    if (pending || policyMissing || text === undefined || !changed) {
      return;
    }
    setChecked(true);
    if (documentErrorText(text) !== undefined) {
      return;
    }
    setFailure(undefined);
    save.mutate(
      { arn: policy.arn, document: text },
      {
        onSuccess: (versionId) => {
          flash.show([{ type: 'success', content: savedVersionText(policy.name, versionId) }]);
          onSaved(versionId);
          onClose();
        },
        onError: (error) => {
          setFailure(actionFailureItem(failureOf(error), 'Saving the policy', engineOrigin));
        },
      },
    );
  };

  return (
    <>
      <AreaModal
        visible={!asking}
        size="large"
        header={`Edit ${policy.name}`}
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
                disabled={pending || policyMissing || !changed}
                loading={pending}
                loadingText="Saving changes"
                onClick={handleSave}
              >
                Save changes
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          {text !== undefined ? (
            <DocumentEditor
              ref={documentRef}
              label="Policy document"
              description="Saving creates a new version and makes it the default."
              errorText={errorText}
              value={text}
              onChange={setText}
              disabled={pending}
            />
          ) : policyMissing || (read?.kind === 'not-found' && !document.loading && !document.failure) ? (
            <SpaceBetween size="xxs">
              <Box variant="strong" color="inherit">
                {NOT_FOUND_TEXT}
              </Box>
              <MissingPolicyMessage arn={policy.arn} />
            </SpaceBetween>
          ) : (
            <PolicyDocument source={{ kind: 'query', query: document }} connection={connection} />
          )}
          {policyMissing ? (
            <Alert type="warning">This policy no longer exists. You can’t save these changes.</Alert>
          ) : (
            versionCount === 5 && (
              <Alert type="warning">
                This policy has 5 versions. Delete a non-default version before saving changes.
              </Alert>
            )
          )}
          {failure !== undefined && (
            <DialogRefusal occurrence={failure}>
              <Alert type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            </DialogRefusal>
          )}
        </SpaceBetween>
      </AreaModal>
      {asking && <DiscardDialog visible variant="dialog" onAnswer={handleDiscardAnswer} />}
    </>
  );
}
