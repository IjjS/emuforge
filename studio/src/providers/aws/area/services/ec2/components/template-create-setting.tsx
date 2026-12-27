import Box from '@cloudscape-design/components/box';
import FormField from '@cloudscape-design/components/form-field';
import Select from '@cloudscape-design/components/select';

import { FixedChoiceDescription } from '../../../components/choice-select';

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
  const chosen = value === undefined ? UNSET : String(value);
  const selected = options.find((option) => option.value === chosen) ?? { value: UNSET, ...setting.unset };
  return (
    <FormField label={setting.label}>
      <Select
        options={options}
        selectedOption={selected}
        triggerVariant="option"
        // Cloudscape's custom trigger content does not get the ID it uses to name the selected value.
        ariaLabel={`${selected.label} ${selected.description}`}
        // The trigger's own description is cut on a narrow page; this one wraps.
        renderOption={({ item }) =>
          item.type === 'trigger' ? (
            <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
              {selected.label}
              <FixedChoiceDescription>{selected.description}</FixedChoiceDescription>
            </Box>
          ) : null
        }
        onChange={({ detail }) =>
          onChange(setting.options.find((option) => String(option.value) === detail.selectedOption.value)?.value)
        }
      />
    </FormField>
  );
}
