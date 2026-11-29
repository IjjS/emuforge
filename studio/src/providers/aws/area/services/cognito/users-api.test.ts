// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { createUser, createUserRefusal, deleteUser, listUsers } from './users-api';

const endpoint = 'http://127.0.0.1:9712';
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

const refusal = (code: string, message: string) => Response.json({ __type: code, message }, { status: 400 });

it('reads the first page with the pool, Limit 25 and no token or filter', async () => {
  answer.mockReturnValue(Response.json({ Users: [] }));
  await expect(listUsers(endpoint, POOL, undefined, undefined, signal())).resolves.toEqual({ items: [] });
  expect(requests).toEqual([{ operation: 'ListUsers', body: { UserPoolId: POOL, Limit: 25 } }]);
});

it('gives each row its username, email, status, enabled and dates, and the answer token as the next page', async () => {
  answer.mockReturnValue(
    Response.json({
      Users: [
        {
          Username: 'carol',
          Attributes: [
            { Name: 'sub', Value: 'abc' },
            { Name: 'email', Value: 'carol@example.com' },
          ],
          UserStatus: 'CONFIRMED',
          Enabled: true,
          UserCreateDate: 1764400000,
          UserLastModifiedDate: 1764400060,
        },
        { Username: 'dave', Attributes: [{ Name: 'sub', Value: 'def' }] },
      ],
      PaginationToken: 'page-3',
    }),
  );
  await expect(listUsers(endpoint, POOL, undefined, 'page-2', signal())).resolves.toEqual({
    items: [
      {
        username: 'carol',
        email: 'carol@example.com',
        status: 'CONFIRMED',
        enabled: true,
        created: new Date(1764400000 * 1000),
        lastModified: new Date(1764400060 * 1000),
      },
      { username: 'dave' },
    ],
    next: 'page-3',
  });
  expect(requests).toEqual([
    { operation: 'ListUsers', body: { UserPoolId: POOL, Limit: 25, PaginationToken: 'page-2' } },
  ]);
});

it('sends the filter with the token when there is one', async () => {
  answer.mockImplementation(() => Response.json({ Users: [] }));
  await listUsers(endpoint, POOL, { attribute: 'email', value: 'a"b' }, 'tok', signal());
  expect(requests).toEqual([
    {
      operation: 'ListUsers',
      body: { UserPoolId: POOL, Limit: 25, Filter: 'email ^= "a\\"b"', PaginationToken: 'tok' },
    },
  ]);
  await listUsers(endpoint, POOL, { attribute: 'email', value: '' }, undefined, signal());
  expect(requests[1]?.body).toEqual({ UserPoolId: POOL, Limit: 25 });
});

it("makes a user with the username as typed and gives the answer's Username", async () => {
  answer.mockReturnValue(Response.json({ User: { Username: 'sub-1' } }));
  await expect(createUser(endpoint, POOL, { username: 'Carol@Example.com', attributes: [] }, signal())).resolves.toBe(
    'sub-1',
  );
  expect(requests).toEqual([
    { operation: 'AdminCreateUser', body: { UserPoolId: POOL, Username: 'Carol@Example.com' } },
  ]);
});

it('sends TemporaryPassword only when given, UserAttributes only when there are rows, and nothing else', async () => {
  answer.mockImplementation(() => Response.json({ User: { Username: 'carol' } }));
  await createUser(
    endpoint,
    POOL,
    { username: 'carol', temporaryPassword: 'Aa1!aaaa', attributes: [{ name: 'email', value: 'c@example.com' }] },
    signal(),
  );
  await createUser(endpoint, POOL, { username: 'carol', temporaryPassword: '', attributes: [] }, signal());
  expect(requests[0]?.body).toEqual({
    UserPoolId: POOL,
    Username: 'carol',
    TemporaryPassword: 'Aa1!aaaa',
    UserAttributes: [{ Name: 'email', Value: 'c@example.com' }],
  });
  expect(requests[1]?.body).toEqual({ UserPoolId: POOL, Username: 'carol' });
  for (const member of [
    'MessageAction',
    'DesiredDeliveryMediums',
    'ValidationData',
    'ClientMetadata',
    'ForceAliasCreation',
  ]) {
    expect(requests[0]?.body).not.toHaveProperty(member);
  }
});

it('rejects an answer with no Username', async () => {
  answer.mockReturnValue(Response.json({ User: {} }));
  await expect(createUser(endpoint, POOL, { username: 'carol', attributes: [] }, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'AdminCreateUser' },
  });
});

it('deletes the user by the username given', async () => {
  answer.mockReturnValue(Response.json({}));
  await expect(deleteUser(endpoint, POOL, 'a/b?c', signal())).resolves.toBeUndefined();
  expect(requests).toEqual([{ operation: 'AdminDeleteUser', body: { UserPoolId: POOL, Username: 'a/b?c' } }]);
});

it.each([
  ['AdminCreateUser', () => createUser(endpoint, POOL, { username: 'u', attributes: [] }, signal())],
  ['AdminDeleteUser', () => deleteUser(endpoint, POOL, 'u', signal())],
] as const)('carries %s, the code and the message in a refusal', async (operation, call) => {
  answer.mockReturnValue(refusal('InternalErrorException', 'Nope.'));
  await expect(call()).rejects.toMatchObject({
    failure: { kind: 'other', operation, code: 'InternalErrorException', message: 'Nope.' },
  });
});

const other = (code: string, message?: string, operation = 'AdminCreateUser'): RequestFailure => ({
  kind: 'other',
  operation,
  code,
  ...(message === undefined ? {} : { message }),
});

it("tells a username the pool holds, and the password policy's refusal, apart", () => {
  expect(createUserRefusal(other('UsernameExistsException', 'User account already exists'))).toEqual({
    kind: 'username-exists',
    message: 'User account already exists',
  });
  expect(createUserRefusal(other('InvalidPasswordException', 'Password not long enough'))).toEqual({
    kind: 'password',
    message: 'Password not long enough',
  });
});

it.each([
  'Username should be an email.',
  'Username should be a phone number.',
  'Username should be either an email or a phone number.',
  'Username cannot be of email format, since user pool is configured for email alias.',
])('tells the username\'s refusal "%s" apart, in a pool of any sign-in kind', (message) => {
  expect(createUserRefusal(other('InvalidParameterException', message))).toEqual({ kind: 'username', message });
});

it.each([
  other('InvalidParameterException', 'Invalid phone number format.'),
  other('InvalidParameterException', 'Invalid email address format.'),
  other('InvalidParameterException'),
  other('UsernameExistsException', 'x', 'AdminDeleteUser'),
  other('InternalErrorException', 'Username should be an email.'),
  { kind: 'not-implemented', operation: 'AdminCreateUser' } as RequestFailure,
  { kind: 'access-denied', operation: 'AdminCreateUser', message: 'no' } as RequestFailure,
])('leaves every other refusal to the form with its operation, code and message: %j', (failure) => {
  expect(createUserRefusal(failure)).toBeUndefined();
});

it.each([
  ['ListUsers', (abort: AbortSignal) => listUsers(endpoint, POOL, undefined, undefined, abort)],
  ['AdminCreateUser', (abort: AbortSignal) => createUser(endpoint, POOL, { username: 'u', attributes: [] }, abort)],
  ['AdminDeleteUser', (abort: AbortSignal) => deleteUser(endpoint, POOL, 'u', abort)],
] as const)('ends %s at once when its signal aborts', async (_, call) => {
  answer.mockImplementation(() => new Promise(() => undefined));
  const controller = new AbortController();
  const request = call(controller.signal);
  await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
  controller.abort();
  await expect(request).rejects.toBe(controller.signal.reason);
});
