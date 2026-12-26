import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { DiscardDialog } from '../../../components/discard-dialog';
import type { FlashItem } from '../../../components/page-flash';
import { usePageFlash } from '../../../components/page-flash';
import { documentErrorText, documentTextForDisplay } from '../document-text';
import { failureOf, useUpdateTrustPolicy } from '../queries';
import { DocumentEditor } from './document-editor';
import { actionFailureItem } from './failures';
import { Quoted } from './quoted';
import { ROLE_MISSING_DRAFT, useRoleDraftDismiss } from './use-role-draft-dismiss';

// "Edit trust policy" of a role's tab "Trust relationships" (issue 535, task 4): the document as the tab shows it,
// edited as JSON text. Studio checks only that the text is one JSON value; "Save changes" sends one
// `UpdateAssumeRolePolicy` with the text as typed. A refusal stays in the dialog with what was typed; a success closes
// it, reports in the page's Flashbar, and the role is read again (`useUpdateTrustPolicy`). Closing it ("Cancel", Esc,
// "Close" or a click outside) once the text differs from what it opened with asks "Discard what you entered?" first.

export interface EditTrustPolicyDialogProps {
  /** The role's name. */
  role: string;
  /** The decoded document from the role read. */
  document: string;
  roleMissing?: boolean;
  /** The engine's origin. */
  engineOrigin: string | undefined;
  /** Called when the dialog closes: "Cancel", Esc, or a saved change. */
  onClose: () => void;
}

/** The dialog "Edit trust policy". While a save is in flight a second press sends nothing. */
export function EditTrustPolicyDialog({
  role,
  document,
  roleMissing = false,
  engineOrigin,
  onClose,
}: EditTrustPolicyDialogProps) {
  const [startText] = useState(() => documentTextForDisplay(document));
  const [text, setText] = useState(startText);
  // Once a save was tried, the document's error follows the text.
  const [checked, setChecked] = useState(false);
  const errorText = checked ? documentErrorText(text) : undefined;
  const [failure, setFailure] = useState<FlashItem>();
  const flash = usePageFlash();
  const update = useUpdateTrustPolicy(engineOrigin);
  const pending = update.isPending;

  const { asking, documentRef, handleDismiss, handleDiscardAnswer } = useRoleDraftDismiss(
    text !== startText,
    pending,
    onClose,
  );

  const handleSave = () => {
    if (pending || roleMissing) {
      return;
    }
    setChecked(true);
    if (documentErrorText(text) !== undefined) {
      return;
    }
    setFailure(undefined);
    update.mutate(
      { role, document: text },
      {
        onSuccess: () => {
          flash.show([{ type: 'success', content: <Quoted before="Trust policy of " name={role} after=" saved." /> }]);
          onClose();
        },
        onError: (error) => {
          setFailure(actionFailureItem(failureOf(error), `Saving the trust policy of ${role}`, engineOrigin));
        },
      },
    );
  };

  return (
    <>
      <AreaModal
        visible
        size="large"
        header="Edit trust policy"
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
                disabled={roleMissing}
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
          <DocumentEditor
            ref={documentRef}
            label="Trust policy"
            description="Who may assume this role, as one JSON value. It is sent as typed."
            errorText={errorText}
            value={text}
            onChange={setText}
            disabled={pending}
          />
          {roleMissing && <Alert type="warning">{ROLE_MISSING_DRAFT}</Alert>}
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
