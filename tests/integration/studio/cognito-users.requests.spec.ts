// Request checks of the users of a Cognito user pool (issue 740, test-criteria.md, "Request scenarios of Cognito"):
// the request functions the users' screens call, each with the input its caller gives it, and the emulator asked
// directly what it holds. What the emulator reports (a status, a `sub`, how it matches letter case) is read from it
// in the run; a status is compared through Studio's own `statusText`, never with a word of the check's.

import { EnvError } from './support/check';
import { expect, test } from './support/request-check';
import { register } from './support/secrets';
import { cognitoUsers, failureOf, seeded, type StudioUserRow } from './services/cognito/cognito-requests';
import { heldUser, idpOk, passwordPolicy, signIn, usersDirect, type DirectUser } from './services/cognito/cognito';

/** The words of Studio's table of a user's statuses (`user-format.ts`). */
const STATUS_WORDS = ['Force change password', 'Confirmed', 'Unconfirmed', 'Reset required'];

const FIRST_PASSWORD = 'Plain-Pool-Pass-1!';
const SECOND_PASSWORD = 'Other-Pool-Pass-2?';
const SHORT_PASSWORD = 'Aa1!aaaa';
register([FIRST_PASSWORD, SECOND_PASSWORD, SHORT_PASSWORD]);

/** A row of Studio's list as the emulator's direct read of the same user gives it. */
function rowOf(user: DirectUser): StudioUserRow {
  const email = user.attributes.email;
  return {
    username: user.username,
    ...(email === undefined || email === '' ? {} : { email }),
    ...(user.status === undefined ? {} : { status: user.status }),
    ...(user.enabled === undefined ? {} : { enabled: user.enabled }),
  };
}

const shown = ({ username, email, status, enabled }: StudioUserRow): StudioUserRow => ({
  username,
  ...(email === undefined ? {} : { email }),
  ...(status === undefined ? {} : { status }),
  ...(enabled === undefined ? {} : { enabled }),
});

const sorted = (names: string[]) => [...names].sort();

test('studio.cognito-request-list-users', async ({ ctx, studio }) => {
  test.setTimeout(300_000);
  const { port, prefix, seed } = seeded(ctx, 'rq-userlist');
  const users = await cognitoUsers(studio);
  const pool = (await seed.pool(`${prefix}-pool`)).id;
  const begun = `${prefix}-b`;
  const names: string[] = [];
  for (let index = 0; index < 20; index++) names.push(`${prefix}-a-${String(index).padStart(2, '0')}`);
  for (let index = 0; index < 6; index++) names.push(`${begun}-${String(index)}`);
  const withEmail = names[3] as string;
  const disabled = names[5] as string;
  const email = `${prefix}@example.com`;
  const given = `Named${prefix.replace(/[^a-z0-9]/gi, '')}`;
  for (const name of names) {
    await seed.user(pool, name, name === withEmail ? { email, name: given } : {});
  }
  await seed.disable(pool, disabled);
  const direct = await usersDirect(ctx, port, pool);
  expect(sorted(direct.map((user) => user.username)), 'the 26 users of the Given, directly').toEqual(sorted(names));

  const list = (filter: { attribute: string; value: string } | undefined, token?: string) =>
    users.listUsers(studio.endpoint, pool, filter, token, studio.signal);
  const everyPage = async (filter: { attribute: string; value: string } | undefined) => {
    const rows: StudioUserRow[] = [];
    let token: string | undefined;
    for (let page = 0; ; page++) {
      if (page === 50) throw new Error('listUsers gave a token for 50 pages');
      const read = await list(filter, token);
      rows.push(...read.items);
      token = read.next;
      if (token === undefined) return rows;
    }
  };
  const directWith = async (filter: string) =>
    ((await idpOk(ctx, port, 'ListUsers', { UserPoolId: pool, Limit: 60, Filter: filter })).json.Users ?? []) as {
      Username: string;
    }[];

  const first = await list(undefined);
  expect(first.items.length, "no filter, no token: a page of Studio's size").toBe(users.USERS_PAGE_SIZE);
  expect(first.next, 'and a token').toBeTruthy();
  const second = await list(undefined, first.next);
  expect({ rows: second.items.length, next: second.next }, 'with that token: the one left, and no token').toEqual({
    rows: names.length - users.USERS_PAGE_SIZE,
    next: undefined,
  });
  const byName = (rows: StudioUserRow[]) =>
    [...rows].sort((a, b) => (a.username < b.username ? -1 : a.username > b.username ? 1 : 0));
  expect(
    byName([...first.items, ...second.items].map(shown)),
    'each row: the user name, status and enabled flag the emulator reports, the email of the one that has it',
  ).toEqual(byName(direct.map(rowOf)));
  expect(
    [...first.items, ...second.items].filter((row) => row.email !== undefined).map((row) => row.username),
    'the Given made one user with an email',
  ).toEqual([withEmail]);

  expect(
    sorted((await everyPage({ attribute: 'username', value: begun })).map((row) => row.username)),
    'a filter of the user name beginning with a text six names begin with: those six',
  ).toEqual(sorted(names.filter((name) => name.startsWith(begun))));

  expect(
    (await everyPage({ attribute: 'email', value: email })).map((row) => row.username),
    "a filter of the email beginning with the user's value: that user alone",
  ).toEqual([withEmail]);
  expect(
    (await everyPage({ attribute: 'name', value: given })).map((row) => row.username),
    "a filter of the name beginning with the user's value: that user alone",
  ).toEqual([withEmail]);
  const otherCase = given.toUpperCase();
  expect(otherCase, 'the name in the other letter case differs from the name').not.toBe(given);
  expect(
    sorted((await everyPage({ attribute: 'name', value: otherCase })).map((row) => row.username)),
    'of the name in the other letter case: the users a direct ListUsers with the same filter gives',
  ).toEqual(sorted((await directWith(`name ^= "${otherCase}"`)).map((user) => user.Username)));

  expect(
    (await everyPage({ attribute: 'enabled', value: 'Disabled' })).map((row) => row.username),
    'the filter of the enabled choice "Disabled": the disabled user alone',
  ).toEqual([disabled]);
  const statuses = [...new Set(direct.map((user) => user.status))];
  const status = statuses[0];
  if (statuses.length !== 1 || status === undefined) {
    throw new EnvError(`the users of the Given do not have one status: ${JSON.stringify(statuses)}`);
  }
  const firstOfStatus = await list({ attribute: 'status', value: status });
  expect(firstOfStatus.next, 'the filter of the status the users have: a first page with a token').toBeTruthy();
  expect(
    sorted((await everyPage({ attribute: 'status', value: status })).map((row) => row.username)),
    'and all of them, by pages',
  ).toEqual(sorted(names));
});

test('studio.cognito-request-create-and-delete-a-user', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-usermake');
  const users = await cognitoUsers(studio);
  const pool = (
    await seed.pool(`${prefix}-pool`, {
      Policies: passwordPolicy({ MinimumLength: 12 }),
      Schema: [{ Name: 'team', AttributeDataType: 'String', Mutable: true }],
    })
  ).id;
  const emailPool = (await seed.emailPool(`${prefix}-email-pool`)).id;
  const create = (
    poolId: string,
    user: { username: string; temporaryPassword?: string; attributes?: { name: string; value: string }[] },
  ) => users.createUser(studio.endpoint, poolId, { attributes: [], ...user }, studio.signal);
  const namesOf = async (poolId: string) => sorted((await usersDirect(ctx, port, poolId)).map((user) => user.username));

  const first = await create(pool, { username: `${prefix}-first` });
  expect(first, 'createUser with a user name and no attribute gives that name').toBe(`${prefix}-first`);
  expect((await heldUser(ctx, port, pool, first)).enabled, 'a user the emulator reports, enabled').toBe(true);

  const second = await create(pool, {
    username: `${prefix}-second`,
    temporaryPassword: FIRST_PASSWORD,
    attributes: [
      { name: 'email', value: `${prefix}-second@example.com` },
      { name: 'custom:team', value: 'core' },
    ],
  });
  const whole = await heldUser(ctx, port, pool, second);
  expect(
    { email: whole.attributes.email, team: whole.attributes['custom:team'] },
    'a temporary password the policy allows and two attributes, one custom: the emulator reports both',
  ).toEqual({ email: `${prefix}-second@example.com`, team: 'core' });

  const address = `${prefix}-e@example.com`;
  const byEmail = await create(emailPool, { username: address });
  const emailed = await heldUser(ctx, port, emailPool, byEmail);
  expect(
    { name: byEmail, email: emailed.attributes.email },
    "in the email pool, an email as the user name: the name given back is the user's sub, and its email the one given",
  ).toEqual({ name: emailed.attributes.sub, email: address });

  const before = { pool: await namesOf(pool), emailPool: await namesOf(emailPool) };
  const refusals = [
    { what: 'the first name again', poolId: pool, user: { username: first }, kind: 'username-exists' },
    {
      what: 'a password the policy refuses',
      poolId: pool,
      user: { username: `${prefix}-short`, temporaryPassword: SHORT_PASSWORD },
      kind: 'password',
    },
    {
      what: 'in the email pool, a user name that is no email',
      poolId: emailPool,
      user: { username: 'not-an-email' },
      kind: 'username',
    },
  ];
  for (const { what, poolId, user, kind } of refusals) {
    const failure = await failureOf(`createUser of ${what}`, () => create(poolId, user));
    expect(users.createUserRefusal(failure)?.kind, `${what}: createUserRefusal gives the kind of that field`).toBe(
      kind,
    );
  }
  expect(
    { pool: await namesOf(pool), emailPool: await namesOf(emailPool) },
    'the emulator reports the users it held before',
  ).toEqual(before);

  await users.deleteUser(studio.endpoint, pool, first, studio.signal);
  expect(
    (await namesOf(pool)).filter((name) => name === first),
    'deleteUser of the first: a direct ListUsers of the pool holds no user of that name',
  ).toEqual([]);
});

test('studio.cognito-request-read-and-change-a-user', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-userchange');
  const users = await cognitoUsers(studio);
  const pool = (await seed.pool(`${prefix}-pool`)).id;
  const client = await seed.signInClient(pool, `${prefix}-client`);
  const signUpClient = await seed.client(pool, `${prefix}-sign-up`);
  const odd = await seed.user(pool, `${prefix}-a/b?c#d%e`);
  const signedUp = `${prefix}-self`;
  await seed.signUp(signUpClient.id, signedUp, FIRST_PASSWORD);
  const read = async (username: string) => {
    const answer = await users.getUser(studio.endpoint, pool, username, studio.signal);
    if (answer.kind !== 'found') throw new Error(`getUser of ${username}: ${answer.kind}`);
    return answer.user;
  };

  const reported = await heldUser(ctx, port, pool, odd);
  const user = await read(odd);
  expect(
    {
      username: user.username,
      status: user.status,
      enabled: user.enabled,
      attributes: Object.fromEntries(user.attributes.map(({ name, value }) => [name, value])),
      sub: user.sub,
    },
    'getUser of the first: found, with the status, enabled flag and attributes the emulator reports, and its sub',
  ).toEqual({
    username: reported.username,
    status: reported.status,
    enabled: reported.enabled,
    attributes: reported.attributes,
    sub: reported.attributes.sub,
  });
  expect(user.sub, 'the emulator reports a sub').toBeTruthy();

  expect(
    (await users.getUser(studio.endpoint, pool, `${prefix}-none`, studio.signal)).kind,
    'getUser of a name not held: not found',
  ).toBe('not-found');

  await users.setUserPassword(studio.endpoint, pool, odd, FIRST_PASSWORD, true, studio.signal);
  expect(
    (await signIn(ctx, port, pool, client.id, odd, FIRST_PASSWORD)).tokens,
    'setUserPassword, permanent: a sign-in from outside with that password answers tokens',
  ).toBe(true);
  const after = await read(odd);
  for (const status of [user.status, after.status]) {
    expect(STATUS_WORDS, `statusText of ${String(status)}: a word of Studio's table`).toContain(
      users.statusText(status),
    );
    expect(users.statusText(status), 'and not the status as it came').not.toBe(status);
  }
  expect(users.statusText(after.status), 'the two words differ').not.toBe(users.statusText(user.status));
  expect(users.statusIndicatorType(after.status), 'statusIndicatorType differs between them').not.toBe(
    users.statusIndicatorType(user.status),
  );

  await users.setUserPassword(studio.endpoint, pool, odd, SECOND_PASSWORD, false, studio.signal);
  const temporary = await signIn(ctx, port, pool, client.id, odd, SECOND_PASSWORD);
  expect(
    { tokens: temporary.tokens, challenge: temporary.challenge !== undefined && temporary.challenge !== '' },
    'setUserPassword, temporary: a sign-in from outside with it answers no tokens and a challenge',
  ).toEqual({ tokens: false, challenge: true });

  const unconfirmed = (await heldUser(ctx, port, pool, signedUp)).status;
  await users.confirmUser(studio.endpoint, pool, signedUp, studio.signal);
  expect(
    (await heldUser(ctx, port, pool, signedUp)).status,
    'confirmUser of the signed-up user: the status the emulator reports for it changed',
  ).not.toBe(unconfirmed);
  expect(users.statusText((await read(signedUp)).status), 'and statusText of the new read is "Confirmed"').toBe(
    'Confirmed',
  );

  await users.disableUser(studio.endpoint, pool, odd, studio.signal);
  expect((await heldUser(ctx, port, pool, odd)).enabled, 'disableUser: the emulator reports the user not enabled').toBe(
    false,
  );
  await users.enableUser(studio.endpoint, pool, odd, studio.signal);
  expect((await heldUser(ctx, port, pool, odd)).enabled, 'enableUser: enabled').toBe(true);
});

test('studio.cognito-request-user-attributes', async ({ ctx, studio }) => {
  const { port, prefix, seed } = seeded(ctx, 'rq-userattr');
  const users = await cognitoUsers(studio);
  const pool = (
    await seed.pool(`${prefix}-pool`, { Schema: [{ Name: 'team', AttributeDataType: 'String', Mutable: true }] })
  ).id;
  const username = await seed.user(pool, `${prefix}-attr`, {
    name: 'A',
    nickname: 'N',
    'custom:team': 'core',
  });
  const attributes = async () => (await heldUser(ctx, port, pool, username)).attributes;
  const made = await attributes();
  expect(
    { name: made.name, nickname: made.nickname, team: made['custom:team'] },
    'the three attributes of the Given, directly',
  ).toEqual({ name: 'A', nickname: 'N', team: 'core' });

  await users.updateUserAttributes(studio.endpoint, pool, username, [{ name: 'name', value: 'B' }], studio.signal);
  expect((await attributes()).name, 'updateUserAttributes with one changed value: the emulator reports it').toBe('B');
  await users.deleteUserAttributes(studio.endpoint, pool, username, ['custom:team'], studio.signal);
  const without = await attributes();
  expect(without, 'deleteUserAttributes of one name: the emulator reports the user without it').not.toHaveProperty([
    'custom:team',
  ]);
  expect({ name: without.name, nickname: without.nickname }, 'and the others as they were').toEqual({
    name: 'B',
    nickname: 'N',
  });

  const described = await users.describeUserPool(studio.endpoint, pool, studio.signal);
  const got = await users.getUser(studio.endpoint, pool, username, studio.signal);
  if (described.kind !== 'found' || got.kind !== 'found') {
    throw new Error(`describeUserPool: ${described.kind}; getUser: ${got.kind}`);
  }
  const held = got.user.attributes.map(({ name }) => name);
  expect(held, 'getUser gives the sub and the name among the attributes').toEqual(
    expect.arrayContaining(['sub', 'name']),
  );
  expect(
    {
      sub: users.isEditableAttribute('sub', described.pool.schema),
      name: users.isEditableAttribute('name', described.pool.schema),
    },
    'isEditableAttribute with the schema describeUserPool gives: false for sub, true for the attribute changed next',
  ).toEqual({ sub: false, name: true });

  const others = Object.fromEntries(
    Object.entries(without).filter(([name]) => !['name', 'nickname', 'family_name'].includes(name)),
  );
  const saved = await users.saveAttributes(
    studio.endpoint,
    pool,
    username,
    {
      remove: ['nickname'],
      update: [
        { name: 'name', value: 'C' },
        { name: 'family_name', value: 'D' },
      ],
    },
    studio.signal,
  );
  expect(saved, 'saveAttributes with a plan that changes one attribute, removes one and adds one: saved').toEqual({
    kind: 'saved',
  });
  const now = await attributes();
  expect(
    { name: now.name, family: now.family_name, nicknamed: Object.hasOwn(now, 'nickname') },
    'the emulator reports the three',
  ).toEqual({ name: 'C', family: 'D', nicknamed: false });
  expect(
    Object.fromEntries(Object.entries(now).filter(([name]) => !['name', 'nickname', 'family_name'].includes(name))),
    'and the others as they were',
  ).toEqual(others);
});
