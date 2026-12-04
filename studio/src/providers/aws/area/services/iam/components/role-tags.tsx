import type { Ref } from 'react';

import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import type { TagRow, TagRowsCheck } from '../../../lib/tag-rows';
import { TAGS_MAX } from './create-role-rules';

interface RoleTagsProps {
  tags: readonly TagRow[];
  onChange: (tags: TagRow[]) => void;
  validation?: TagRowsCheck | undefined;
  tagsRef: Ref<TagsFieldRef>;
}

export function RoleTags({ tags, onChange, validation, tagsRef }: RoleTagsProps) {
  return (
    <TagsField
      ref={tagsRef}
      rows={tags}
      onChange={onChange}
      errors={validation?.errors}
      valueErrors={validation?.valueErrors}
      maxRows={TAGS_MAX}
      maxRowsReason="A role can have up to 50 tags."
    />
  );
}
