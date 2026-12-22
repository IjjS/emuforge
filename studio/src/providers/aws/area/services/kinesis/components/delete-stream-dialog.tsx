import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem, readFailureState } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { useInvalidateStreamReads, useStream } from '../queries';
import { deleteStream, OPERATIONS } from '../streams-api';

interface DeleteStreamDialogProps {
  name: string;
  connection: AreaConnection;
  onDeleted: (name: string) => void;
  onDismiss: () => void;
}

function Dialog({ name, connection, onDeleted, onDismiss }: DeleteStreamDialogProps) {
  const endpoint = connection.engineOrigin;
  const read = useStream(endpoint, name, { poll: false });
  const pageSignal = usePageSignal();
  const invalidate = useInvalidateStreamReads();
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const consumerCount = read.value?.found ? (read.value.stream.consumerCount ?? 0) : 0;
  const canDelete = typed === 'delete' && read.value?.found === true && !pending && failure?.kind !== 'not-implemented';
  const readFailure = read.failure === undefined ? undefined : readFailureState(read.failure, connection, 'stream');
  const operation = OPERATIONS.deleteStream;
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);

  async function handleConfirm() {
    if (!canDelete || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    const signal = pageSignal();
    try {
      await deleteStream(endpoint, name, consumerCount > 0, signal);
      if (!signal.aborted) {
        invalidate(name);
        onDeleted(name);
      }
    } catch (error) {
      if (!signal.aborted) setRefusal({ failure: failureOf(error, operation) });
    } finally {
      inFlight.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header={
        <>
          Delete stream <ValueText kind="name" value={name} />?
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
            <Button variant="primary" disabled={!canDelete} loading={pending} onClick={() => void handleConfirm()}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">The stream and its records are removed from your local emulator. This cannot be undone.</Box>
        {read.loading && <StatusIndicator type="loading">Loading stream</StatusIndicator>}
        {read.value?.found === false && <StatusIndicator type="warning">Stream not found</StatusIndicator>}
        {readFailure !== undefined && (
          <Alert
            type={readFailure.type === 'info' ? 'info' : 'error'}
            header={readFailure.first}
            action={<Button onClick={read.refresh}>Try again</Button>}
          >
            {readFailure.detail}
          </Alert>
        )}
        {consumerCount > 0 && (
          <Box variant="p">This stream has {consumerCount} consumers. They are removed with it.</Box>
        )}
        <FormField label="To confirm, type delete.">
          <Input
            value={typed}
            readOnly={pending}
            onChange={({ detail }) => setTyped(detail.value)}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) void handleConfirm();
            }}
          />
        </FormField>
        {item !== undefined && (
          <DialogRefusal occurrence={refusal}>
            <Alert type={item.type === 'info' ? 'info' : 'error'} header={item.header}>
              {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') && (
                <>{operation} got no answer. </>
              )}
              {item.content}
            </Alert>
          </DialogRefusal>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}

/** Mount this while open. A new stream name starts a new confirmation and summary read. */
export function DeleteStreamDialog(props: DeleteStreamDialogProps) {
  return <Dialog key={props.name} {...props} />;
}
