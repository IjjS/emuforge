import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';

interface FixedChoiceProps<T extends string> {
  label: string;
  /** The member in the sentences, as in "Send DNS as the validation method." */
  member: string;
  description?: string;
  values: readonly T[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
}

/** An optional member with a fixed set of values, each choice shown with what it sends. */
export function FixedChoice<T extends string>({
  label,
  member,
  description,
  values,
  value,
  onChange,
}: FixedChoiceProps<T>) {
  const options = [
    { value: '', label: 'Omit', description: `Leave ${member} out of the request.` },
    ...values.map((each) => ({ value: each, label: each, description: `Send ${each} as ${member}.` })),
  ];
  const selected = options.find((option) => option.value === (value ?? '')) ?? null;
  return (
    // The closed select cuts a long description, so the sentence of the choice made stands under it.
    <FormField label={`${label} - optional`} description={description} constraintText={selected?.description}>
      <Select
        options={options}
        selectedOption={selected}
        onChange={({ detail }) => onChange(values.find((each) => each === detail.selectedOption.value))}
      />
    </FormField>
  );
}
