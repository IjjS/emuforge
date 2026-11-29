// The name rule of a state machine and of an execution (issue 86, requirement "The forms", S2 and S5): 1 to 80
// characters, no white space or line break, and none of the 22 characters the emulator was seen to refuse. Every
// limit is one the emulator enforced at the probes; the rule is shown under its field from the start.

/** The longest name, in characters. */
export const NAME_MAX = 80;

/** The 22 characters a name cannot hold, besides white space. */
export const REFUSED_CHARACTERS = [
  '<',
  '>',
  '{',
  '}',
  '[',
  ']',
  '?',
  '*',
  '"',
  '#',
  '%',
  '\\',
  '^',
  '|',
  '~',
  '`',
  '$',
  '&',
  ',',
  ';',
  ':',
  '/',
] as const;

/** The rule as the field's constraint text. */
export const NAME_RULE = `1 to ${String(NAME_MAX)} characters. No spaces or line breaks, and none of ${REFUSED_CHARACTERS.join(' ')}`;

const REFUSED: ReadonlySet<string> = new Set(REFUSED_CHARACTERS);

/** What is wrong with `name` by the rule, or `undefined` when nothing is. An empty name is `required` or not. */
export function nameError(name: string, { required = true }: { required?: boolean } = {}): string | undefined {
  if (name === '') {
    return required ? 'Enter a name.' : undefined;
  }
  const characters = [...name];
  if (characters.length > NAME_MAX) {
    return `Enter a name of up to ${String(NAME_MAX)} characters.`;
  }
  if (characters.some((character) => /\s/u.test(character))) {
    return 'A name cannot hold spaces, tabs or line breaks.';
  }
  const refused = characters.find((character) => REFUSED.has(character));
  if (refused !== undefined) {
    return `A name cannot hold ${refused}.`;
  }
  return undefined;
}
