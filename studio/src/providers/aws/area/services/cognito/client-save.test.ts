import type { UserPoolClientType } from '@aws-sdk/client-cognito-identity-provider';
import { describe, expect, it } from 'vitest';

import { clientFormOf, type ClientForm } from './client-form';
import { clientOf } from './clients-api';
import { clientSave, fieldText, rebaseEntries, ROTATION_MESSAGE, rotationRefuses } from './client-save';

const CLIENT = 'a1b2c3';

function source(patch: Partial<UserPoolClientType> = {}): UserPoolClientType {
  return {
    UserPoolId: 'us-east-1_abc123',
    ClientId: CLIENT,
    ClientName: 'web',
    ClientSecret: 'the-secret',
    CreationDate: new Date(1),
    LastModifiedDate: new Date(2),
    ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
    AccessTokenValidity: 10,
    IdTokenValidity: 2,
    RefreshTokenValidity: 30,
    TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours' },
    ReadAttributes: ['email'],
    WriteAttributes: ['name'],
    SupportedIdentityProviders: ['COGNITO'],
    CallbackURLs: ['https://app.example/cb'],
    LogoutURLs: ['https://app.example/out'],
    DefaultRedirectURI: 'https://app.example/cb',
    AllowedOAuthFlows: ['code'],
    AllowedOAuthScopes: ['openid'],
    AllowedOAuthFlowsUserPoolClient: true,
    PreventUserExistenceErrors: 'ENABLED',
    EnableTokenRevocation: true,
    EnablePropagateAdditionalUserContextData: true,
    AuthSessionValidity: 5,
    RefreshTokenRotation: { Feature: 'DISABLED', RetryGracePeriodSeconds: 10 },
    ...patch,
  };
}

const opening = (patch: Partial<UserPoolClientType> = {}) => clientOf(source(patch), CLIENT);
const formOf = (patch: Partial<UserPoolClientType> = {}) => clientFormOf(opening(patch));

const EVERY_MEMBER_AS_READ = {
  ClientName: 'web',
  ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
  AccessTokenValidity: 10,
  IdTokenValidity: 2,
  RefreshTokenValidity: 30,
  TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours' },
  ReadAttributes: ['email'],
  WriteAttributes: ['name'],
  SupportedIdentityProviders: ['COGNITO'],
  CallbackURLs: ['https://app.example/cb'],
  LogoutURLs: ['https://app.example/out'],
  DefaultRedirectURI: 'https://app.example/cb',
  AllowedOAuthFlows: ['code'],
  AllowedOAuthScopes: ['openid'],
  AllowedOAuthFlowsUserPoolClient: true,
  PreventUserExistenceErrors: 'ENABLED',
  EnableTokenRevocation: true,
  EnablePropagateAdditionalUserContextData: true,
  AuthSessionValidity: 5,
  RefreshTokenRotation: { Feature: 'DISABLED', RetryGracePeriodSeconds: 10 },
};

it('fills the form from a client, a validity without a unit in the unit the emulator takes', () => {
  expect(formOf({ TokenValidityUnits: undefined, IdTokenValidity: undefined })).toEqual({
    name: 'web',
    generateSecret: false,
    flows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
    accessToken: { amount: '10', unit: 'hours' },
    idToken: { amount: '', unit: 'hours' },
    refreshToken: { amount: '30', unit: 'days' },
  });
});

describe('nothing changed by the developer', () => {
  it('sends the name and every member of UpdateUserPoolClient the read has, as read; never the secret, the dates or GenerateSecret', () => {
    const result = clientSave(opening(), source(), formOf());
    expect(result).toEqual({ kind: 'input', input: EVERY_MEMBER_AS_READ });
    if (result.kind !== 'input') throw new Error('no input');
    for (const member of [
      'ClientSecret',
      'ClientSecretExpiresAt',
      'CreationDate',
      'LastModifiedDate',
      'GenerateSecret',
    ]) {
      expect(result.input).not.toHaveProperty(member);
    }
    expect(result.input).not.toHaveProperty('ClientId');
    expect(result.input).not.toHaveProperty('UserPoolId');
  });

  it('leaves out a member the read does not have', () => {
    const read = source({ CallbackURLs: undefined, RefreshTokenRotation: undefined, TokenValidityUnits: undefined });
    const result = clientSave(opening(), read, formOf());
    expect(result.kind).toBe('input');
    if (result.kind !== 'input') return;
    expect(result.input).not.toHaveProperty('CallbackURLs');
    expect(result.input).not.toHaveProperty('RefreshTokenRotation');
    expect(result.input).not.toHaveProperty('TokenValidityUnits');
  });
});

it("sends the developer's name, flows and one validity with its unit, the other validities and units and every other member as read", () => {
  const entries: ClientForm = {
    ...formOf(),
    name: 'web renamed',
    flows: ['ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_USER_SRP_AUTH', 'ALLOW_ADMIN_USER_PASSWORD_AUTH'],
    accessToken: { amount: '30', unit: 'minutes' },
  };
  expect(clientSave(opening(), source(), entries)).toEqual({
    kind: 'input',
    input: {
      ...EVERY_MEMBER_AS_READ,
      ClientName: 'web renamed',
      ExplicitAuthFlows: ['ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_USER_SRP_AUTH'],
      AccessTokenValidity: 30,
    },
  });
  const refresh = clientSave(opening(), source(), { ...formOf(), refreshToken: { amount: '600', unit: 'minutes' } });
  expect(refresh).toEqual({
    kind: 'input',
    input: {
      ...EVERY_MEMBER_AS_READ,
      RefreshTokenValidity: 600,
      TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours', RefreshToken: 'minutes' },
    },
  });
});

it('leaves a validity the developer emptied absent, with its unit', () => {
  const result = clientSave(opening(), source(), { ...formOf(), accessToken: { amount: '', unit: 'minutes' } });
  if (result.kind !== 'input') throw new Error('no input');
  expect(result.input).not.toHaveProperty('AccessTokenValidity');
  expect(result.input.TokenValidityUnits).toEqual({ IdToken: 'hours' });
  const both = clientSave(opening(), source(), {
    ...formOf(),
    accessToken: { amount: '', unit: 'minutes' },
    idToken: { amount: '', unit: 'hours' },
  });
  if (both.kind !== 'input') throw new Error('no input');
  expect(both.input).not.toHaveProperty('TokenValidityUnits');
  expect(both.input).not.toHaveProperty('IdTokenValidity');
});

describe('a change made elsewhere', () => {
  it("sends a field the developer did not change as the save's read has it", () => {
    const read = source({ ClientName: 'renamed outside', ExplicitAuthFlows: ['ALLOW_USER_PASSWORD_AUTH'] });
    const entries = { ...formOf(), accessToken: { amount: '20', unit: 'minutes' as const } };
    const result = clientSave(opening(), read, entries);
    expect(result).toMatchObject({
      kind: 'input',
      input: {
        ClientName: 'renamed outside',
        ExplicitAuthFlows: ['ALLOW_USER_PASSWORD_AUTH'],
        AccessTokenValidity: 20,
      },
    });
  });

  it('gives a conflict, no input, for a field changed by both, naming it with the value the client has now', () => {
    const read = source({ ClientName: 'renamed outside', AccessTokenValidity: 15 });
    const entries = { ...formOf(), name: 'mine', accessToken: { amount: '20', unit: 'minutes' as const } };
    const result = clientSave(opening(), read, entries);
    expect(result).toEqual({
      kind: 'conflict',
      fields: ['name', 'accessToken'],
      now: clientFormOf(clientOf(read, CLIENT)),
    });
    if (result.kind !== 'conflict') return;
    expect(result.now.name).toBe('renamed outside');
    expect(fieldText('accessToken', result.now)).toBe('15 minutes');
  });

  it("after a conflict, sends the developer's values on the next save", () => {
    const read = source({ ClientName: 'renamed outside', IdTokenValidity: 3 });
    const entries = { ...formOf(), name: 'mine' };
    const first = clientSave(opening(), read, entries);
    expect(first.kind).toBe('conflict');
    const next = clientOf(read, CLIENT);
    const rebased = rebaseEntries(entries, opening(), next);
    expect(rebased.name).toBe('mine');
    expect(rebased.idToken).toEqual({ amount: '3', unit: 'hours' });
    expect(clientSave(next, read, rebased)).toEqual({
      kind: 'input',
      input: { ...EVERY_MEMBER_AS_READ, ClientName: 'mine', IdTokenValidity: 3 },
    });
  });

  it('takes the same flows in another order as no change', () => {
    const read = source({ ExplicitAuthFlows: ['ALLOW_CUSTOM_AUTH', 'ALLOW_USER_SRP_AUTH'] });
    const entries = { ...formOf(), flows: ['ALLOW_CUSTOM_AUTH', 'ALLOW_USER_SRP_AUTH'] };
    expect(clientSave(opening(), read, entries).kind).toBe('input');
  });
});

describe('the rotation rule', () => {
  const on = { RefreshTokenRotation: { Feature: 'ENABLED' as const, RetryGracePeriodSeconds: 10 } };

  it('gives no input when rotation is on and the refresh flow is untouched among the flows', () => {
    const withFlow = {
      ...on,
      ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH' as const, 'ALLOW_USER_SRP_AUTH' as const],
    };
    expect(clientSave(opening(withFlow), source(withFlow), formOf(withFlow))).toEqual({ kind: 'rotation' });
    expect(clientSave(opening(withFlow), source(withFlow), { ...formOf(withFlow), name: 'other' })).toEqual({
      kind: 'rotation',
    });
  });

  it('gives no input when the developer adds the refresh flow to a client with rotation on', () => {
    const entries = { ...formOf(on), flows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'] };
    expect(clientSave(opening(on), source(on), entries)).toEqual({ kind: 'rotation' });
  });

  it('gives the input, rotation as read, without the refresh flow', () => {
    const withFlow = {
      ...on,
      ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH' as const, 'ALLOW_USER_SRP_AUTH' as const],
    };
    const entries = { ...formOf(withFlow), flows: ['ALLOW_USER_SRP_AUTH'] };
    expect(clientSave(opening(withFlow), source(withFlow), entries)).toEqual({
      kind: 'input',
      input: {
        ...EVERY_MEMBER_AS_READ,
        ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH'],
        RefreshTokenRotation: on.RefreshTokenRotation,
      },
    });
  });

  it.each([
    ['DISABLED', { Feature: 'DISABLED' as const }],
    ['absent', undefined],
  ])('gives no such error with rotation %s', (_, rotation) => {
    const patch = { RefreshTokenRotation: rotation, ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH' as const] };
    expect(clientSave(opening(patch), source(patch), formOf(patch)).kind).toBe('input');
    expect(rotationRefuses(rotation?.Feature, ['ALLOW_REFRESH_TOKEN_AUTH'])).toBe(false);
  });

  it("has the requirement's message", () => {
    expect(ROTATION_MESSAGE).toBe(
      'Refresh token rotation is on for this user pool client, and the emulator refuses ALLOW_REFRESH_TOKEN_AUTH with it. Remove that flow to save.',
    );
  });
});
