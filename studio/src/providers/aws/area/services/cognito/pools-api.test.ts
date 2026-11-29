// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deleteUserPool, listUserPools } from './pools-api';

const endpoint = 'http://127.0.0.1:9711';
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

const refusal = (code: string, message: string) =>
  Response.json({ __type: code, message }, { status: 400 });

it('reads the first page with MaxResults 25 and no token', async () => {
  answer.mockReturnValue(Response.json({ UserPools: [] }));
  await expect(listUserPools(endpoint, undefined, signal())).resolves.toEqual({ items: [] });
  expect(requests).toEqual([{ operation: 'ListUserPools', body: { MaxResults: 25 } }]);
});

it('reads a page with the token given and gives its rows and the next token', async () => {
  answer.mockReturnValue(
    Response.json({
      UserPools: [
        { Id: 'us-east-1_a', Name: 'one', CreationDate: 1764400000, LastModifiedDate: 1764400060 },
        { Id: 'us-east-1_b', Name: 'one' },
        { Id: 'us-east-1_c' },
      ],
      NextToken: 'page-3',
    }),
  );
  await expect(listUserPools(endpoint, 'page-2', signal())).resolves.toEqual({
    items: [
      {
        id: 'us-east-1_a',
        name: 'one',
        created: new Date(1764400000 * 1000),
        lastModified: new Date(1764400060 * 1000),
      },
      { id: 'us-east-1_b', name: 'one' },
      { id: 'us-east-1_c' },
    ],
    next: 'page-3',
  });
  expect(requests).toEqual([{ operation: 'ListUserPools', body: { MaxResults: 25, NextToken: 'page-2' } }]);
});

it('carries ListUserPools and the emulator\'s code and message in a refusal', async () => {
  answer.mockReturnValue(refusal('InternalErrorException', 'Could not list.'));
  await expect(listUserPools(endpoint, undefined, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'ListUserPools', code: 'InternalErrorException', message: 'Could not list.' },
  });
});

it('deletes the pool by the id given', async () => {
  answer.mockReturnValue(Response.json({}));
  await expect(deleteUserPool(endpoint, 'us-east-1_a', signal())).resolves.toBeUndefined();
  expect(requests).toEqual([{ operation: 'DeleteUserPool', body: { UserPoolId: 'us-east-1_a' } }]);
});

it('carries DeleteUserPool and the emulator\'s code and message in a refusal', async () => {
  answer.mockReturnValue(refusal('InvalidParameterException', 'Deletion protection is active.'));
  await expect(deleteUserPool(endpoint, 'us-east-1_a', signal())).rejects.toMatchObject({
    failure: {
      kind: 'other',
      operation: 'DeleteUserPool',
      code: 'InvalidParameterException',
      message: 'Deletion protection is active.',
    },
  });
});

it.each([
  ['ListUserPools', (abort: AbortSignal) => listUserPools(endpoint, undefined, abort)],
  ['DeleteUserPool', (abort: AbortSignal) => deleteUserPool(endpoint, 'us-east-1_a', abort)],
] as const)('ends %s at once when its signal aborts', async (_, call) => {
  answer.mockImplementation(() => new Promise(() => undefined));
  const controller = new AbortController();
  const request = call(controller.signal);
  await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
  controller.abort();
  await expect(request).rejects.toBe(controller.signal.reason);
});
