import type { KeyType } from '@aws-sdk/client-firehose';
import FormField from '@cloudscape-design/components/form-field';
import RadioGroup, { type RadioGroupProps } from '@cloudscape-design/components/radio-group';
import type { SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useState, type Ref } from 'react';

import { ChoiceSelect, NOT_IN_LIST } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import { useHeldChoice } from '../../../components/held-choice';
import { ValueText } from '../../../components/value-text';
import { streamKeyChoices } from '../choices/common/sources';
import type { EncryptionDraft } from './encryption-draft';

const NONE = 'none';

const KEY_TYPES: readonly (RadioGroupProps.RadioButtonDefinition & { value: KeyType })[] = [
  { value: 'AWS_OWNED_CMK', label: 'Service-owned key', description: 'Sends AWS_OWNED_CMK without a key ARN.' },
  {
    value: 'CUSTOMER_MANAGED_CMK',
    label: 'Customer managed key',
    description: 'Sends CUSTOMER_MANAGED_CMK with the ARN of the key you choose.',
  },
];

const NO_ENCRYPTION_OPTION: RadioGroupProps.RadioButtonDefinition = {
  value: NONE,
  label: 'None',
  description: 'Sends no encryption setting.',
};

/** What stands between the parts of a key's description. */
const BETWEEN = ' · ';

/** The chosen key whole, on as many lines as it needs: the closed field cuts what is wider than itself. */
function ChosenKey({ arn, description }: { arn: string; description: string | undefined }) {
  // The description of a listed key names its ARN too.
  const others = description?.split(BETWEEN).filter((part) => part !== arn) ?? [];
  return (
    <>
      <div>
        <ValueText kind="address" value={arn} />
      </div>
      {others.length > 0 && (
        <div>
          <ValueText kind="text" value={others.join(BETWEEN)} />
        </div>
      )}
    </>
  );
}

interface EncryptionFieldsProps {
  connection: AreaConnection;
  draft: EncryptionDraft;
  onChange: (draft: EncryptionDraft) => void;
  /** Offers going without encryption, as when a stream is created. */
  optional?: boolean;
  /** `encryptionKeyError(draft)`, once the form was submitted. */
  keyError?: string | undefined;
  disabled?: boolean;
  /** The key field, for the form to focus when it holds the first error. */
  keyRef?: Ref<SelectProps.Ref> | undefined;
}

/**
 * The key of a stream's own encryption, for a new stream and for one that exists. The draft it first shows is where
 * it starts from: that key stays selected even when the emulator no longer lists it.
 */
export function EncryptionFields({
  connection,
  draft,
  onChange,
  optional = false,
  keyError,
  disabled = false,
  keyRef,
}: EncryptionFieldsProps) {
  const [start] = useState(draft.key);
  const source = useHeldChoice(
    streamKeyChoices(connection.engineOrigin),
    start,
    draft.key,
    (one, other) => one.arn === other.arn,
  );
  const description = draft.key && source.optionOf(draft.key).description;
  const unlisted = description === NOT_IN_LIST;
  return (
    <div inert={disabled}>
      <SpaceBetween size="m">
        <FormField label={optional ? 'Stream encryption - optional' : 'Encryption key type'}>
          <RadioGroup
            ariaLabel={optional ? 'Stream encryption' : 'Encryption key type'}
            items={optional ? [NO_ENCRYPTION_OPTION, ...KEY_TYPES] : KEY_TYPES}
            value={draft.keyType ?? (optional ? NONE : null)}
            onChange={({ detail }) =>
              onChange({ ...draft, keyType: KEY_TYPES.find(({ value }) => value === detail.value)?.value })
            }
          />
        </FormField>
        {draft.keyType === 'CUSTOMER_MANAGED_CMK' && (
          <FormField
            label="KMS key"
            errorText={keyError}
            constraintText={
              draft.key && <ChosenKey arn={draft.key.arn} description={unlisted ? undefined : description} />
            }
          >
            <ChoiceSelect
              ariaLabel="KMS key"
              source={source}
              connection={connection}
              things="KMS keys"
              none="No KMS keys found."
              placeholder="Choose a KMS key"
              // Short enough for the closed field, which would cut what else describes a key.
              triggerVariant={unlisted ? 'option' : 'label'}
              invalid={keyError !== undefined}
              selectRef={keyRef}
              value={draft.key}
              onChange={(key) => onChange({ ...draft, key })}
            />
          </FormField>
        )}
      </SpaceBetween>
    </div>
  );
}
