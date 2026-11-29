import { ABSENT } from './format';

// The words of a client's values (issue 134, requirement section 4): each auth flow with its word and its one sentence,
// a validity's unit, rotation. A value outside the known ones is shown as the emulator gave it, an absent one as "-"
// (a validity the read lacks as "Not set: the emulator's default").

export type ValidityKind = 'access' | 'id' | 'refresh';
export type ValidityUnit = 'seconds' | 'minutes' | 'hours' | 'days';

export const VALIDITY_UNITS: readonly ValidityUnit[] = ['seconds', 'minutes', 'hours', 'days'];

interface FlowWords {
  word: string;
  sentence: string;
}

/** The emulator's ten flows, in the order the form offers them. */
const FLOWS: Readonly<Record<string, FlowWords>> = {
  ALLOW_USER_SRP_AUTH: {
    word: 'User SRP',
    sentence: 'A user signs in with a password proved by the secure remote password protocol.',
  },
  ALLOW_USER_PASSWORD_AUTH: {
    word: 'User password',
    sentence: 'A user signs in by sending the username and the password.',
  },
  ALLOW_ADMIN_USER_PASSWORD_AUTH: {
    word: 'Admin user password',
    sentence: 'An administrator signs a user in with the username and the password (AdminInitiateAuth).',
  },
  ALLOW_CUSTOM_AUTH: {
    word: 'Custom authentication',
    sentence: 'A sign-in follows a custom challenge flow. The emulator stores this flow.',
  },
  ALLOW_REFRESH_TOKEN_AUTH: {
    word: 'Refresh token',
    sentence: 'A signed-in user gets new tokens with a refresh token.',
  },
  ALLOW_USER_AUTH: {
    word: 'Choice-based sign-in',
    sentence: 'The user chooses how to sign in. The emulator stores this flow.',
  },
  ALLOW_CLIENT_TOKEN_AUTH: {
    word: 'Client token',
    sentence: 'The emulator stores this flow.',
  },
  ADMIN_NO_SRP_AUTH: {
    word: 'Admin without SRP (legacy)',
    sentence: 'The legacy name of the administrator’s sign-in with a password. The emulator stores this flow.',
  },
  USER_PASSWORD_AUTH: {
    word: 'User password (legacy)',
    sentence: 'The legacy name of the user’s sign-in with a password. The emulator stores this flow.',
  },
  CUSTOM_AUTH_FLOW_ONLY: {
    word: 'Custom authentication only (legacy)',
    sentence: 'The legacy name of the custom challenge flow. The emulator stores this flow.',
  },
};

/** Every flow the emulator accepts, in the form's order. */
export const FLOW_VALUES: readonly string[] = Object.keys(FLOWS);

/** The emulator's default flows of a client made with none given. */
export const DEFAULT_FLOWS: readonly string[] = [
  'ALLOW_REFRESH_TOKEN_AUTH',
  'ALLOW_USER_SRP_AUTH',
  'ALLOW_CUSTOM_AUTH',
];

/** A flow's word; a value outside the enumeration is shown as given. */
export function flowWord(value: string): string {
  return Object.hasOwn(FLOWS, value) ? (FLOWS[value] as FlowWords).word : value;
}

/** A flow's one sentence; a value outside the enumeration has none. */
export function flowSentence(value: string): string | undefined {
  return Object.hasOwn(FLOWS, value) ? (FLOWS[value] as FlowWords).sentence : undefined;
}

/** A unit's word; a value outside the four is shown as given. */
export function unitWord(unit: string): string {
  return unit;
}

/** The unit the emulator takes for a validity read without one: hours, days for the refresh token. */
export function defaultUnit(kind: ValidityKind): ValidityUnit {
  return kind === 'refresh' ? 'days' : 'hours';
}

export function isValidityUnit(value: string | undefined): value is ValidityUnit {
  return VALIDITY_UNITS.some((unit) => unit === value);
}

/**
 * What a validity the client's read lacks shows: the emulator's default is then used. Only the access token's is known
 * (probe 7, section 5: a sign-in through a client with none answers `ExpiresIn` 3600), so only it is told; no value is
 * claimed for the ID or the refresh token.
 */
export function validityNotSet(kind: ValidityKind): string {
  return kind === 'access'
    ? "Not set: the emulator's default (tokens then expire in 1 hour)"
    : "Not set: the emulator's default";
}

/** A validity with its unit, "10 minutes" or "1 day"; a validity the read lacks is `validityNotSet`. */
export function validityText(amount: number | undefined, unit: string | undefined, kind: ValidityKind): string {
  if (amount === undefined) return validityNotSet(kind);
  const word = unitWord(unit ?? defaultUnit(kind));
  const singular = amount === 1 && word.endsWith('s') ? word.slice(0, -1) : word;
  return `${String(amount)} ${singular}`;
}

/** Refresh token rotation: "On" or "Off"; any other value as given, none "-". */
export function rotationText(feature: string | undefined): string {
  if (feature === undefined || feature === '') return ABSENT;
  if (feature === 'ENABLED') return 'On';
  if (feature === 'DISABLED') return 'Off';
  return feature;
}
