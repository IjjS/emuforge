import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea, { type TextareaProps } from '@cloudscape-design/components/textarea';
import { useRef, useState } from 'react';

import { refusalMessage, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { NameText } from '../../../components/name-text';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { CHANGE_RECORDS, changeRecord } from '../record-changes-api';
import { initialRecordForm, RECORD_NAME_RULE, RECORD_TTL_RULE, recordFormErrors, recordSet } from '../record-form';
import { recordTypeOptions } from '../record-types';
import type { RecordRow } from '../records-api';

interface RecordDialogProps {
  endpoint: string;
  zoneId: string;
  zoneName: string;
  row?: RecordRow;
  onChanged: (name: string, type: RecordRow['type']) => void;
  onDismiss: () => void;
}

export function RecordDialog({ endpoint, zoneId, zoneName, row, onChanged, onDismiss }: RecordDialogProps) {
  const [form, setForm] = useState(() => initialRecordForm(row));
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const [valueRefusal, setValueRefusal] = useState<string>();
  const inFlight = useRef(false);
  const nameField = useRef<InputProps.Ref>(null);
  const ttlField = useRef<InputProps.Ref>(null);
  const valueField = useRef<TextareaProps.Ref>(null);
  const pageSignal = usePageSignal();
  const editing = row !== undefined;
  const errors = recordFormErrors(form, editing);
  const unavailable = failure?.kind === 'not-implemented';
  const feedback = failure && actionFailureItem(failure, CHANGE_RECORDS, endpoint);

  async function handleSubmit() {
    if (inFlight.current || unavailable) return;
    setTried(true);
    const first = errors.name ? nameField : errors.ttl ? ttlField : errors.value ? valueField : undefined;
    if (first !== undefined) {
      first.current?.focus();
      return;
    }

    const set = recordSet(form, zoneName, row);
    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    setValueRefusal(undefined);
    try {
      const result = await changeRecord(endpoint, zoneId, editing ? 'UPSERT' : 'CREATE', set, signal);
      if (signal.aborted) return;
      if (result.kind === 'batch-refused') {
        setValueRefusal(refusalMessage(result.failure) ?? 'InvalidChangeBatch');
        valueField.current?.focus();
      } else {
        onChanged(set.Name ?? form.name, set.Type ?? form.type);
      }
    } catch (error) {
      if (!signal.aborted) setFailure(failureOf(error, CHANGE_RECORDS));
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
      header={editing ? 'Edit record' : 'Create record'}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={unavailable} loading={pending} onClick={() => void handleSubmit()}>
              {editing ? 'Save' : 'Create record'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {editing ? (
          <>
            <FormField label="Record name">
              <NameText name={row.name} />
            </FormField>
            <FormField label="Type">{row.type}</FormField>
          </>
        ) : (
          <>
            <FormField
              label="Record name"
              description="Leave empty for the zone's own name."
              constraintText={RECORD_NAME_RULE}
              errorText={tried ? errors.name : undefined}
            >
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Input
                  ref={nameField}
                  value={form.name}
                  readOnly={pending}
                  onChange={({ detail }) => setForm({ ...form, name: detail.value })}
                />
                <NameText name={zoneName} />
              </SpaceBetween>
            </FormField>
            <FormField label="Type">
              <Select
                options={recordTypeOptions}
                selectedOption={recordTypeOptions.find(({ value }) => value === form.type) ?? null}
                disabled={pending}
                onChange={({ detail }) => {
                  const type = recordTypeOptions.find(({ value }) => value === detail.selectedOption.value)?.value;
                  if (type !== undefined) setForm({ ...form, type });
                }}
              />
            </FormField>
          </>
        )}
        <FormField label="TTL (seconds)" constraintText={RECORD_TTL_RULE} errorText={tried ? errors.ttl : undefined}>
          <Input
            ref={ttlField}
            type="number"
            value={form.ttl}
            readOnly={pending}
            onChange={({ detail }) => setForm({ ...form, ttl: detail.value })}
          />
        </FormField>
        <FormField
          label="Value"
          description="One value per line."
          errorText={valueRefusal ?? (tried ? errors.value : undefined)}
        >
          <Textarea
            ref={valueField}
            value={form.value}
            readOnly={pending}
            onChange={({ detail }) => {
              setForm({ ...form, value: detail.value });
              setValueRefusal(undefined);
            }}
          />
        </FormField>
        {feedback && (
          <div role="alert">
            <Alert type={feedback.type} header={feedback.header}>
              {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') &&
                `${CHANGE_RECORDS} failed. `}
              {feedback.content}
            </Alert>
          </div>
        )}
      </SpaceBetween>
    </AreaModal>
  );
}
