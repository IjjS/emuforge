import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';

import { optional } from '../../../components/choice-select';
import { NONE_DESCRIPTION } from './held-choice';
import type { FixedOption } from './options';

export interface Focusable {
  focus: () => void;
}

export interface FieldState {
  disabled: boolean;
  errors: Readonly<Record<string, string>>;
  bind: (path: string) => (element: Focusable | null) => void;
}

interface FieldProps {
  path: string;
  label: string;
  state: FieldState;
  description?: string | undefined;
  constraint?: string | undefined;
}

export function TextField({
  path,
  label,
  state,
  description,
  constraint,
  value,
  onChange,
  numeric,
}: FieldProps & { value: string | undefined; onChange: (value: string) => void; numeric?: boolean }) {
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: state.errors[path] })}>
      <Input
        ref={state.bind(path)}
        value={value ?? ''}
        disabled={state.disabled}
        inputMode={numeric ? 'numeric' : 'text'}
        onChange={({ detail }) => onChange(detail.value)}
      />
    </FormField>
  );
}

export function FixedField<T extends string>({
  path,
  label,
  state,
  description,
  constraint,
  value,
  onChange,
  options,
  optionalValue,
}: FieldProps & {
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  options: FixedOption<T>[];
  optionalValue?: boolean;
}) {
  const none = { value: '', label: 'None', description: NONE_DESCRIPTION };
  const selected =
    value === undefined
      ? optionalValue
        ? none
        : null
      : (options.find((option) => option.value === value) ?? { value, label: value });
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: state.errors[path] })}>
      <Select
        ref={state.bind(path)}
        ariaLabel={label}
        options={optionalValue ? [none, ...options] : options}
        selectedOption={selected}
        placeholder={`Choose ${label.toLowerCase()}`}
        disabled={state.disabled}
        invalid={state.errors[path] !== undefined}
        triggerVariant="option"
        onChange={({ detail }) => {
          const selectedValue = detail.selectedOption.value;
          if (optionalValue && selectedValue === '') {
            onChange(undefined);
          } else {
            const match = options.find((option) => option.value === selectedValue);
            if (match !== undefined) onChange(match.value);
          }
        }}
      />
    </FormField>
  );
}
