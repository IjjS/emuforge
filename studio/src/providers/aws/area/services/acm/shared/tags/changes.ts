import type { Tag } from '@aws-sdk/client-acm';

import { checkTagRows, type TagRow, type TagRowsCheck } from '../../../../lib/tag-rows';

/** A tag to add or overwrite. A new tag without a value is sent as its key alone. */
export interface ChangedTag {
  key: string;
  value: string | undefined;
}

export function heldRows(tags: readonly Tag[]): TagRow[] {
  return tags.map(({ Key, Value }) => ({ key: Key ?? '', value: Value ?? '' }));
}

export interface TagEdit extends Omit<TagRowsCheck, 'tags'> {
  changed: ChangedTag[];
}

/** What `rows` changes of the `held` tags they start with: the overwritten values, then the new keys. */
export function tagEdit(held: readonly TagRow[], rows: readonly TagRow[]): TagEdit {
  const check = checkTagRows(rows, undefined, { awsPrefix: true, lengths: true });
  // A held key is not the developer's to correct here.
  const errors = check.errors.map((error, index) => (index < held.length ? undefined : error));
  const firstInvalid = errors.findIndex(
    (error, index) => error !== undefined || check.valueErrors[index] !== undefined,
  );
  const changed = rows.flatMap(({ key, value }, index): ChangedTag[] => {
    const before = held[index];
    if (before !== undefined) return before.value === value ? [] : [{ key, value }];
    return key === '' ? [] : [{ key, value: value === '' ? undefined : value }];
  });
  return {
    errors,
    valueErrors: check.valueErrors,
    firstInvalid: firstInvalid < 0 ? undefined : firstInvalid,
    changed,
  };
}
