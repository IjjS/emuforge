export interface TagRow {
  key: string;
  value: string;
}

/** A key's message: shown at the row's key field. */
export type TagRowError =
  | 'Enter a key.'
  | 'This key is already used.'
  | 'A key cannot begin with “aws:”.'
  | 'A key can have up to 128 characters.';

/** A value's message: shown at the row's value field. */
export type TagValueError = 'A value can have up to 256 characters.';

const VALUE_LENGTH: TagValueError = 'A value can have up to 256 characters.';

export interface TagRowsCheck {
  errors: (TagRowError | undefined)[];
  valueErrors: (TagValueError | undefined)[];
  firstInvalid: number | undefined;
  tags: TagRow[];
}

/**
 * The rules a form adds to the rows' checks, each off unless the form asks for it: S3's, KMS's and Secrets Manager's
 * key rules, which RDS, EC2 and VPC do not have.
 */
export interface TagRowOptions {
  /** A key that begins `aws:` is refused. */
  awsPrefix?: boolean;
  /** A row with both fields empty is refused with "Enter a key." instead of being dropped. */
  blankRows?: boolean;
  /** A key of more than 128 characters and a value of more than 256 are refused. */
  lengths?: boolean;
}

/** The characters of a text, counted as the API counts them. */
function characters(value: string): number {
  return [...value].length;
}

/** The key message of a row, in the order a form shows them: empty, length, `aws:`, used twice. */
function keyError(row: TagRow, used: ReadonlySet<string>, options: TagRowOptions): TagRowError | undefined {
  if (row.key === '') {
    return options.blankRows === true || row.value !== '' ? 'Enter a key.' : undefined;
  }
  if (options.lengths === true && characters(row.key) > 128) return 'A key can have up to 128 characters.';
  if (options.awsPrefix === true && row.key.startsWith('aws:')) return 'A key cannot begin with “aws:”.';
  if (used.has(row.key)) return 'This key is already used.';
  return undefined;
}

/**
 * Check the rows in order, counting the form's own first tag when it supplies one. A row with a key message or a value
 * message is not a tag; a key a row holds counts for the rows after it, whatever the row's value.
 */
export function checkTagRows(rows: readonly TagRow[], reservedKey?: string, options: TagRowOptions = {}): TagRowsCheck {
  const used = new Set(reservedKey === undefined ? [] : [reservedKey]);
  const tags: TagRow[] = [];
  const errors: (TagRowError | undefined)[] = [];
  const valueErrors: (TagValueError | undefined)[] = [];
  for (const row of rows) {
    const error = keyError(row, used, options);
    const valueError = options.lengths === true && characters(row.value) > 256 ? VALUE_LENGTH : undefined;
    errors.push(error);
    valueErrors.push(valueError);
    if (row.key === '') continue;
    if (error === undefined) used.add(row.key);
    if (error === undefined && valueError === undefined) tags.push(row);
  }
  const firstInvalid = errors.findIndex((error, index) => error !== undefined || valueErrors[index] !== undefined);
  return { errors, valueErrors, firstInvalid: firstInvalid < 0 ? undefined : firstInvalid, tags };
}
