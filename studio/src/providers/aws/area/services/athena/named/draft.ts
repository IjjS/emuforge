import { normalizeLineBreaks } from '../../../components/name-segment';

/** What both forms ask for as text, kept exactly as entered. */
export interface QueryText {
  name: string;
  description: string;
  sql: string;
}

export type QueryTextErrors = Partial<Record<keyof QueryText, string>>;

export const NO_ERRORS: QueryTextErrors = {};
export const EMPTY_TEXT: QueryText = { name: '', description: '', sql: '' };

export const MAX_NAME = 128;
export const MAX_DESCRIPTION = 1024;
export const MAX_SQL = 262_144;

export const upTo = (limit: number) => `${limit.toLocaleString('en-US')} characters`;

/** Whether `text` has more than `limit` characters, one outside the basic plane counted once. */
function exceeds(text: string, limit: number): boolean {
  return text.length > limit && [...text].length > limit;
}

/** White space alone is a name and is SQL to the emulator, so it is let through. */
export function textErrors({ name, description, sql }: QueryText): QueryTextErrors {
  const errors: QueryTextErrors = {};
  if (name === '') errors.name = 'Enter a name.';
  else if (exceeds(name, MAX_NAME)) errors.name = `Use at most ${upTo(MAX_NAME)}.`;
  if (exceeds(description, MAX_DESCRIPTION)) errors.description = `Use at most ${upTo(MAX_DESCRIPTION)}.`;
  if (sql === '') errors.sql = 'Enter the SQL.';
  else if (exceeds(sql, MAX_SQL)) errors.sql = `Use at most ${upTo(MAX_SQL)}.`;
  return errors;
}

export const hasErrors = (errors: object) => Object.keys(errors).length > 0;

export function sameText(one: QueryText, other: QueryText): boolean {
  return one.name === other.name && one.description === other.description && one.sql === other.sql;
}

/**
 * What a text field reports, as the text to keep. A browser field turns every line break into a line feed, so text
 * that differs from the saved one only by that is still the saved one.
 */
export function entered(saved: string, typed: string): string {
  return normalizeLineBreaks(typed) === normalizeLineBreaks(saved) ? saved : typed;
}
