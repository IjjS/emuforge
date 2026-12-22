import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedChoiceDescription, optional } from '../../../components/choice-select';

import type { USE_DEFAULT } from '../form-options';

export function FormOptionField<T extends string>({
  label,
  options,
  fixed,
  value,
  onChange,
  error,
}: {
  label: string;
  options: readonly { value: T; label: string; description: string }[];
  fixed?: typeof USE_DEFAULT;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  error?: string;
}) {
  const selected = options.find((row) => row.value === value) ?? fixed ?? null;
  return (
    <FormField label={label} {...optional({ errorText: error })}>
      <SpaceBetween size="xxs">
        <Select
          ariaLabel={label}
          options={fixed === undefined ? options : [fixed, ...options]}
          selectedOption={selected}
          onChange={({ detail }) => onChange(options.find((row) => row.value === detail.selectedOption.value)?.value)}
        />
        {selected !== null && <FixedChoiceDescription>{selected.description}</FixedChoiceDescription>}
      </SpaceBetween>
    </FormField>
  );
}
