import { errorsOf, type FieldErrors } from '../common/contract';
import { newRowId } from './rows';

// An ordered list of texts, one field for each: the patterns and keys of a database source.

export interface TextRow {
  id: string;
  text: string;
}

export type TextListDraft = readonly TextRow[];

export interface TextLimits {
  max: number;
  /** The API takes no white space in these. */
  noSpaces?: boolean;
}

export function newTextRow(): TextRow {
  return { id: newRowId(), text: '' };
}

export function textGuidance({ max, noSpaces = false }: TextLimits): string {
  return `1–${String(max)} characters each${noSpaces ? ', without spaces' : ''}.`;
}

/** Why one text of a list cannot be sent. */
export function textError(text: string, { max, noSpaces = false }: TextLimits): string | undefined {
  if (text === '') return 'Enter a value or remove this row.';
  if (noSpaces && /\s/.test(text)) return 'Enter a value without spaces.';
  return text.length > max ? `Use up to ${String(max)} characters.` : undefined;
}

export function textListErrors(rows: TextListDraft, limits: TextLimits): FieldErrors {
  return errorsOf(Object.fromEntries(rows.map(({ text }, index) => [String(index), textError(text, limits)])));
}

export function textListInput(rows: TextListDraft): string[] | undefined {
  return rows.length === 0 ? undefined : rows.map(({ text }) => text);
}
