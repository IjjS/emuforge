import type { RequestFailure } from '../../../../../lib/aws/request';
import type { PasswordPolicy } from './pool-api';
import type { UserAttribute } from './users-api';

// The words of a user and the username's rule by the pool's sign-in kind (issue 134, requirement sections 3 and 4).

const STATUSES: Record<string, string> = {
  FORCE_CHANGE_PASSWORD: 'Force change password',
  CONFIRMED: 'Confirmed',
  UNCONFIRMED: 'Unconfirmed',
  RESET_REQUIRED: 'Reset required',
};

/** A user's status in words; another status as the emulator gave it, an absent one "-". */
export function statusText(status: string | undefined): string {
  if (status === undefined || status === '') return '-';
  return Object.hasOwn(STATUSES, status) ? (STATUSES[status] as string) : status;
}

/** "Enabled" or "Disabled"; an absent value "-". */
export function enabledText(enabled: boolean | undefined): string {
  if (enabled === undefined) return '-';
  return enabled ? 'Enabled' : 'Disabled';
}

/** The indicator type of a user's status: confirmed is success, a status waiting on the user pending, the rest a warning. */
export function statusIndicatorType(status: string | undefined): 'success' | 'pending' | 'warning' | undefined {
  if (status === undefined || status === '') return undefined;
  if (status === 'CONFIRMED') return 'success';
  if (status === 'FORCE_CHANGE_PASSWORD' || status === 'UNCONFIRMED') return 'pending';
  return 'warning';
}

/** The indicator type of the enabled flag: enabled is success, disabled stopped. */
export function enabledIndicatorType(enabled: boolean | undefined): 'success' | 'stopped' | undefined {
  if (enabled === undefined) return undefined;
  return enabled ? 'success' : 'stopped';
}

/** How the pool's users sign in, as S6's username field follows it. */
export type SignInKind = 'username' | 'email' | 'phone' | 'both';

/** The sign-in kind of a pool's `UsernameAttributes`; any set that is none of the four is a plain username. */
export function signInKind(usernameAttributes: readonly string[]): SignInKind {
  const set = new Set(usernameAttributes);
  if (set.size === 1 && set.has('email')) return 'email';
  if (set.size === 1 && set.has('phone_number')) return 'phone';
  if (set.size === 2 && set.has('email') && set.has('phone_number')) return 'both';
  return 'username';
}

export const USERNAME_RULE = '1 to 128 characters. No spaces.';
export const LOWER_CASE_SENTENCE = 'This pool stores usernames in lower case.';

const FIELDS: Record<SignInKind, { label: string; rule: string }> = {
  username: { label: 'Username', rule: USERNAME_RULE },
  email: {
    label: 'Email address',
    rule: 'Users of this pool sign in with an email address. The emulator gives each user an ID as its username.',
  },
  phone: {
    label: 'Phone number',
    rule: 'Users of this pool sign in with a phone number. The emulator gives each user an ID as its username.',
  },
  both: {
    label: 'Email address or phone number',
    rule: 'Users of this pool sign in with an email address or a phone number. The emulator gives each user an ID as its username.',
  },
};

/** S6's username field for a pool: its label, the rule or sentence under it, and the lower case sentence when it applies. */
export function usernameField(
  usernameAttributes: readonly string[],
  caseSensitive: boolean | undefined,
): { label: string; constraint: string[] } {
  const { label, rule } = FIELDS[signInKind(usernameAttributes)];
  return { label, constraint: caseSensitive === false ? [rule, LOWER_CASE_SENTENCE] : [rule] };
}

/** The username's own rule: 1 to 128 characters, no white space. Its message, or `undefined` when it passes. */
export function usernameError(username: string, label = 'username'): string | undefined {
  const word = label.charAt(0).toLowerCase() + label.slice(1);
  // "an email address", but "a username": a word of `u` here is said "you".
  const article = /^[aeio]/u.test(word) ? 'an' : 'a';
  if (username === '') return `Enter ${article} ${word}.`;
  if ([...username].length > 128) return `Enter ${article} ${word} of up to 128 characters.`;
  if (/\s/u.test(username)) return `${article === 'an' ? 'An' : 'A'} ${word} cannot hold a space.`;
  return undefined;
}

/** One row of the attributes a user is made with: the schema's attribute chosen, and its value. */
export interface AttributeRow {
  attribute: string;
  value: string;
}

export interface AttributeRowError {
  attribute?: string;
  value?: string;
}

const emptyRow = ({ attribute, value }: AttributeRow) => attribute === '' && value === '';

/** The rows that are sent: a row with no attribute and no value is not one. */
export function sentAttributes(rows: readonly AttributeRow[]): UserAttribute[] {
  return rows.filter((row) => !emptyRow(row)).map(({ attribute, value }) => ({ name: attribute, value }));
}

/** Each row's messages, at the row's own place: a value without an attribute, an attribute without a value. */
export function attributeRowErrors(rows: readonly AttributeRow[]): AttributeRowError[] {
  return rows.map((row) => {
    if (emptyRow(row)) return {};
    if (row.attribute === '') return { attribute: 'Choose an attribute.' };
    if (row.value === '') return { value: `Enter a value for ${row.attribute}.` };
    return {};
  });
}

/** The pool's password policy as one sentence for the password field; empty when the read gave none of it. */
export function passwordPolicyText(policy: PasswordPolicy): string {
  const parts: string[] = [];
  if (policy.minimumLength !== undefined) parts.push(`Minimum length ${String(policy.minimumLength)}.`);
  const required = [
    policy.requireUppercase === true ? 'upper case letters' : undefined,
    policy.requireLowercase === true ? 'lower case letters' : undefined,
    policy.requireNumbers === true ? 'numbers' : undefined,
    policy.requireSymbols === true ? 'symbols' : undefined,
  ].filter((word) => word !== undefined);
  const known = [policy.requireUppercase, policy.requireLowercase, policy.requireNumbers, policy.requireSymbols];
  if (required.length > 0) parts.push(`Requires ${required.join(', ')}.`);
  else if (known.some((flag) => flag !== undefined)) parts.push('No character types are required.');
  return parts.join(' ');
}

/** S7's "Confirm" when the status is not `UNCONFIRMED`: why it is unavailable. */
export const ONLY_UNCONFIRMED_REASON = 'Only a user that signed up and is not confirmed yet can be confirmed.';

/** The password's own rule for "Set password": 1 to 256 characters, no white space. Its message, or `undefined`. */
export function passwordError(password: string): string | undefined {
  if (password === '') return 'Enter a password.';
  if ([...password].length > 256) return 'Enter a password of up to 256 characters.';
  if (/\s/u.test(password)) return 'A password cannot hold a space.';
  return undefined;
}

/** The two kinds of password "Set password" offers, each with its sentence. */
export const PASSWORD_KINDS = [
  {
    value: 'permanent',
    label: 'Permanent',
    description: "The user can sign in with this password. The user's status becomes Confirmed.",
  },
  {
    value: 'temporary',
    label: 'Temporary',
    description:
      "The user must choose a new password at the first sign-in. The user's status becomes Force change password.",
  },
] as const;

/** What the attributes dialog says about the email. */
export const EMAIL_SENTENCE =
  'Changing the email marks it as not verified unless email_verified is set in the same save.';

/** A refusal's own reason as one text: the emulator's message, else its code, else the state's words. */
export function failureReason(failure: RequestFailure): string {
  switch (failure.kind) {
    case 'not-implemented':
      return 'Not implemented by the emulator';
    case 'access-denied':
    case 'emulator-did-not-answer':
      return failure.message;
    case 'engine-did-not-answer':
      return 'The EmuForge engine did not answer';
    case 'other':
      return failure.message === undefined || failure.message === '' ? failure.code : failure.message;
  }
}

/** What an attribute save that stopped half-way says: the removals were saved, the rest was refused. */
export function halfwaySentence(failure: RequestFailure): string {
  return `The removals were saved. The added and changed attributes were not: ${failure.operation}: ${failureReason(failure)}`;
}
