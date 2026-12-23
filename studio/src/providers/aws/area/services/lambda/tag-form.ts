import { checkTagRows, type TagRow, type TagRowError } from '../../lib/tag-rows';

export const TAG_LENGTHS = 'Use at most 128 characters for the key and 256 for the value.';
export const TAG_LIMIT = 'A function can have up to 50 tags.';

const KEY_ERRORS: Record<TagRowError, string> = {
  'Enter a key.': 'Enter a tag key.',
  'This key is already used.': 'This key is already in use.',
  'A key cannot begin with “aws:”.': 'Tag keys cannot start with aws:.',
  'A key can have up to 128 characters.': TAG_LENGTHS,
};

export function checkFunctionTag(tag: TagRow, existing: readonly TagRow[]) {
  const duplicate = existing.some(({ key }) => key === tag.key);
  // Normalize only the reserved prefix for validation. Tag identity and the pair sent are case-sensitive.
  const reserved = tag.key.slice(0, 4).toLowerCase() === 'aws:';
  const key = reserved ? `aws:${tag.key.slice(4)}` : tag.key;
  const checked = checkTagRows([{ ...tag, key }], duplicate ? key : undefined, {
    awsPrefix: true,
    blankRows: true,
    lengths: true,
  });
  const keyError = checked.errors[0];
  return {
    key: keyError === undefined ? (existing.length >= 50 ? TAG_LIMIT : undefined) : KEY_ERRORS[keyError],
    value: checked.valueErrors[0] === undefined ? undefined : TAG_LENGTHS,
  };
}
