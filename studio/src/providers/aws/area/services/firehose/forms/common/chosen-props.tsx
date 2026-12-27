import type { SelectProps } from '@cloudscape-design/components/select';

import { Chosen } from './chosen';

/**
 * How a closed field shows its choice: the whole label and description, on as many lines as they need. Cloudscape's
 * own trigger cuts both at the field's width, which hides the end of an ARN on a narrow page.
 */
export function chosenProps(
  selected: SelectProps.Option | null,
): Pick<SelectProps, 'triggerVariant' | 'renderOption' | 'ariaLabel'> {
  if (selected === null) return { triggerVariant: 'option' };
  const { label = selected.value ?? '', description } = selected;
  return {
    triggerVariant: 'option',
    renderOption: ({ item }) => (item.type === 'trigger' ? <Chosen label={label} description={description} /> : null),
    // Cloudscape does not name the field by custom trigger content.
    ariaLabel: description === undefined ? label : `${label} ${description}`,
  };
}
