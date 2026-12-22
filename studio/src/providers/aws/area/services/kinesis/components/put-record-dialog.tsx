import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { EMPTY_RECORD, recordErrors, type RecordErrors, type RecordInput } from '../record-input';
import { putRecord, RECORD_OPERATIONS } from '../records-api';
import { RecordFields, RecordWriteFailure } from './record-fields';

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
  const fields = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const [value, setValue] = useState(EMPTY_RECORD);
  const [errors, setErrors] = useState<RecordErrors>({});
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unavailable = !ready || endpoint === undefined || failure?.kind === 'not-implemented';

  const sizeRefused = failure?.kind === 'other' && failure.code === 'ValidationException';

  async function handlePut() {
    if (unavailable || inFlight.current) return;
    const checked = recordErrors(value);
    if (checked.partitionKey || checked.explicitHashKey) {
      flushSync(() => setErrors(checked));
      fields.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      const { partitionKey, data, explicitHashKey } = value;
      const { shardId, sequenceNumber } = await putRecord(endpoint, name, partitionKey, data, signal, explicitHashKey);
      if (!signal.aborted) onPut(`Record put in shard ${shardId}. Sequence number ${sequenceNumber}.`);
    } catch (error) {
      if (!signal.aborted) {
        const rejected = failureOf(error, OPERATION);
        setRefusal({ failure: rejected });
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
        {refusal !== undefined && !sizeRefused && <RecordWriteFailure refusal={refusal} endpoint={endpoint} />}
        <div ref={fields}>
          <RecordFields
            value={value}
            errors={errors}
            dataError={sizeRefused ? actionFailureItem(failure, OPERATION, endpoint).content : undefined}
            pending={pending}
            onChange={(field: keyof RecordInput, next) => {
              setValue((current) => ({ ...current, [field]: next }));
              setErrors((current) => ({ ...current, [field]: undefined }));
              if (field === 'data' && sizeRefused) setRefusal(undefined);
            }}
            onSubmit={() => void handlePut()}
          />
        </div>
      </SpaceBetween>
    </AreaModal>
  );
}
