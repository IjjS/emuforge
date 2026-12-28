/** The longest name of a DB snapshot. */
export const SNAPSHOT_NAME_MAX = 255;

export const SNAPSHOT_NAME_CONSTRAINT =
  '1 to 255 characters: letters, digits and hyphens. It begins with a letter, does not end with a hyphen and has no two hyphens in a row.';

/** The first rule the new DB snapshot name `value` breaks; `field` is the label of the field that asks for it. */
export function snapshotNameError(value: string, field: string): string | undefined {
  if (value === '') return `Enter a value for ${field}.`;
  if (value.length > SNAPSHOT_NAME_MAX)
    return `A DB snapshot name can have up to ${String(SNAPSHOT_NAME_MAX)} characters.`;
  if (!/^[A-Za-z0-9-]+$/.test(value)) return 'A DB snapshot name can hold letters, digits and hyphens only.';
  if (!/^[A-Za-z]/.test(value)) return 'A DB snapshot name begins with a letter.';
  if (value.endsWith('-')) return 'A DB snapshot name cannot end with a hyphen.';
  if (value.includes('--')) return 'A DB snapshot name cannot have two hyphens in a row.';
  return undefined;
}
