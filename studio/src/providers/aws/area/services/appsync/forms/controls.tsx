import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';

import { optional } from '../../../components/choice-select';
import { notSetOption, type FixedOption } from './options';

export interface Focusable {
  focus: () => void;
}

export interface FieldState {
  disabled: boolean;
  pending: boolean;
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
  placeholder,
}: FieldProps & {
  value: string | undefined;
  onChange: (value: string) => void;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: state.errors[path] })}>
      <Input
        ref={state.bind(path)}
        value={value ?? ''}
        disabled={state.disabled}
        readOnly={state.pending}
        inputMode={numeric ? 'numeric' : 'text'}
        {...optional({ placeholder })}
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
  defaultValue,
}: FieldProps & {
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  options: FixedOption<T>[];
  optionalValue?: boolean;
  defaultValue?: string;
}) {
  const notSet = notSetOption(defaultValue);
  const selected =
    value === undefined
      ? optionalValue
        ? notSet
        : null
      : (options.find((option) => option.value === value) ?? { value, label: value });
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: state.errors[path] })}>
      <Select
        ref={state.bind(path)}
        ariaLabel={label}
        options={optionalValue ? [notSet, ...options] : options}
        selectedOption={selected}
        placeholder={`Choose ${label.toLowerCase()}`}
        disabled={state.disabled}
        readOnly={state.pending}
        invalid={state.errors[path] !== undefined}
        triggerVariant={value === undefined ? 'label' : 'option'}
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
