import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { CONSUMER_OPERATIONS, deregisterConsumer } from '../consumer-api';

interface DeregisterConsumerDialogProps {
  streamName: string;
  consumerName: string;
  consumerArn: string;
  connection: AreaConnection;
  onDeregistered: (name: string) => void;
  onDismiss: () => void;
}

/** Mount while open, with the ARN of the consumer being confirmed. */
export function DeregisterConsumerDialog({
  streamName,
  consumerName,
  consumerArn,
  connection,
  onDeregistered,
  onDismiss,
}: DeregisterConsumerDialogProps) {
  const endpoint = connection.engineOrigin;
  const pageSignal = usePageSignal();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = endpoint === undefined || failure?.kind === 'not-implemented';
  const operation = CONSUMER_OPERATIONS.deregisterConsumer;
  const item = failure === undefined ? undefined : actionFailureItem(failure, operation, endpoint);

  async function handleConfirm() {
    if (endpoint === undefined || unavailable || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    const signal = pageSignal();
    try {
      await deregisterConsumer(endpoint, consumerArn, signal);
      if (!signal.aborted) onDeregistered(consumerName);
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
          Deregister consumer <ValueText kind="name" value={consumerName} />?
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
            <Button variant="primary" disabled={unavailable} loading={pending} onClick={() => void handleConfirm()}>
              Deregister
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          Consumer <ValueText kind="name" value={consumerName} /> is removed from stream{' '}
          <ValueText kind="name" value={streamName} /> in your local emulator.
        </Box>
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
