import { MAX_TAGS, TAG_LIMIT_MESSAGE, validateTags, type Tag, type TagErrors } from '../../components/tags';
import type { UserPool } from './pool-api';

// The pool form's fields, their starting values and their rules (issue 134, requirement "The forms"): S2 builds a
// pool from it, S4 fills it from a pool. A number is typed text until the form is checked.

export type SignIn = 'username' | 'email' | 'phone' | 'both';
export type Tier = 'LITE' | 'ESSENTIALS' | 'PLUS';

export interface PoolForm {
  name: string;
  signIn: SignIn;
  caseSensitive: boolean;
  minimumLength: string;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSymbols: boolean;
  temporaryPasswordDays: string;
  deletionProtection: boolean;
  tier: Tier;
  tags: Tag[];
}

export const NAME_RULE = '1 to 128 characters. Letters, digits, spaces and _ + = , . @ - only.';
export const MINIMUM_LENGTH_RULE = 'A whole number from 6 to 99.';
export const TEMPORARY_DAYS_RULE = 'A whole number from 1 to 365.';

export const MINIMUM_LENGTH_RANGE = { min: 6, max: 99 } as const;
export const TEMPORARY_DAYS_RANGE = { min: 1, max: 365 } as const;

export function initialPoolForm(): PoolForm {
  return {
    name: '',
    signIn: 'username',
    caseSensitive: true,
    minimumLength: '8',
    requireUppercase: true,
    requireLowercase: true,
    requireNumbers: true,
    requireSymbols: true,
    temporaryPasswordDays: '7',
    deletionProtection: false,
    tier: 'ESSENTIALS',
    tags: [],
  };
}

const SIGN_IN_OF: Record<string, SignIn> = {
  '': 'username',
  email: 'email',
  phone_number: 'phone',
  'email phone_number': 'both',
};

/**
 * The form S4 opens with, filled from `pool`: each field as the pool has it, the tags as rows in the order read. A
 * member the read lacks takes the starting value of S2's form.
 */
export function poolFormOf(pool: UserPool): PoolForm {
  const start = initialPoolForm();
  const policy = pool.passwordPolicy;
  const flag = (value: boolean | undefined, fallback: boolean) => value ?? fallback;
  const number = (value: number | undefined, fallback: string) => (value === undefined ? fallback : String(value));
  return {
    name: pool.name ?? '',
    signIn: SIGN_IN_OF[[...pool.usernameAttributes].sort().join(' ')] ?? start.signIn,
    caseSensitive: flag(pool.caseSensitive, start.caseSensitive),
    minimumLength: number(policy.minimumLength, start.minimumLength),
    requireUppercase: flag(policy.requireUppercase, start.requireUppercase),
    requireLowercase: flag(policy.requireLowercase, start.requireLowercase),
    requireNumbers: flag(policy.requireNumbers, start.requireNumbers),
    requireSymbols: flag(policy.requireSymbols, start.requireSymbols),
    temporaryPasswordDays: number(policy.temporaryPasswordValidityDays, start.temporaryPasswordDays),
    deletionProtection: pool.deletionProtection === 'ACTIVE',
    tier: (pool.tier ?? start.tier) as Tier,
    tags: Object.entries(pool.tags).map(([key, value]) => ({ key, value })),
  };
}

const NAME_CHARACTERS = /^[\p{L}\p{M}\p{Nd}_ +=,.@-]+$/u;

/** The name's message, or `undefined` when it passes: 1 to 128 characters of the rule's alphabet, never trimmed. */
export function poolNameError(name: string): string | undefined {
  if (name === '') return 'Enter a user pool name.';
  if ([...name].length > 128) return 'Enter a name of up to 128 characters.';
  if (!NAME_CHARACTERS.test(name)) return 'Use letters, digits, spaces and _ + = , . @ - only.';
  return undefined;
}

function wholeNumberError(text: string, { min, max }: { min: number; max: number }): string | undefined {
  if (!/^\d+$/.test(text)) return `Enter a whole number from ${String(min)} to ${String(max)}.`;
  const value = Number(text);
  return value < min || value > max ? `Enter a whole number from ${String(min)} to ${String(max)}.` : undefined;
}

export function minimumLengthError(text: string): string | undefined {
  return wholeNumberError(text, MINIMUM_LENGTH_RANGE);
}

export function temporaryDaysError(text: string): string | undefined {
  return wholeNumberError(text, TEMPORARY_DAYS_RANGE);
}

const emptyRow = ({ key, value }: Tag) => key === '' && value === '';

/** The tags that are sent: a row with an empty key and an empty value is not one. */
export function sentTags(tags: readonly Tag[]): Tag[] {
  return tags.filter((tag) => !emptyRow(tag));
}

/** The area's `validateTags` over the rows that are sent, given back at each row's own place. */
export function tagRowErrors(tags: readonly Tag[]): { rows: TagErrors[]; limit: string | undefined } {
  const filled = tags.flatMap((tag, index) => (emptyRow(tag) ? [] : [index]));
  const checked = validateTags(filled.map((index) => tags[index] as Tag));
  const rows: TagErrors[] = tags.map(() => ({}));
  filled.forEach((index, at) => {
    rows[index] = checked.rows[at] ?? {};
  });
  return { rows, limit: filled.length > MAX_TAGS ? TAG_LIMIT_MESSAGE : undefined };
}

export interface PoolFormErrors {
  name?: string;
  minimumLength?: string;
  temporaryPasswordDays?: string;
  tags: { rows: TagErrors[]; limit: string | undefined };
}

/** Every field's message; a field that passes has none. */
export function poolFormErrors(form: PoolForm): PoolFormErrors {
  const name = poolNameError(form.name);
  const minimumLength = minimumLengthError(form.minimumLength);
  const temporaryPasswordDays = temporaryDaysError(form.temporaryPasswordDays);
  return {
    ...(name === undefined ? {} : { name }),
    ...(minimumLength === undefined ? {} : { minimumLength }),
    ...(temporaryPasswordDays === undefined ? {} : { temporaryPasswordDays }),
    tags: tagRowErrors(form.tags),
  };
}

/** Whether the form has a message anywhere. */
export function hasErrors(errors: PoolFormErrors): boolean {
  return (
    errors.name !== undefined ||
    errors.minimumLength !== undefined ||
    errors.temporaryPasswordDays !== undefined ||
    errors.tags.limit !== undefined ||
    errors.tags.rows.some(({ key, value }) => key !== undefined || value !== undefined)
  );
}

/** Whether `form` differs from the form S2 opened with (what "Cancel" asks about). */
export function isChanged(form: PoolForm, initial: PoolForm = initialPoolForm()): boolean {
  const { tags, ...rest } = form;
  const { tags: initialTags, ...initialRest } = initial;
  return JSON.stringify(rest) !== JSON.stringify(initialRest) || JSON.stringify(tags) !== JSON.stringify(initialTags);
}
