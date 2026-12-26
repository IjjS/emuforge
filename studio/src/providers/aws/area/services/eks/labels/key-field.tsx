import FormField from '@cloudscape-design/components/form-field';
import type { SelectProps } from '@cloudscape-design/components/select';
import type { Ref } from 'react';

import { ChoiceSelect } from '../../../components/choice-select';
import type { AreaConnection } from '../../../components/emulator-line';
import type { KmsKeyChoice } from '../../../components/kms-key-choices';
import { EMULATOR_DEFAULT } from '../choices/fixed';
import { encryptionKeyChoices } from '../choices/sources';

interface KeyFieldProps {
  connection: AreaConnection;
  value: KmsKeyChoice | undefined;
  onChange: (key: KmsKeyChoice | undefined) => void;
  /** The key can be left out of the request. */
  optional?: boolean;
  error?: string | undefined;
  selectRef?: Ref<SelectProps.Ref>;
}

/** The KMS key for the cluster's secrets, one of the enabled keys. */
export function KeyField({ connection, value, onChange, optional = false, error, selectRef }: KeyFieldProps) {
  return (
    <FormField
      label={optional ? 'KMS key - optional' : 'KMS key'}
      description="Records the selected key for secrets."
      errorText={error}
    >
      <ChoiceSelect
        ariaLabel="KMS key"
        source={encryptionKeyChoices(connection.engineOrigin)}
        connection={connection}
        things="KMS keys"
        none="No enabled KMS keys"
        placeholder="Choose a KMS key"
        fixed={optional ? EMULATOR_DEFAULT.label : undefined}
        fixedDescription={optional ? EMULATOR_DEFAULT.description : undefined}
        triggerVariant="option"
        invalid={error !== undefined}
        selectRef={selectRef}
        value={value}
        onChange={onChange}
      />
    </FormField>
  );
}
