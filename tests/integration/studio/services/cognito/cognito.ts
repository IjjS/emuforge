// The emulator side and the words of Cognito's screens (test-criteria.md, issue 134), for the `cognito-*.spec.ts`
// checks.
//
// - Direct calls: `idp` here, AWS JSON 1.1 through `directJson` of `support/aws-clients-general.ts` (straight to the
//   emulator, SigV4-signed with the key it wrote for this run, TLS verified against its `ca.pem`). A refusal is read
//   from its JSON `__type` and `message`. An answer's body may hold a client secret or tokens, so nothing here logs
//   or throws a body: a log line and an error hold the status, the refusal's type and its message, no more. A secret
//   or a password a check holds is registered with `support/secrets.ts`, so that a message that came to quote one is
//   redacted before it reaches a log or a verdict.
// - `CognitoSeeded`: the pools a check makes, every one named under the check's prefix `<p>`, with their users and
//   clients. When the check ends it deletes every pool it made and every pool of the emulator whose name starts with
//   `<p>` (those Studio's actions made included), turning deletion protection off where the delete is refused. A
//   check ends with `finish`, which cleans up inside the check so that what could not be removed fails it.
// - The screens' words (requirement.md, sections 3 and 4) and readers of what a screen shows. The generic readers
//   are this folder's own: a service's folder imports no other service's.

import { createHmac } from 'node:crypto';

import createWrapper from '@cloudscape-design/components/test-utils/selectors';
import type { Locator, Page } from '@playwright/test';

import { directJson, type DirectAnswer } from '../../support/aws-clients-general';
import { EnvError, expect, type Ctx } from '../../support/check';
import { ACTION, SIDE_NAVIGATION } from '../../support/frame';
import type { Lines } from '../../support/lines';
import { register } from '../../support/secrets';
import { creationDateText, drawnText } from '../../support/service-screens';
import { waitFor } from '../../support/wait';

// ---------------------------------------------------------------------------------------------------------------
// Direct calls.
// ---------------------------------------------------------------------------------------------------------------

const TARGET = 'AWSCognitoIdentityProviderService';

/**
 * A direct answer, parsed: its status, its JSON body (`{}` when empty), and for a refusal its type and its message.
 * The body is for the check to read members from; it is never logged.
 */
export interface Answer {
  status: number;
  json: Record<string, unknown>;
  type: string | null;
  message: string | null;
}

function parsed(answer: DirectAnswer, what: string): Answer {
  if ('error' in answer) throw new EnvError(`${what}: ${answer.error}`);
  let json: Record<string, unknown> = {};
  if (answer.body.trim() !== '') {
    try {
      json = JSON.parse(answer.body) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }
  const type = typeof json.__type === 'string' ? (json.__type.split('#').at(-1) ?? null) : null;
  const message = typeof json.message === 'string' ? json.message : null;
  return { status: answer.status, json, type, message };
}

/** What a log line or an error says of an answer: its status and, for a refusal, its type and message. */
function told(answer: Answer): string {
  return `${String(answer.status)}${answer.type ? ` ${answer.type}` : ''}${answer.status !== 200 && answer.message ? `: ${answer.message}` : ''}`;
}

/** Sends the user pools operation `operation` with `input` straight to the emulator and logs its status. */
export async function idp(ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> {
  const answer = parsed(
    await directJson(ctx, port, 'cognito-idp', '1.1', `${TARGET}.${operation}`, input),
    `direct ${operation}`,
  );
  ctx.log(`direct ${operation}: status ${String(answer.status)}${answer.type ? ` ${answer.type}` : ''}`);
  return answer;
}

/** Sends `operation` and fails the check unless the emulator answered 200. */
export async function idpOk(ctx: Ctx, port: number, operation: string, input: object = {}): Promise<Answer> {
  const answer = await idp(ctx, port, operation, input);
  if (answer.status !== 200) throw new Error(`direct ${operation} answered ${told(answer)}`);
  return answer;
}

/** The emulator's refusal of a direct call: its code (the type) and its reason (`message`). */
export interface Refusal {
  code: string;
  message: string;
}

/**
 * The emulator's refusal of `operation` with `input`, directly. Fails the check when the emulator does not refuse it
 * with a code and a reason. Used for a call the emulator refuses without changing anything, to compare its reason
 * with what a screen shows for the same refusal.
 */
export async function refusalDirect(ctx: Ctx, port: number, operation: string, input: object): Promise<Refusal> {
  const answer = await idp(ctx, port, operation, input);
  if (answer.status === 200 || answer.type === null || answer.message === null || answer.message === '') {
    throw new Error(`direct ${operation} was not refused with a code and a reason: ${told(answer)}`);
  }
  return { code: answer.type, message: answer.message };
}

/** A user pool as `DescribeUserPool` reports it; the members a check reads are named, the others kept as they came. */
export interface DirectPool {
  Id: string;
  Name: string;
  Arn: string;
  CreationDate?: number;
  LastModifiedDate?: number;
  UsernameAttributes?: string[];
  AutoVerifiedAttributes?: string[];
  UsernameConfiguration?: { CaseSensitive?: boolean };
  Policies?: {
    PasswordPolicy?: {
      MinimumLength?: number;
      RequireUppercase?: boolean;
      RequireLowercase?: boolean;
      RequireNumbers?: boolean;
      RequireSymbols?: boolean;
      PasswordHistorySize?: number;
      TemporaryPasswordValidityDays?: number;
    };
  };
  DeletionProtection?: string;
  MfaConfiguration?: string;
  UserPoolTier?: string;
  UserPoolTags?: Record<string, string>;
  AdminCreateUserConfig?: { AllowAdminCreateUserOnly?: boolean };
  DeviceConfiguration?: { ChallengeRequiredOnNewDevice?: boolean; DeviceOnlyRememberedOnUserPrompt?: boolean };
  [member: string]: unknown;
}

/** A row of `ListUserPools`. */
export interface DirectPoolRow {
  Id: string;
  Name: string;
  CreationDate?: number;
  LastModifiedDate?: number;
}

/** Every pool the emulator lists, every page, in its order (by id). */
export async function poolsDirect(ctx: Ctx, port: number): Promise<DirectPoolRow[]> {
  const rows: DirectPoolRow[] = [];
  let token: string | undefined;
  do {
    const answer = await idpOk(ctx, port, 'ListUserPools', {
      MaxResults: 60,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    rows.push(...((answer.json.UserPools ?? []) as DirectPoolRow[]));
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return rows;
}

/** The pools named exactly `name`, directly. */
export async function poolsNamed(ctx: Ctx, port: number, name: string): Promise<DirectPoolRow[]> {
  return (await poolsDirect(ctx, port)).filter((pool) => pool.Name === name);
}

/** The pool `id`, directly; `null` when the emulator answers that it holds none (`ResourceNotFoundException`). */
export async function poolDirect(ctx: Ctx, port: number, id: string): Promise<DirectPool | null> {
  const answer = await idp(ctx, port, 'DescribeUserPool', { UserPoolId: id });
  if (answer.status !== 200 && answer.type === 'ResourceNotFoundException') return null;
  if (answer.status !== 200) throw new Error(`direct DescribeUserPool answered ${told(answer)}`);
  return answer.json.UserPool as DirectPool;
}

/** The pool `id`, directly; fails the check when the emulator holds none. */
export async function heldPool(ctx: Ctx, port: number, id: string): Promise<DirectPool> {
  const pool = await poolDirect(ctx, port, id);
  if (pool === null) throw new Error(`the emulator holds no user pool ${id}`);
  return pool;
}

/** A user as `AdminGetUser` and `ListUsers` report it, its attributes as one record. */
export interface DirectUser {
  username: string;
  status: string | undefined;
  enabled: boolean | undefined;
  created: number | undefined;
  lastModified: number | undefined;
  attributes: Record<string, string>;
}

function userOf(json: Record<string, unknown>, attributes: unknown): DirectUser {
  return {
    username: json.Username as string,
    status: json.UserStatus as string | undefined,
    enabled: json.Enabled as boolean | undefined,
    created: json.UserCreateDate as number | undefined,
    lastModified: json.UserLastModifiedDate as number | undefined,
    attributes: Object.fromEntries(
      ((attributes ?? []) as { Name: string; Value?: string }[]).map(({ Name, Value }) => [Name, Value ?? '']),
    ),
  };
}

/** The user `username` of the pool `poolId`, directly; `null` when the emulator answers `UserNotFoundException`. */
export async function userDirect(ctx: Ctx, port: number, poolId: string, username: string): Promise<DirectUser | null> {
  const answer = await idp(ctx, port, 'AdminGetUser', { UserPoolId: poolId, Username: username });
  if (answer.status !== 200 && answer.type === 'UserNotFoundException') return null;
  if (answer.status !== 200) throw new Error(`direct AdminGetUser answered ${told(answer)}`);
  return userOf(answer.json, answer.json.UserAttributes);
}

/** The user `username`, directly; fails the check when the pool holds none. */
export async function heldUser(ctx: Ctx, port: number, poolId: string, username: string): Promise<DirectUser> {
  const user = await userDirect(ctx, port, poolId, username);
  if (user === null) throw new Error(`the pool ${poolId} holds no user ${username}`);
  return user;
}

/** Every user of the pool `poolId`, directly, every page, in the emulator's order (by username). */
export async function usersDirect(ctx: Ctx, port: number, poolId: string): Promise<DirectUser[]> {
  const users: DirectUser[] = [];
  let token: string | undefined;
  do {
    const answer = await idpOk(ctx, port, 'ListUsers', {
      UserPoolId: poolId,
      Limit: 60,
      ...(token === undefined ? {} : { PaginationToken: token }),
    });
    users.push(...((answer.json.Users ?? []) as Record<string, unknown>[]).map((row) => userOf(row, row.Attributes)));
    token = answer.json.PaginationToken as string | undefined;
  } while (token !== undefined);
  return users;
}

/** A client as `DescribeUserPoolClient` reports it. `ClientSecret` is compared, never printed. */
export interface DirectClient {
  ClientId: string;
  ClientName: string;
  ClientSecret?: string;
  CreationDate?: number;
  LastModifiedDate?: number;
  ExplicitAuthFlows?: string[];
  AccessTokenValidity?: number;
  IdTokenValidity?: number;
  RefreshTokenValidity?: number;
  TokenValidityUnits?: { AccessToken?: string; IdToken?: string; RefreshToken?: string };
  CallbackURLs?: string[];
  AllowedOAuthFlows?: string[];
  AllowedOAuthScopes?: string[];
  AllowedOAuthFlowsUserPoolClient?: boolean;
  AuthSessionValidity?: number;
  RefreshTokenRotation?: { Feature?: string; RetryGracePeriodSeconds?: number };
  [member: string]: unknown;
}

/** The client `clientId` of the pool `poolId`, directly; `null` for `ResourceNotFoundException`. */
export async function clientDirect(ctx: Ctx, port: number, poolId: string, clientId: string): Promise<DirectClient | null> {
  const answer = await idp(ctx, port, 'DescribeUserPoolClient', { UserPoolId: poolId, ClientId: clientId });
  if (answer.status !== 200 && answer.type === 'ResourceNotFoundException') return null;
  if (answer.status !== 200) throw new Error(`direct DescribeUserPoolClient answered ${told(answer)}`);
  const client = answer.json.UserPoolClient as DirectClient;
  if (typeof client.ClientSecret === 'string') register([client.ClientSecret]);
  return client;
}

/** The client `clientId`, directly; fails the check when the pool holds none. */
export async function heldClient(ctx: Ctx, port: number, poolId: string, clientId: string): Promise<DirectClient> {
  const client = await clientDirect(ctx, port, poolId, clientId);
  if (client === null) throw new Error(`the pool ${poolId} holds no client ${clientId}`);
  return client;
}

/** The clients of the pool `poolId` as `ListUserPoolClients` lists them: id and name, in its order (by id). */
export async function clientsDirect(ctx: Ctx, port: number, poolId: string): Promise<{ id: string; name: string }[]> {
  const clients: { id: string; name: string }[] = [];
  let token: string | undefined;
  do {
    const answer = await idpOk(ctx, port, 'ListUserPoolClients', {
      UserPoolId: poolId,
      MaxResults: 60,
      ...(token === undefined ? {} : { NextToken: token }),
    });
    clients.push(
      ...((answer.json.UserPoolClients ?? []) as { ClientId: string; ClientName: string }[]).map((row) => ({
        id: row.ClientId,
        name: row.ClientName,
      })),
    );
    token = answer.json.NextToken as string | undefined;
  } while (token !== undefined);
  return clients;
}

/** What a sign-in from outside answered, without its tokens: only whether it gave them, and when they expire. */
export interface SignIn {
  status: number;
  /** The refusal's type, when refused. */
  type: string | null;
  message: string | null;
  /** The answer holds an access token, an ID token and a refresh token. */
  tokens: boolean;
  /** `AuthenticationResult.ExpiresIn`, in seconds. */
  expiresIn: number | undefined;
  /** The challenge the answer asks for in the place of tokens. */
  challenge: string | undefined;
}

/**
 * A sign-in from outside: `AdminInitiateAuth` with `ADMIN_USER_PASSWORD_AUTH` as `username` with `password` through
 * the client `clientId`; with `secret`, the client's secret, its hash goes as `SECRET_HASH` (base64 of the
 * HMAC-SHA256 of the username and the client id under the secret). No token and no password is logged.
 */
export async function signIn(
  ctx: Ctx,
  port: number,
  poolId: string,
  clientId: string,
  username: string,
  password: string,
  secret?: string,
): Promise<SignIn> {
  register([password, ...(secret === undefined ? [] : [secret])]);
  const hash =
    secret === undefined ? undefined : createHmac('sha256', secret).update(`${username}${clientId}`).digest('base64');
  if (hash !== undefined) register([hash]);
  const answer = await idp(ctx, port, 'AdminInitiateAuth', {
    UserPoolId: poolId,
    ClientId: clientId,
    AuthFlow: 'ADMIN_USER_PASSWORD_AUTH',
    AuthParameters: { USERNAME: username, PASSWORD: password, ...(hash === undefined ? {} : { SECRET_HASH: hash }) },
  });
  const result = (answer.json.AuthenticationResult ?? {}) as Record<string, unknown>;
  const tokens = ['AccessToken', 'IdToken', 'RefreshToken'].map((member) => result[member]);
  register(tokens.filter((token): token is string => typeof token === 'string'));
  return {
    status: answer.status,
    type: answer.type,
    message: answer.message,
    tokens: tokens.every((token) => typeof token === 'string' && token !== ''),
    expiresIn: result.ExpiresIn as number | undefined,
    challenge: answer.json.ChallengeName as string | undefined,
  };
}

/** Waits until a condition read directly holds, within `boundMs`; returns its last value. */
export async function eventually<T>(boundMs: number, read: () => Promise<T>, holds: (v: T) => boolean): Promise<T> {
  let last = await read();
  const found = await waitFor(boundMs, async () => {
    last = await read();
    return holds(last) ? last : undefined;
  });
  return found ?? last;
}

// ---------------------------------------------------------------------------------------------------------------
// What a check makes.
// ---------------------------------------------------------------------------------------------------------------

/** A pool a check made: the id and the ARN the emulator answered, and its name. */
export interface MadePool {
  id: string;
  arn: string;
  name: string;
}

/** A client a check made: its id, its name, and its secret when it has one (registered for redaction). */
export interface MadeClient {
  id: string;
  name: string;
  secret: string | undefined;
}

/** A password policy with every member given: a policy sent with some members reads the others back as false. */
export function passwordPolicy(overrides: Record<string, unknown> = {}): object {
  return {
    PasswordPolicy: {
      MinimumLength: 8,
      RequireUppercase: true,
      RequireLowercase: true,
      RequireNumbers: true,
      RequireSymbols: true,
      TemporaryPasswordValidityDays: 7,
      ...overrides,
    },
  };
}

/** The members of `UpdateUserPool` a pool's read holds under the same name (`MfaConfiguration` is left to its own call). */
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
  'DeviceConfiguration',
  'EmailConfiguration',
  'SmsConfiguration',
  'UserPoolTags',
  'AdminCreateUserConfig',
  'UserPoolAddOns',
  'AccountRecoverySetting',
  'UserPoolTier',
];

/**
 * The pools a check makes under its prefix, with their users and clients; every pool it made, and every pool of the
 * emulator named under the prefix, is deleted when the check ends.
 */
export class CognitoSeeded {
  private readonly made: string[] = [];

  constructor(
    private readonly ctx: Ctx,
    readonly port: number,
    readonly prefix: string,
  ) {
    ctx.own(this);
  }

  private under(name: string): void {
    if (!name.startsWith(`${this.prefix}-`)) throw new Error(`${name} is not under the check's prefix ${this.prefix}`);
  }

  /** `CreateUserPool name` with `input` over it: "a plain pool" when `input` is empty. */
  async pool(name: string, input: Record<string, unknown> = {}): Promise<MadePool> {
    this.under(name);
    const answer = await idpOk(this.ctx, this.port, 'CreateUserPool', { PoolName: name, ...input });
    const pool = answer.json.UserPool as { Id: string; Arn: string; Name: string };
    this.made.push(pool.Id);
    return { id: pool.Id, arn: pool.Arn, name: pool.Name };
  }

  /** "An email pool": made with `UsernameAttributes` `email`. */
  emailPool(name: string, input: Record<string, unknown> = {}): Promise<MadePool> {
    return this.pool(name, { UsernameAttributes: ['email'], ...input });
  }

  /** `DeleteUserPool id`, as an app or the AWS CLI would: for a pool that is to be gone before a screen opens. */
  async deletePool(id: string): Promise<void> {
    await idpOk(this.ctx, this.port, 'DeleteUserPool', { UserPoolId: id });
  }

  /**
   * `AdminCreateUser username` in the pool `poolId` with `attributes`, no message sent and no password; returns the
   * username the emulator gave (in an email pool an id, not the email).
   */
  async user(poolId: string, username: string, attributes: Record<string, string> = {}): Promise<string> {
    const answer = await idpOk(this.ctx, this.port, 'AdminCreateUser', {
      UserPoolId: poolId,
      Username: username,
      MessageAction: 'SUPPRESS',
      UserAttributes: Object.entries(attributes).map(([Name, Value]) => ({ Name, Value })),
    });
    return (answer.json.User as { Username: string }).Username;
  }

  /** `AdminSetUserPassword`: `password` for `username`, permanent unless told otherwise. */
  async setPassword(poolId: string, username: string, password: string, permanent = true): Promise<void> {
    register([password]);
    await idpOk(this.ctx, this.port, 'AdminSetUserPassword', {
      UserPoolId: poolId,
      Username: username,
      Password: password,
      Permanent: permanent,
    });
  }

  /** `AdminDisableUser username`. */
  async disable(poolId: string, username: string): Promise<void> {
    await idpOk(this.ctx, this.port, 'AdminDisableUser', { UserPoolId: poolId, Username: username });
  }

  /** `SignUp username` with `password` through the client `clientId` (one without a secret): the user is not confirmed. */
  async signUp(clientId: string, username: string, password: string): Promise<void> {
    register([password]);
    await idpOk(this.ctx, this.port, 'SignUp', { ClientId: clientId, Username: username, Password: password });
  }

  /** `CreateUserPoolClient name` in the pool `poolId` with `input` over it. */
  async client(poolId: string, name: string, input: Record<string, unknown> = {}): Promise<MadeClient> {
    this.under(name);
    const answer = await idpOk(this.ctx, this.port, 'CreateUserPoolClient', {
      UserPoolId: poolId,
      ClientName: name,
      ...input,
    });
    const client = answer.json.UserPoolClient as { ClientId: string; ClientName: string; ClientSecret?: string };
    if (typeof client.ClientSecret === 'string') register([client.ClientSecret]);
    return { id: client.ClientId, name: client.ClientName, secret: client.ClientSecret };
  }

  /** A client for a sign-in from outside: `ALLOW_ADMIN_USER_PASSWORD_AUTH` with the refresh flow, no secret. */
  signInClient(poolId: string, name: string): Promise<MadeClient> {
    return this.client(poolId, name, {
      ExplicitAuthFlows: ['ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
    });
  }

  /**
   * Changes the pool `id` outside, as an app that loses nothing would while a screen shows the pool:
   * `UpdateUserPool` resets every member left out, so the call sends the name and each member of the operation the
   * pool's read has, with `patch` over them (`PoolName` renames).
   */
  async updatePool(id: string, patch: Record<string, unknown>): Promise<void> {
    const read = await heldPool(this.ctx, this.port, id);
    const input: Record<string, unknown> = { UserPoolId: id, PoolName: read.Name };
    for (const member of UPDATE_MEMBERS) if (read[member] !== undefined) input[member] = read[member];
    await idpOk(this.ctx, this.port, 'UpdateUserPool', { ...input, ...patch });
  }

  /** `SetUserPoolMfaConfig`: MFA `OPTIONAL` with a software token, for the pool `id`. */
  async optionalMfa(id: string): Promise<void> {
    await idpOk(this.ctx, this.port, 'SetUserPoolMfaConfig', {
      UserPoolId: id,
      SoftwareTokenMfaConfiguration: { Enabled: true },
      MfaConfiguration: 'OPTIONAL',
    });
  }

  /**
   * Deletes every pool made here and every pool of the emulator named `<prefix>-…` (so that a check whose prefix begins another's takes none of its pools; those Studio's
   * actions made), then reads again. A delete the emulator refuses is tried once more after deletion protection is
   * turned off. No step keeps the next from being tried: a list that cannot be read, a refusal and a call that did
   * not get through are each noted; whatever was noted, and each pool still there at the end with what the emulator
   * answered for it, is one error.
   */
  async clean(): Promise<void> {
    const problems: string[] = [];
    const refused = new Map<string, string>();
    const ids = new Set(this.made);
    try {
      for (const pool of await poolsDirect(this.ctx, this.port)) {
        if (pool.Name.startsWith(`${this.prefix}-`)) ids.add(pool.Id);
      }
    } catch (e) {
      problems.push(`the pools under ${this.prefix} could not be listed for their removal: ${(e as Error).message}`);
    }
    for (const id of ids) {
      try {
        let answer = await idp(this.ctx, this.port, 'DeleteUserPool', { UserPoolId: id });
        if (answer.status !== 200 && answer.type !== 'ResourceNotFoundException') {
          await idp(this.ctx, this.port, 'UpdateUserPool', { UserPoolId: id, DeletionProtection: 'INACTIVE' });
          answer = await idp(this.ctx, this.port, 'DeleteUserPool', { UserPoolId: id });
        }
        if (answer.status !== 200 && answer.type !== 'ResourceNotFoundException') {
          refused.set(id, `DeleteUserPool answered ${told(answer)}`);
        }
      } catch (e) {
        refused.set(id, `DeleteUserPool: ${(e as Error).message}`);
      }
    }
    try {
      const left = (await poolsDirect(this.ctx, this.port)).filter(
        (pool) => ids.has(pool.Id) || pool.Name.startsWith(`${this.prefix}-`),
      );
      if (left.length > 0) {
        problems.push(
          `the pools that could not be removed: ${left
            .map((pool) => `${pool.Id} ${JSON.stringify(pool.Name)} (${refused.get(pool.Id) ?? 'deleted with 200 and still listed'})`)
            .join('; ')}`,
        );
      }
    } catch (e) {
      problems.push(`the pools could not be listed after their removal: ${(e as Error).message}`);
    }
    if (problems.length > 0) throw new Error(problems.join('\n'));
  }

  /**
   * The cleanup of a check that did not reach its `finish` (a check that threw on its way): the same as `clean`. The
   * fixture only logs what this throws, which is why a check that runs to its end cleans up through `finish`.
   */
  async dispose(): Promise<void> {
    await this.clean();
  }
}

/**
 * Ends a check: removes what it made (`CognitoSeeded.clean`), inside the check, then fails it when a criteria line
 * failed or the cleanup left something behind, naming both.
 */
export async function finish(lines: Lines, seeded: CognitoSeeded): Promise<void> {
  let cleanup: string | undefined;
  try {
    await seeded.clean();
  } catch (e) {
    if (e instanceof EnvError) throw e;
    cleanup = `cleanup: ${(e as Error).message}`;
  }
  try {
    lines.end();
  } catch (e) {
    throw cleanup === undefined ? e : new Error(`${(e as Error).message}\n${cleanup}`);
  }
  if (cleanup !== undefined) throw new Error(cleanup);
}

// ---------------------------------------------------------------------------------------------------------------
// Paths and words.
// ---------------------------------------------------------------------------------------------------------------

export const COGNITO_PATH = '/aws/cognito';
export const USER_POOLS_PATH = `${COGNITO_PATH}/user-pools`;
export const CREATE_USER_POOL_PATH = `${USER_POOLS_PATH}/create`;

export function userPoolPath(poolId: string): string {
  return `${USER_POOLS_PATH}/${encodeURIComponent(poolId)}`;
}
export function editUserPoolPath(poolId: string): string {
  return `${userPoolPath(poolId)}/edit`;
}
export function usersPath(poolId: string): string {
  return `${userPoolPath(poolId)}/users`;
}
export function createUserPath(poolId: string): string {
  return `${usersPath(poolId)}/create`;
}
/** The address of a user's page: the username is the query parameter `username`. */
export function userPath(poolId: string, username: string): string {
  return `${usersPath(poolId)}/user?${new URLSearchParams({ username }).toString()}`;
}
/** The address of a user's page with no username. */
export function userPathWithoutName(poolId: string): string {
  return `${usersPath(poolId)}/user`;
}
export function clientsPath(poolId: string): string {
  return `${userPoolPath(poolId)}/clients`;
}
export function createClientPath(poolId: string): string {
  return `${clientsPath(poolId)}/create`;
}
export function clientPath(poolId: string, clientId: string): string {
  return `${clientsPath(poolId)}/${encodeURIComponent(clientId)}`;
}
export function editClientPath(poolId: string, clientId: string): string {
  return `${clientPath(poolId, clientId)}/edit`;
}

export const NAVIGATION_HEADER = 'Cognito';
export const SERVICE_LABEL = 'Amazon Cognito Identity Provider';
export const USER_POOLS = 'User pools';
export const CREATE_USER_POOL = 'Create user pool';
export const EDIT_USER_POOL = 'Edit user pool';
export const USERS = 'Users';
export const CREATE_USER = 'Create user';
export const CLIENTS = 'User pool clients';
export const CREATE_CLIENT = 'Create user pool client';
export const EDIT_CLIENT = 'Edit user pool client';
export const EDIT = 'Edit';
export const DELETE = 'Delete';
export const SAVE = 'Save';
export const SAVE_CHANGES = 'Save changes';
export const SET_PASSWORD = 'Set password';
export const CONFIRM = 'Confirm';
export const DISABLE = 'Disable';
export const ENABLE = 'Enable';
export const EDIT_ATTRIBUTES = 'Edit attributes';
export const SHOW = 'Show';
export const HIDE = 'Hide';
export const NO_USER_POOLS = 'No user pools';
export const NO_USERS = 'No users';
export const NO_USERS_MATCH = 'No users match';
export const NO_CLIENTS = 'No user pool clients';
export const POOL_NOT_FOUND = 'User pool not found';
export const USER_NOT_FOUND = 'User not found';
export const CLIENT_NOT_FOUND = 'User pool client not found';
export const CANNOT_EDIT = 'Studio cannot edit this user pool yet';
export const CANNOT_EDIT_REASON =
  'Studio cannot edit this user pool yet. Multi-factor authentication is on for this user pool.';
export const CHANGED_WHILE_EDITING = 'This user pool changed while you were editing it';
export const PROTECTION_WARNING =
  'Deletion protection is on. The emulator will refuse to delete this user pool until it is turned off.';
export const POOL_DELETE_SENTENCE =
  'The user pool, its users and its user pool clients are removed from your local emulator. This cannot be undone.';
export const POOL_NAME_CHARACTERS = 'Use letters, digits, spaces and _ + = , . @ - only.';
export const ONLY_UNCONFIRMED =
  'Only a user that signed up and is not confirmed yet can be confirmed.';
export const USERNAME_EXISTS = 'A user with this username already exists in this user pool.';
export const ACCESS_VALIDITY_RANGE = 'Enter a whole number that is from 5 minutes to 1 day.';
export const ROTATION_MESSAGE =
  'Refresh token rotation is on for this user pool client, and the emulator refuses ALLOW_REFRESH_TOKEN_AUTH with it. Remove that flow to save.';
export const HAS_A_SECRET = 'This client has a secret.';
export const SECRET_HIDDEN = 'Hidden';
export const NONE = 'None';
export const CONFIRM_FIELD = 'To confirm, type delete.';

export function poolCreated(name: string): string {
  return `User pool ${name} created.`;
}
export function poolSaved(name: string): string {
  return `User pool ${name} saved.`;
}
export function poolDeleted(name: string): string {
  return `User pool ${name} deleted.`;
}
export function userCreated(username: string): string {
  return `User ${username} created.`;
}
export function userDeleted(username: string): string {
  return `User ${username} deleted.`;
}
export function passwordSet(username: string): string {
  return `Password of ${username} set.`;
}
export function userConfirmed(username: string): string {
  return `User ${username} confirmed.`;
}
export function userDisabled(username: string): string {
  return `User ${username} disabled.`;
}
export function userEnabled(username: string): string {
  return `User ${username} enabled.`;
}
export function attributesSaved(username: string): string {
  return `Attributes of ${username} saved.`;
}
export function clientCreated(name: string): string {
  return `User pool client ${name} created.`;
}
export function clientSaved(name: string): string {
  return `User pool client ${name} saved.`;
}
export function clientDeleted(name: string): string {
  return `User pool client ${name} deleted.`;
}
export function deletePoolHeading(name: string): string {
  return `Delete user pool ${name}?`;
}
export function deleteUserHeading(username: string): string {
  return `Delete user ${username}?`;
}
export function deleteClientHeading(name: string): string {
  return `Delete user pool client ${name}?`;
}
/** What a refused write shows above its code and reason. */
export function failed(operation: string): string {
  return `${operation} failed`;
}
/** A refusal as a screen writes it: its code, then its reason. */
export function codeAndMessage(refusal: Refusal): string {
  return `${refusal.code}: ${refusal.message}`;
}
/** The password policy as the password fields say it, for a policy of `minimum` characters and the kinds `required`. */
export function policySentence(minimum: number, required: string[]): string {
  return `Minimum length ${String(minimum)}.${required.length > 0 ? ` Requires ${required.join(', ')}.` : ' No character types are required.'}`;
}
export const ALL_CHARACTER_KINDS = ['upper case letters', 'lower case letters', 'numbers', 'symbols'];

/** The sentence a password field shows for the policy the emulator reports for `pool` (`policySentence`). */
export function policyOf(pool: DirectPool): string {
  const policy = pool.Policies?.PasswordPolicy ?? {};
  const kinds = [
    policy.RequireUppercase ? 'upper case letters' : null,
    policy.RequireLowercase ? 'lower case letters' : null,
    policy.RequireNumbers ? 'numbers' : null,
    policy.RequireSymbols ? 'symbols' : null,
  ].filter((kind): kind is string => kind !== null);
  if (policy.MinimumLength === undefined) throw new EnvError('the emulator reports no minimum length for the pool');
  return policySentence(policy.MinimumLength, kinds);
}

/** The status a screen shows for the `UserStatus` of a direct answer. */
export function statusText(status: string | undefined): string {
  return (
    {
      FORCE_CHANGE_PASSWORD: 'Force change password',
      CONFIRMED: 'Confirmed',
      UNCONFIRMED: 'Unconfirmed',
      RESET_REQUIRED: 'Reset required',
    }[status ?? ''] ?? (status === undefined || status === '' ? '-' : status)
  );
}
/** "Enabled" or "Disabled" for the `Enabled` of a direct answer. */
export function enabledText(enabled: boolean | undefined): string {
  return enabled === undefined ? '-' : enabled ? 'Enabled' : 'Disabled';
}
/** The words of the auth flows a check names. */
export const FLOW_WORDS: Record<string, string> = {
  ALLOW_USER_SRP_AUTH: 'User SRP',
  ALLOW_USER_PASSWORD_AUTH: 'User password',
  ALLOW_ADMIN_USER_PASSWORD_AUTH: 'Admin user password',
  ALLOW_CUSTOM_AUTH: 'Custom authentication',
  ALLOW_REFRESH_TOKEN_AUTH: 'Refresh token',
};
/** The emulator's flows of a client made with none given. */
export const DEFAULT_FLOWS = ['ALLOW_REFRESH_TOKEN_AUTH', 'ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'];

/**
 * The date cell a screen shows for the epoch seconds `seconds` of a direct answer: to the second, in the zone of the
 * machine the check and its browser run on ("October 30, 2026, 23:18:34 (UTC+09:00)").
 */
export function dateCell(seconds: number | undefined): string {
  if (seconds === undefined) throw new EnvError('a direct answer has no date where a check reads one');
  const ms = Math.round(seconds * 1000);
  const offsetMinutes = -new Date(ms).getTimezoneOffset();
  const two = (n: number) => String(Math.trunc(n)).padStart(2, '0');
  const size = Math.abs(offsetMinutes);
  const label = `UTC${offsetMinutes < 0 ? '-' : '+'}${two(size / 60)}:${two(size % 60)}`;
  return creationDateText(new Date(ms).toISOString(), { offsetMinutes, label });
}

/** A group of the service's entries as the requirement's table has it (section 3, "The service's entries"). */
export interface EntryGroup {
  name: string;
  /** The sub-service's own link in its group; the first group is the service's own and has none. */
  subService?: { name: string; path: string };
  entries: { label: string; path: string; screen: boolean; shownPlace?: string }[];
}

export const ENTRY_GROUPS: EntryGroup[] = [
  {
    name: 'Cognito Identity Provider',
    entries: [
      { label: 'User pools', path: '/aws/cognito/user-pools', screen: true },
      { label: 'Groups', path: '/aws/cognito/groups', screen: false },
      { label: 'Identity providers', path: '/aws/cognito/identity-providers', screen: false },
      { label: 'Resource servers', path: '/aws/cognito/resource-servers', screen: false },
      { label: 'Terms', path: '/aws/cognito/terms', screen: false },
      {
        label: 'User pool clients',
        path: '/aws/cognito/user-pool-clients',
        screen: false,
        shownPlace: "a user pool's User pool clients page",
      },
      { label: 'Users', path: '/aws/cognito/users', screen: false, shownPlace: "a user pool's Users page" },
    ],
  },
  {
    name: 'Cognito Identity',
    subService: { name: 'Cognito Identity', path: '/aws/cognito/identity' },
    entries: [{ label: 'Identity pools', path: '/aws/cognito/identity-pools', screen: false }],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Readers.
// ---------------------------------------------------------------------------------------------------------------

const wrapper = createWrapper();
/** A selector of Cloudscape's, usable inside a scoped locator (no leading `body`). */
function rel(selector: { toSelector(): string }): string {
  return selector.toSelector().replace(/^body /, '');
}
/** The part of a selector below its component's root, for a locator that is that root. */
function inside(selector: { toSelector(): string }): string {
  return rel(selector).replace(/^\[class\*="awsui_root_\w+"\] /, '');
}

export const TABLE = rel(wrapper.findTable());
/** The data rows of a table, below its root: a loading or an empty table has none. */
const TABLE_ROWS = inside(wrapper.findTable().findRows());
/** The column headings of a table, below its root, the selection column's (without a text) included. */
const TABLE_HEADERS = inside(wrapper.findTable().findColumnHeaders());
const TABLE_EMPTY = inside(wrapper.findTable().findEmptySlot());
const MODAL = wrapper.findModal().toSelector();
const MODAL_HEADER = inside(wrapper.findModal().findHeader());
const HEADING_TEXT = rel(wrapper.findHeader().findHeadingText());
const NEXT_PAGE = rel(wrapper.findPagination().findNextPageButton());
const PREVIOUS_PAGE = rel(wrapper.findPagination().findPreviousPageButton());
const ALERT = rel(wrapper.findAlert());
const ALERT_HEADER = inside(wrapper.findAlert().findHeader());
const ALERT_CONTENT = inside(wrapper.findAlert().findContent());
const FIRST_FLASH = wrapper.findFlashbar().findItems().get(1);
/** A flash item's content, as a selector below the item. */
const FLASH_CONTENT = FIRST_FLASH.findContent().toSelector().slice(FIRST_FLASH.toSelector().length).trim();
const FORM_FIELD = rel(wrapper.findFormField());
const FORM_FIELD_ERROR = inside(wrapper.findFormField().findError());
const FORM_FIELD_CONSTRAINT = inside(wrapper.findFormField().findConstraint());
const SELECT = rel(wrapper.findSelect());
const SELECT_TRIGGER = inside(wrapper.findSelect().findTrigger());
const SELECT_OPEN = inside(wrapper.findSelect().findDropdown().findOpenDropdown());
const MULTISELECT = rel(wrapper.findMultiselect());
const MULTISELECT_TRIGGER = inside(wrapper.findMultiselect().findTrigger());
const MULTISELECT_OPEN = inside(wrapper.findMultiselect().findDropdown().findOpenDropdown());
const BOX = rel(wrapper.findBox());
/** The reason a button that cannot be pressed shows while the pointer or the keyboard is on it. */
const DISABLED_REASON = wrapper.findButton().findDisabledReason().toSelector();
/** An option of a select or a multiselect by its value. */
function optionByValue(value: string): string {
  return inside(wrapper.findSelect().findDropdown().findOptionByValue(value));
}
/** The tags of the option the token `token` (1 the first) of a multiselect shows, below the multiselect's root. */
function tokenTags(token: number): string {
  return inside(wrapper.findMultiselect().findToken(token).findOption().findTags());
}
/** The label of the option the token `token` (1 the first) of a multiselect shows. */
function tokenLabel(token: number): string {
  return inside(wrapper.findMultiselect().findToken(token).findOption().findLabel());
}
/** The control that takes the token `token` (1 the first) of a multiselect away, below the multiselect's root. */
function tokenDismiss(token: number): string {
  return inside(wrapper.findMultiselect().findToken(token).findDismiss());
}
/** The remove button of row `row` (1 the first) of an attribute editor. */
function editorRemove(row: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findRemoveButton());
}
/** The control of field `column` (1 the first) of row `row` (1 the first) of an attribute editor. */
function editorControl(row: number, column: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findField(column).findControl());
}
/** The native input of field `column` of row `row` of an attribute editor. */
function editorInput(row: number, column: number): string {
  return rel(wrapper.findAttributeEditor().findRow(row).findField(column).findControl().findInput().findNativeInput());
}
const EDITOR_ROWS = rel(wrapper.findAttributeEditor().findRows());

const norm = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The text each element of `found` draws, character for character: its text nodes that are drawn (not under
 * `display: none`, `visibility: hidden`, a zero opacity, a font size of zero or a clipped-away box, and, but for
 * white space alone, with a box of their own), joined in document order. A text that is in the page and not shown
 * (the area's words for assistive technology beside a name) is no part of it. White space is as written.
 */
export async function shownTexts(found: Locator): Promise<string[]> {
  return found.evaluateAll((els) => {
    const hidden = (from: Element): boolean => {
      for (let a: Element | null = from; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0' || cs.fontSize === '0px') {
          return true;
        }
        if (cs.clip !== 'auto' && cs.clip !== '' && /absolute|fixed/.test(cs.position)) return true;
        if (/inset\(\s*50%/.test(cs.clipPath)) return true;
        const box = a.getBoundingClientRect();
        if (cs.overflow !== 'visible' && (box.width <= 1 || box.height <= 1)) return true;
      }
      return false;
    };
    return els.map((el) => {
      let text = '';
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const holder = node.parentElement;
        if (holder === null || hidden(holder)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        // White space between two words has no box of its own where the line breaks: it is kept with its holder.
        if ((node.textContent ?? '').trim() !== '' && range.getClientRects().length === 0) continue;
        text += node.textContent ?? '';
      }
      return text;
    });
  });
}

/** Waits until the texts the elements of `found` draw, white space folded, are `want`, each whole, in that order. */
export async function expectShown(found: Locator, want: string[], what: string, timeout = 15_000): Promise<void> {
  await expect
    .poll(async () => (await shownTexts(found)).map(norm), { message: what, timeout })
    .toEqual(want.map(norm));
}

/** The heading text of the page's `h1`, found with Cloudscape's selector. */
export function pageHeading(page: Page): Locator {
  return page.locator(HEADING_TEXT).and(page.locator('h1 *')).first();
}

/** The titles the page draws: the heading text of every `h1`, white space folded. */
export async function shownTitles(page: Page): Promise<string[]> {
  return (await shownTexts(page.locator(HEADING_TEXT).and(page.locator('h1 *')))).map(norm);
}

/** Waits until the page's `h1` is shown and reads `text` (white space folded). */
export async function expectHeading(page: Page, text: string, timeout = 15_000): Promise<void> {
  await expect
    .poll(
      async () => {
        const heading = pageHeading(page);
        if ((await heading.count()) !== 1 || !(await heading.isVisible())) return null;
        const [shown] = await shownTexts(heading);
        return norm(shown ?? '');
      },
      { message: `the h1 ${JSON.stringify(text)}`, timeout },
    )
    .toBe(norm(text));
}

/** Opens `path` and waits for its `h1` `h1`. */
export async function open(page: Page, path: string, h1: string): Promise<void> {
  await page.goto(path);
  await expectHeading(page, h1);
}

/** The data rows of the table `table`, found with Cloudscape's selector. */
export function rowsIn(table: Locator): Locator {
  return table.locator(TABLE_ROWS);
}

/** The cell of data row `row` under heading `column` (each 1 the first) of a table, below its root. */
function bodyCell(row: number, column: number): string {
  return inside(wrapper.findTable().findBodyCell(row, column));
}

/**
 * The data rows of the table `table` as shown, each a record of its column headings' texts to its cells' texts (the
 * selection column has no heading and is left out), white space folded: a cell's text is what the cell draws
 * (`shownTexts`). Headings, rows and cells are found with Cloudscape's selectors. A table that is loading, empty or
 * failed has no data row.
 */
export async function rowsOf(table: Locator): Promise<Record<string, string>[]> {
  const headers = (await table.locator(TABLE_HEADERS).allTextContents()).map(norm);
  const count = await rowsIn(table).count();
  return Promise.all(
    Array.from({ length: count }, async (_, r) => {
      const row: Record<string, string> = {};
      if (!(await rowsIn(table).nth(r).isVisible())) return row;
      await Promise.all(
        headers.map(async (header, c) => {
          if (header === '') return;
          const [text] = await shownTexts(table.locator(bodyCell(r + 1, c + 1)));
          if (text !== undefined) row[header] = norm(text);
        }),
      );
      return row;
    }),
  );
}

/** Waits until the rows of `table`, mapped by `pick`, equal `want`. */
export async function expectRows<T>(
  table: Locator,
  pick: (row: Record<string, string>) => T,
  want: T[],
  what: string,
  timeout = 20_000,
): Promise<void> {
  await expect.poll(async () => (await rowsOf(table)).map(pick), { message: what, timeout }).toEqual(want);
}

/**
 * Waits until `table` shows no data row and its empty state says `text`: the words, whole, in the table's empty slot
 * (which may hold a button under them).
 */
export async function expectEmpty(table: Locator, text: string): Promise<void> {
  await expect(
    table.locator(TABLE_EMPTY).getByText(text, { exact: true }),
    `the table's empty state "${text}"`,
  ).toBeVisible({ timeout: 15_000 });
  expect(await rowsOf(table), 'the rows beside the empty state').toEqual([]);
}

/** The flash items of type `type`, as one locator. */
export function flashItems(page: Page, type: 'success' | 'error' | 'info' | 'warning'): Locator {
  return page.locator(wrapper.findFlashbar().findItemsByType(type).toSelector());
}

/** Waits until one flash item of `type` that is shown, and no more, draws `sentence`, whole (white space folded). */
export async function expectFlash(page: Page, type: 'success' | 'error' | 'warning', sentence: string): Promise<void> {
  const contents = flashItems(page, type).filter({ visible: true }).locator(FLASH_CONTENT);
  await expect
    .poll(async () => (await shownTexts(contents)).filter((shown) => norm(shown) === norm(sentence)).length, {
      message: `one ${type} flash reading "${sentence}"`,
      timeout: 15_000,
    })
    .toBe(1);
}

/** Whether a request the page sent to the engine is the user pools operation `operation`. */
export function isOperation(headers: Record<string, string>, operation: string): boolean {
  return headers['x-amz-target'] === `${TARGET}.${operation}`;
}

/** The answer to the page's `operation` whose JSON input satisfies `input` (any input when omitted). */
function answerTo(page: Page, operation: string, input?: (body: Record<string, unknown>) => boolean) {
  return page.waitForResponse(
    (r) => {
      if (!isOperation(r.request().headers(), operation)) return false;
      if (input === undefined) return true;
      try {
        return input(JSON.parse(r.request().postData() ?? '{}') as Record<string, unknown>);
      } catch {
        return false;
      }
    },
    { timeout: 30_000 },
  );
}

/** Runs `act` and waits for the page's answer to its `operation` (of the input `input` when given). */
export async function answered(
  page: Page,
  operation: string,
  act: () => Promise<void>,
  input?: (body: Record<string, unknown>) => boolean,
): Promise<void> {
  const answer = answerTo(page, operation, input);
  await act();
  await answer;
}

/**
 * From now on, counts the requests of the page that are the user pools operation `operation`; the returned function
 * gives the count so far.
 */
export function countSent(page: Page, operation: string): () => number {
  let sent = 0;
  page.on('request', (request) => {
    if (isOperation(request.headers(), operation)) sent++;
  });
  return () => sent;
}

/**
 * The form field of `scope` whose control is labelled exactly `label`: the field is found from its control, which
 * the field's label or the control's own label names (an input, the trigger of a select or a multiselect).
 */
export function field(scope: Locator, label: string): Locator {
  return scope
    .locator(FORM_FIELD)
    .filter({ has: scope.page().getByLabel(label, { exact: true }) })
    .last();
}

/** The error of the form field `formField`, found with Cloudscape's selector. */
export function errorOf(formField: Locator): Locator {
  return formField.locator(FORM_FIELD_ERROR);
}

/** The rule under the form field `formField` (its constraint text), found with Cloudscape's selector. */
export function constraintOf(formField: Locator): Locator {
  return formField.locator(FORM_FIELD_CONSTRAINT);
}

/** In the one select inside `scope`: opens it and chooses the option whose value is `value`. */
export async function chooseOption(scope: Locator, value: string): Promise<void> {
  const select = scope.locator(SELECT).first();
  await select.locator(SELECT_TRIGGER).click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list of the select').toBeVisible(ACTION);
  const option = select.locator(optionByValue(value));
  await expect(option, `the option ${value}`).toBeVisible({ timeout: 20_000 });
  await option.click(ACTION);
  await expect(select.locator(SELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/** The select inside `scope`, for what it shows as chosen. */
export function selectOf(scope: Locator): Locator {
  return scope.locator(SELECT).first().locator(SELECT_TRIGGER);
}

/** In the one multiselect inside `scope`: opens it, chooses the option whose value is `value`, and closes it. */
export async function chooseInMultiselect(scope: Locator, value: string): Promise<void> {
  const multiselect = scope.locator(MULTISELECT).first();
  await multiselect.locator(MULTISELECT_TRIGGER).click(ACTION);
  const option = multiselect.locator(optionByValue(value));
  await expect(option, `the option ${value}`).toBeVisible({ timeout: 20_000 });
  await option.click(ACTION);
  await multiselect.page().keyboard.press('Escape');
  await expect(multiselect.locator(MULTISELECT_OPEN), 'the list after the choice').toHaveCount(0);
}

/**
 * What the one multiselect inside `scope` shows as chosen: for each of its tokens, in order, the option's label and
 * its tag (a flow's word and its API value). Reads at most 12 tokens.
 */
export async function chosenIn(scope: Locator): Promise<{ label: string; tag: string }[]> {
  const multiselect = scope.locator(MULTISELECT).first();
  const chosen: { label: string; tag: string }[] = [];
  for (let token = 1; token <= 12; token++) {
    const label = multiselect.locator(tokenLabel(token));
    if ((await label.count()) === 0) break;
    const [text] = await shownTexts(label);
    const tags = await shownTexts(multiselect.locator(tokenTags(token)));
    chosen.push({ label: norm(text ?? ''), tag: norm(tags.join(' ')) });
  }
  return chosen;
}

/**
 * In the one multiselect inside `scope`: takes away the token whose option's tag is `tag` (a flow's API value), by
 * the token's own dismiss control, and waits until no token shows that tag.
 */
export async function removeChosen(scope: Locator, tag: string): Promise<void> {
  const at = (await chosenIn(scope)).findIndex((chosen) => chosen.tag === tag);
  if (at < 0) throw new Error(`the multiselect shows no token of ${tag}`);
  await scope.locator(MULTISELECT).first().locator(tokenDismiss(at + 1)).click(ACTION);
  await expect
    .poll(async () => (await chosenIn(scope)).some((chosen) => chosen.tag === tag), {
      message: `no token of ${tag} after it is taken away`,
      timeout: 10_000,
    })
    .toBe(false);
}

/**
 * In the attribute editor inside `scope`: presses the remove button of the row whose first field draws exactly
 * `name` (an attribute the user has: its name as text), found with Cloudscape's selector.
 */
export async function removeEditorRow(scope: Locator, name: string): Promise<void> {
  const count = await scope.locator(EDITOR_ROWS).count();
  for (let row = 1; row <= count; row++) {
    const [shown] = await shownTexts(scope.locator(editorControl(row, 1)));
    if (norm(shown ?? '') === name) {
      await scope.locator(editorRemove(row)).click(ACTION);
      return;
    }
  }
  throw new Error(`the attribute editor has no row named ${name}`);
}

/**
 * Whether the value of the pair labelled `label` in `scope` draws a text that is exactly `secret`. Compared inside
 * the page: says only yes or no, so that no message holds the secret.
 */
export async function pairDraws(scope: Locator, label: string, secret: string): Promise<boolean> {
  const value = pairValue(scope, label);
  if ((await value.count()) !== 1) return false;
  return value.evaluate((root, want) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const holder = node.parentElement;
      if (holder === null || !holder.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if ((node.textContent ?? '').trim() === want) return true;
    }
    return false;
  }, secret);
}

/** The alerts of `scope`. */
export function alerts(scope: Locator): Locator {
  return scope.locator(ALERT);
}

/** The contents of the alerts of `scope`, found with Cloudscape's selector. */
export function alertContents(scope: Locator): Locator {
  return alerts(scope).locator(ALERT_CONTENT);
}

/** The headers of the alerts of `scope`, found with Cloudscape's selector. */
export function alertHeaders(scope: Locator): Locator {
  return alerts(scope).locator(ALERT_HEADER);
}

/**
 * Waits until `scope` (a dialog, a form) holds one alert with a header and no more, its header reading `header` and
 * its content `content`, each whole and drawn (`expectShown`).
 */
export async function expectAlert(scope: Locator, header: string, content: string): Promise<void> {
  await expectShown(alertHeaders(scope), [header], `the one headed alert is headed "${header}"`);
  const headed = alerts(scope).filter({ has: scope.page().locator(ALERT_HEADER) });
  await expectShown(headed.locator(ALERT_CONTENT), [content], `the alert "${header}" reads "${content}"`);
}

/**
 * The reason the button under the pointer shows for not being pressable, found with Cloudscape's selector: one is
 * in the page at a time, that of the button the pointer or the keyboard is on.
 */
export function disabledReason(page: Page): Locator {
  return page.locator(DISABLED_REASON);
}

/** The open dialog: Cloudscape's modal that is shown (one that is closed stays in the page, hidden). */
export function dialogOf(page: Page): Locator {
  return page.locator(MODAL).filter({ visible: true });
}

/** The header of the open dialog, found with Cloudscape's selector. */
export function dialogHeader(page: Page): Locator {
  return dialogOf(page).locator(MODAL_HEADER);
}

/** In the open delete dialog: types `typed` into its confirmation field and chooses `action`. */
export async function confirmWith(page: Page, typed: string, action: string): Promise<void> {
  const dialog = dialogOf(page);
  await expect(dialog, 'the dialog').toBeVisible();
  await dialog.getByLabel(CONFIRM_FIELD, { exact: true }).fill(typed, ACTION);
  await dialog.getByRole('button', { name: action, exact: true }).click(ACTION);
}

/**
 * The value the product's own pair labelled `label` draws inside `scope` (a page's `main`, a dialog, a form): the
 * pair is a Cloudscape `Box` that reads exactly `label`, and its value the element directly after it. One locator
 * per pair of that label.
 */
export function pairValue(scope: Locator, label: string): Locator {
  return scope
    .locator(BOX)
    .and(scope.page().getByText(label, { exact: true }))
    .locator('xpath=following-sibling::*[1]');
}

/** Waits until the pairs of `scope` labelled as the keys of `want` each draw their value, one pair a label. */
export async function expectPairValues(scope: Locator, want: Record<string, string>, timeout = 15_000): Promise<void> {
  await expect
    .poll(
      async () =>
        Object.fromEntries(
          await Promise.all(
            Object.keys(want).map(async (label) => [label, (await shownTexts(pairValue(scope, label))).map(norm)]),
          ),
        ) as Record<string, string[]>,
      { message: `the values ${JSON.stringify(want)}`, timeout },
    )
    .toEqual(Object.fromEntries(Object.entries(want).map(([label, value]) => [label, [norm(value)]])));
}

/** The table of `scope` whose header reads `title` (a section of a page: "Tags", "Attributes"). */
export function tableTitled(scope: Locator, title: string): Locator {
  return scope.locator(TABLE).filter({ has: scope.page().locator(HEADING_TEXT).and(scope.page().getByText(title, { exact: true })) });
}

/** The rows of an attribute editor inside `scope`, and the parts of a row a check acts on (1 the first). */
export function editorOf(scope: Locator) {
  return {
    rows: scope.locator(EDITOR_ROWS),
    /** The control of field `column` of row `row`: a select is chosen in it with `chooseOption`. */
    control: (row: number, column: number) => scope.locator(editorControl(row, column)),
    /** The native input of field `column` of row `row`. */
    input: (row: number, column: number) => scope.locator(editorInput(row, column)),
    add: (name: string) => scope.getByRole('button', { name, exact: true }),
  };
}

// --- Lists ------------------------------------------------------------------------------------------------------

/**
 * The link of the page's content named exactly `name`. The area's `main` holds the service's navigation too, whose
 * entries are links of the same words ("Users", "User pool clients"): those are left out.
 */
export function contentLink(main: Locator, name: string): Locator {
  return main.getByRole('link', { name, exact: true }).and(main.page().locator(`:not(${SIDE_NAVIGATION} *)`));
}

/** The parts of a list screen (S1, S5, S8) a check acts on. */
export function listOf(page: Page) {
  const main = page.getByRole('main');
  const table = main.locator(TABLE).first();
  return {
    main,
    table,
    /** The selection control of a row, by its accessible name. */
    radio: (name: string) => rowsIn(table).getByRole('radio', { name, exact: true }),
    link: (name: string) => rowsIn(table).getByRole('link', { name, exact: true }),
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    /** A button of the header that is a link ("Create user pool", "Edit" with a row selected). */
    linkButton: (name: string) => contentLink(main, name),
    next: main.locator(NEXT_PAGE),
    previous: main.locator(PREVIOUS_PAGE),
  };
}

/** A row of S1 as shown. */
export interface PoolRowShown {
  name: string;
  id: string;
  created: string;
}

/** The rows S1 shows now: name, id and creation time, in order. */
export async function poolRows(page: Page): Promise<PoolRowShown[]> {
  return (await rowsOf(listOf(page).table)).map((r) => ({
    name: r.Name ?? '',
    id: r['User pool ID'] ?? '',
    created: r.Created ?? '',
  }));
}

/**
 * Goes through the pages of S1 from the page it shows, at most `bound` pages, until a row of the id `id` is shown;
 * returns that row as shown and its place on its page (0 the first), or `null` when the list ended without it. S1
 * has no filter and lists every pool of the run's emulator, so a check finds its row so. What lets the next page be
 * asked is the page shown: its rows, or its empty state.
 */
export async function findPoolRow(page: Page, id: string, bound = 40): Promise<{ row: PoolRowShown; at: number } | null> {
  const s = listOf(page);
  let before: string | undefined;
  for (let turned = 0; turned < bound; turned++) {
    // The page asked for is shown: rows other than the page before, or the empty state of a list that ended.
    let rows: PoolRowShown[] = [];
    await expect
      .poll(
        async () => {
          rows = await poolRows(page);
          if (rows.length > 0 && rows.every((row) => row.id !== '') && rows[0]?.id !== before) return 'rows';
          return (await s.table.locator(TABLE_EMPTY).isVisible()) ? 'empty' : 'reading';
        },
        { message: `page ${String(turned + 1)} of User pools is shown`, timeout: 20_000 },
      )
      .not.toBe('reading');
    const at = rows.findIndex((row) => row.id === id);
    if (at >= 0) return { row: rows[at] as PoolRowShown, at };
    if (rows.length === 0 || !(await s.next.isEnabled())) return null;
    before = rows[0]?.id;
    await s.next.click(ACTION);
  }
  throw new Error(`the pool ${id} was not found within ${String(bound)} pages of User pools`);
}

/**
 * The rows S1 shows once the page it shows has settled: its rows, each with its id, or none beside the table's
 * empty state. While the table reads (loading: no data row and no empty state) this waits.
 */
export async function settledPoolRows(page: Page): Promise<PoolRowShown[]> {
  const s = listOf(page);
  let rows: PoolRowShown[] = [];
  await expect
    .poll(
      async () => {
        rows = await poolRows(page);
        if (rows.length > 0 && rows.every((row) => row.id !== '')) return 'rows';
        return (await s.table.locator(TABLE_EMPTY).isVisible()) ? 'empty' : 'reading';
      },
      { message: 'the page of User pools has settled', timeout: 20_000 },
    )
    .not.toBe('reading');
  return rows;
}

/**
 * Waits until the page S1 shows has settled (`settledPoolRows`: rows with their ids, or the empty state; a table
 * that reads is waited for) without a row of the pool `id`. Rows still shown from before a read began hold the id
 * and are waited through; a list read again that still showed the pool would fail this at its bound.
 */
export async function expectNoPoolRow(page: Page, id: string, what: string): Promise<void> {
  const s = listOf(page);
  await expect
    .poll(
      async () => {
        const rows = await poolRows(page);
        const settled =
          (rows.length > 0 && rows.every((row) => row.id !== '')) || (await s.table.locator(TABLE_EMPTY).isVisible());
        return settled ? rows.some((row) => row.id === id) : 'reading';
      },
      { message: what, timeout: 20_000 },
    )
    .toBe(false);
}

/** Opens User pools and goes to the page that shows the pool `id`; fails the check when no page shows it. */
export async function openPoolRow(page: Page, id: string): Promise<{ row: PoolRowShown; at: number }> {
  await open(page, USER_POOLS_PATH, USER_POOLS);
  const found = await findPoolRow(page, id);
  if (found === null) throw new Error(`User pools shows no row of the pool ${id}`);
  return found;
}

/** A row of S5 as shown. */
export interface UserRowShown {
  username: string;
  email: string;
  status: string;
  enabled: string;
}

/** Waits until S5 shows exactly the users `want`, in that order. */
export async function expectUsers(page: Page, want: UserRowShown[], what: string): Promise<void> {
  await expectRows(
    listOf(page).table,
    (r) => ({ username: r.Username, email: r.Email, status: r.Status, enabled: r.Enabled }),
    want,
    what,
  );
}

/** Waits until the usernames S5 shows are `want`, in that order. */
export async function expectUsernames(page: Page, want: string[], what: string): Promise<void> {
  await expectRows(listOf(page).table, (r) => r.Username, want, what);
}

/** The row S5 shows for the user `user` of a direct answer. */
export function userRowOf(user: DirectUser): UserRowShown {
  return {
    username: user.username,
    email: user.attributes.email ?? '-',
    status: statusText(user.status),
    enabled: enabledText(user.enabled),
  };
}

/**
 * Searches S5: chooses the attribute of value `attribute` in "Find users by", gives `value` (typed into "Text", or
 * for `status` and `enabled` chosen in "Value"), presses "Search" and waits for the page's `ListUsers` of that
 * filter to be answered.
 */
export async function searchUsers(page: Page, attribute: string, value: string): Promise<void> {
  const main = page.getByRole('main');
  await chooseOption(field(main, 'Find users by'), attribute);
  const exact = attribute === 'status' || attribute === 'enabled';
  if (exact) await chooseOption(field(main, 'Value'), value);
  else await main.getByLabel('Text', { exact: true }).fill(value, ACTION);
  const api = attribute === 'status' ? 'cognito:user_status' : attribute === 'enabled' ? 'status' : attribute;
  const filter = `${api} ${exact ? '=' : '^='} "${value}"`;
  await answered(
    page,
    'ListUsers',
    () => main.getByRole('button', { name: 'Search', exact: true }).click(ACTION),
    (body) => body.Filter === filter,
  );
}

/** Presses "Clear" of S5's filter and waits for the page's `ListUsers` without a filter to be answered. */
export async function clearUserSearch(page: Page): Promise<void> {
  await answered(
    page,
    'ListUsers',
    () => page.getByRole('main').getByRole('button', { name: 'Clear', exact: true }).click(ACTION),
    (body) => body.Filter === undefined || body.Filter === '',
  );
}

// --- A page of one resource (S3, S7, S10) and the forms -------------------------------------------------------

/** The parts of a page or a form a check acts on. */
export function screen(page: Page) {
  const main = page.getByRole('main');
  return {
    main,
    button: (name: string) => main.getByRole('button', { name, exact: true }),
    link: (name: string) => contentLink(main, name),
    checkbox: (name: string) => main.getByRole('checkbox', { name, exact: true }),
    /** The input its form field's label, or its own label, names. */
    input: (label: string) => main.getByLabel(label, { exact: true }),
    field: (label: string) => field(main, label),
    /** A state the page shows in the place of its content: its words in strong type. */
    state: (words: string) => main.getByRole('strong').and(main.getByText(words, { exact: true })),
  };
}

/** Opens the page of the pool `pool` and waits for its `h1`, the pool's name. */
export async function openPool(page: Page, pool: MadePool): Promise<void> {
  await open(page, userPoolPath(pool.id), pool.name);
}

/** Opens the page of the user `username` of the pool `poolId` and waits for its `h1`, the username. */
export async function openUser(page: Page, poolId: string, username: string): Promise<void> {
  await open(page, userPath(poolId, username), username);
}

/** Opens the page of the client `client` of the pool `poolId` and waits for its `h1`, the client's name. */
export async function openClient(page: Page, poolId: string, client: { id: string; name: string }): Promise<void> {
  await open(page, clientPath(poolId, client.id), client.name);
}

/** The attributes a user's page shows in its "Attributes" table, as one record. */
export async function shownAttributes(page: Page): Promise<Record<string, string>> {
  const rows = await rowsOf(tableTitled(page.getByRole('main'), 'Attributes'));
  return Object.fromEntries(rows.map((row) => [row.Name ?? '', row.Value ?? '']));
}

/**
 * What a client's page draws under "Authentication flows", whole, white space folded: each flow its word then its
 * API value, in the page's order.
 */
export async function shownFlows(page: Page): Promise<string> {
  const main = page.getByRole('main');
  const container = main
    .locator(rel(wrapper.findContainer()))
    .filter({ has: page.locator(HEADING_TEXT).and(page.getByText('Authentication flows', { exact: true })) });
  // The text as the browser lays it out: a flow's word and its value are two elements with no white space written
  // between them, which the layout sets apart.
  return norm(await drawnText(container.locator(inside(wrapper.findContainer().findContent()))));
}

/** What a client's page draws for the flows `flows`, in that order (`shownFlows`). */
export function flowsText(flows: string[]): string {
  return flows.map((flow) => `${FLOW_WORDS[flow] ?? flow} ${flow}`).join(' ');
}

/** Whether any text the page draws anywhere holds `secret`. Says only yes or no. */
export async function pageShows(page: Page, secret: string): Promise<boolean> {
  const [text] = await shownTexts(page.locator('body'));
  return (text ?? '').includes(secret);
}
