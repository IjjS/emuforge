import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedChoiceDescription, NOT_IN_LIST, optional } from '../../../components/choice-select';

export function FormOptionField<T extends string>({
  label,
  options,
  fixed,
  value,
  onChange,
  error,
  description,
  disabled = false,
  keepUnlisted = false,
  placeholder,
}: {
  label: string;
  options: readonly { value: T; label: string; description: string }[];
  fixed?: { value: ''; label: string; description?: string };
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  error?: string | undefined;
  description?: string | undefined;
  disabled?: boolean;
  keepUnlisted?: boolean;
  placeholder?: string | undefined;
}) {
  const selected =
    options.find((row) => row.value === value) ??
    (keepUnlisted && value !== undefined ? { value, label: value, description: NOT_IN_LIST } : (fixed ?? null));
  return (
    <FormField label={label} description={description} {...optional({ errorText: error })}>
      <SpaceBetween size="xxs">
        <Select
          ariaLabel={label}
          disabled={disabled}
          {...optional({ placeholder })}
          options={fixed === undefined ? options : [fixed, ...options]}
          selectedOption={selected}
          onChange={({ detail }) => onChange(options.find((row) => row.value === detail.selectedOption.value)?.value)}
        />
        {selected?.description && <FixedChoiceDescription>{selected.description}</FixedChoiceDescription>}
      </SpaceBetween>
    </FormField>
  );
}
