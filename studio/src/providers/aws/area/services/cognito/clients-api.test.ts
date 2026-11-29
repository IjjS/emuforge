// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  createClientInput,
  createUserPoolClient,
  deleteUserPoolClient,
  describeUserPoolClient,
  listUserPoolClients,
} from './clients-api';
import { initialClientForm, type ClientForm } from './client-form';

const endpoint = 'http://127.0.0.1:9731';
const POOL = 'us-east-1_abc123';
const signal = () => new AbortController().signal;
const requests: { operation: string | undefined; body: unknown }[] = [];
const answer = vi.fn<() => Response | Promise<Response>>();

beforeEach(() => {
  requests.length = 0;
  answer.mockReset();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-session' });
    requests.push({
      operation: request.headers.get('x-amz-target')?.split('.').at(-1),
      body: (await request.json()) as unknown,
    });
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

const refusal = (code: string, message: string, status = 400) => Response.json({ __type: code, message }, { status });
const form = (patch: Partial<ClientForm>): ClientForm => ({ ...initialClientForm(), name: 'web', ...patch });

it('reads a page of clients with the pool, MaxResults 25 and the token, and gives the rows and the next token', async () => {
  answer.mockReturnValue(
    Response.json({
      UserPoolClients: [
        { ClientId: 'a1', ClientName: 'app', UserPoolId: POOL },
        { ClientId: 'a2', ClientName: 'app', UserPoolId: POOL },
        { ClientId: 'a3' },
      ],
      NextToken: 'page-3',
    }),
  );
  await expect(listUserPoolClients(endpoint, POOL, 'page-2', signal())).resolves.toEqual({
    items: [{ id: 'a1', name: 'app' }, { id: 'a2', name: 'app' }, { id: 'a3' }],
    next: 'page-3',
  });
  expect(requests).toEqual([
    { operation: 'ListUserPoolClients', body: { UserPoolId: POOL, MaxResults: 25, NextToken: 'page-2' } },
  ]);
});

it('reads the first page with no token, and gives no next token when the answer has none', async () => {
  answer.mockReturnValue(Response.json({ UserPoolClients: [] }));
  await expect(listUserPoolClients(endpoint, POOL, undefined, signal())).resolves.toEqual({ items: [] });
  expect(requests).toEqual([{ operation: 'ListUserPoolClients', body: { UserPoolId: POOL, MaxResults: 25 } }]);
});

it('reads one client with both ids; the secret is among its members only when the client has one', async () => {
  answer.mockReturnValueOnce(
    Response.json({
      UserPoolClient: {
        ClientId: 'a1',
        ClientName: 'app',
        ClientSecret: 'shh',
        ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH'],
        AccessTokenValidity: 10,
        TokenValidityUnits: { AccessToken: 'minutes' },
        RefreshTokenRotation: { Feature: 'ENABLED', RetryGracePeriodSeconds: 30 },
      },
    }),
  );
  const read = await describeUserPoolClient(endpoint, POOL, 'a1', signal());
  expect(read).toMatchObject({
    kind: 'found',
    client: {
      id: 'a1',
      name: 'app',
      secret: 'shh',
      flows: ['ALLOW_USER_SRP_AUTH'],
      accessTokenValidity: 10,
      units: { accessToken: 'minutes' },
      rotation: 'ENABLED',
      rotationGraceSeconds: 30,
    },
  });
  expect(requests).toEqual([{ operation: 'DescribeUserPoolClient', body: { UserPoolId: POOL, ClientId: 'a1' } }]);
  answer.mockReturnValueOnce(Response.json({ UserPoolClient: { ClientId: 'a2', ClientName: 'open' } }));
  const open = await describeUserPoolClient(endpoint, POOL, 'a2', signal());
  expect(open.kind === 'found' && 'secret' in open.client).toBe(false);
});

it('gives every member of a full answer as the screens use it', async () => {
  answer.mockReturnValueOnce(
    Response.json({
      UserPoolClient: {
        UserPoolId: POOL,
        ClientId: 'a1',
        ClientName: 'app',
        ClientSecret: 'shh',
        CreationDate: 1_700_000_000,
        LastModifiedDate: 1_700_000_100,
        ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
        AccessTokenValidity: 10,
        IdTokenValidity: 2,
        RefreshTokenValidity: 30,
        TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours', RefreshToken: 'days' },
        CallbackURLs: ['https://example.com/cb'],
        LogoutURLs: ['https://example.com/out'],
        DefaultRedirectURI: 'https://example.com/cb',
        AllowedOAuthFlows: ['code'],
        AllowedOAuthScopes: ['openid', 'email'],
        AllowedOAuthFlowsUserPoolClient: true,
        SupportedIdentityProviders: ['COGNITO'],
        AuthSessionValidity: 5,
        EnableTokenRevocation: true,
        RefreshTokenRotation: { Feature: 'ENABLED', RetryGracePeriodSeconds: 30 },
      },
    }),
  );
  const read = await describeUserPoolClient(endpoint, POOL, 'a1', signal());
  expect(read).toEqual({
    kind: 'found',
    client: {
      id: 'a1',
      name: 'app',
      secret: 'shh',
      created: new Date(1_700_000_000_000),
      lastModified: new Date(1_700_000_100_000),
      flows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
      accessTokenValidity: 10,
      idTokenValidity: 2,
      refreshTokenValidity: 30,
      units: { accessToken: 'minutes', idToken: 'hours', refreshToken: 'days' },
      callbackUrls: ['https://example.com/cb'],
      logoutUrls: ['https://example.com/out'],
      defaultRedirectUri: 'https://example.com/cb',
      oauthFlows: ['code'],
      oauthScopes: ['openid', 'email'],
      oauthEnabled: true,
      identityProviders: ['COGNITO'],
      authSessionValidity: 5,
      tokenRevocation: true,
      rotation: 'ENABLED',
      rotationGraceSeconds: 30,
    },
  });
});

it('gives a client the answer holds little of with its sets empty and nothing else', async () => {
  answer.mockReturnValueOnce(Response.json({ UserPoolClient: { ClientName: 'bare', ClientSecret: '' } }));
  await expect(describeUserPoolClient(endpoint, POOL, 'a9', signal())).resolves.toEqual({
    kind: 'found',
    client: {
      id: 'a9',
      name: 'bare',
      flows: [],
      units: {},
      callbackUrls: [],
      logoutUrls: [],
      oauthFlows: [],
      oauthScopes: [],
      identityProviders: [],
    },
  });
});

it.each(['', 'a b', 'a/b', 'x'.repeat(129)])('says "client not found" for the id %j with nothing sent', async (id) => {
  await expect(describeUserPoolClient(endpoint, POOL, id, signal())).resolves.toEqual({ kind: 'not-found' });
  expect(requests).toEqual([]);
});

it('says "client not found" for ResourceNotFoundException, and rejects any other refusal', async () => {
  answer.mockReturnValueOnce(refusal('ResourceNotFoundException', 'User pool client does not exist.'));
  await expect(describeUserPoolClient(endpoint, POOL, 'gone', signal())).resolves.toEqual({
    kind: 'not-found',
    message: 'User pool client does not exist.',
  });
  answer.mockReturnValueOnce(refusal('InternalErrorException', 'no'));
  await expect(describeUserPoolClient(endpoint, POOL, 'a1', signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DescribeUserPoolClient',
      code: 'InternalErrorException',
      message: 'no',
    },
  });
});

it("carries ListUserPoolClients and the emulator's code and message in a refusal", async () => {
  answer.mockReturnValue(refusal('ResourceNotFoundException', 'User pool does not exist.'));
  await expect(listUserPoolClients(endpoint, POOL, undefined, signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'ListUserPoolClients',
      code: 'ResourceNotFoundException',
      message: 'User pool does not exist.',
    },
  });
});

it('creates with the name as typed, the flows once each, and the three validities each with its unit', async () => {
  answer.mockReturnValue(Response.json({ UserPoolClient: { ClientId: 'new1', ClientSecret: 'never-read' } }));
  const made = form({
    name: ' web app ',
    generateSecret: true,
    flows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_ADMIN_USER_PASSWORD_AUTH', 'ALLOW_USER_SRP_AUTH'],
    accessToken: { amount: '10', unit: 'minutes' },
    idToken: { amount: '2', unit: 'hours' },
    refreshToken: { amount: '30', unit: 'days' },
  });
  await expect(createUserPoolClient(endpoint, POOL, made, signal())).resolves.toBe('new1');
  expect(requests).toEqual([
    {
      operation: 'CreateUserPoolClient',
      body: {
        UserPoolId: POOL,
        ClientName: ' web app ',
        GenerateSecret: true,
        ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_ADMIN_USER_PASSWORD_AUTH'],
        AccessTokenValidity: 10,
        IdTokenValidity: 2,
        RefreshTokenValidity: 30,
        TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours', RefreshToken: 'days' },
      },
    },
  ]);
});

it('sends no secret flag unless checked, no validity left empty with its unit, and never a ClientSecret', () => {
  const input = createClientInput(POOL, form({ accessToken: { amount: '', unit: 'minutes' } }));
  expect(input).toEqual({
    UserPoolId: POOL,
    ClientName: 'web',
    ExplicitAuthFlows: ['ALLOW_REFRESH_TOKEN_AUTH', 'ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH'],
  });
  const one = createClientInput(POOL, form({ refreshToken: { amount: '60', unit: 'minutes' } }));
  expect(one).toMatchObject({ RefreshTokenValidity: 60, TokenValidityUnits: { RefreshToken: 'minutes' } });
  expect(one).not.toHaveProperty('AccessTokenValidity');
  expect(one.TokenValidityUnits).not.toHaveProperty('AccessToken');
  expect(one).not.toHaveProperty('ClientSecret');
});

it("carries CreateUserPoolClient and the emulator's code and message in a refusal", async () => {
  answer.mockReturnValue(refusal('InvalidParameterException', 'Invalid range for token validity.'));
  await expect(createUserPoolClient(endpoint, POOL, form({}), signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'CreateUserPoolClient',
      code: 'InvalidParameterException',
      message: 'Invalid range for token validity.',
    },
  });
});

it('deletes by both ids', async () => {
  answer.mockReturnValue(Response.json({}));
  await expect(deleteUserPoolClient(endpoint, POOL, 'a1', signal())).resolves.toBeUndefined();
  expect(requests).toEqual([{ operation: 'DeleteUserPoolClient', body: { UserPoolId: POOL, ClientId: 'a1' } }]);
});

it("carries DeleteUserPoolClient and the emulator's code and message in a refusal", async () => {
  answer.mockReturnValue(refusal('ResourceNotFoundException', 'User pool client does not exist.'));
  await expect(deleteUserPoolClient(endpoint, POOL, 'a1', signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DeleteUserPoolClient',
      code: 'ResourceNotFoundException',
      message: 'User pool client does not exist.',
    },
  });
});
