import type { UpdateUserPoolCommandInput, UserPoolType } from '@aws-sdk/client-cognito-identity-provider';

import { daysText, deletionProtectionText, tierText } from './format';
import { isEditable, poolOf, type UserPool } from './pool-api';
import { poolFormOf, sentTags, type PoolForm } from './pool-form';

// A save of S4 put together (issue 134, requirement "A save", design task 5). `UpdateUserPool` resets every member
// left out, so the save sends `PoolName` and every member of the operation that the read made at the save has, with
// the developer's value in each field the developer changed since the form opened. A field the developer changed
// that the pool has changed too since the form opened is a conflict, and nothing is sent.
//
// A temporary password's lifetime has two members: the password policy's and the admin configuration's deprecated
// `UnusedAccountValidityDays`. A read may give both, and the emulator refuses an update with both (issue 866), so the
// deprecated one is sent only when the save has no other.

/** A field of the form, one row of the requirement's table; the password policy is one field as a whole. */
export type PoolField = 'name' | 'passwordPolicy' | 'deletionProtection' | 'tier' | 'tags';

export const POOL_FIELDS: readonly PoolField[] = ['name', 'passwordPolicy', 'deletionProtection', 'tier', 'tags'];

export const POOL_FIELD_LABELS: Record<PoolField, string> = {
  name: 'User pool name',
  passwordPolicy: 'Password policy',
  deletionProtection: 'Deletion protection',
  tier: 'Tier',
  tags: 'Tags',
};

/** The input of `UpdateUserPool` but the pool's id, which the call supplies. */
export type PoolSaveInput = Omit<UpdateUserPoolCommandInput, 'UserPoolId'>;

export type PoolSave =
  | { kind: 'input'; input: PoolSaveInput }
  | { kind: 'conflict'; fields: PoolField[]; now: PoolForm }
  | { kind: 'not-editable' };

/** The members of `UpdateUserPool` a read of the pool can give back, sent as that read has them. */
const UPDATE_MEMBERS = [
  'Policies',
  'DeletionProtection',
  'LambdaConfig',
  'AutoVerifiedAttributes',
  'SmsVerificationMessage',
  'EmailVerificationMessage',
  'EmailVerificationSubject',
  'VerificationMessageTemplate',
  'SmsAuthenticationMessage',
  'UserAttributeUpdateSettings',
  'MfaConfiguration',
  'DeviceConfiguration',
  'EmailConfiguration',
  'SmsConfiguration',
  'UserPoolTags',
  'AdminCreateUserConfig',
  'UserPoolAddOns',
  'AccountRecoverySetting',
  'UserPoolTier',
  'KeyConfiguration',
  'IssuerConfiguration',
  'AcrConfiguration',
] as const satisfies readonly (keyof UserPoolType & keyof UpdateUserPoolCommandInput)[];

const sortedTags = (form: PoolForm) =>
  sentTags(form.tags)
    .map(({ key, value }) => [key, value] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

const wholeOrText = (text: string) => (/^\d+$/.test(text) ? Number(text) : text);

/** A field's value in a form, in a shape two forms can be compared by. */
function fieldValue(form: PoolForm, field: PoolField): string {
  switch (field) {
    case 'name':
      return form.name;
    case 'passwordPolicy':
      return JSON.stringify([
        wholeOrText(form.minimumLength),
        form.requireUppercase,
        form.requireLowercase,
        form.requireNumbers,
        form.requireSymbols,
        wholeOrText(form.temporaryPasswordDays),
      ]);
    case 'deletionProtection':
      return String(form.deletionProtection);
    case 'tier':
      return form.tier;
    case 'tags':
      return JSON.stringify(sortedTags(form));
  }
}

/** Whether `field` differs between two forms. */
export function fieldChanged(field: PoolField, a: PoolForm, b: PoolForm): boolean {
  return fieldValue(a, field) !== fieldValue(b, field);
}

/** Whether the developer changed the tags since the form opened from `opening` (the tags' rules bind only then). */
export function tagsChanged(entries: PoolForm, opening: UserPool): boolean {
  return fieldChanged('tags', entries, poolFormOf(opening));
}

/**
 * Puts a save together from the read the form opened with (`opening`), the read made at the save (`saved`, as
 * `DescribeUserPool` gave it) and the developer's entries (checked, their numbers whole).
 */
export function poolSave(opening: UserPool, saved: UserPoolType, entries: PoolForm): PoolSave {
  const now = poolOf(saved, opening.id);
  if (!isEditable(now)) return { kind: 'not-editable' };
  const opened = poolFormOf(opening);
  const current = poolFormOf(now);
  const changed = POOL_FIELDS.filter((field) => fieldChanged(field, entries, opened));
  const conflicts = changed.filter((field) => fieldChanged(field, current, opened));
  if (conflicts.length > 0) return { kind: 'conflict', fields: conflicts, now: current };

  const input: PoolSaveInput = {};
  if (saved.Name !== undefined) input.PoolName = saved.Name;
  for (const member of UPDATE_MEMBERS) {
    if (saved[member] !== undefined) Object.assign(input, { [member]: saved[member] });
  }
  const mine = new Set(changed);
  if (mine.has('name')) input.PoolName = entries.name;
  if (mine.has('passwordPolicy')) {
    input.Policies = {
      ...saved.Policies,
      PasswordPolicy: {
        ...saved.Policies?.PasswordPolicy,
        MinimumLength: Number(entries.minimumLength),
        RequireUppercase: entries.requireUppercase,
        RequireLowercase: entries.requireLowercase,
        RequireNumbers: entries.requireNumbers,
        RequireSymbols: entries.requireSymbols,
        // The form shows a starting value for a lifetime the pool lacks; only one the developer entered is sent.
        ...(wholeOrText(entries.temporaryPasswordDays) === wholeOrText(opened.temporaryPasswordDays)
          ? {}
          : { TemporaryPasswordValidityDays: Number(entries.temporaryPasswordDays) }),
      },
    };
  }
  if (input.AdminCreateUserConfig && input.Policies?.PasswordPolicy?.TemporaryPasswordValidityDays !== undefined) {
    input.AdminCreateUserConfig = { ...input.AdminCreateUserConfig };
    delete input.AdminCreateUserConfig.UnusedAccountValidityDays;
  }
  if (mine.has('deletionProtection')) input.DeletionProtection = entries.deletionProtection ? 'ACTIVE' : 'INACTIVE';
  if (mine.has('tier')) input.UserPoolTier = entries.tier;
  if (mine.has('tags')) input.UserPoolTags = Object.fromEntries(sortedTags(entries));
  return { kind: 'input', input };
}

/**
 * The entries after a conflict, compared from then on with `next`: each field the developer changed since `opening`
 * keeps the developer's value, each other field takes the value `next` has.
 */
export function rebaseEntries(entries: PoolForm, opening: UserPool, next: UserPool): PoolForm {
  const opened = poolFormOf(opening);
  const now = poolFormOf(next);
  const rebased: PoolForm = { ...entries };
  for (const field of POOL_FIELDS) {
    if (fieldChanged(field, entries, opened)) continue;
    switch (field) {
      case 'name':
        rebased.name = now.name;
        break;
      case 'passwordPolicy':
        rebased.minimumLength = now.minimumLength;
        rebased.requireUppercase = now.requireUppercase;
        rebased.requireLowercase = now.requireLowercase;
        rebased.requireNumbers = now.requireNumbers;
        rebased.requireSymbols = now.requireSymbols;
        rebased.temporaryPasswordDays = now.temporaryPasswordDays;
        break;
      case 'deletionProtection':
        rebased.deletionProtection = now.deletionProtection;
        break;
      case 'tier':
        rebased.tier = now.tier;
        break;
      case 'tags':
        rebased.tags = now.tags;
        break;
    }
  }
  return rebased;
}

/** A field's value as text, for a conflict's "now {value}"; the name is given as it is, for its own drawing. */
export function fieldText(field: Exclude<PoolField, 'name'>, form: PoolForm): string {
  switch (field) {
    case 'passwordPolicy': {
      const required = [
        form.requireUppercase && 'upper case letters',
        form.requireLowercase && 'lower case letters',
        form.requireNumbers && 'numbers',
        form.requireSymbols && 'symbols',
      ].filter((word): word is string => word !== false);
      const days = /^\d+$/.test(form.temporaryPasswordDays)
        ? daysText(Number(form.temporaryPasswordDays))
        : form.temporaryPasswordDays;
      return [
        `minimum length ${form.minimumLength}`,
        required.length === 0 ? 'nothing required' : `requires ${required.join(', ')}`,
        `temporary password valid for ${days}`,
      ].join('; ');
    }
    case 'deletionProtection':
      return deletionProtectionText(form.deletionProtection ? 'ACTIVE' : 'INACTIVE');
    case 'tier':
      return tierText(form.tier);
    case 'tags': {
      const tags = sortedTags(form);
      return tags.length === 0 ? 'No tags' : tags.map(([key, value]) => `${key} = ${value}`).join(', ');
    }
  }
}
