// The filter of the function list (issue 84, requirement R4.7; issue 721, R1). `ListFunctions` has no filter and
// takes no `Marker` but one it issued, but it returns names in code point order, so the names that start with a text
// are one run of the list: a filtered listing reads the list from its start by the emulator's own markers, passes
// over the names before the run, keeps the names of the run and ends at the first name after it.

/** The longest name the emulator accepts (R0, R2). */
export const NAME_MAX_LENGTH = 64;

/** The characters of a function's name (R0): `a-z`, `A-Z`, `0-9`, `-`, `_`. */
const NAME_ALPHABET = /^[A-Za-z0-9_-]+$/;

/** A filter text that can match some name: of the name alphabet, 1 to 64 characters. */
export function canMatch(text: string): boolean {
  return text.length <= NAME_MAX_LENGTH && NAME_ALPHABET.test(text);
}

/**
 * The names of `items` (in the emulator's order) that start with `text`, the names before the run passed over, and
 * whether a name after the run came, which ends it. Every name of the alphabet is ASCII, so the comparison of
 * UTF-16 code units is the emulator's code point order.
 */
export function readRun<T extends { name: string }>(items: readonly T[], text: string): { kept: T[]; ended: boolean } {
  const kept: T[] = [];
  for (const item of items) {
    if (item.name.startsWith(text)) {
      kept.push(item);
    } else if (item.name > text) {
      return { kept, ended: true };
    }
  }
  return { kept, ended: false };
}
