import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useId, useState, type ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaModal } from '../../../components/area-modal';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { actionFailureItem } from '../../../components/failure-states';
import { useStreamChangeRequest, type StreamChangeRequest } from '../pages/settings-changes';
import { retentionChange, retentionHours } from '../stream-changes';
import { decreaseRetention, increaseRetention, UPDATE_OPERATIONS } from '../update-api';

export interface StreamChangeProps {
  endpoint: string | undefined;
  name: string;
  onSaved: (message: string) => void;
  onDismiss: () => void;
}

interface StreamChangeDialogProps extends StreamChangeRequest {
  title: string;
  partialFailure?: string | undefined;
  showPartialFailureReason?: boolean;
  partialFailureType?: 'error' | 'warning';
  submitLabel?: string;
  fields: (pending: boolean) => ReactNode;
}

function StreamFailureAlert({ failure, endpoint }: { failure: RequestFailure; endpoint: string | undefined }) {
  const item = actionFailureItem(failure, failure.operation, endpoint);
  return (
    <Alert header={item.header} type={item.type === 'info' ? 'info' : 'error'}>
      {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') && (
        <>{failure.operation} got no answer. </>
      )}
      {item.content}
    </Alert>
  );
}

export function StreamChangeFailure({
  refusal,
  endpoint,
}: {
  refusal: { failure: RequestFailure };
  endpoint: string | undefined;
}) {
  return (
    <DialogRefusal occurrence={refusal}>
      <StreamFailureAlert failure={refusal.failure} endpoint={endpoint} />
    </DialogRefusal>
  );
}

export function StreamChangeDialog({
  title,
  partialFailure,
  showPartialFailureReason = false,
  partialFailureType = 'error',
  submitLabel = 'Save',
  fields,
  ...request
}: StreamChangeDialogProps) {
  const formId = useId();
  const { pending, failure, refusal, unavailable, submit, dismiss } = useStreamChangeRequest(request);

  return (
    <AreaModal
      visible
      header={title}
      closeAriaLabel="Close dialog"
      onDismiss={dismiss}
      footer={
        <Box float="right">
          <SpaceBetween size="xs" direction="horizontal">
            <Button variant="link" disabled={pending} onClick={dismiss}>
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
          void submit();
        }}
      >
        <SpaceBetween size="m">
          {fields(pending)}
          {partialFailure !== undefined && (
            <DialogRefusal occurrence={refusal}>
              <SpaceBetween size="m">
                <Alert type={partialFailureType}>{partialFailure}</Alert>
                {failure !== undefined && (showPartialFailureReason || failure.kind === 'not-implemented') && (
                  <StreamFailureAlert failure={failure} endpoint={request.endpoint} />
                )}
              </SpaceBetween>
            </DialogRefusal>
          )}
          {partialFailure === undefined && refusal !== undefined && (
            <StreamChangeFailure refusal={refusal} endpoint={request.endpoint} />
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
