import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { putRecord, RECORD_OPERATIONS } from '../records-api';

const KEY_RULE = '1 to 256 characters.';
const OPERATION = RECORD_OPERATIONS.putRecord;

interface PutRecordDialogProps {
  name: string;
  connection: AreaConnection;
  ready: boolean;
  onPut: (message: string) => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}

export function PutRecordDialog({ name, connection, ready, onPut, onUnavailable, onDismiss }: PutRecordDialogProps) {
  const endpoint = connection.engineOrigin;
  const pageSignal = usePageSignal();
  const keyField = useRef<InputProps.Ref>(null);
  const inFlight = useRef(false);
  const [partitionKey, setPartitionKey] = useState('');
  const [data, setData] = useState('');
  const [invalidKey, setInvalidKey] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = !ready || endpoint === undefined || failure?.kind === 'not-implemented';
  const item = failure === undefined ? undefined : actionFailureItem(failure, OPERATION, endpoint);
  const sizeRefused = failure?.kind === 'other' && failure.code === 'ValidationException';

  async function handlePut() {
    if (unavailable || inFlight.current) return;
    const length = Array.from(partitionKey).length;
    if (length < 1 || length > 256) {
      setInvalidKey(true);
      keyField.current?.focus();
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const { shardId, sequenceNumber } = await putRecord(endpoint, name, partitionKey, data, signal);
      if (!signal.aborted) onPut(`Record put in shard ${shardId}. Sequence number ${sequenceNumber}.`);
    } catch (error) {
      if (!signal.aborted) {
        const rejected = failureOf(error, OPERATION);
        setFailure(rejected);
        if (rejected.kind === 'not-implemented') onUnavailable();
      }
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
      header="Put record"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} disabled={unavailable} onClick={() => void handlePut()}>
              Put record
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {item !== undefined && !sizeRefused && (
          <Alert type={item.type === 'info' ? 'info' : 'error'} header={item.header}>
            {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') && (
              <>{OPERATION} got no answer. </>
            )}
            {item.content}
          </Alert>
        )}
        <FormField label="Partition key" constraintText={KEY_RULE} errorText={invalidKey ? KEY_RULE : undefined}>
          <Input
            ref={keyField}
            value={partitionKey}
            readOnly={pending}
            onChange={({ detail }) => {
              setPartitionKey(detail.value);
              setInvalidKey(false);
            }}
            onKeyDown={({ detail }) => {
              if (detail.key === 'Enter' && !detail.isComposing) void handlePut();
            }}
          />
        </FormField>
        <FormField
          label="Data"
          constraintText="Sent as UTF-8 text."
          errorText={sizeRefused ? item?.content : undefined}
        >
          <Textarea
            value={data}
            readOnly={pending}
            rows={5}
            onChange={({ detail }) => {
              setData(detail.value);
              if (sizeRefused) setFailure(undefined);
            }}
          />
        </FormField>
      </SpaceBetween>
    </AreaModal>
  );
}
