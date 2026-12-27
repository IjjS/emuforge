import type { Change } from '../common/contract';

export interface TextRule {
  /** What to say of an empty text; without it the field may be empty. */
  missing?: string | undefined;
  max: number;
  /** Why a text of a right length is refused. */
  invalid?: ((text: string) => string | undefined) | undefined;
}

/** Why a text cannot be sent. One the stream holds is not judged; `stored` tells its blank from an empty new form. */
export function textError(
  text: string,
  start: string,
  stored: boolean,
  { missing, max, invalid }: TextRule,
): string | undefined {
  if (stored && text === start) return undefined;
  if (text === '') return missing;
  return text.length > max ? `Use up to ${String(max)} characters.` : invalid?.(text);
}

/** A text of a group that is replaced as a whole: cleared, it is left out, and the emulator drops it. */
export function replacedText(text: string, held: string | undefined): string | undefined {
  return text === (held ?? '') ? held : text === '' ? undefined : text;
}

export const spacesAlone = (text: string) => (text.trim() === '' ? 'Enter more than spaces.' : undefined);

/** Sets one member of the latest draft. */
export function setterOf<Draft, Key extends keyof Draft>(onChange: Change<Draft>, key: Key) {
  return (value: Draft[Key]) => onChange((latest) => ({ ...latest, [key]: value }));
}
