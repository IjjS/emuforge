import Select from '@cloudscape-design/components/select';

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
  return (
    <Select
      triggerVariant="option"
      options={options}
      selectedOption={options.find((option) => option.value === value) ?? null}
      disabled={disabled}
      onChange={({ detail }) => {
        const chosen = options.find((option) => option.value === detail.selectedOption.value);
        if (chosen !== undefined) onChange(chosen.value);
      }}
    />
  );
}
