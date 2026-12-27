import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useState, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../../lib/aws/request';
import { AreaModal } from '../../../../components/area-modal';
import { DialogRefusal } from '../../../../components/dialog-refusal';
import { actionFailureItem, CodeAndMessage } from '../../../../components/failure-states';
import type { DialogWrite } from './use-dialog-write';

function Refusal({ failure, title }: { failure: RequestFailure; title: string }) {
  const { operation } = failure;
  const item = actionFailureItem(failure, operation, undefined);
  let content: ReactNode;
  switch (failure.kind) {
    case 'not-implemented':
      return (
        <Alert type="info" header={item.header}>
          {item.content}
        </Alert>
      );
    case 'access-denied':
      content = <>Access denied. {item.content}</>;
      break;
    case 'engine-did-not-answer':
      content = `${operation} failed. The EmuForge engine did not answer. Reconnect to the engine and retry.`;
      break;
    case 'emulator-did-not-answer':
      content = `${operation} failed. The emulator did not answer. Start the local emulator and retry. ${failure.message}`;
      break;
    case 'other':
      content = (
        <>
          {operation} failed. <CodeAndMessage code={failure.code} message={refusalMessage(failure)} />
        </>
      );
      break;
  }
  return (
    <Alert type="error" header={title}>
      {content}
    </Alert>
  );
}

interface WriteDialogProps {
  header: string;
  action: string;
  pendingText: string;
  /** The heading of a refusal, as in "Could not update tags." */
  failedTitle: string;
  write: DialogWrite;
  /** Why there is nothing to send yet. The button says so and keeps focus. */
  blocked?: string | undefined;
  /** What the dialog needs is not read, or says the action does not apply. */
  notReady?: boolean;
  /** The word to type before a loss that cannot be undone. */
  word?: string;
  cancelText?: string;
  onSubmit: () => void;
  onDismiss: () => void;
  children: ReactNode;
}

/** A dialog that sends one write, showing its refusal in place with what was entered. */
export function WriteDialog({
  header,
  action,
  pendingText,
  failedTitle,
  write,
  blocked,
  notReady = false,
  word,
  cancelText = 'Cancel',
  onSubmit,
  onDismiss,
  children,
}: WriteDialogProps) {
  const formId = useId();
  const [typed, setTyped] = useState('');
  const { pending, unsupported, failure, operation } = write;
  const reason = unsupported ? `${operation} is not implemented by the emulator.` : blocked;
  const unready = notReady || (word !== undefined && typed !== word);

  function handleDismiss() {
    if (!pending) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={header}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              {cancelText}
            </Button>
            <Button
              variant="primary"
              form={formId}
              formAction="submit"
              loading={pending}
              loadingText={pendingText}
              disabled={!pending && (unready || reason !== undefined)}
              disabledReason={notReady ? undefined : reason}
            >
              {action}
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
          if (!pending && !unready && reason === undefined) onSubmit();
        }}
      >
        <SpaceBetween size="m">
          {failure !== undefined && (
            <DialogRefusal occurrence={failure}>
              <Refusal failure={failure} title={failedTitle} />
            </DialogRefusal>
          )}
          {children}
          {word !== undefined && !notReady && (
            <FormField label={`To confirm, type “${word}” in the field.`}>
              <Input
                value={typed}
                placeholder={word}
                readOnly={pending}
                autoComplete={false}
                spellcheck={false}
                onChange={({ detail }) => setTyped(detail.value)}
              />
            </FormField>
          )}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
