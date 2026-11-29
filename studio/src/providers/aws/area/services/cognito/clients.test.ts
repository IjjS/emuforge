// @vitest-environment node
import { ListUserPoolsCommand } from '@aws-sdk/client-cognito-identity-provider';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { sendCognito } from './clients';

vi.mock('../../../../../lib/aws/client-factory', async (load) => {
  const actual = await load<typeof import('../../../../../lib/aws/client-factory')>();
  return { ...actual, createAwsClient: vi.fn(actual.createAwsClient) };
});

const answer = vi.fn<(request: Request) => Promise<Response>>();
const made = vi.mocked(createAwsClient);

const list = (endpoint: string, signal: AbortSignal) =>
  sendCognito(
    endpoint,
    'ListUserPools',
    (client, abortSignal) => client.send(new ListUserPoolsCommand({ MaxResults: 1 }), { abortSignal }),
    signal,
  );

beforeEach(() => {
  answer.mockReset();
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-session' });
    return answer(request);
  });
});

afterEach(() => vi.unstubAllGlobals());

it('sends through the engine address given, with the operation named, one client per address', async () => {
  answer.mockImplementation(async () => Response.json({ UserPools: [] }));
  const before = made.mock.calls.length;
  await list('http://127.0.0.1:9701', new AbortController().signal);
  await list('http://127.0.0.1:9701', new AbortController().signal);
  await list('http://127.0.0.1:9702', new AbortController().signal);
  expect(made.mock.calls.length - before).toBe(2);
  expect(answer.mock.calls.map(([request]) => new URL(request.url).origin)).toEqual([
    'http://127.0.0.1:9701',
    'http://127.0.0.1:9701',
    'http://127.0.0.1:9702',
  ]);
  for (const [request] of answer.mock.calls) {
    expect(request.headers.get('x-amz-target')).toBe('AWSCognitoIdentityProviderService.ListUserPools');
  }
});

it('names the operation in a failure', async () => {
  answer.mockImplementation(async () => new Response(null, { status: 501 }));
  await expect(list('http://127.0.0.1:9703', new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'not-implemented', operation: 'ListUserPools' },
  });
});

it('ends at once when its signal aborts', async () => {
  answer.mockImplementation(() => new Promise(() => undefined));
  const controller = new AbortController();
  const request = list('http://127.0.0.1:9704', controller.signal);
  await vi.waitFor(() => expect(answer).toHaveBeenCalledOnce());
  controller.abort();
  await expect(request).rejects.toBe(controller.signal.reason);
});
