// What the blocks of a group's configuration share. The emulator replaces such a block whole, and tells an empty map or
// list in it from one that is missing.

/** A map or a list as rows. `sent` tells an empty one from none, and the rows stay while it is off. */
export interface Rows<T> {
  sent: boolean;
  rows: readonly T[];
}

/** One entry of a map of texts, exactly as typed. */
export interface Entry {
  key: string;
  value: string;
}

/** By the row's place. */
export type RowErrors = readonly (string | undefined)[];

export function rowsDraft<S, T>(saved: S | undefined, rowsOf: (saved: S) => T[]): Rows<T> {
  return saved === undefined ? { sent: false, rows: [] } : { sent: true, rows: rowsOf(saved) };
}

export const mapDraft = (saved: Record<string, string> | undefined): Rows<Entry> =>
  rowsDraft(saved, (map) => Object.entries(map).map(([key, value]) => ({ key, value })));

export const mapInput = ({ sent, rows }: Rows<Entry>): Record<string, string> | undefined =>
  sent ? Object.fromEntries(rows.map(({ key, value }) => [key, value])) : undefined;

/** Two rows of one key would send the last alone. `noun` is what a key is called: "key". */
export function keyErrors({ sent, rows }: Rows<{ key: string }>, noun: string): RowErrors {
  if (!sent) return [];
  return rows.map(({ key }, at) => {
    if (key === '') return `Enter a ${noun}.`;
    return rows.findIndex((row) => row.key === key) < at ? `This ${noun} is already used.` : undefined;
  });
}

const given = (value: object) => Object.entries(value).filter(([, member]) => member !== undefined);

/** Whether two values say the same: a list in its order, a map in any, and a member left out as one not given. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const members = new Map(given(b));
  const own = given(a);
  return (
    own.length === members.size && own.every(([key, member]) => members.has(key) && same(member, members.get(key)))
  );
}

/** The members that are given, `undefined` when there is none. */
export function orNothing<T extends object>(members: T): T | undefined {
  return given(members).length === 0 ? undefined : members;
}

/**
 * A block to send on an edit: all of it once anything in it differs from `start`, the block of the untouched draft. A
 * block that lost its last setting is sent empty, which clears it.
 */
export function replacement<T extends object>(block: T, start: T | undefined): T | undefined {
  return same(block, start) ? undefined : block;
}

/** Whether the errors of any of these forms say anything, however deep they stand. */
export function hasErrors(errors: unknown): boolean {
  if (typeof errors === 'object' && errors !== null) return Object.values(errors).some(hasErrors);
  return errors !== undefined;
}
