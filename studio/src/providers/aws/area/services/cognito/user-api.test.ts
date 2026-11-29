// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { confirmUser, disableUser, enableUser, getUser, setUserPassword, type UserRead } from './user-api';

const endpoint = 'http://127.0.0.1:9713';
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

it('reads one user with the pool and the username: username, sub, status, enabled, dates, attributes in order', async () => {
  answer.mockReturnValue(
    Response.json({
      Username: 'carol',
      UserAttributes: [
        { Name: 'sub', Value: 'abc-1' },
        { Name: 'name', Value: 'Carol' },
        { Name: 'email', Value: 'carol@example.com' },
      ],
      UserStatus: 'CONFIRMED',
      Enabled: false,
      UserCreateDate: 1764400000,
      UserLastModifiedDate: 1764400060,
    }),
  );
  const read = await getUser(endpoint, POOL, 'carol', signal());
  expect(requests).toEqual([{ operation: 'AdminGetUser', body: { UserPoolId: POOL, Username: 'carol' } }]);
  expect(read).toEqual<UserRead>({
    kind: 'found',
    user: {
      username: 'carol',
      sub: 'abc-1',
      status: 'CONFIRMED',
      enabled: false,
      created: new Date(1764400000 * 1000),
      lastModified: new Date(1764400060 * 1000),
      attributes: [
        { name: 'sub', value: 'abc-1' },
        { name: 'name', value: 'Carol' },
        { name: 'email', value: 'carol@example.com' },
      ],
    },
  });
});

it('gives an absent member absent, and no attributes as none', async () => {
  answer.mockReturnValue(Response.json({ Username: 'dave' }));
  await expect(getUser(endpoint, POOL, 'dave', signal())).resolves.toEqual({
    kind: 'found',
    user: { username: 'dave', attributes: [] },
  });
});

it('tells UserNotFoundException apart as "user not found", from the pool\'s ResourceNotFoundException and from every other failure', async () => {
  answer.mockReturnValueOnce(refusal('UserNotFoundException', 'User does not exist.'));
  await expect(getUser(endpoint, POOL, 'nobody', signal())).resolves.toEqual({
    kind: 'not-found',
    message: 'User does not exist.',
  });
  answer.mockReturnValueOnce(refusal('ResourceNotFoundException', 'User pool x does not exist.'));
  await expect(getUser(endpoint, POOL, 'nobody', signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'AdminGetUser', code: 'ResourceNotFoundException' },
  });
  answer.mockReturnValueOnce(refusal('InternalErrorException', 'boom'));
  const error = await getUser(endpoint, POOL, 'nobody', signal()).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RequestError);
  expect((error as RequestError).failure).toMatchObject({ operation: 'AdminGetUser', code: 'InternalErrorException' });
});

it('sets a password with Permanent true or false', async () => {
  answer.mockImplementation(() => Response.json({}));
  await setUserPassword(endpoint, POOL, 'a/b?c', 'Secret-1234', true, signal());
  await setUserPassword(endpoint, POOL, 'a/b?c', 'Secret-1234', false, signal());
  expect(requests).toEqual([
    {
      operation: 'AdminSetUserPassword',
      body: { UserPoolId: POOL, Username: 'a/b?c', Password: 'Secret-1234', Permanent: true },
    },
    {
      operation: 'AdminSetUserPassword',
      body: { UserPoolId: POOL, Username: 'a/b?c', Password: 'Secret-1234', Permanent: false },
    },
  ]);
});

it('confirms, disables and enables with the pool and the username given', async () => {
  answer.mockImplementation(() => Response.json({}));
  await confirmUser(endpoint, POOL, 'carol', signal());
  await disableUser(endpoint, POOL, 'carol', signal());
  await enableUser(endpoint, POOL, 'carol', signal());
  const body = { UserPoolId: POOL, Username: 'carol' };
  expect(requests).toEqual([
    { operation: 'AdminConfirmSignUp', body },
    { operation: 'AdminDisableUser', body },
    { operation: 'AdminEnableUser', body },
  ]);
});

it.each([
  ['AdminSetUserPassword', () => setUserPassword(endpoint, POOL, 'carol', 'short', true, signal())],
  ['AdminConfirmSignUp', () => confirmUser(endpoint, POOL, 'carol', signal())],
  ['AdminDisableUser', () => disableUser(endpoint, POOL, 'carol', signal())],
  ['AdminEnableUser', () => enableUser(endpoint, POOL, 'carol', signal())],
])('carries %s, the code and the message of a refusal', async (operation, call) => {
  answer.mockReturnValue(refusal('InvalidParameterException', 'Because.'));
  const error = await call().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RequestError);
  expect((error as RequestError).failure).toEqual({
    kind: 'other',
    operation,
    code: 'InvalidParameterException',
    message: 'Because.',
  });
});
