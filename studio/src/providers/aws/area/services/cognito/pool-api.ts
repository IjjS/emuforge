import { DescribeUserPoolCommand, type UserPoolType } from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import { sendCognito } from './clients';
import { isPoolId } from './paths';

// `DescribeUserPool` and the pool as the screens use it (issue 134, design "The pool above"): what S3 shows, and what
// S4 to S11 need of it, its schema and its sign-in kind.

export const DESCRIBE_USER_POOL = 'DescribeUserPool';

/** One attribute of the pool's schema: its name, type, whether it can change, whether it is required, its limits. */
export interface SchemaAttribute {
  name: string;
  type?: string;
  mutable?: boolean;
  required?: boolean;
  minLength?: string;
  maxLength?: string;
  minValue?: string;
  maxValue?: string;
}

/** The password policy's members, each absent when the read lacks it. */
export interface PasswordPolicy {
  minimumLength?: number;
  requireUppercase?: boolean;
  requireLowercase?: boolean;
  requireNumbers?: boolean;
  requireSymbols?: boolean;
  temporaryPasswordValidityDays?: number;
  historySize?: number;
}

/** A user pool as the screens use it; an absent member is absent, a set that is absent is empty. */
export interface UserPool {
  id: string;
  arn?: string;
  name?: string;
  created?: Date;
  lastModified?: Date;
  estimatedUsers?: number;
  passwordPolicy: PasswordPolicy;
  deletionProtection?: string;
  mfa?: string;
  tier?: string;
  usernameAttributes: string[];
  aliasAttributes: string[];
  caseSensitive?: boolean;
  autoVerifiedAttributes: string[];
  adminCreateUserOnly?: boolean;
  tags: Record<string, string>;
  schema: SchemaAttribute[];
}

/** What a read of a pool gave: the pool, or that the emulator does not hold it. */
export type PoolRead = { kind: 'found'; pool: UserPool } | { kind: 'not-found'; message?: string };

function schemaAttribute(attribute: NonNullable<UserPoolType['SchemaAttributes']>[number]): SchemaAttribute[] {
  const { Name, AttributeDataType, Mutable, Required, StringAttributeConstraints, NumberAttributeConstraints } =
    attribute;
  if (Name === undefined || Name === '') return [];
  return [
    {
      name: Name,
      ...(AttributeDataType === undefined ? {} : { type: AttributeDataType }),
      ...(Mutable === undefined ? {} : { mutable: Mutable }),
      ...(Required === undefined ? {} : { required: Required }),
      ...(StringAttributeConstraints?.MinLength === undefined
        ? {}
        : { minLength: StringAttributeConstraints.MinLength }),
      ...(StringAttributeConstraints?.MaxLength === undefined
        ? {}
        : { maxLength: StringAttributeConstraints.MaxLength }),
      ...(NumberAttributeConstraints?.MinValue === undefined ? {} : { minValue: NumberAttributeConstraints.MinValue }),
      ...(NumberAttributeConstraints?.MaxValue === undefined ? {} : { maxValue: NumberAttributeConstraints.MaxValue }),
    },
  ];
}

/** The pool a `DescribeUserPool` answer holds, as the screens use it. */
export function poolOf(source: UserPoolType, fallbackId: string): UserPool {
  const policy = source.Policies?.PasswordPolicy;
  return {
    id: source.Id ?? fallbackId,
    ...(source.Arn === undefined ? {} : { arn: source.Arn }),
    ...(source.Name === undefined ? {} : { name: source.Name }),
    ...(source.CreationDate === undefined ? {} : { created: source.CreationDate }),
    ...(source.LastModifiedDate === undefined ? {} : { lastModified: source.LastModifiedDate }),
    ...(source.EstimatedNumberOfUsers === undefined ? {} : { estimatedUsers: source.EstimatedNumberOfUsers }),
    passwordPolicy: {
      ...(policy?.MinimumLength === undefined ? {} : { minimumLength: policy.MinimumLength }),
      ...(policy?.RequireUppercase === undefined ? {} : { requireUppercase: policy.RequireUppercase }),
      ...(policy?.RequireLowercase === undefined ? {} : { requireLowercase: policy.RequireLowercase }),
      ...(policy?.RequireNumbers === undefined ? {} : { requireNumbers: policy.RequireNumbers }),
      ...(policy?.RequireSymbols === undefined ? {} : { requireSymbols: policy.RequireSymbols }),
      ...(policy?.TemporaryPasswordValidityDays === undefined
        ? {}
        : { temporaryPasswordValidityDays: policy.TemporaryPasswordValidityDays }),
      ...(policy?.PasswordHistorySize === undefined ? {} : { historySize: policy.PasswordHistorySize }),
    },
    ...(source.DeletionProtection === undefined ? {} : { deletionProtection: source.DeletionProtection }),
    ...(source.MfaConfiguration === undefined ? {} : { mfa: source.MfaConfiguration }),
    ...(source.UserPoolTier === undefined ? {} : { tier: source.UserPoolTier }),
    usernameAttributes: [...(source.UsernameAttributes ?? [])],
    aliasAttributes: [...(source.AliasAttributes ?? [])],
    ...(source.UsernameConfiguration?.CaseSensitive === undefined
      ? {}
      : { caseSensitive: source.UsernameConfiguration.CaseSensitive }),
    autoVerifiedAttributes: [...(source.AutoVerifiedAttributes ?? [])],
    ...(source.AdminCreateUserConfig?.AllowAdminCreateUserOnly === undefined
      ? {}
      : { adminCreateUserOnly: source.AdminCreateUserConfig.AllowAdminCreateUserOnly }),
    tags: { ...source.UserPoolTags },
    schema: (source.SchemaAttributes ?? []).flatMap(schemaAttribute),
  };
}

/**
 * Whether S4 edits the pool: only a pool whose MFA is off (`MfaConfiguration` `OFF`). The emulator always gives
 * `MfaConfiguration` (every probe's read shows it), so a read without it is not a case the screens plan for.
 */
export function isEditable(pool: Pick<UserPool, 'mfa'>): boolean {
  return pool.mfa === 'OFF';
}

/**
 * Reads the pool `poolId`. An id that is not of the form of an id is "not found" with nothing sent; the emulator's
 * `ResourceNotFoundException` is "not found" too, told apart from every other refusal, which rejects with its
 * `RequestError`.
 */
export async function describeUserPool(endpoint: string, poolId: string, signal: AbortSignal): Promise<PoolRead> {
  if (!isPoolId(poolId)) return { kind: 'not-found' };
  try {
    const answer = await sendCognito(
      endpoint,
      DESCRIBE_USER_POOL,
      (client, abortSignal) => client.send(new DescribeUserPoolCommand({ UserPoolId: poolId }), { abortSignal }),
      signal,
    );
    if (answer.UserPool === undefined) return { kind: 'not-found' };
    return { kind: 'found', pool: poolOf(answer.UserPool, poolId) };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'ResourceNotFoundException'
    ) {
      const { message } = error.failure;
      return message === undefined ? { kind: 'not-found' } : { kind: 'not-found', message };
    }
    throw error;
  }
}
