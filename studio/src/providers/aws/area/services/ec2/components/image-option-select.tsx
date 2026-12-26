import Box from '@cloudscape-design/components/box';
import Select from '@cloudscape-design/components/select';

import { FixedChoiceDescription } from '../../../components/choice-select';
import type { ImageOption } from '../image-settings';

interface ImageOptionSelectProps<T extends string> {
  options: readonly ImageOption<T>[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}

/** A fixed choice of an image form, which says closed as well as open what the choice sends. */
export function ImageOptionSelect<T extends string>({
  options,
  value,
  disabled = false,
  onChange,
}: ImageOptionSelectProps<T>) {
  const selected = options.find((option) => option.value === value) ?? null;
  return (
    <Select
      triggerVariant="option"
      options={options}
      selectedOption={selected}
      disabled={disabled}
      // Cloudscape's custom trigger content does not get the ID it uses to name the selected value.
      {...(selected !== null && { ariaLabel: `${selected.label} ${selected.description}` })}
      // The trigger's own description is cut on a narrow page; this one wraps.
      renderOption={({ item }) =>
        item.type === 'trigger' && selected !== null ? (
          <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
            {selected.label}
            <FixedChoiceDescription>{selected.description}</FixedChoiceDescription>
          </Box>
        ) : null
      }
      onChange={({ detail }) => {
        const chosen = options.find((option) => option.value === detail.selectedOption.value);
        if (chosen !== undefined) onChange(chosen.value);
      }}
    />
  );
}
