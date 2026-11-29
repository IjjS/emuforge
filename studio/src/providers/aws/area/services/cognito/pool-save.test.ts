// @vitest-environment node
import type { UserPoolType } from '@aws-sdk/client-cognito-identity-provider';
import { expect, it } from 'vitest';

import { poolOf } from './pool-api';
import { poolFormOf, type PoolForm } from './pool-form';
import { fieldText, poolSave, rebaseEntries, type PoolSave } from './pool-save';

const ID = 'us-east-1_abc123';

/** A read of a pool with every member of `UpdateUserPool` and the read's own members besides. */
function read(patch: Partial<UserPoolType> = {}): UserPoolType {
  return {
    Id: ID,
    Arn: `arn:aws:cognito-idp:us-east-1:000000000000:userpool/${ID}`,
    Name: 'Orders pool',
    Status: 'Enabled',
    CreationDate: new Date('2026-11-01T00:00:00Z'),
    LastModifiedDate: new Date('2026-11-02T00:00:00Z'),
    EstimatedNumberOfUsers: 3,
    SchemaAttributes: [{ Name: 'email', AttributeDataType: 'String', Mutable: true }],
    UsernameAttributes: ['email'],
    AliasAttributes: [],
    UsernameConfiguration: { CaseSensitive: false },
    Domain: 'orders',
    Policies: {
      PasswordPolicy: {
        MinimumLength: 12,
        RequireUppercase: true,
        RequireLowercase: true,
        RequireNumbers: false,
        RequireSymbols: true,
        TemporaryPasswordValidityDays: 7,
        PasswordHistorySize: 3,
      },
      SignInPolicy: { AllowedFirstAuthFactors: ['PASSWORD'] },
    },
    DeletionProtection: 'INACTIVE',
    LambdaConfig: {},
    AutoVerifiedAttributes: ['email'],
    SmsVerificationMessage: 'Code {####}',
    EmailVerificationMessage: 'Code {####}',
    EmailVerificationSubject: 'Your code',
    VerificationMessageTemplate: { DefaultEmailOption: 'CONFIRM_WITH_CODE' },
    SmsAuthenticationMessage: 'Auth {####}',
    UserAttributeUpdateSettings: { AttributesRequireVerificationBeforeUpdate: [] },
    MfaConfiguration: 'OFF',
    DeviceConfiguration: { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false },
    EmailConfiguration: { EmailSendingAccount: 'COGNITO_DEFAULT' },
    UserPoolTags: { a: '1' },
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
    UserPoolAddOns: { AdvancedSecurityMode: 'OFF' },
    AccountRecoverySetting: { RecoveryMechanisms: [{ Name: 'verified_email', Priority: 1 }] },
    UserPoolTier: 'ESSENTIALS',
    ...patch,
  };
}

const UPDATE_INPUT_OF_READ = {
  PoolName: 'Orders pool',
  Policies: read().Policies,
  DeletionProtection: 'INACTIVE',
  LambdaConfig: {},
  AutoVerifiedAttributes: ['email'],
  SmsVerificationMessage: 'Code {####}',
  EmailVerificationMessage: 'Code {####}',
  EmailVerificationSubject: 'Your code',
  VerificationMessageTemplate: { DefaultEmailOption: 'CONFIRM_WITH_CODE' },
  SmsAuthenticationMessage: 'Auth {####}',
  UserAttributeUpdateSettings: { AttributesRequireVerificationBeforeUpdate: [] },
  MfaConfiguration: 'OFF',
  DeviceConfiguration: { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false },
  EmailConfiguration: { EmailSendingAccount: 'COGNITO_DEFAULT' },
  UserPoolTags: { a: '1' },
  AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
  UserPoolAddOns: { AdvancedSecurityMode: 'OFF' },
  AccountRecoverySetting: { RecoveryMechanisms: [{ Name: 'verified_email', Priority: 1 }] },
  UserPoolTier: 'ESSENTIALS',
};

const opening = poolOf(read(), ID);
const entries = (patch: Partial<PoolForm> = {}): PoolForm => ({ ...poolFormOf(opening), ...patch });

function inputOf(save: PoolSave) {
  if (save.kind !== 'input') throw new Error(`No input: ${save.kind}`);
  return save.input;
}

it("sends, with nothing changed, PoolName and every member of UpdateUserPool the save's read has, each as read, and nothing else", () => {
  const input = inputOf(poolSave(opening, read(), entries()));
  expect(input).toEqual(UPDATE_INPUT_OF_READ);
  for (const member of [
    'UserPoolId',
    'Id',
    'Name',
    'Arn',
    'Status',
    'CreationDate',
    'LastModifiedDate',
    'EstimatedNumberOfUsers',
    'SchemaAttributes',
    'UsernameAttributes',
    'AliasAttributes',
    'UsernameConfiguration',
    'Domain',
  ]) {
    expect(input).not.toHaveProperty(member);
  }
});

it("leaves out a member the save's read lacks", () => {
  const rest = { ...read() };
  delete rest.DeviceConfiguration;
  delete rest.EmailConfiguration;
  delete rest.LambdaConfig;
  const input = inputOf(poolSave(opening, rest, entries()));
  expect(input).not.toHaveProperty('DeviceConfiguration');
  expect(input).not.toHaveProperty('EmailConfiguration');
  expect(input).not.toHaveProperty('LambdaConfig');
  expect(input.AutoVerifiedAttributes).toEqual(['email']);
});

it('sends the fields the developer changed with their values, the password policy whole, and every other member as read', () => {
  const input = inputOf(
    poolSave(
      opening,
      read(),
      entries({
        name: ' Orders 2 ',
        minimumLength: '14',
        requireNumbers: true,
        temporaryPasswordDays: '3',
        deletionProtection: true,
        tier: 'PLUS',
      }),
    ),
  );
  expect(input).toEqual({
    ...UPDATE_INPUT_OF_READ,
    PoolName: ' Orders 2 ',
    Policies: {
      PasswordPolicy: {
        MinimumLength: 14,
        RequireUppercase: true,
        RequireLowercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
        TemporaryPasswordValidityDays: 3,
        PasswordHistorySize: 3,
      },
      SignInPolicy: { AllowedFirstAuthFactors: ['PASSWORD'] },
    },
    DeletionProtection: 'ACTIVE',
    UserPoolTier: 'PLUS',
  });
});

it("sends a field the developer did not change as the save's read has it when that read differs from the opening one", () => {
  const later = read({ Name: 'Renamed outside', UserPoolTier: 'PLUS', DeletionProtection: 'ACTIVE' });
  const input = inputOf(poolSave(opening, later, entries({ minimumLength: '14' })));
  expect(input.PoolName).toBe('Renamed outside');
  expect(input.UserPoolTier).toBe('PLUS');
  expect(input.DeletionProtection).toBe('ACTIVE');
  expect(input.Policies?.PasswordPolicy?.MinimumLength).toBe(14);
});

it("gives no input for a field the developer changed that the save's read has changed too, naming it with the value now", () => {
  const later = read({ Name: 'Renamed outside' });
  const save = poolSave(opening, later, entries({ name: 'Mine' }));
  expect(save).toEqual({ kind: 'conflict', fields: ['name'], now: poolFormOf(poolOf(later, ID)) });
  if (save.kind === 'conflict') expect(save.now.name).toBe('Renamed outside');
});

it('names both fields of two such conflicts', () => {
  const later = read({
    Name: 'Renamed outside',
    Policies: { PasswordPolicy: { ...read().Policies?.PasswordPolicy, MinimumLength: 20 } },
  });
  const save = poolSave(opening, later, entries({ name: 'Mine', minimumLength: '14' }));
  if (save.kind !== 'conflict') throw new Error('No conflict');
  expect(save.fields).toEqual(['name', 'passwordPolicy']);
  expect(fieldText('passwordPolicy', save.now)).toContain('minimum length 20');
});

it("sends the developer's values on the next save, with the save's read taken as the opening one and the entries kept", () => {
  const later = read({ Name: 'Renamed outside', UserPoolTier: 'LITE' });
  const mine = entries({ name: 'Mine' });
  expect(poolSave(opening, later, mine).kind).toBe('conflict');
  const next = poolOf(later, ID);
  const kept = rebaseEntries(mine, opening, next);
  expect(kept.name).toBe('Mine');
  expect(kept.tier).toBe('LITE');
  const input = inputOf(poolSave(next, later, kept));
  expect(input.PoolName).toBe('Mine');
  expect(input.UserPoolTier).toBe('LITE');
});

it('sends untouched tags as read, also 51 of them and a key aws:x', () => {
  const many = Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`k${String(index)}`, 'v']));
  const tags = { ...many, 'aws:x': '1' };
  const withTags = read({ UserPoolTags: tags });
  const base = poolOf(withTags, ID);
  const input = inputOf(poolSave(base, withTags, poolFormOf(base)));
  expect(input.UserPoolTags).toEqual(tags);
});

it("sends the developer's rows when the tags changed, and an empty set when every row was removed", () => {
  const changed = inputOf(
    poolSave(
      opening,
      read(),
      entries({
        tags: [
          { key: 'a', value: '2' },
          { key: 'b', value: '' },
          { key: '', value: '' },
        ],
      }),
    ),
  );
  expect(changed.UserPoolTags).toEqual({ a: '2', b: '' });
  const cleared = inputOf(poolSave(opening, read(), entries({ tags: [] })));
  expect(cleared.UserPoolTags).toEqual({});
});

it.each(['ON', 'OPTIONAL'] as const)('gives no input, "not editable", when the save\'s read has MFA %s', (mfa) => {
  expect(poolSave(opening, read({ MfaConfiguration: mfa }), entries({ name: 'Mine' }))).toEqual({
    kind: 'not-editable',
  });
});
