import { TagsField } from '../../../components/tags-field';
import type { TagRowError } from '../../../lib/tag-rows';
import type { SectionProps } from '../contracts';
import type { TagsDraft, TagsField as TagsFieldName } from './models';

/** The tags of a new cluster or registration. */
export function CreationTagsSection({
  draft,
  onChange,
  errors,
  disabled,
}: Pick<SectionProps<TagsDraft, TagsFieldName>, 'draft' | 'onChange' | 'errors' | 'disabled'>) {
  return (
    <TagsField
      numberRemoveButtons
      rows={draft}
      // The messages come from the shared tag rules through the section's model.
      errors={draft.map((_, index) => errors[`key-${index}`] as TagRowError | undefined)}
      readOnly={disabled}
      onChange={(rows) => onChange(() => rows)}
    />
  );
}
