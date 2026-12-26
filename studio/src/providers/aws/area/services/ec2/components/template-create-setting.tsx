import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';

const UNSET = 'unset';

/** A setting with a fixed set of values, each described by what it sends. */
export interface TemplateSetting<T extends string | boolean> {
  label: string;
  unset: { label: string; description: string };
  options: readonly { value: T; label: string; description: string }[];
}

interface TemplateSettingFieldProps<T extends string | boolean> {
  setting: TemplateSetting<T>;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
}

/** One such setting. "Not set" is a choice of its own, as it differs from sending `false`. */
export function TemplateSettingField<T extends string | boolean>({
  setting,
  value,
  onChange,
}: TemplateSettingFieldProps<T>) {
  const options = [
    { value: UNSET, ...setting.unset },
    ...setting.options.map((option) => ({ ...option, value: String(option.value) })),
  ];
  const selected = options.find((option) => option.value === (value === undefined ? UNSET : String(value)));
  return (
    <FormField label={setting.label}>
      <Select
        options={options}
        selectedOption={selected ?? null}
        triggerVariant="option"
        onChange={({ detail }) =>
          onChange(setting.options.find((option) => String(option.value) === detail.selectedOption.value)?.value)
        }
      />
    </FormField>
  );
}
