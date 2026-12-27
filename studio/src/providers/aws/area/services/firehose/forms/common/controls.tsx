import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Select from '@cloudscape-design/components/select';

import { optional } from '../../../../components/choice-select';
import { chosenProps } from './chosen-props';
import { numberGuidance, type NumberLimits } from './contract';
import { useFields } from './fields-context';
import { choosePlaceholder, NOT_SET, type FixedOption } from './options';

export interface FieldProps {
  path: string;
  label: string;
  description?: string | undefined;
  constraint?: string | undefined;
}

export function TextField({
  path,
  label,
  description,
  constraint,
  value,
  onChange,
  numeric = false,
}: FieldProps & { value: string; onChange: (value: string) => void; numeric?: boolean }) {
  const { errors, pending, bind } = useFields();
  const error = errors[path];
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: error })}>
      <Input
        ref={bind(path)}
        value={value}
        readOnly={pending}
        invalid={error !== undefined}
        inputMode={numeric ? 'numeric' : 'text'}
        onChange={({ detail }) => onChange(detail.value)}
      />
    </FormField>
  );
}

export function NumberField({
  limits,
  ...props
}: Omit<FieldProps, 'constraint'> & { limits: NumberLimits; value: string; onChange: (value: string) => void }) {
  return <TextField {...props} numeric constraint={numberGuidance(limits)} />;
}

/**
 * One of a fixed set. "Not set" is offered only where the stream holds no value, since leaving a held one out would
 * not remove it; `required` offers it nowhere. A held value outside the set stays selected until another is chosen.
 */
export function FixedField<T extends string>({
  path,
  label,
  description,
  constraint,
  options,
  start,
  value,
  onChange,
  required = false,
  placeholder = choosePlaceholder(label),
}: FieldProps & {
  options: readonly FixedOption<T>[];
  start: T | undefined;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  required?: boolean;
  placeholder?: string;
}) {
  const { errors, pending, bind } = useFields();
  const error = errors[path];
  const canUnset = start === undefined && !required;
  const unset = canUnset ? NOT_SET : null;
  const selected =
    value === undefined
      ? unset
      : (options.find((option) => option.value === value) ?? {
          value,
          label: value,
          description: 'What the stream holds now. It cannot be chosen again once it is changed.',
        });
  return (
    <FormField label={label} {...optional({ description, constraintText: constraint, errorText: error })}>
      <Select
        ref={bind(path)}
        options={canUnset ? [NOT_SET, ...options] : options}
        selectedOption={selected}
        placeholder={placeholder}
        readOnly={pending}
        invalid={error !== undefined}
        {...chosenProps(selected)}
        onChange={({ detail }) =>
          onChange(options.find((option) => option.value === detail.selectedOption.value)?.value)
        }
      />
    </FormField>
  );
}

/** True, false or, where the stream holds neither, not set. */
export function BooleanField({
  on,
  off,
  start,
  value,
  onChange,
  ...field
}: FieldProps & {
  /** What true sends, in a sentence. */
  on: string;
  off: string;
  start: boolean | undefined;
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
  required?: boolean;
}) {
  const textOf = (flag: boolean | undefined) => (flag === undefined ? undefined : flag ? 'true' : 'false');
  return (
    <FixedField
      {...field}
      placeholder="Choose On or Off"
      options={[
        { value: 'true', label: 'On', description: on },
        { value: 'false', label: 'Off', description: off },
      ]}
      start={textOf(start)}
      value={textOf(value)}
      onChange={(next) => onChange(next === undefined ? undefined : next === 'true')}
    />
  );
}
