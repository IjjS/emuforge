import FormField from '@cloudscape-design/components/form-field';
import Input, { type InputProps } from '@cloudscape-design/components/input';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Tiles from '@cloudscape-design/components/tiles';
import type { Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import { encryptionErrors, type EncryptionType, type EncryptionValue } from '../encryption';
import { REUSE_PERIOD_MAX, REUSE_PERIOD_MIN } from '../format';
import { useListedChoice } from './listed-choice';

// A state machine's encryption (issue 86, requirement "The forms", S2 and S4): "AWS owned key", or "Customer managed
// KMS key" with the key chosen from the emulator's keys (the area's KMS key choice) and an optional reuse period of
// 60 to 900 seconds. A key chosen that a later answer lacks stays chosen, described "Not in the emulator's list".

const ENCRYPTION_ITEMS: { value: EncryptionType; label: string; description: string }[] = [
  {
    value: 'AWS_OWNED_KEY',
    label: 'AWS owned key',
    description: "The emulator encrypts the state machine's data with a key of its own.",
  },
  {
    value: 'CUSTOMER_MANAGED_KMS_KEY',
    label: 'Customer managed KMS key',
    description:
      "Encrypted with a key of your local emulator's KMS. An execution starts only when the state machine's role may use the key (kms:GenerateDataKey).",
  },
];

const REUSE_RULE = `A whole number of seconds, ${String(REUSE_PERIOD_MIN)} to ${String(REUSE_PERIOD_MAX)}. Left empty, none is sent.`;
const NO_KEYS = "The emulator's KMS holds no enabled keys. Create one with any tool pointed at the emulator.";

interface EncryptionFieldProps {
  connection: AreaConnection;
  value: EncryptionValue;
  onChange: (value: EncryptionValue) => void;
  /** The key's and the reuse period's messages are shown: the form has been checked. */
  showErrors?: boolean | undefined;
  keyRef?: Ref<SelectProps.Ref> | undefined;
  reusePeriodRef?: Ref<InputProps.Ref> | undefined;
  /** Input is dropped, as while a create is in flight. */
  disabled?: boolean | undefined;
}

export function EncryptionField({
  connection,
  value,
  onChange,
  showErrors = false,
  keyRef,
  reusePeriodRef,
  disabled = false,
}: EncryptionFieldProps) {
  const errors = showErrors ? encryptionErrors(value) : undefined;
  const listed = useListedChoice(kmsKeyChoices(connection.engineOrigin), value.key);
  return (
    <SpaceBetween size="l">
      <FormField label="Encryption">
        <Tiles
          value={value.type}
          items={ENCRYPTION_ITEMS}
          readOnly={disabled}
          onChange={({ detail }) => onChange({ ...value, type: detail.value as EncryptionType })}
        />
      </FormField>
      {value.type === 'CUSTOMER_MANAGED_KMS_KEY' && (
        <>
          <FormField label="KMS key" errorText={errors?.key}>
            <div {...(disabled ? { inert: true } : {})}>
              <ChoiceSelect<KmsKeyChoice>
                source={listed.source}
                connection={connection}
                things="KMS keys"
                placeholder="Choose a KMS key"
                none={NO_KEYS}
                triggerVariant="option"
                invalid={errors?.key !== undefined}
                ariaLabel="KMS key"
                selectRef={keyRef}
                value={value.key}
                onChange={(key) => onChange({ ...value, key })}
              />
            </div>
          </FormField>
          <FormField
            label="Data key reuse period - optional"
            constraintText={REUSE_RULE}
            errorText={errors?.reusePeriod}
          >
            <Input
              ref={reusePeriodRef}
              value={value.reusePeriod}
              inputMode="numeric"
              readOnly={disabled}
              invalid={errors?.reusePeriod !== undefined}
              autoComplete={false}
              onChange={({ detail }) => onChange({ ...value, reusePeriod: detail.value })}
            />
          </FormField>
        </>
      )}
    </SpaceBetween>
  );
}
