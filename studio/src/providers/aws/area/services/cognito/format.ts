import type {
  DeletionProtectionType,
  UserPoolMfaType,
  UserPoolTierType,
  UsernameAttributeType,
} from '@aws-sdk/client-cognito-identity-provider';

// The words of a user pool's values (issue 134, requirement section 4): an unknown value is shown as the emulator
// gave it, an absent one as "-".

export const ABSENT = '-';

const PROTECTION: Record<DeletionProtectionType, string> = { ACTIVE: 'On', INACTIVE: 'Off' };
const MFA: Record<UserPoolMfaType, string> = { OFF: 'Off', OPTIONAL: 'Optional', ON: 'Required' };
const TIER: Record<UserPoolTierType, string> = { LITE: 'Lite', ESSENTIALS: 'Essentials', PLUS: 'Plus' };

function word<T extends string>(words: Record<T, string>, value: string | undefined): string {
  if (value === undefined || value === '') return ABSENT;
  return Object.hasOwn(words, value) ? words[value as T] : value;
}

export function deletionProtectionText(value: string | undefined): string {
  return word(PROTECTION, value);
}

export function mfaText(value: string | undefined): string {
  return word(MFA, value);
}

export function tierText(value: string | undefined): string {
  return word(TIER, value);
}

/**
 * How a pool's users sign in, from its `UsernameAttributes`: none → "Username", `email` → "Email", `phone_number` →
 * "Phone number", both → "Email or phone number"; any other set is shown as given.
 */
export function signInText(attributes: readonly (UsernameAttributeType | string)[] | undefined): string {
  const set = new Set(attributes ?? []);
  if (set.size === 0) return 'Username';
  if (set.size === 1 && set.has('email')) return 'Email';
  if (set.size === 1 && set.has('phone_number')) return 'Phone number';
  if (set.size === 2 && set.has('email') && set.has('phone_number')) return 'Email or phone number';
  return [...set].join(', ');
}

/** "Yes" or "No" for a flag the pool holds; an absent one is "-". */
export function yesNoText(value: boolean | undefined): string {
  if (value === undefined) return ABSENT;
  return value ? 'Yes' : 'No';
}

/** A password requirement: "Required" or "Not required"; an absent one is "-". */
export function requirementText(value: boolean | undefined): string {
  if (value === undefined) return ABSENT;
  return value ? 'Required' : 'Not required';
}

/** Whether usernames are case sensitive: a pool read without the setting is shown as the emulator's default, "-". */
export function caseSensitivityText(value: boolean | undefined): string {
  if (value === undefined) return ABSENT;
  return value ? 'Case sensitive' : 'Not case sensitive';
}

/** A count of days, "1 day" or "7 days"; an absent one is "-". */
export function daysText(value: number | undefined): string {
  if (value === undefined) return ABSENT;
  return `${String(value)} ${value === 1 ? 'day' : 'days'}`;
}

/** A number as text; an absent one is "-". */
export function numberText(value: number | undefined): string {
  return value === undefined ? ABSENT : String(value);
}

/** A set of names as read, joined; an empty set is "-". */
export function listText(values: readonly string[]): string {
  return values.length === 0 ? ABSENT : values.join(', ');
}
