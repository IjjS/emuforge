export interface SecretDraft {
  format: 'string' | 'binary';
  text: string;
  file: File | undefined;
}

export const EMPTY_SECRET_DRAFT: SecretDraft = { format: 'string', text: '', file: undefined };

/** The message of an empty value, by the kind of value. */
export function missingValueMessage(draft: SecretDraft): string {
  return draft.format === 'string' ? 'Enter a secret value.' : 'Choose a file.';
}

export function hasValue(draft: SecretDraft): boolean {
  return draft.format === 'string' ? draft.text !== '' : draft.file !== undefined;
}

export async function secretValueInput(draft: SecretDraft, signal: AbortSignal) {
  if (draft.format === 'string') return { SecretString: draft.text };
  if (draft.file === undefined) throw new Error('Choose a file.');
  const bytes = new Uint8Array(await draft.file.arrayBuffer());
  signal.throwIfAborted();
  return { SecretBinary: bytes };
}

/** The key a secret has when none was chosen. */
export const DEFAULT_KEY_ALIAS = 'alias/aws/secretsmanager';

export const DEFAULT_KEY_DESCRIPTION = 'No key is sent. The secret reports no key.';
export const RESET_KEY_DESCRIPTION = 'The secret is set back to its default key, alias/aws/secretsmanager.';
export const KEY_FIELD_DESCRIPTION = 'Only enabled symmetric keys can encrypt a secret in the emulator.';

/** The shape of a secret's name: 1 to 512 of letters, digits and `/ _ + = . @ - !`. */
export const NAME_CONSTRAINT = '1 to 512 characters: letters, digits and /_+=.@-!';
const NAME_PATTERN = /^[A-Za-z0-9/_+=.@!-]{1,512}$/;

export function isValidSecretName(name: string): boolean {
  return NAME_PATTERN.test(name);
}
