import Box from '@cloudscape-design/components/box';
import Checkbox from '@cloudscape-design/components/checkbox';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';

import { FixedChoiceDescription, NOT_IN_LIST, optional } from '../../../components/choice-select';
import { removeSaved, type FixedOption, type RemovableText, type Unset } from './settings';

const UNSET = 'athena:unset';

interface FixedFieldProps<T extends string> {
  label: string;
  description?: string | undefined;
  error?: string | undefined;
  options: readonly FixedOption<T>[];
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** The first choice. Without one the field cannot be emptied. */
  unset?: Unset | undefined;
}

/** One of a fixed set. A saved value outside the set stays selected until another is chosen. */
export function FixedField<T extends string>({
  label,
  description,
  error,
  options,
  value,
  onChange,
  unset,
}: FixedFieldProps<T>) {
  const first = unset && { value: UNSET, ...unset };
  const choices: SelectProps.Option[] = options.map((option) => ({ label: option.value, ...option }));
  const selected =
    value === undefined
      ? first
      : (choices.find((choice) => choice.value === value) ?? { value, label: value, description: NOT_IN_LIST });
  return (
    <FormField label={label} {...optional({ description, errorText: error })}>
      <Select
        options={first === undefined ? choices : [first, ...choices]}
        selectedOption={selected ?? null}
        placeholder="Choose one"
        triggerVariant="option"
        invalid={error !== undefined}
        // Cloudscape does not name the field by custom trigger content.
        {...(selected !== undefined && { ariaLabel: `${selected.label ?? ''} ${selected.description ?? ''}` })}
        renderOption={({ item }) =>
          item.type === 'trigger' ? (
            <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
              {item.option.label}
              <FixedChoiceDescription>{item.option.description ?? ''}</FixedChoiceDescription>
            </Box>
          ) : null
        }
        onChange={({ detail }) =>
          onChange(options.find((option) => option.value === detail.selectedOption.value)?.value)
        }
      />
    </FormField>
  );
}

interface RemovableTextFieldProps {
  label: string;
  constraint?: string | undefined;
  error?: string | undefined;
  /** The setting inside a sentence: "expected bucket owner". */
  setting: string;
  /** The group holds a value, which "Remove" clears. */
  removable: boolean;
  value: RemovableText;
  onChange: (value: RemovableText) => void;
  inputMode?: 'text' | 'numeric';
}

/** A typed value. Where the group holds one, emptying the text does not clear it: that is asked for with "Remove". */
export function RemovableTextField({
  label,
  constraint,
  error,
  setting,
  removable,
  value,
  onChange,
  inputMode = 'text',
}: RemovableTextFieldProps) {
  return (
    <SpaceBetween size="xs">
      <FormField label={label} {...optional({ constraintText: constraint, errorText: error })}>
        <Input
          value={value.text}
          disabled={value.removed}
          invalid={error !== undefined}
          inputMode={inputMode}
          onChange={({ detail }) => onChange({ ...value, text: detail.value })}
        />
      </FormField>
      {removable && (
        <Checkbox
          checked={value.removed}
          description={removeSaved(setting).description}
          onChange={({ detail }) => onChange({ ...value, removed: detail.checked })}
        >
          {`Remove ${setting}`}
        </Checkbox>
      )}
    </SpaceBetween>
  );
}
