import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';
import { unavailableReason } from './unavailable-reason';

function Refusal({ failure, title }: { failure: RequestFailure; title: string }) {
  const { operation } = failure;
  let content: ReactNode;
  switch (failure.kind) {
    case 'not-implemented':
      return (
        <Alert type="info" header="Not implemented by the emulator">
          The emulator answered 501 Not Implemented for {operation}.
        </Alert>
      );
    case 'access-denied':
      content = `Access denied. ${operation} was refused: ${failure.message}`;
      break;
    case 'engine-did-not-answer':
      content = `${operation} failed. The engine is not answering. Start the engine and retry.`;
      break;
    case 'emulator-did-not-answer':
      content = `${operation} failed. The emulator is not answering. Check the emulator and retry. ${failure.message}`;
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

interface ActionDialogProps {
  header: string;
  action: string;
  pendingText: string;
  /** The heading of a refusal, as in "Could not save the tags." */
  failedTitle: string;
  write: { pending: boolean; failure: RequestFailure | undefined };
  /** Why there is nothing to send yet. */
  blocked?: string | undefined;
  onSubmit: () => void;
  onDismiss: () => void;
  children: ReactNode;
}

/** A dialog that sends one write. It stays open while the write is pending, and keeps what was entered on a refusal. */
export function ActionDialog({
  header,
  action,
  pendingText,
  failedTitle,
  write: { pending, failure },
  blocked,
  onSubmit,
  onDismiss,
  children,
}: ActionDialogProps) {
  const formId = useId();
  const reason = unavailableReason(failure) ?? blocked;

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
              Cancel
            </Button>
            <Button
              variant="primary"
              form={formId}
              formAction="submit"
              loading={pending}
              loadingText={pendingText}
              disabled={!pending && reason !== undefined}
              disabledReason={reason}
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
          if (!pending && reason === undefined) onSubmit();
        }}
      >
        <SpaceBetween size="m">
          {failure !== undefined && (
            <DialogRefusal occurrence={failure}>
              <Refusal failure={failure} title={failedTitle} />
            </DialogRefusal>
          )}
          {children}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
