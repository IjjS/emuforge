import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  ListUsersCommand,
  type AttributeType,
  type UserType,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendCognito } from './clients';
import { filterExpression, type UserFilter } from './user-filter';

// S5's and S6's calls (issue 134, design tasks 2 and 3): the users of a pool a page at a time, the creation of one and
// the delete of one.

export const LIST_USERS = 'ListUsers';
export const ADMIN_CREATE_USER = 'AdminCreateUser';
export const ADMIN_DELETE_USER = 'AdminDeleteUser';
export const USERS_PAGE_SIZE = 25;

/** A row of `ListUsers`: an absent member is absent. */
export interface UserRow {
  username: string;
  email?: string;
  status?: string;
  enabled?: boolean;
  created?: Date;
  lastModified?: Date;
}

/** One attribute of a user: a name of the pool's schema and its value. */
export interface UserAttribute {
  name: string;
  value: string;
}

function rowOf({ Username, Attributes, UserStatus, Enabled, UserCreateDate, UserLastModifiedDate }: UserType) {
  if (Username === undefined || Username === '') return [];
  const email = Attributes?.find((attribute) => attribute.Name === 'email')?.Value;
  const row: UserRow = {
    username: Username,
    ...(email === undefined || email === '' ? {} : { email }),
    ...(UserStatus === undefined ? {} : { status: UserStatus }),
    ...(Enabled === undefined ? {} : { enabled: Enabled }),
    ...(UserCreateDate === undefined ? {} : { created: UserCreateDate }),
    ...(UserLastModifiedDate === undefined ? {} : { lastModified: UserLastModifiedDate }),
  };
  return [row];
}

/**
 * One page of the users of `poolId`, in the emulator's order, read with `token` (none for the first page), under
 * `filter` when it gives one.
 */
export async function listUsers(
  endpoint: string,
  poolId: string,
  filter: UserFilter | undefined,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<UserRow>> {
  const expression = filterExpression(filter);
  const command = new ListUsersCommand({
    UserPoolId: poolId,
    Limit: USERS_PAGE_SIZE,
    ...(expression === undefined ? {} : { Filter: expression }),
    ...(token === undefined ? {} : { PaginationToken: token }),
  });
  const answer = await sendCognito(
    endpoint,
    LIST_USERS,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const items = (answer.Users ?? []).flatMap(rowOf);
  return answer.PaginationToken === undefined || answer.PaginationToken === ''
    ? { items }
    : { items, next: answer.PaginationToken };
}

/** What S6 sends: the username as typed, a temporary password when given, the attributes of its rows. */
export interface NewUser {
  username: string;
  temporaryPassword?: string;
  attributes: readonly UserAttribute[];
}

/**
 * Makes the user; gives the `Username` the emulator answers with, which is the name every later call uses (an email
 * pool's is the `sub`, a pool that is not case sensitive stores lower case). A refusal rejects with its `RequestError`.
 */
export async function createUser(
  endpoint: string,
  poolId: string,
  user: NewUser,
  signal: AbortSignal,
): Promise<string> {
  const attributes: AttributeType[] = user.attributes.map(({ name, value }) => ({ Name: name, Value: value }));
  const command = new AdminCreateUserCommand({
    UserPoolId: poolId,
    Username: user.username,
    ...(user.temporaryPassword === undefined || user.temporaryPassword === ''
      ? {}
      : { TemporaryPassword: user.temporaryPassword }),
    ...(attributes.length === 0 ? {} : { UserAttributes: attributes }),
  });
  const answer = await sendCognito(
    endpoint,
    ADMIN_CREATE_USER,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const username = answer.User?.Username;
  if (username === undefined || username === '') {
    throw new RequestError({
      kind: 'other',
      operation: ADMIN_CREATE_USER,
      code: 'NoUsername',
      message: 'The emulator answered without the new user’s username.',
    });
  }
  return username;
}

/** Deletes the user `username`, as listed. */
export async function deleteUser(
  endpoint: string,
  poolId: string,
  username: string,
  signal: AbortSignal,
): Promise<void> {
  await sendCognito(
    endpoint,
    ADMIN_DELETE_USER,
    (client, abortSignal) =>
      client.send(new AdminDeleteUserCommand({ UserPoolId: poolId, Username: username }), { abortSignal }),
    signal,
  );
}

/** How `AdminCreateUser` refused, when it is one of the three S6 shows at a field of its own. */
export type CreateUserRefusal =
  | { kind: 'username-exists'; message?: string }
  | { kind: 'password'; message?: string }
  | { kind: 'username'; message: string };

/**
 * Tells the refusals of `AdminCreateUser` that have a field of their own apart from the rest, which stay the form's
 * error: a username the pool holds, a password the policy refuses, and a username the pool's sign-in kind refuses (an
 * `InvalidParameterException` whose message begins "Username "; a refused attribute's never does, `probe-9.log`).
 */
export function createUserRefusal(failure: RequestFailure): CreateUserRefusal | undefined {
  if (failure.kind !== 'other' || failure.operation !== ADMIN_CREATE_USER) return undefined;
  const { code, message } = failure;
  if (code === 'UsernameExistsException')
    return message === undefined ? { kind: 'username-exists' } : { kind: 'username-exists', message };
  if (code === 'InvalidPasswordException')
    return message === undefined ? { kind: 'password' } : { kind: 'password', message };
  if (code === 'InvalidParameterException' && message?.startsWith('Username ')) return { kind: 'username', message };
  return undefined;
}
