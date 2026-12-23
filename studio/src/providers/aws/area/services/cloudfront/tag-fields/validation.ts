import type { TagRow } from '../../../lib/tag-rows';

export const MAX_CLOUDFRONT_TAGS = 50;
export const TAG_LIMIT_MESSAGE = 'A distribution can have up to 50 tags.';

const TAG_CHARACTERS = /^[\p{L}\p{Z}\p{N}_.:/=+@-]*$/u;
const ALPHABET_MESSAGE = 'Use letters, numbers, spaces or these characters: _ . : / = + - @.';

function checkKey(key: string, used: ReadonlySet<string>): string | undefined {
  const length = [...key].length;
  if (length < 1 || length > 128) return 'A key must have 1 to 128 characters.';
  if (!TAG_CHARACTERS.test(key)) return ALPHABET_MESSAGE;
  if (key.toLowerCase().startsWith('aws:')) return 'A key cannot begin with “aws:”.';
  if (used.has(key)) return 'This key is already used.';
  return undefined;
}

export function checkCloudFrontTagValue(rawValue: string) {
  const value = rawValue.trim();
  const error =
    [...value].length > 256
      ? 'A value can have up to 256 characters.'
      : TAG_CHARACTERS.test(value)
        ? undefined
        : ALPHABET_MESSAGE;
  return { value, error };
}

export function checkCloudFrontTagRows(rows: readonly TagRow[], existingKeys: readonly string[] = []) {
  const used = new Set(existingKeys.map((key) => key.trim()));
  const errors: (string | undefined)[] = [];
  const valueErrors: (string | undefined)[] = [];
  const tags: TagRow[] = [];
  for (const row of rows) {
    const key = row.key.trim();
    const keyError = checkKey(key, used);
    const { value, error: valueError } = checkCloudFrontTagValue(row.value);
    errors.push(keyError);
    valueErrors.push(valueError);
    if (keyError === undefined) {
      used.add(key);
      if (valueError === undefined) tags.push({ key, value });
    }
  }

  const firstInvalid = errors.findIndex((error, index) => error !== undefined || valueErrors[index] !== undefined);
  return {
    tags,
    errors,
    valueErrors,
    firstInvalid: firstInvalid === -1 ? undefined : firstInvalid,
    limitError: existingKeys.length + rows.length > MAX_CLOUDFRONT_TAGS ? TAG_LIMIT_MESSAGE : undefined,
  };
}
