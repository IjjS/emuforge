import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select from '@cloudscape-design/components/select';

import { ChoiceSelect } from '../../../../components/choice-select';
import type { AreaConnection } from '../../../../components/emulator-line';
import { useHeldChoice } from '../../../../components/held-choice';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import type { HeldChoiceSource } from '../../choices/sources';
import { numberRule, type NumberLimits } from './origins-draft';

interface Field {
  label: string;
  error?: string | undefined;
}

interface TextFieldProps extends Field {
  value: string | undefined;
  onChange: (value: string) => void;
  constraint?: string;
  disabled?: boolean;
}

export function TextField({ label, value, onChange, error, constraint, disabled }: TextFieldProps) {
  return (
    <FormField label={label} errorText={error} constraintText={constraint}>
      <Input
        value={value ?? ''}
        disabled={disabled ?? false}
        invalid={Boolean(error)}
        onChange={({ detail }) => onChange(detail.value)}
      />
    </FormField>
  );
}

interface NumberFieldProps extends Field {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  limits?: NumberLimits;
}

export function NumberField({ label, value, onChange, limits = {}, error }: NumberFieldProps) {
  return (
    <FormField label={label} errorText={error} constraintText={numberRule(limits)}>
      <Input
        type="number"
        value={value === undefined ? '' : String(value)}
        invalid={Boolean(error)}
        onChange={({ detail }) => onChange(detail.value === '' ? undefined : Number(detail.value))}
      />
    </FormField>
  );
}

type Option<T extends string> = { value: T; label: string; description: string };

const NOT_SET = { value: '', label: 'Not set', description: 'Leaves this setting out of the request.' };

interface FixedFieldProps<T extends string> extends Field {
  options: readonly Option<T>[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  optional?: boolean;
}

export function FixedField<T extends string>({ label, options, value, onChange, optional, error }: FixedFieldProps<T>) {
  const selected = options.find((option) => option.value === value);
  return (
    <FormField label={label} errorText={error}>
      <Select
        options={optional ? [NOT_SET, ...options] : options}
        selectedOption={selected ?? (value !== undefined ? { value, label: value } : optional ? NOT_SET : null)}
        triggerVariant="option"
        placeholder={`Choose ${label.toLowerCase()}`}
        invalid={Boolean(error)}
        onChange={({ detail }) =>
          onChange(options.find((option) => option.value === detail.selectedOption.value)?.value)
        }
      />
    </FormField>
  );
}

export function FixedMultiField<T extends string>({
  label,
  placeholder = `Choose ${label.toLowerCase()}`,
  options,
  values,
  onChange,
  error,
}: Field & {
  placeholder?: string;
  options: readonly Option<T>[];
  values: readonly T[];
  onChange: (values: T[]) => void;
}) {
  const known = values.map((value) => options.find((option) => option.value === value) ?? { value, label: value });
  return (
    <FormField label={label} errorText={error}>
      <Multiselect
        options={options}
        selectedOptions={known}
        placeholder={placeholder}
        invalid={Boolean(error)}
        deselectAriaLabel={(option) => `Remove ${option.label ?? ''}`}
        onChange={({ detail }) => {
          const next = detail.selectedOptions.flatMap(({ value }) => {
            const match = [...known, ...options].find((option) => option.value === value);
            return match ? [match.value] : [];
          });
          onChange(next);
        }}
      />
    </FormField>
  );
}

export function HeldField({
  label,
  placeholder = `Choose ${label.toLowerCase()}`,
  connection,
  source,
  starting,
  value,
  error,
  optional,
  onChange,
}: Field & {
  placeholder?: string;
  connection: AreaConnection;
  source: HeldChoiceSource;
  starting: string | undefined;
  value: string | undefined;
  optional?: boolean;
  onChange: (value: string | undefined) => void;
}) {
  const selected = value === undefined ? undefined : { value, label: value };
  const start = starting === undefined ? undefined : { value: starting, label: starting };
  const held = useHeldChoice(source, start, selected, (a: ChoiceOption, b: ChoiceOption) => a.value === b.value);
  return (
    <FormField label={label} errorText={error}>
      <ChoiceSelect
        ariaLabel={label}
        connection={connection}
        source={held}
        things={source.things}
        none={source.none}
        value={selected}
        placeholder={placeholder}
        fixed={optional ? NOT_SET.label : undefined}
        fixedDescription={optional ? NOT_SET.description : undefined}
        invalid={Boolean(error)}
        triggerVariant="option"
        onChange={(choice) => onChange(choice?.value)}
      />
    </FormField>
  );
}
