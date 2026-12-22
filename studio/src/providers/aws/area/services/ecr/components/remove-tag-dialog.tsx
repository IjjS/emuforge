import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState } from 'react';

import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { NameText } from '../../../components/name-text';
import type { FlashItem } from '../../../components/page-flash';
import { ValueText } from '../../../components/value-text';

interface RemoveTagDialogProps {
  digest: string;
  tag: string;
  onlyTag: boolean;
  pending: boolean;
  unavailable: boolean;
  feedback?: FlashItem | undefined;
  onConfirm: () => void;
  onDismiss: () => void;
}

export function RemoveTagDialog({
  digest,
  tag,
  onlyTag,
  pending,
  unavailable,
  feedback,
  onConfirm,
  onDismiss,
}: RemoveTagDialogProps) {
  const [typed, setTyped] = useState('');
  const canConfirm = !pending && !unavailable && (!onlyTag || typed === 'delete');

  function handleConfirm() {
    if (canConfirm) onConfirm();
  }

  function handleDismiss() {
    if (!pending) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={
        <>
          Remove tag <NameText name={tag} />?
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
            <Button variant="primary" disabled={!canConfirm && !pending} loading={pending} onClick={handleConfirm}>
              Remove tag
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          The tag is removed from image <ValueText kind="name" value={digest} /> in your local emulator.{' '}
          {onlyTag
            ? "It is the image's only tag, so the image is deleted with it. This cannot be undone."
            : 'The image keeps its other tags.'}
        </Box>
        {feedback && (
          <DialogRefusal occurrence={feedback}>
            <Alert type={feedback.type} header={feedback.header}>
              {feedback.content}
            </Alert>
          </DialogRefusal>
        )}
        {onlyTag && (
          <FormField label="To confirm, type delete.">
            <Input
              value={typed}
              readOnly={pending}
              autoComplete={false}
              spellcheck={false}
              onChange={({ detail }) => setTyped(detail.value)}
              onKeyDown={({ detail }) => {
                if (detail.key === 'Enter' && !detail.isComposing) handleConfirm();
              }}
            />
          </FormField>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
