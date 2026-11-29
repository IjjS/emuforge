// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { readPoolForSave, updateUserPool } from './update-pool-api';

const endpoint = 'http://127.0.0.1:9714';
const signal = () => new AbortController().signal;
const requests: { operation: string | undefined; body: Record<string, unknown> }[] = [];
const answer = vi.fn<() => Response | Promise<Response>>();
const ID = 'us-east-1_abc123';

beforeEach(() => {
  requests.length = 0;
  answer.mockReset();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-session' });
    requests.push({
      operation: request.headers.get('x-amz-target')?.split('.').at(-1),
      body: (await request.json()) as Record<string, unknown>,
    });
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

const refusal = (type: string, message: string) =>
  new Response(JSON.stringify({ __type: type, message }), {
    status: 400,
    headers: { 'content-type': 'application/x-amz-json-1.1' },
  });

it("sends UpdateUserPool with the pool's id and the input given", async () => {
  answer.mockResolvedValue(Response.json({}));
  await updateUserPool(endpoint, ID, { PoolName: 'Orders', DeletionProtection: 'ACTIVE' }, signal());
  expect(requests).toEqual([
    { operation: 'UpdateUserPool', body: { UserPoolId: ID, PoolName: 'Orders', DeletionProtection: 'ACTIVE' } },
  ]);
});

it('rejects a refusal with UpdateUserPool, its code and message', async () => {
  answer.mockResolvedValue(refusal('InvalidParameterException', 'Bad policy.'));
  const error = await updateUserPool(endpoint, ID, { PoolName: 'Orders' }, signal()).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RequestError);
  expect((error as RequestError).failure).toMatchObject({
    kind: 'other',
    operation: 'UpdateUserPool',
    code: 'InvalidParameterException',
    message: 'Bad policy.',
  });
});

it('sends DescribeUserPool anew for each read of a save and gives the answer with every member kept', async () => {
  answer.mockImplementation(() =>
    Response.json({ UserPool: { Id: ID, Name: 'Orders', LambdaConfig: {}, DeviceConfiguration: {} } }),
  );
  const first = await readPoolForSave(endpoint, ID, signal());
  const second = await readPoolForSave(endpoint, ID, signal());
  expect(requests).toEqual([
    { operation: 'DescribeUserPool', body: { UserPoolId: ID } },
    { operation: 'DescribeUserPool', body: { UserPoolId: ID } },
  ]);
  expect(first).toEqual({
    kind: 'found',
    source: { Id: ID, Name: 'Orders', LambdaConfig: {}, DeviceConfiguration: {} },
  });
  expect(second).toEqual(first);
});

it('gives "not found" for ResourceNotFoundException and rejects any other refusal with DescribeUserPool', async () => {
  answer.mockResolvedValueOnce(refusal('ResourceNotFoundException', 'User pool does not exist.'));
  await expect(readPoolForSave(endpoint, ID, signal())).resolves.toEqual({ kind: 'not-found' });
  answer.mockResolvedValueOnce(refusal('InternalErrorException', 'Broken.'));
  const error = await readPoolForSave(endpoint, ID, signal()).catch((caught: unknown) => caught);
  expect((error as RequestError).failure).toMatchObject({
    operation: 'DescribeUserPool',
    code: 'InternalErrorException',
  });
});
