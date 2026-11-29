import {
  AdminConfirmSignUpCommand,
  AdminDeleteUserAttributesCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  AdminUpdateUserAttributesCommand,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import { sendCognito } from './clients';
import type { UserAttribute } from './users-api';

// S7's calls (issue 134, design task 3): one user read, and the five changes of its page. A user is named in every
// call by the `Username` a list or a read gave (requirement, "the listed Username").

export const ADMIN_GET_USER = 'AdminGetUser';
export const ADMIN_SET_USER_PASSWORD = 'AdminSetUserPassword';
export const ADMIN_CONFIRM_SIGN_UP = 'AdminConfirmSignUp';
export const ADMIN_DISABLE_USER = 'AdminDisableUser';
export const ADMIN_ENABLE_USER = 'AdminEnableUser';
export const ADMIN_UPDATE_USER_ATTRIBUTES = 'AdminUpdateUserAttributes';
export const ADMIN_DELETE_USER_ATTRIBUTES = 'AdminDeleteUserAttributes';

/** A user as S7 shows it; an absent member is absent, the attributes are in the emulator's order. */
export interface User {
  username: string;
  /** The `sub` attribute's value. */
  sub?: string;
  status?: string;
  enabled?: boolean;
  created?: Date;
  lastModified?: Date;
  attributes: UserAttribute[];
}

/** What a read of a user gave: the user, or that the pool does not hold it. */
export type UserRead = { kind: 'found'; user: User } | { kind: 'not-found'; message?: string };

/**
 * Reads the user `username`. `UserNotFoundException` is "not found", told apart from the pool's own
 * `ResourceNotFoundException` and from every other refusal, which reject with their `RequestError`.
 */
export async function getUser(
  endpoint: string,
  poolId: string,
  username: string,
  signal: AbortSignal,
): Promise<UserRead> {
  try {
    const answer = await sendCognito(
      endpoint,
      ADMIN_GET_USER,
      (client, abortSignal) =>
        client.send(new AdminGetUserCommand({ UserPoolId: poolId, Username: username }), { abortSignal }),
      signal,
    );
    const attributes = (answer.UserAttributes ?? []).flatMap(({ Name, Value }) =>
      Name === undefined || Name === '' ? [] : [{ name: Name, value: Value ?? '' }],
    );
    const sub = attributes.find(({ name }) => name === 'sub')?.value;
    return {
      kind: 'found',
      user: {
        username: answer.Username ?? username,
        ...(sub === undefined || sub === '' ? {} : { sub }),
        ...(answer.UserStatus === undefined ? {} : { status: answer.UserStatus }),
        ...(answer.Enabled === undefined ? {} : { enabled: answer.Enabled }),
        ...(answer.UserCreateDate === undefined ? {} : { created: answer.UserCreateDate }),
        ...(answer.UserLastModifiedDate === undefined ? {} : { lastModified: answer.UserLastModifiedDate }),
        attributes,
      },
    };
  } catch (error) {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.code === 'UserNotFoundException'
    ) {
      const { message } = error.failure;
      return message === undefined ? { kind: 'not-found' } : { kind: 'not-found', message };
    }
    throw error;
  }
}

/** "Set password": `permanent` or temporary (the user must choose another at the first sign-in). */
export async function setUserPassword(
  endpoint: string,
  poolId: string,
  username: string,
  password: string,
  permanent: boolean,
  signal: AbortSignal,
): Promise<void> {
  await sendCognito(
    endpoint,
    ADMIN_SET_USER_PASSWORD,
    (client, abortSignal) =>
      client.send(
        new AdminSetUserPasswordCommand({
          UserPoolId: poolId,
          Username: username,
          Password: password,
          Permanent: permanent,
        }),
        { abortSignal },
      ),
    signal,
  );
}

/** "Confirm": the sign-up of an `UNCONFIRMED` user is confirmed. */
export async function confirmUser(endpoint: string, poolId: string, username: string, signal: AbortSignal) {
  await sendCognito(
    endpoint,
    ADMIN_CONFIRM_SIGN_UP,
    (client, abortSignal) =>
      client.send(new AdminConfirmSignUpCommand({ UserPoolId: poolId, Username: username }), { abortSignal }),
    signal,
  );
}

/** "Disable". */
export async function disableUser(endpoint: string, poolId: string, username: string, signal: AbortSignal) {
  await sendCognito(
    endpoint,
    ADMIN_DISABLE_USER,
    (client, abortSignal) =>
      client.send(new AdminDisableUserCommand({ UserPoolId: poolId, Username: username }), { abortSignal }),
    signal,
  );
}

/** "Enable". */
export async function enableUser(endpoint: string, poolId: string, username: string, signal: AbortSignal) {
  await sendCognito(
    endpoint,
    ADMIN_ENABLE_USER,
    (client, abortSignal) =>
      client.send(new AdminEnableUserCommand({ UserPoolId: poolId, Username: username }), { abortSignal }),
    signal,
  );
}

/** The attributes added or changed, as `name` and `value` each. */
export async function updateUserAttributes(
  endpoint: string,
  poolId: string,
  username: string,
  attributes: readonly UserAttribute[],
  signal: AbortSignal,
): Promise<void> {
  await sendCognito(
    endpoint,
    ADMIN_UPDATE_USER_ATTRIBUTES,
    (client, abortSignal) =>
      client.send(
        new AdminUpdateUserAttributesCommand({
          UserPoolId: poolId,
          Username: username,
          UserAttributes: attributes.map(({ name, value }) => ({ Name: name, Value: value })),
        }),
        { abortSignal },
      ),
    signal,
  );
}

/** The attributes removed, by name. */
export async function deleteUserAttributes(
  endpoint: string,
  poolId: string,
  username: string,
  names: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  await sendCognito(
    endpoint,
    ADMIN_DELETE_USER_ATTRIBUTES,
    (client, abortSignal) =>
      client.send(
        new AdminDeleteUserAttributesCommand({
          UserPoolId: poolId,
          Username: username,
          UserAttributeNames: [...names],
        }),
        { abortSignal },
      ),
    signal,
  );
}
