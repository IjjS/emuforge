import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, type ReactNode } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { CodeAndMessage } from '../../../components/failure-states';

/** Why a write was refused, with the reason as it came. */
export function WriteRefusal({ failure, title }: { failure: RequestFailure; title: string }) {
  const { operation } = failure;
  let content: ReactNode;
  switch (failure.kind) {
    case 'not-implemented':
      return (
        <Alert type="info" header="Not implemented by the emulator">
          {`The emulator answered 501 Not Implemented for ${operation}.`}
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

interface WriteDialogProps {
  header: string;
  /** The button that sends the write, or leads to its confirmation. */
  action: string;
  pendingText: string;
  /** The heading of a refusal, as in "Could not change the version." */
  failedTitle: string;
  pending: boolean;
  failure: RequestFailure | undefined;
  /** Why the write cannot be sent. The button says so and keeps focus. */
  blocked: string | undefined;
  dismissText: string;
  /** Leads back from a confirmation to what it confirms. */
  onBack?: (() => void) | undefined;
  onSubmit: () => void;
  onDismiss: () => void;
  children: ReactNode;
}

/** A dialog of one write. It stays while the write is pending, and shows a refusal above what was chosen. */
export function WriteDialog({
  header,
  action,
  pendingText,
  failedTitle,
  pending,
  failure,
  blocked,
  dismissText,
  onBack,
  onSubmit,
  onDismiss,
  children,
}: WriteDialogProps) {
  const formId = useId();
  const handleDismiss = () => {
    if (!pending) onDismiss();
  };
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
              {dismissText}
            </Button>
            {onBack !== undefined && (
              <Button disabled={pending} onClick={onBack}>
                Back
              </Button>
            )}
            <Button
              variant="primary"
              form={formId}
              formAction="submit"
              loading={pending}
              loadingText={pendingText}
              disabled={!pending && blocked !== undefined}
              disabledReason={blocked}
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
          if (!pending && blocked === undefined) onSubmit();
        }}
      >
        <SpaceBetween size="m">
          {failure !== undefined && (
            <DialogRefusal occurrence={failure}>
              <WriteRefusal failure={failure} title={failedTitle} />
            </DialogRefusal>
          )}
          {children}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}
