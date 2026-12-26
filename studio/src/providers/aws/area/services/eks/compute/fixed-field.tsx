import FormField from '@cloudscape-design/components/form-field';
import RadioGroup from '@cloudscape-design/components/radio-group';

import type { ChoiceOption } from '../../../components/use-paged-choices';

interface FixedFieldProps<Value extends string> {
  label: string;
  description?: string;
  options: readonly ChoiceOption[];
  value: Value;
  onChange: (value: Value) => void;
  disabled: boolean;
}

/** One value of a short fixed set, with what each one sends in view. */
export function FixedField<Value extends string>({
  label,
  description,
  options,
  value,
  onChange,
  disabled,
}: FixedFieldProps<Value>) {
  return (
    <FormField label={label} {...(description !== undefined && { description })}>
      <RadioGroup
        value={value}
        items={options.map((option) => ({
          value: option.value,
          label: option.label,
          disabled,
          ...(option.description !== undefined && { description: option.description }),
        }))}
        onChange={({ detail }) => onChange(detail.value as Value)}
      />
    </FormField>
  );
}
