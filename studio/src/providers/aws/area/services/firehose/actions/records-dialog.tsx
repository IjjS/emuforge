import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup, { type RadioGroupProps } from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';

import { NameText } from '../../../components/name-text';
import type { usePutRecord, usePutRecordBatch } from '../queries';
import type { RecordOperation } from '../requests/readings';
import { ActionDialog } from './action-dialog';
import { RecordResults, type RecordResult } from './record-results';
import { unavailableReason } from './unavailable-reason';

/** The most records `PutRecordBatch` takes. */
const MAX_BATCH_RECORDS = 500;

const EXACT = 'Each record is sent exactly as entered, without an added newline.';

/** A record can arrive twice when it is sent twice, so a lost answer is no reason to send again at once. */
const LOST = 'The records may have been accepted. Check the destination before you send again.';

const MODES: readonly (RadioGroupProps.RadioButtonDefinition & { value: RecordOperation })[] = [
  { value: 'PutRecord', label: 'Single record', description: 'Sends one record with PutRecord.' },
  { value: 'PutRecordBatch', label: 'Batch', description: 'Sends the records in order with PutRecordBatch.' },
];

interface RecordInputProps {
  label: string;
  value: string;
  pending: boolean;
  onChange: (value: string) => void;
  inputRef?: Ref<TextareaProps.Ref>;
}

function RecordInput({ label, value, pending, onChange, inputRef }: RecordInputProps) {
  return (
    <FormField label={label} stretch>
      <Textarea
        ref={inputRef}
        rows={3}
        value={value}
        readOnly={pending}
        autoComplete={false}
        spellcheck={false}
        onChange={({ detail }) => onChange(detail.value)}
      />
    </FormField>
  );
}

interface BatchRow {
  id: number;
  value: string;
}

function BatchFields({
  rows,
  pending,
  onChange,
}: {
  rows: readonly BatchRow[];
  pending: boolean;
  onChange: (rows: readonly BatchRow[]) => void;
}) {
  const inputs = useRef(new Map<number, TextareaProps.Ref>());
  const addButton = useRef<{ focus: () => void }>(null);
  // Which record takes focus once the rows are drawn, or the add button when none is left.
  const focusAt = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (focusAt.current === undefined) return;
    const row = rows[Math.min(focusAt.current, rows.length - 1)];
    focusAt.current = undefined;
    (row === undefined ? addButton.current : inputs.current.get(row.id))?.focus();
  }, [rows]);

  return (
    <SpaceBetween size="m">
      {rows.map(({ id, value }, at) => {
        const label = `Record ${String(at + 1)}`;
        return (
          <SpaceBetween key={id} size="xxs">
            <RecordInput
              label={label}
              value={value}
              pending={pending}
              onChange={(changed) => onChange(rows.map((row) => (row.id === id ? { id, value: changed } : row)))}
              inputRef={(input) => {
                if (input === null) inputs.current.delete(id);
                else inputs.current.set(id, input);
              }}
            />
            <Button
              variant="inline-link"
              formAction="none"
              ariaLabel={`Remove ${label.toLowerCase()}`}
              disabled={pending}
              onClick={() => {
                focusAt.current = at;
                onChange(rows.filter((row) => row.id !== id));
              }}
            >
              Remove
            </Button>
          </SpaceBetween>
        );
      })}
      <Button
        ref={addButton}
        formAction="none"
        disabled={pending || rows.length >= MAX_BATCH_RECORDS}
        onClick={() => {
          focusAt.current = rows.length;
          onChange([...rows, { id: Math.max(-1, ...rows.map(({ id }) => id)) + 1, value: '' }]);
        }}
      >
        Add record
      </Button>
      <Box color="text-body-secondary">Send 1 to {MAX_BATCH_RECORDS} records in one request.</Box>
    </SpaceBetween>
  );
}

/** The records to send. The first box takes focus when the dialog opens, and not when the way of sending changes. */
function RecordFields({ children }: { children: ReactNode }) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let open = true;
    // Cloudscape's modal first notes what to give focus back to and focuses its Close button, in the effects of this
    // same commit. Focus taken before that would be lost, and what opened the dialog with it.
    queueMicrotask(() => {
      if (open) fields.current?.querySelector('textarea')?.focus();
    });
    return () => {
      open = false;
    };
  }, []);
  return <div ref={fields}>{children}</div>;
}

interface RecordsDialogProps {
  name: string;
  /** What the current description allows, none while there is no description. */
  operations: readonly RecordOperation[];
  /** Why `operations` is empty. */
  blocked: string | undefined;
  single: ReturnType<typeof usePutRecord>;
  batch: ReturnType<typeof usePutRecordBatch>;
  onDismiss: () => void;
}

/** Send test records. The inputs stay after an answer and after a failure, and nothing is sent again by itself. */
export function RecordsDialog({ name, operations, blocked, single, batch, onDismiss }: RecordsDialogProps) {
  const writes = { PutRecord: single, PutRecordBatch: batch };
  const [mode, setMode] = useState(
    () =>
      operations.find((operation) => unavailableReason(writes[operation].failure) === undefined) ?? 'PutRecordBatch',
  );
  // The ways the dialog offers do not go while it is open: one the stream stops allowing says so on the button.
  const [offered] = useState(operations);
  const [record, setRecord] = useState('');
  const [rows, setRows] = useState<readonly BatchRow[]>([{ id: 0, value: '' }]);
  const [result, setResult] = useState<RecordResult>();
  const pending = single.pending || batch.pending;
  const { failure } = writes[mode];

  let reason = blocked;
  if (reason === undefined && !operations.includes(mode)) reason = `The stream no longer allows ${mode} here.`;
  if (reason === undefined && mode === 'PutRecordBatch' && rows.length === 0) reason = 'Add a record to send.';

  function handleSubmit() {
    setResult(undefined);
    if (mode === 'PutRecord') {
      single.submit(record, ({ outcome, encrypted }, here) => {
        if (here) setResult({ outcomes: [outcome], encrypted, failedCount: undefined });
      });
    } else {
      batch.submit(
        rows.map(({ value }) => value),
        (answer, here) => {
          if (here) setResult(answer);
        },
      );
    }
  }

  return (
    <ActionDialog
      size="large"
      header={
        <>
          Send test records to <NameText name={name} />
        </>
      }
      action={mode === 'PutRecord' ? 'Send record' : 'Send records'}
      pendingText="Sending"
      write={{ pending, failure }}
      blocked={reason}
      lost={LOST}
      dismissText={result === undefined ? 'Cancel' : 'Close'}
      onSubmit={handleSubmit}
      onDismiss={onDismiss}
    >
      {result !== undefined && <RecordResults result={result} />}
      {offered.length > 1 && (
        <FormField label="Send as">
          <RadioGroup
            ariaLabel="Send as"
            items={MODES.map((each) => ({ ...each, disabled: pending }))}
            value={mode}
            onChange={({ detail }) => {
              setMode(detail.value as RecordOperation);
              // It belongs to the records of the other form.
              setResult(undefined);
            }}
          />
        </FormField>
      )}
      <Box>{EXACT}</Box>
      <RecordFields>
        {mode === 'PutRecord' ? (
          <RecordInput label="Record" value={record} pending={pending} onChange={setRecord} />
        ) : (
          <BatchFields rows={rows} pending={pending} onChange={setRows} />
        )}
      </RecordFields>
    </ActionDialog>
  );
}
