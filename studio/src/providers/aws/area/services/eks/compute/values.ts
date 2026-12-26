import { EMULATOR_DEFAULT } from '../choices/fixed';
import type { EditorSubject } from '../contracts';

/** A choice that sends nothing: the emulator's default on a new cluster, the current setting on an existing one. */
export const UNSET = '';

export type SwitchChoice = typeof UNSET | 'true' | 'false';

export function unsetOption(subject: EditorSubject, kept: string, description: string = EMULATOR_DEFAULT.description) {
  return subject.mode === 'create' ? EMULATOR_DEFAULT : { value: UNSET, label: kept, description };
}

export function changedRows<Row>(
  start: readonly Row[],
  rows: readonly Row[],
  same: (a: Row, b: Row) => boolean,
): boolean {
  return (
    start.length !== rows.length ||
    rows.some((row, index) => {
      const before = start[index];
      return before === undefined || !same(before, row);
    })
  );
}

export function isBlank(text: string): boolean {
  return text.trim() === '';
}

/** The number a field holds. A fraction or a word stays one, so it counts as a change until it is corrected. */
export function numberOf(text: string): number | undefined {
  return isBlank(text) ? undefined : Number(text);
}

export function sameNumber(a: string, b: string): boolean {
  return Object.is(numberOf(a), numberOf(b));
}

export function textOf(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

export function wholeNumberError(text: string, field: string): string | undefined {
  if (isBlank(text)) return `Enter ${field}.`;
  return /^\d+$/.test(text.trim()) ? undefined : 'Enter a whole number.';
}
