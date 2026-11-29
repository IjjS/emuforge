import type { UserPoolClient } from './clients-api';
import {
  DEFAULT_FLOWS,
  defaultUnit,
  isValidityUnit,
  VALIDITY_UNITS,
  type ValidityKind,
  type ValidityUnit,
} from './client-format';

// The client form's fields, their starting values and their rules (issue 134, requirement "The forms"): S9 builds a
// client from it, S11 fills it from a client. A number is typed text until the form is checked.

/** A validity: a whole number typed as text and its unit; left empty it is no validity, and its unit is not sent. */
export interface Validity {
  amount: string;
  unit: ValidityUnit;
}

export interface ClientForm {
  name: string;
  generateSecret: boolean;
  flows: string[];
  accessToken: Validity;
  idToken: Validity;
  refreshToken: Validity;
}

export const NAME_RULE = '1 to 128 characters. Letters, digits, spaces and _ + = , . @ - only.';
export const VALIDITY_EMPTY = "Leave empty for the emulator's default.";

/** The range of each validity, in seconds, and how it is told. */
export const VALIDITY_RANGES: Readonly<Record<ValidityKind, { min: number; max: number; text: string }>> = {
  access: { min: 5 * 60, max: 24 * 3600, text: '5 minutes to 1 day' },
  id: { min: 5 * 60, max: 24 * 3600, text: '5 minutes to 1 day' },
  refresh: { min: 60 * 60, max: 3650 * 24 * 3600, text: '60 minutes to 3,650 days' },
};

const SECONDS: Readonly<Record<ValidityUnit, number>> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };

export function initialClientForm(): ClientForm {
  return {
    name: '',
    generateSecret: false,
    flows: [...DEFAULT_FLOWS],
    accessToken: { amount: '', unit: defaultUnit('access') },
    idToken: { amount: '', unit: defaultUnit('id') },
    refreshToken: { amount: '', unit: defaultUnit('refresh') },
  };
}

function validityOf(amount: number | undefined, unit: string | undefined, kind: ValidityKind): Validity {
  return {
    amount: amount === undefined ? '' : String(amount),
    unit: isValidityUnit(unit) ? unit : defaultUnit(kind),
  };
}

/**
 * S11's form filled from `client`: its name and flows, each validity with its unit (one read without a unit shows the
 * unit the emulator takes for it). The secret is not a field of S11.
 */
export function clientFormOf(client: UserPoolClient): ClientForm {
  return {
    name: client.name ?? '',
    generateSecret: false,
    flows: [...client.flows],
    accessToken: validityOf(client.accessTokenValidity, client.units.accessToken, 'access'),
    idToken: validityOf(client.idTokenValidity, client.units.idToken, 'id'),
    refreshToken: validityOf(client.refreshTokenValidity, client.units.refreshToken, 'refresh'),
  };
}

const NAME_CHARACTERS = /^[\p{L}\p{M}\p{Nd}_ +=,.@-]+$/u;

/** The name's message, or `undefined` when it passes: 1 to 128 characters of the rule's alphabet, never trimmed. */
export function clientNameError(name: string): string | undefined {
  if (name === '') return 'Enter a user pool client name.';
  if ([...name].length > 128) return 'Enter a name of up to 128 characters.';
  if (!NAME_CHARACTERS.test(name)) return 'Use letters, digits, spaces and _ + = , . @ - only.';
  return undefined;
}

/** The validity's message, or `undefined` when it is empty or a whole number inside the kind's range in its unit. */
export function validityError(validity: Validity, kind: ValidityKind): string | undefined {
  if (validity.amount === '') return undefined;
  const { min, max, text } = VALIDITY_RANGES[kind];
  const message = `Enter a whole number that is from ${text}.`;
  if (!/^\d+$/.test(validity.amount)) return message;
  const seconds = Number(validity.amount) * SECONDS[validity.unit];
  return seconds < min || seconds > max ? message : undefined;
}

export interface ClientFormErrors {
  name?: string;
  /** S11's rotation rule (`client-save.ts`); the form's own check of the fields never gives it. */
  flows?: string;
  accessToken?: string;
  idToken?: string;
  refreshToken?: string;
}

/** Every field's message; a field that passes has none. */
export function clientFormErrors(form: ClientForm): ClientFormErrors {
  const name = clientNameError(form.name);
  const accessToken = validityError(form.accessToken, 'access');
  const idToken = validityError(form.idToken, 'id');
  const refreshToken = validityError(form.refreshToken, 'refresh');
  return {
    ...(name === undefined ? {} : { name }),
    ...(accessToken === undefined ? {} : { accessToken }),
    ...(idToken === undefined ? {} : { idToken }),
    ...(refreshToken === undefined ? {} : { refreshToken }),
  };
}

/** Whether the form has a message anywhere. */
export function hasErrors(errors: ClientFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** Whether `form` differs from the form S9 opened with (what "Cancel" asks about). */
export function isChanged(form: ClientForm, initial: ClientForm = initialClientForm()): boolean {
  return JSON.stringify(form) !== JSON.stringify(initial);
}

/** The flows with each value once, in the order chosen. */
export function uniqueFlows(flows: readonly string[]): string[] {
  return [...new Set(flows)];
}

export interface SentValidities {
  values: { AccessTokenValidity?: number; IdTokenValidity?: number; RefreshTokenValidity?: number };
  units: { AccessToken?: ValidityUnit; IdToken?: ValidityUnit; RefreshToken?: ValidityUnit };
}

/** What the form sends of the validities: each one given, with its unit; one left empty is absent with its unit. */
export function sentValidities(form: ClientForm): SentValidities {
  const values: SentValidities['values'] = {};
  const units: SentValidities['units'] = {};
  if (form.accessToken.amount !== '') {
    values.AccessTokenValidity = Number(form.accessToken.amount);
    units.AccessToken = form.accessToken.unit;
  }
  if (form.idToken.amount !== '') {
    values.IdTokenValidity = Number(form.idToken.amount);
    units.IdToken = form.idToken.unit;
  }
  if (form.refreshToken.amount !== '') {
    values.RefreshTokenValidity = Number(form.refreshToken.amount);
    units.RefreshToken = form.refreshToken.unit;
  }
  return { values, units };
}

export { VALIDITY_UNITS };
