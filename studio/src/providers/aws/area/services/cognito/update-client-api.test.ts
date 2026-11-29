// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { readClientForSave, updateUserPoolClient } from './update-client-api';

const endpoint = 'http://127.0.0.1:9732';
const POOL = 'us-east-1_abc123';
const CLIENT = 'a1b2c3';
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

it('sends UpdateUserPoolClient with the two ids and the input given', async () => {
  answer.mockReturnValue(Response.json({ UserPoolClient: { ClientId: CLIENT } }));
  const input = {
    ClientName: 'web',
    ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH' as const],
    AccessTokenValidity: 10,
    TokenValidityUnits: { AccessToken: 'minutes' as const },
    RefreshTokenRotation: { Feature: 'DISABLED' as const },
  };
  await updateUserPoolClient(endpoint, POOL, CLIENT, input, signal());
  expect(requests).toEqual([
    { operation: 'UpdateUserPoolClient', body: { ...input, UserPoolId: POOL, ClientId: CLIENT } },
  ]);
});

it('rejects a refusal of UpdateUserPoolClient with its operation, code and message', async () => {
  answer.mockReturnValue(refusal('InvalidParameterException', 'Invalid range for token validity.'));
  await expect(updateUserPoolClient(endpoint, POOL, CLIENT, { ClientName: 'web' }, signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'UpdateUserPoolClient',
      code: 'InvalidParameterException',
      message: 'Invalid range for token validity.',
    },
  });
});

it('reads the client for a save with DescribeUserPoolClient anew each time, every member of the answer kept', async () => {
  answer
    .mockReturnValueOnce(
      Response.json({ UserPoolClient: { ClientId: CLIENT, ClientName: 'one', ReadAttributes: ['email'] } }),
    )
    .mockReturnValueOnce(Response.json({ UserPoolClient: { ClientId: CLIENT, ClientName: 'two' } }));
  await expect(readClientForSave(endpoint, POOL, CLIENT, signal())).resolves.toEqual({
    kind: 'found',
    source: { ClientId: CLIENT, ClientName: 'one', ReadAttributes: ['email'] },
  });
  await expect(readClientForSave(endpoint, POOL, CLIENT, signal())).resolves.toEqual({
    kind: 'found',
    source: { ClientId: CLIENT, ClientName: 'two' },
  });
  expect(requests).toEqual([
    { operation: 'DescribeUserPoolClient', body: { UserPoolId: POOL, ClientId: CLIENT } },
    { operation: 'DescribeUserPoolClient', body: { UserPoolId: POOL, ClientId: CLIENT } },
  ]);
});

it('says the client is gone for ResourceNotFoundException, and rejects any other refusal of the read', async () => {
  answer.mockReturnValueOnce(refusal('ResourceNotFoundException', 'User pool client a1b2c3 does not exist.'));
  await expect(readClientForSave(endpoint, POOL, CLIENT, signal())).resolves.toEqual({ kind: 'not-found' });
  answer.mockReturnValueOnce(refusal('InternalErrorException', 'Broken.', 500));
  await expect(readClientForSave(endpoint, POOL, CLIENT, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'DescribeUserPoolClient', code: 'InternalErrorException' },
  });
});
