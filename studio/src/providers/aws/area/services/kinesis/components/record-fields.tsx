import Alert from '@cloudscape-design/components/alert';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import type { ReactNode } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { actionFailureItem } from '../../../components/failure-states';
import { DialogRefusal } from '../../../components/dialog-refusal';
import { HASH_KEY_RULE, PARTITION_KEY_RULE, type RecordErrors, type RecordInput } from '../record-input';

export function RecordFields({
  value,
  errors,
  dataError,
  pending,
  onChange,
  onSubmit,
}: {
  value: RecordInput;
  errors: RecordErrors;
  dataError?: ReactNode;
  pending: boolean;
  onChange: (field: keyof RecordInput, value: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <SpaceBetween size="m">
      <FormField
        label="Partition key"
        constraintText={errors.partitionKey === undefined ? PARTITION_KEY_RULE : undefined}
        errorText={errors.partitionKey}
      >
        <Input
          value={value.partitionKey}
          readOnly={pending}
          onChange={({ detail }) => onChange('partitionKey', detail.value)}
          onKeyDown={({ detail }) => {
            if (detail.key === 'Enter' && !detail.isComposing) onSubmit?.();
          }}
        />
      </FormField>
      <FormField label="Data" constraintText="Sent as UTF-8 text." errorText={dataError}>
        <Textarea
          value={value.data}
          readOnly={pending}
          rows={5}
          onChange={({ detail }) => onChange('data', detail.value)}
        />
      </FormField>
      <FormField
        label="Explicit hash key – optional"
        description="Leave blank to use the partition key, or enter a key in the target shard’s hash key range."
        constraintText={errors.explicitHashKey === undefined ? HASH_KEY_RULE : undefined}
        errorText={errors.explicitHashKey}
      >
        <Input
          value={value.explicitHashKey}
          inputMode="numeric"
          readOnly={pending}
          onChange={({ detail }) => onChange('explicitHashKey', detail.value)}
          onKeyDown={({ detail }) => {
            if (detail.key === 'Enter' && !detail.isComposing) onSubmit?.();
          }}
        />
      </FormField>
    </SpaceBetween>
  );
}

export function RecordWriteFailure({
  refusal,
  endpoint,
}: {
  refusal: { failure: RequestFailure };
  endpoint: string | undefined;
}) {
  const { failure } = refusal;
  const item = actionFailureItem(failure, failure.operation, endpoint);
  return (
    <DialogRefusal occurrence={refusal}>
      <Alert type={item.type === 'info' ? 'info' : 'error'} header={item.header}>
        {(failure.kind === 'engine-did-not-answer' || failure.kind === 'emulator-did-not-answer') && (
          <>{failure.operation} got no answer. </>
        )}
        {item.content}
      </Alert>
    </DialogRefusal>
  );
}
