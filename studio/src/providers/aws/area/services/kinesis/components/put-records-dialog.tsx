import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import type { AreaConnection } from '../../../components/emulator-line';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { EMPTY_RECORD, MAX_BATCH_RECORDS, recordErrors, type RecordErrors, type RecordInput } from '../record-input';
import { putRecords, RECORD_OPERATIONS, type PutBatchResult } from '../records-api';
import { RecordFields, RecordWriteFailure } from './record-fields';

const OPERATION = RECORD_OPERATIONS.putRecords;

interface Row {
  id: number;
  value: RecordInput;
  errors: RecordErrors;
}

function newRow(id: number): Row {
  return { id, value: EMPTY_RECORD, errors: {} };
}

function focusRow(editor: HTMLDivElement | null, index: number) {
  editor?.querySelectorAll('[role="group"]')[index]?.querySelector('input')?.focus();
}

const RecordRow = memo(function RecordRow({
  row,
  number,
  pending,
  canRemove,
  onChange,
  onRemove,
}: {
  row: Row;
  number: number;
  pending: boolean;
  canRemove: boolean;
  onChange: (id: number, field: keyof RecordInput, value: string) => void;
  onRemove: (index: number) => void;
}) {
  const label = `Record ${number}`;
  return (
    <div role="group" aria-label={label}>
      <Container
        header={
          <Header
            variant="h3"
            actions={
              <Button disabled={pending || !canRemove} onClick={() => onRemove(number - 1)}>
                Remove record {number}
              </Button>
            }
          >
            {label}
          </Header>
        }
      >
        <RecordFields
          value={row.value}
          errors={row.errors}
          pending={pending}
          onChange={(field, value) => onChange(row.id, field, value)}
        />
      </Container>
    </div>
  );
});

export function PutRecordsDialog({
  name,
  connection,
  ready,
  onPut,
  onUnavailable,
  onDismiss,
}: {
  name: string;
  connection: AreaConnection;
  ready: boolean;
  onPut: (result: PutBatchResult) => void;
  onUnavailable: () => void;
  onDismiss: () => void;
}) {
  const endpoint = connection.engineOrigin;
  const pageSignal = usePageSignal();
  const editor = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const nextRow = useRef(1);
  const [rows, setRows] = useState(() => [newRow(0)]);
  const previousRowCount = useRef(rows.length);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure }>();
  const failure = refusal?.failure;
  const unsupported = failure?.kind === 'not-implemented';
  const unavailable = !ready || endpoint === undefined || unsupported;

  useLayoutEffect(() => {
    if (rows.length > previousRowCount.current) focusRow(editor.current, rows.length - 1);
    previousRowCount.current = rows.length;
  }, [rows.length]);

  async function handlePut() {
    if (unavailable || inFlight.current) return;
    const checked = rows.map((row) => ({ ...row, errors: recordErrors(row.value) }));
    if (checked.some(({ errors }) => errors.partitionKey || errors.explicitHashKey)) {
      flushSync(() => setRows(checked));
      editor.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
      return;
    }

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setRefusal(undefined);
    try {
      const result = await putRecords(
        endpoint,
        name,
        rows.map(({ value }) => value),
        signal,
      );
      if (!signal.aborted) onPut(result);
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

  function handleAdd() {
    if (inFlight.current || rows.length >= MAX_BATCH_RECORDS) return;
    const row = newRow(nextRow.current++);
    setRows((current) => (current.length < MAX_BATCH_RECORDS ? [...current, row] : current));
  }

  const handleRemove = useCallback((index: number) => {
    if (inFlight.current) return;
    flushSync(() =>
      setRows((current) => (current.length === 1 ? current : current.filter((_, position) => position !== index))),
    );
    const count = editor.current?.querySelectorAll('[role="group"]').length ?? 0;
    focusRow(editor.current, Math.min(index, count - 1));
  }, []);

  const handleChange = useCallback((id: number, field: keyof RecordInput, value: string) => {
    setRows((current) =>
      current.map((row) =>
        row.id === id
          ? { ...row, value: { ...row.value, [field]: value }, errors: { ...row.errors, [field]: undefined } }
          : row,
      ),
    );
  }, []);

  function handleDismiss() {
    if (!inFlight.current) onDismiss();
  }

  return (
    <AreaModal
      visible
      header="Put records"
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      size="large"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={pending} disabled={unavailable} onClick={() => void handlePut()}>
              Put records
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {refusal !== undefined && <RecordWriteFailure refusal={refusal} endpoint={endpoint} />}
        <Box>Send 1 to 500 records in one request.</Box>
        <div ref={editor}>
          <SpaceBetween size="m">
            {rows.map((row, index) => (
              <RecordRow
                key={row.id}
                row={row}
                number={index + 1}
                pending={pending}
                canRemove={rows.length > 1}
                onChange={handleChange}
                onRemove={handleRemove}
              />
            ))}
            <div>
              <Button disabled={pending || unsupported || rows.length >= MAX_BATCH_RECORDS} onClick={handleAdd}>
                Add record
              </Button>
            </div>
          </SpaceBetween>
        </div>
      </SpaceBetween>
    </AreaModal>
  );
}
