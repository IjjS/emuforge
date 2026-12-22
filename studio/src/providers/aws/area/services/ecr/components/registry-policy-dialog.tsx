import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type ReactNode } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { DocumentField } from '../../../components/document-field';
import type { FlashItem } from '../../../components/page-flash';

export type RegistryPolicyDialogState = { kind: 'create' | 'edit'; initial?: string } | { kind: 'delete' };

export type RegistryPolicyWrite = { kind: 'save'; policyText: string } | { kind: 'delete' };

const POLICY_LIMIT = 10_240;

interface RegistryPolicyDialogProps {
  dialog: RegistryPolicyDialogState;
  pending: boolean;
  unavailable: string | undefined;
  feedback: FlashItem | undefined;
  readStatus: ReactNode;
  onDismiss: () => void;
  onWrite: (write: RegistryPolicyWrite) => void;
}

export function RegistryPolicyDialog({
  dialog,
  pending,
  unavailable,
  feedback,
  readStatus,
  onDismiss,
  onWrite,
}: RegistryPolicyDialogProps) {
  const [draft, setDraft] = useState<string>();
  const deleting = dialog.kind === 'delete';
  const initial = deleting ? '' : dialog.initial;
  const text = draft ?? initial ?? '';
  const tooLong = text.length > POLICY_LIMIT;
  const canSubmit =
    !pending &&
    unavailable === undefined &&
    (deleting ? text === 'delete' : initial !== undefined && text !== initial && text !== '' && !tooLong);
  const header = deleting
    ? 'Delete registry policy?'
    : dialog.kind === 'create'
      ? 'Create registry policy'
      : 'Edit registry policy';

  function handleSubmit() {
    if (!canSubmit) return;
    onWrite(deleting ? { kind: 'delete' } : { kind: 'save', policyText: text });
  }

  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={!canSubmit}
              disabledReason={unavailable}
              onClick={handleSubmit}
            >
              {deleting ? 'Delete' : 'Save changes'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {feedback && (
          <DialogRefusal occurrence={feedback}>
            <Alert type={feedback.type} header={feedback.header}>
              {feedback.content}
            </Alert>
          </DialogRefusal>
        )}
        {deleting ? (
          <>
            <Box variant="p">This deletes the registry policy from your local emulator. This cannot be undone.</Box>
            <FormField label="To confirm, type delete.">
              <Input
                value={text}
                readOnly={pending}
                autoComplete={false}
                spellcheck={false}
                onChange={({ detail }) => setDraft(detail.value)}
                onKeyDown={({ detail }) => {
                  if (detail.key === 'Enter' && !detail.isComposing) handleSubmit();
                }}
              />
            </FormField>
          </>
        ) : initial === undefined ? (
          readStatus
        ) : (
          <DocumentField
            label="Registry policy"
            description="At most 10,240 characters. Enter the registry policy as JSON."
            errorText={tooLong ? 'The registry policy must be at most 10,240 characters.' : undefined}
            value={text}
            onChange={setDraft}
            disabled={pending}
            rows={12}
          />
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
