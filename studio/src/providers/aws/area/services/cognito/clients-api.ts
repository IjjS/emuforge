import {
  CreateUserPoolClientCommand,
  DeleteUserPoolClientCommand,
  DescribeUserPoolClientCommand,
  ListUserPoolClientsCommand,
  type CreateUserPoolClientCommandInput,
  type ExplicitAuthFlowsType,
  type TimeUnitsType,
  type UserPoolClientType,
} from '@aws-sdk/client-cognito-identity-provider';

import { RequestError } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { sendCognito } from './clients';
import { sentValidities, uniqueFlows, type ClientForm } from './client-form';
import { isClientId } from './paths';

// S8's, S9's and S10's calls (issue 134, design task 4 and task 6): the clients a page at a time, one client, a create
// and a delete.

export const LIST_USER_POOL_CLIENTS = 'ListUserPoolClients';
export const DESCRIBE_USER_POOL_CLIENT = 'DescribeUserPoolClient';
export const CREATE_USER_POOL_CLIENT = 'CreateUserPoolClient';
export const DELETE_USER_POOL_CLIENT = 'DeleteUserPoolClient';
export const CLIENTS_PAGE_SIZE = 25;

/** A row of `ListUserPoolClients`: what the list read gives of a client, an absent member absent. */
export interface ClientRow {
  id: string;
  name?: string;
}

/** The unit each of a client's three validities is given in; an absent unit is the emulator's own for it. */
export interface ValidityUnits {
  accessToken?: string;
  idToken?: string;
  refreshToken?: string;
}

/** A client as the screens use it; an absent member is absent, a set that is absent is empty. */
export interface UserPoolClient {
  id: string;
  name?: string;
  /** The client's secret, present only when the client has one: only the part that draws it after "Show" reads it. */
  secret?: string;
  created?: Date;
  lastModified?: Date;
  flows: string[];
  accessTokenValidity?: number;
  idTokenValidity?: number;
  refreshTokenValidity?: number;
  units: ValidityUnits;
  callbackUrls: string[];
  logoutUrls: string[];
  defaultRedirectUri?: string;
  oauthFlows: string[];
  oauthScopes: string[];
  oauthEnabled?: boolean;
  identityProviders: string[];
  authSessionValidity?: number;
  tokenRevocation?: boolean;
  /** Refresh token rotation: its feature as read, and its retry grace period in seconds when set. */
  rotation?: string;
  rotationGraceSeconds?: number;
}

/** What a read of a client gave: the client, or that the pool does not hold it. */
export type ClientRead = { kind: 'found'; client: UserPoolClient } | { kind: 'not-found'; message?: string };

/** The client a `DescribeUserPoolClient` answer holds, as the screens use it. */
export function clientOf(source: UserPoolClientType, fallbackId: string): UserPoolClient {
  const units = source.TokenValidityUnits;
  const secret = source.ClientSecret === undefined || source.ClientSecret === '' ? undefined : source.ClientSecret;
  return {
    id: source.ClientId ?? fallbackId,
    ...(source.ClientName === undefined ? {} : { name: source.ClientName }),
    ...(secret === undefined ? {} : { secret }),
    ...(source.CreationDate === undefined ? {} : { created: source.CreationDate }),
    ...(source.LastModifiedDate === undefined ? {} : { lastModified: source.LastModifiedDate }),
    flows: [...(source.ExplicitAuthFlows ?? [])],
    ...(source.AccessTokenValidity === undefined ? {} : { accessTokenValidity: source.AccessTokenValidity }),
    ...(source.IdTokenValidity === undefined ? {} : { idTokenValidity: source.IdTokenValidity }),
    ...(source.RefreshTokenValidity === undefined ? {} : { refreshTokenValidity: source.RefreshTokenValidity }),
    units: {
      ...(units?.AccessToken === undefined ? {} : { accessToken: units.AccessToken }),
      ...(units?.IdToken === undefined ? {} : { idToken: units.IdToken }),
      ...(units?.RefreshToken === undefined ? {} : { refreshToken: units.RefreshToken }),
    },
    callbackUrls: [...(source.CallbackURLs ?? [])],
    logoutUrls: [...(source.LogoutURLs ?? [])],
    ...(source.DefaultRedirectURI === undefined ? {} : { defaultRedirectUri: source.DefaultRedirectURI }),
    oauthFlows: [...(source.AllowedOAuthFlows ?? [])],
    oauthScopes: [...(source.AllowedOAuthScopes ?? [])],
    ...(source.AllowedOAuthFlowsUserPoolClient === undefined
      ? {}
      : { oauthEnabled: source.AllowedOAuthFlowsUserPoolClient }),
    identityProviders: [...(source.SupportedIdentityProviders ?? [])],
    ...(source.AuthSessionValidity === undefined ? {} : { authSessionValidity: source.AuthSessionValidity }),
    ...(source.EnableTokenRevocation === undefined ? {} : { tokenRevocation: source.EnableTokenRevocation }),
    ...(source.RefreshTokenRotation?.Feature === undefined ? {} : { rotation: source.RefreshTokenRotation.Feature }),
    ...(source.RefreshTokenRotation?.RetryGracePeriodSeconds === undefined
      ? {}
      : { rotationGraceSeconds: source.RefreshTokenRotation.RetryGracePeriodSeconds }),
  };
}

/** One page of the pool's clients, in the emulator's order, read with `token` (none for the first page). */
export async function listUserPoolClients(
  endpoint: string,
  poolId: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<ClientRow>> {
  const command = new ListUserPoolClientsCommand({
    UserPoolId: poolId,
    MaxResults: CLIENTS_PAGE_SIZE,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendCognito(
    endpoint,
    LIST_USER_POOL_CLIENTS,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const items = (answer.UserPoolClients ?? []).flatMap(({ ClientId, ClientName }) =>
    ClientId === undefined || ClientId === ''
      ? []
      : [{ id: ClientId, ...(ClientName === undefined ? {} : { name: ClientName }) }],
  );
  return answer.NextToken === undefined || answer.NextToken === '' ? { items } : { items, next: answer.NextToken };
}

/**
 * Reads the client `clientId` of the pool `poolId`. An id that is not of the form of a client id is "not found" with
 * nothing sent; the emulator's `ResourceNotFoundException` is "not found" too, told apart from every other refusal,
 * which rejects with its `RequestError`.
 */
export async function describeUserPoolClient(
  endpoint: string,
  poolId: string,
  clientId: string,
  signal: AbortSignal,
): Promise<ClientRead> {
  if (!isClientId(clientId)) return { kind: 'not-found' };
  try {
    const answer = await sendCognito(
      endpoint,
      DESCRIBE_USER_POOL_CLIENT,
      (client, abortSignal) =>
        client.send(new DescribeUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }), { abortSignal }),
      signal,
    );
    if (answer.UserPoolClient === undefined) return { kind: 'not-found' };
    return { kind: 'found', client: clientOf(answer.UserPoolClient, clientId) };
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

/** What `CreateUserPoolClient` is sent for `form` in the pool `poolId`: only what the form says (a checked `form`). */
export function createClientInput(poolId: string, form: ClientForm): CreateUserPoolClientCommandInput {
  const { values, units } = sentValidities(form);
  return {
    UserPoolId: poolId,
    ClientName: form.name,
    ...(form.generateSecret ? { GenerateSecret: true } : {}),
    ExplicitAuthFlows: uniqueFlows(form.flows) as ExplicitAuthFlowsType[],
    ...values,
    ...(Object.keys(units).length === 0 ? {} : { TokenValidityUnits: units as Record<string, TimeUnitsType> }),
  };
}

/** Makes the client `form` describes in the pool `poolId`; gives its id. A refusal rejects with its `RequestError`. */
export async function createUserPoolClient(
  endpoint: string,
  poolId: string,
  form: ClientForm,
  signal: AbortSignal,
): Promise<string> {
  const command = new CreateUserPoolClientCommand(createClientInput(poolId, form));
  const answer = await sendCognito(
    endpoint,
    CREATE_USER_POOL_CLIENT,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const id = answer.UserPoolClient?.ClientId;
  if (id === undefined || id === '') {
    throw new RequestError({
      kind: 'other',
      operation: CREATE_USER_POOL_CLIENT,
      code: 'NoClientId',
      message: 'The emulator answered without the new user pool client’s ID.',
    });
  }
  return id;
}

/** Deletes the client `clientId` of the pool `poolId`. */
export async function deleteUserPoolClient(
  endpoint: string,
  poolId: string,
  clientId: string,
  signal: AbortSignal,
): Promise<void> {
  await sendCognito(
    endpoint,
    DELETE_USER_POOL_CLIENT,
    (client, abortSignal) =>
      client.send(new DeleteUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }), { abortSignal }),
    signal,
  );
}
