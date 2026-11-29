import type {
  ExplicitAuthFlowsType,
  TokenValidityUnitsType,
  UpdateUserPoolClientCommandInput,
  UserPoolClientType,
} from '@aws-sdk/client-cognito-identity-provider';

import { flowWord, validityText, type ValidityKind } from './client-format';
import { clientFormOf, uniqueFlows, type ClientForm, type Validity } from './client-form';
import { clientOf, type UserPoolClient } from './clients-api';

// A save of S11 put together (issue 134, requirement "A save" and "A client with refresh token rotation", design task
// 6). `UpdateUserPoolClient` resets every member left out, so the save sends `ClientName` and every member of the
// operation that the read made at the save has, with the developer's value in each field the developer changed since
// the form opened. A field the developer changed that the client has changed too since then is a conflict, and nothing
// is sent. The secret, the dates and `GenerateSecret` are no members of the update and are never sent.

/** A field of the form: the name, the flows, and each validity with its unit. */
export type ClientField = 'name' | 'flows' | 'accessToken' | 'idToken' | 'refreshToken';

export const CLIENT_FIELDS: readonly ClientField[] = ['name', 'flows', 'accessToken', 'idToken', 'refreshToken'];

export const CLIENT_FIELD_LABELS: Record<ClientField, string> = {
  name: 'User pool client name',
  flows: 'Authentication flows',
  accessToken: 'Access token validity',
  idToken: 'ID token validity',
  refreshToken: 'Refresh token validity',
};

export const REFRESH_FLOW = 'ALLOW_REFRESH_TOKEN_AUTH';

export const ROTATION_MESSAGE =
  'Refresh token rotation is on for this user pool client, and the emulator refuses ALLOW_REFRESH_TOKEN_AUTH with it. Remove that flow to save.';

/** The input of `UpdateUserPoolClient` but the two ids, which the call supplies. */
export type ClientSaveInput = Omit<UpdateUserPoolClientCommandInput, 'UserPoolId' | 'ClientId'>;

export type ClientSave =
  | { kind: 'input'; input: ClientSaveInput }
  | { kind: 'conflict'; fields: ClientField[]; now: ClientForm }
  | { kind: 'rotation' };

/** The members of `UpdateUserPoolClient` a read of the client can give back, sent as that read has them. */
const UPDATE_MEMBERS = [
  'RefreshTokenValidity',
  'AccessTokenValidity',
  'IdTokenValidity',
  'TokenValidityUnits',
  'ReadAttributes',
  'WriteAttributes',
  'ExplicitAuthFlows',
  'SupportedIdentityProviders',
  'CallbackURLs',
  'LogoutURLs',
  'DefaultRedirectURI',
  'AllowedOAuthFlows',
  'AllowedOAuthScopes',
  'AllowedOAuthFlowsUserPoolClient',
  'AnalyticsConfiguration',
  'PreventUserExistenceErrors',
  'EnableTokenRevocation',
  'EnablePropagateAdditionalUserContextData',
  'AuthSessionValidity',
  'RefreshTokenRotation',
] as const satisfies readonly (keyof UserPoolClientType & keyof ClientSaveInput)[];

type ValidityField = 'accessToken' | 'idToken' | 'refreshToken';

const VALIDITIES: Readonly<
  Record<
    ValidityField,
    {
      kind: ValidityKind;
      member: 'AccessTokenValidity' | 'IdTokenValidity' | 'RefreshTokenValidity';
      unit: keyof TokenValidityUnitsType;
    }
  >
> = {
  accessToken: { kind: 'access', member: 'AccessTokenValidity', unit: 'AccessToken' },
  idToken: { kind: 'id', member: 'IdTokenValidity', unit: 'IdToken' },
  refreshToken: { kind: 'refresh', member: 'RefreshTokenValidity', unit: 'RefreshToken' },
};

const validityValue = ({ amount, unit }: Validity) => (amount === '' ? '' : `${String(Number(amount))} ${unit}`);

/** A field's value in a form, in a shape two forms can be compared by: the flows as a set. */
function fieldValue(form: ClientForm, field: ClientField): string {
  switch (field) {
    case 'name':
      return form.name;
    case 'flows':
      return JSON.stringify(uniqueFlows(form.flows).sort());
    case 'accessToken':
    case 'idToken':
    case 'refreshToken':
      return validityValue(form[field]);
  }
}

/** Whether `field` differs between two forms. */
export function fieldChanged(field: ClientField, a: ClientForm, b: ClientForm): boolean {
  return fieldValue(a, field) !== fieldValue(b, field);
}

/** `value` without its members that are `undefined`: a member left out is absent, not sent empty. */
function present<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, member]) => member !== undefined)) as T;
}

/** Whether rotation `rotation` and the flows `flows` make the pair the emulator refuses on every save. */
export function rotationRefuses(rotation: string | undefined, flows: readonly string[]): boolean {
  return rotation === 'ENABLED' && flows.includes(REFRESH_FLOW);
}

/**
 * Puts a save together from the client the form opened with (`opening`), the read made at the save (`saved`, as
 * `DescribeUserPoolClient` gave it) and the developer's entries (checked, their numbers whole).
 */
export function clientSave(opening: UserPoolClient, saved: UserPoolClientType, entries: ClientForm): ClientSave {
  const opened = clientFormOf(opening);
  const current = clientFormOf(clientOf(saved, opening.id));
  const changed = CLIENT_FIELDS.filter((field) => fieldChanged(field, entries, opened));
  const conflicts = changed.filter((field) => fieldChanged(field, current, opened));
  if (conflicts.length > 0) return { kind: 'conflict', fields: conflicts, now: current };

  const input: ClientSaveInput = {};
  if (saved.ClientName !== undefined) input.ClientName = saved.ClientName;
  for (const member of UPDATE_MEMBERS) {
    if (saved[member] !== undefined) Object.assign(input, { [member]: saved[member] });
  }
  const mine = new Set(changed);
  if (mine.has('name')) input.ClientName = entries.name;
  if (mine.has('flows')) input.ExplicitAuthFlows = uniqueFlows(entries.flows) as ExplicitAuthFlowsType[];
  const units: TokenValidityUnitsType = { ...saved.TokenValidityUnits };
  for (const field of ['accessToken', 'idToken', 'refreshToken'] as const) {
    if (!mine.has(field)) continue;
    const { member, unit } = VALIDITIES[field];
    const validity = entries[field];
    input[member] = validity.amount === '' ? undefined : Number(validity.amount);
    units[unit] = validity.amount === '' ? undefined : validity.unit;
  }
  const sentUnits = present(units);
  input.TokenValidityUnits = Object.keys(sentUnits).length > 0 ? sentUnits : undefined;

  if (rotationRefuses(saved.RefreshTokenRotation?.Feature, input.ExplicitAuthFlows ?? [])) return { kind: 'rotation' };
  return { kind: 'input', input: present(input) };
}

/**
 * The entries after a conflict, compared from then on with `next`: each field the developer changed since `opening`
 * keeps the developer's value, each other field takes the value `next` has.
 */
export function rebaseEntries(entries: ClientForm, opening: UserPoolClient, next: UserPoolClient): ClientForm {
  const opened = clientFormOf(opening);
  const now = clientFormOf(next);
  const rebased: ClientForm = { ...entries };
  for (const field of CLIENT_FIELDS) {
    if (fieldChanged(field, entries, opened)) continue;
    switch (field) {
      case 'name':
        rebased.name = now.name;
        break;
      case 'flows':
        rebased.flows = now.flows;
        break;
      case 'accessToken':
      case 'idToken':
      case 'refreshToken':
        rebased[field] = now[field];
        break;
    }
  }
  return rebased;
}

/** A field's value as text, for a conflict's "now {value}"; the name is given as it is, for its own drawing. */
export function fieldText(field: Exclude<ClientField, 'name'>, form: ClientForm): string {
  if (field === 'flows') {
    const flows = uniqueFlows(form.flows);
    return flows.length === 0 ? 'no flows' : flows.map(flowWord).join(', ');
  }
  const { amount, unit } = form[field];
  return amount === '' ? "the emulator's default" : validityText(Number(amount), unit, VALIDITIES[field].kind);
}
