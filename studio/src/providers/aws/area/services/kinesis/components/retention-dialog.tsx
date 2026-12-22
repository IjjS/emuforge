import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useRef, useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { actionFailureItem } from '../../../components/failure-states';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { retentionChange, retentionHours } from '../stream-changes';
import { decreaseRetention, increaseRetention, UPDATE_OPERATIONS } from '../update-api';

export interface StreamChangeProps {
  endpoint: string | undefined;
  name: string;
  onSaved: (message: string) => void;
  onDismiss: () => void;
}

interface StreamChangeDialogProps extends Omit<StreamChangeProps, 'name'> {
  title: string;
  operation: string;
  canSave: boolean;
  save: (endpoint: string, signal: AbortSignal) => Promise<string | undefined>;
  partialFailure?: string | undefined;
  showPartialFailureReason?: boolean;
  partialFailureType?: 'error' | 'warning';
  submitLabel?: string;
  onFailure?: (failure: RequestFailure) => void;
  fields: (pending: boolean) => ReactNode;
}

export function StreamChangeDialog({
  endpoint,
  onSaved,
  onDismiss,
  title,
  operation,
  canSave,
  save,
  partialFailure,
  showPartialFailureReason = false,
  partialFailureType = 'error',
  submitLabel = 'Save',
  onFailure,
  fields,
}: StreamChangeDialogProps) {
  const formId = useId();
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<RequestFailure>();
  const unavailable = !canSave || endpoint === undefined || pending || failure?.kind === 'not-implemented';
  const item = failure === undefined ? undefined : actionFailureItem(failure, failure.operation, endpoint);

  async function handleSave() {
    if (unavailable || endpoint === undefined || inFlight.current) return;

    inFlight.current = true;
    setPending(true);
    setFailure(undefined);
    const signal = pageSignal();
    try {
      const message = await save(endpoint, signal);
      if (!signal.aborted && message !== undefined) onSaved(message);
    } catch (error) {
      if (!signal.aborted) {
        const refusal = failureOf(error, operation);
        setFailure(refusal);
        onFailure?.(refusal);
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
      header={title}
      closeAriaLabel="Close dialog"
      onDismiss={handleDismiss}
      footer={
        <Box float="right">
          <SpaceBetween size="xs" direction="horizontal">
            <Button variant="link" disabled={pending} onClick={handleDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={unavailable} loading={pending} form={formId} formAction="submit">
              {submitLabel}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        <SpaceBetween size="m">
          {fields(pending)}
          {partialFailure !== undefined && <Alert type={partialFailureType}>{partialFailure}</Alert>}
          {item !== undefined &&
            (partialFailure === undefined || showPartialFailureReason || failure?.kind === 'not-implemented') && (
              <Alert header={item.header} type={item.type === 'info' ? 'info' : 'error'}>
                {(failure?.kind === 'engine-did-not-answer' || failure?.kind === 'emulator-did-not-answer') && (
                  <>{failure.operation} got no answer. </>
                )}
                {item.content}
              </Alert>
            )}
        </SpaceBetween>
      </form>
    </AreaModal>
  );
}

interface NumberFieldProps {
  label: string;
  rule: string;
  value: string;
  invalid: boolean;
  error?: string;
  pending: boolean;
  onChange: (value: string) => void;
}

export function ChangeNumberField({ label, rule, value, invalid, error = rule, pending, onChange }: NumberFieldProps) {
  return (
    <FormField label={label} constraintText={rule} errorText={invalid ? error : undefined}>
      <Input value={value} inputMode="numeric" readOnly={pending} onChange={({ detail }) => onChange(detail.value)} />
    </FormField>
  );
}

export function RetentionDialog({ hours, name, ...dialog }: StreamChangeProps & { hours: number }) {
  const [value, setValue] = useState(String(hours));
  const next = retentionHours(value);
  const change = next === undefined ? undefined : retentionChange(hours, next);

  return (
    <StreamChangeDialog
      {...dialog}
      title="Edit retention"
      operation={UPDATE_OPERATIONS[change ?? 'increaseRetention']}
      canSave={change !== undefined}
      save={async (endpoint, signal) => {
        if (next === undefined || change === undefined) return undefined;
        const request = change === 'increaseRetention' ? increaseRetention : decreaseRetention;
        await request(endpoint, name, next, signal);
        return `Retention of ${name} set to ${next} hours.`;
      }}
      fields={(pending) => (
        <ChangeNumberField
          label="Retention hours"
          rule="24 to 8760 hours."
          value={value}
          invalid={next === undefined}
          pending={pending}
          onChange={setValue}
        />
      )}
    />
  );
}
