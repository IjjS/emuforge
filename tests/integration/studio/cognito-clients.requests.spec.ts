// Request checks of the clients of a Cognito user pool (issue 740, test-criteria.md, "Request scenarios of Cognito"):
// the request functions the clients' screens call, each with the input its caller gives it, and the emulator asked
// directly what it holds. What the emulator reports (an ID, a secret, a rotation value) is read from it in the run; a
// secret is compared, never printed.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { clientIdNotHeld, cognitoClients, poolIdNotHeld, seeded } from './services/cognito/cognito-requests';
import { clientsDirect, FLOW_WORDS, heldClient } from './services/cognito/cognito';

/** Studio's words for the two values of a client's refresh token rotation (`client-format.ts`). */
const ROTATION_WORDS: Record<string, string> = { ENABLED: 'On', DISABLED: 'Off' };

const ADMIN_FLOW = 'ALLOW_ADMIN_USER_PASSWORD_AUTH';

const sorted = (values: readonly string[] | undefined) => [...(values ?? [])].sort();

/** An ID of the form of a client's that a direct list of the pool's clients does not hold. */
async function notHeld(ids: string[], like: string): Promise<string> {
  const id = clientIdNotHeld(like);
  if (ids.includes(id)) throw new EnvError(`the pool holds a client ${id}, made up as one it does not hold`);
  return id;
}

test('studio.cognito-request-list-and-read-clients', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-clientlist');
  const clients = await cognitoClients(studio);
  const pool = (await seed.pool(`${prefix}-pool`)).id;
  const plain: string[] = [];
  for (let index = 0; index < 24; index++) {
    plain.push((await seed.client(pool, `${prefix}-${String(index).padStart(2, '0')}`)).id);
  }
  plain.push((await seed.client(pool, `${prefix}-00`)).id);
  const whole = (
    await seed.client(pool, `${prefix}-whole`, {
      GenerateSecret: true,
      CallbackURLs: ['https://example.com/cb'],
      AllowedOAuthFlows: ['code'],
      AllowedOAuthScopes: ['openid'],
      AllowedOAuthFlowsUserPoolClient: true,
      SupportedIdentityProviders: ['COGNITO'],
      AccessTokenValidity: 30,
      TokenValidityUnits: { AccessToken: 'minutes' },
      RefreshTokenRotation: { Feature: 'ENABLED' },
    })
  ).id;
  const direct = await clientsDirect(ctx, port, pool);
  expect(direct.length, 'the 26 clients of the Given, directly').toBe(plain.length + 1);

  const first = await clients.listUserPoolClients(studio.endpoint, pool, undefined, studio.signal);
  expect(first.items.length, "no token: a page of Studio's size").toBe(clients.CLIENTS_PAGE_SIZE);
  expect(first.next, 'and a token').toBeTruthy();
  const second = await clients.listUserPoolClients(studio.endpoint, pool, first.next, studio.signal);
  expect({ rows: second.items.length, next: second.next }, 'with that token: the one left, and no token').toEqual({
    rows: direct.length - clients.CLIENTS_PAGE_SIZE,
    next: undefined,
  });
  expect(
    [...first.items, ...second.items].map(({ id, name }) => ({ id, name })),
    'each with the name and client ID the emulator reports, in its order',
  ).toEqual(direct);

  const read = async (id: string) => {
    const answer = await clients.describeUserPoolClient(studio.endpoint, pool, id, studio.signal);
    if (answer.kind !== 'found') throw new Error(`describeUserPoolClient of ${id}: ${answer.kind}`);
    return answer.client;
  };
  const reported = await heldClient(ctx, port, pool, whole);
  const client = await read(whole);
  expect(
    {
      id: client.id,
      name: client.name,
      flows: client.flows,
      access: client.accessTokenValidity,
      id_: client.idTokenValidity,
      refresh: client.refreshTokenValidity,
      units: client.units,
      oauth: client.oauthEnabled,
      rotation: client.rotation,
    },
    'describeUserPoolClient of the last: the name, flows, validities and units, OAuth flag and rotation the emulator reports',
  ).toEqual({
    id: reported.ClientId,
    name: reported.ClientName,
    flows: reported.ExplicitAuthFlows ?? [],
    access: reported.AccessTokenValidity,
    id_: reported.IdTokenValidity,
    refresh: reported.RefreshTokenValidity,
    units: {
      ...(reported.TokenValidityUnits?.AccessToken === undefined
        ? {}
        : { accessToken: reported.TokenValidityUnits.AccessToken }),
      ...(reported.TokenValidityUnits?.IdToken === undefined ? {} : { idToken: reported.TokenValidityUnits.IdToken }),
      ...(reported.TokenValidityUnits?.RefreshToken === undefined
        ? {}
        : { refreshToken: reported.TokenValidityUnits.RefreshToken }),
    },
    oauth: reported.AllowedOAuthFlowsUserPoolClient,
    rotation: reported.RefreshTokenRotation?.Feature,
  });
  expect(client.secret === reported.ClientSecret, 'and the secret the emulator reports').toBe(true);
  expect(Boolean(reported.ClientSecret), 'the emulator reports a secret for it').toBe(true);
  expect(
    { access: reported.AccessTokenValidity, oauth: reported.AllowedOAuthFlowsUserPoolClient },
    'which the Given made',
  ).toEqual({ access: 30, oauth: true });
  expect(clients.isClientId(client.id), 'isClientId accepts its ID').toBe(true);

  const rotation = reported.RefreshTokenRotation?.Feature;
  if (rotation === undefined) throw new EnvError(`the emulator reports no rotation value of ${whole}`);
  expect(clients.rotationText(client.rotation), `rotationText: Studio's text for ${rotation}`).toBe(
    ROTATION_WORDS[rotation],
  );
  expect(
    clients.rotationText((await read(plain[0] as string)).rotation),
    'and it differs from rotationText of the read of a client made without rotation',
  ).not.toBe(clients.rotationText(client.rotation));

  const ids = direct.map((row) => row.id);
  expect(
    (await clients.describeUserPoolClient(studio.endpoint, pool, await notHeld(ids, whole), studio.signal)).kind,
    'a well-formed client ID not held: not found',
  ).toBe('not-found');
  expect(
    (await clients.describeUserPoolClient(studio.endpoint, poolIdNotHeld(pool), whole, studio.signal)).kind,
    "a held client's ID under a pool ID not held: the pool's not found",
  ).toBe('not-found');
});

test('studio.cognito-request-create-and-delete-a-client', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-clientmake');
  const clients = await cognitoClients(studio);
  const pool = (await seed.pool(`${prefix}-pool`)).id;
  const start = clients.initialClientForm();

  const first = await clients.createUserPoolClient(
    studio.endpoint,
    pool,
    { ...start, name: `${prefix}-first` },
    studio.signal,
  );
  const plain = await heldClient(ctx, port, pool, first);
  expect(start.flows.length, 'the form starts with three flows').toBe(3);
  expect(
    { name: plain.ClientName, flows: sorted(plain.ExplicitAuthFlows), secret: plain.ClientSecret },
    "the form's starting values and a name: a client the emulator reports with the three starting flows and no secret",
  ).toEqual({ name: `${prefix}-first`, flows: sorted(start.flows), secret: undefined });
  const described = await clients.describeUserPoolClient(studio.endpoint, pool, first, studio.signal);
  if (described.kind !== 'found') throw new Error(`describeUserPoolClient of ${first}: ${described.kind}`);
  expect(sorted(described.client.flows), 'describeUserPoolClient gives the flows the form gave').toEqual(
    sorted(start.flows),
  );
  for (const flow of described.client.flows) {
    expect(clients.flowWord(flow), `flowWord of ${flow}: the word of Studio's table`).toBe(FLOW_WORDS[flow]);
    expect(clients.flowWord(flow), 'and not the flow as it came').not.toBe(flow);
  }

  const second = await clients.createUserPoolClient(
    studio.endpoint,
    pool,
    {
      ...start,
      name: `${prefix}-second`,
      generateSecret: true,
      flows: [...start.flows, ADMIN_FLOW],
      accessToken: { amount: '10', unit: 'minutes' },
    },
    studio.signal,
  );
  const whole = await heldClient(ctx, port, pool, second);
  expect(
    {
      flows: sorted(whole.ExplicitAuthFlows),
      access: whole.AccessTokenValidity,
      unit: whole.TokenValidityUnits?.AccessToken,
      secret: Boolean(whole.ClientSecret),
    },
    'a secret, a fourth flow and an access token validity of 10 minutes: the emulator reports each',
  ).toEqual({ flows: sorted([...start.flows, ADMIN_FLOW]), access: 10, unit: 'minutes', secret: true });

  await clients.deleteUserPoolClient(studio.endpoint, pool, first, studio.signal);
  expect(
    (await clientsDirect(ctx, port, pool)).filter((client) => client.id === first),
    'deleteUserPoolClient of the first: a direct ListUserPoolClients of the pool holds no client of that ID',
  ).toEqual([]);
});

test('studio.cognito-request-update-a-client', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-clientsave');
  const clients = await cognitoClients(studio);
  const pool = (await seed.pool(`${prefix}-pool`)).id;
  const id = (
    await seed.client(pool, `${prefix}-ed`, {
      GenerateSecret: true,
      CallbackURLs: ['https://example.com/cb'],
      AllowedOAuthFlows: ['code'],
      AllowedOAuthScopes: ['openid'],
      AllowedOAuthFlowsUserPoolClient: true,
      SupportedIdentityProviders: ['COGNITO'],
      AuthSessionValidity: 5,
      ExplicitAuthFlows: ['ALLOW_USER_PASSWORD_AUTH'],
      AccessTokenValidity: 30,
      IdTokenValidity: 2,
      RefreshTokenValidity: 1,
      TokenValidityUnits: { AccessToken: 'minutes', IdToken: 'hours', RefreshToken: 'days' },
    })
  ).id;
  // Made without the refresh flow: the emulator refuses a client with rotation on and that flow (focused-r2-1.log).
  const rotating = (await seed.client(pool, `${prefix}-rot`, { RefreshTokenRotation: { Feature: 'ENABLED' } })).id;
  const forSave = async (client: string) => {
    const read = await clients.readClientForSave(studio.endpoint, pool, client, studio.signal);
    if (read.kind !== 'found') throw new Error(`readClientForSave of ${client}: ${read.kind}`);
    return read.source;
  };
  const beyond = (client: Awaited<ReturnType<typeof heldClient>>) => ({
    callback: client.CallbackURLs,
    oauthFlows: client.AllowedOAuthFlows,
    scopes: client.AllowedOAuthScopes,
    session: client.AuthSessionValidity,
    secret: client.ClientSecret,
  });

  const before = await heldClient(ctx, port, pool, id);
  const source = await forSave(id);
  const opening = clients.clientOf(source, id);
  expect(
    { id: opening.id, name: opening.name, flows: opening.flows },
    'readClientForSave of the first: found, the client as the emulator reports it',
  ).toEqual({ id: before.ClientId, name: before.ClientName, flows: before.ExplicitAuthFlows });
  const units = Object.values((source.TokenValidityUnits ?? {}) as Record<string, string>);
  expect(units.length, 'it gives the three units the Given made').toBe(3);
  expect(
    units.map((unit) => clients.isValidityUnit(unit)),
    'each unit it gives is one isValidityUnit accepts',
  ).toEqual([true, true, true]);
  const rotated = clients.clientOf(await forSave(rotating), rotating);
  expect(
    [
      clients.rotationRefuses(opening.rotation, [clients.REFRESH_FLOW]),
      clients.rotationRefuses(rotated.rotation, [clients.REFRESH_FLOW]),
    ],
    "rotationRefuses with the refresh flow: false for the first, true for the second client's read",
  ).toEqual([false, true]);

  const form = clients.clientFormOf(opening);
  const flows = [...form.flows, 'ALLOW_USER_SRP_AUTH'];
  const save = clients.clientSave(opening, source, {
    ...form,
    name: `${prefix}-ed-2`,
    flows,
    refreshToken: { amount: '2', unit: 'days' },
  });
  if (save.kind !== 'input') throw new Error(`clientSave of the read and the changed form: ${save.kind}`);
  await clients.updateUserPoolClient(studio.endpoint, pool, id, save.input, studio.signal);
  const after = await heldClient(ctx, port, pool, id);
  expect(
    {
      name: after.ClientName,
      flows: sorted(after.ExplicitAuthFlows),
      refresh: after.RefreshTokenValidity,
      unit: after.TokenValidityUnits?.RefreshToken,
    },
    'updateUserPoolClient: the emulator reports the three changes',
  ).toEqual({ name: `${prefix}-ed-2`, flows: sorted(flows), refresh: 2, unit: 'days' });
  expect(beyond(after).secret === beyond(before).secret, 'and the secret as it was made').toBe(true);
  expect(
    { ...beyond(after), secret: undefined },
    'and the callback URL, code flow, scope and session validity as they were made',
  ).toEqual({ ...beyond(before), secret: undefined });
  expect({ ...beyond(before), secret: Boolean(before.ClientSecret) }, 'which the Given made').toEqual({
    callback: ['https://example.com/cb'],
    oauthFlows: ['code'],
    scopes: ['openid'],
    session: 5,
    secret: true,
  });

  const ids = (await clientsDirect(ctx, port, pool)).map((client) => client.id);
  expect(
    await clients.readClientForSave(studio.endpoint, pool, await notHeld(ids, id), studio.signal),
    'readClientForSave of a well-formed client ID not held: not found',
  ).toEqual({ kind: 'not-found' });
});
