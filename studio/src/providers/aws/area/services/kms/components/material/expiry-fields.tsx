import DateInput, { type DateInputProps } from '@cloudscape-design/components/date-input';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';
import SpaceBetween from '@cloudscape-design/components/space-between';
import TimeInput, { type TimeInputProps } from '@cloudscape-design/components/time-input';
import { useImperativeHandle, useRef, type Ref } from 'react';

import { EXPIRY_RULE, type ExpiryDraft, type ExpiryErrors } from './expiry';

const MODELS = [
  { value: 'never', label: 'Does not expire', description: 'Send no expiration date.' },
  { value: 'expires', label: 'Expires', description: EXPIRY_RULE },
];

export interface ExpiryFieldsRef {
  focusInvalid: (errors: ExpiryErrors) => void;
}

/** Whether the material expires, and when, in UTC. */
export function ExpiryFields({
  value,
  errors,
  disabled,
  onChange,
  ref,
}: {
  value: ExpiryDraft;
  errors: ExpiryErrors;
  disabled: boolean;
  onChange: (value: ExpiryDraft) => void;
  ref?: Ref<ExpiryFieldsRef> | undefined;
}) {
  const date = useRef<DateInputProps.Ref>(null);
  const time = useRef<HTMLInputElement & TimeInputProps.Ref>(null);
  useImperativeHandle(
    ref,
    () => ({ focusInvalid: (wrong) => (wrong.date === undefined ? time : date).current?.focus() }),
    [],
  );
  return (
    <SpaceBetween size="m">
      <FormField label="Expiration">
        <RadioGroup
          value={value.expires ? 'expires' : 'never'}
          items={MODELS.map((model) => ({ ...model, disabled }))}
          onChange={({ detail }) => onChange({ ...value, expires: detail.value === 'expires' })}
        />
      </FormField>
      {value.expires && (
        <SpaceBetween direction="horizontal" size="m">
          <FormField label="Expiration date in UTC" constraintText="YYYY-MM-DD." errorText={errors.date}>
            <DateInput
              ref={date}
              format="iso"
              value={value.date}
              disabled={disabled}
              onChange={({ detail }) => onChange({ ...value, date: detail.value })}
            />
          </FormField>
          <FormField label="Expiration time in UTC" constraintText="HH:MM:SS, 24-hour." errorText={errors.time}>
            <TimeInput
              ref={time}
              format="hh:mm:ss"
              use24Hour
              value={value.time}
              disabled={disabled}
              onChange={({ detail }) => onChange({ ...value, time: detail.value })}
            />
          </FormField>
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}
