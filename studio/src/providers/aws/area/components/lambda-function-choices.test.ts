import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../lib/aws/client-factory';
import { lambdaFunctionChoices } from './lambda-function-choices';

// The test plays the engine behind the page's `fetch`: its session route, and `ListFunctions` as Lambda's REST JSON
// protocol carries it, the marker in the query, as the emulator answers.

const arn = (name: string) => `arn:aws:lambda:us-east-1:000000000000:function:${name}`;

interface Sent {
  operation: string;
  marker: string | null;
}

type Answer = (sent: Sent) => object | Response;
let sent: Sent[];
let handlers: Record<string, Answer>;
let endpoint: string;
let port = 9960;

beforeEach(() => {
  sent = [];
  endpoint = engineEndpoint(++port);
  handlers = { ListFunctions: () => ({ Functions: [] }) };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (url.pathname === '/__emuforge/session') {
      return Response.json({ token: 'emuforge-test-token-679-lambda' });
    }

    const operation =
      request.method === 'GET' && /^\/2015-03-31\/functions\/?$/.test(url.pathname) ? 'ListFunctions' : '';
    const record: Sent = { operation, marker: url.searchParams.get('Marker') };
    sent.push(record);
    const answer = handlers[operation]?.(record);
    return answer instanceof Response ? answer : Response.json(answer ?? {});
  });
});

afterEach(() => vi.unstubAllGlobals());

const read = (token?: string) =>
  lambdaFunctionChoices(endpoint).read(endpoint, '', token, new AbortController().signal);

it('offers each function by its unqualified ARN, its name and its runtime and description', async () => {
  handlers.ListFunctions = () => ({
    Functions: [
      { FunctionName: 'resize', FunctionArn: arn('resize'), Runtime: 'nodejs22.x', Description: 'Resizes images' },
      { FunctionName: 'score', FunctionArn: arn('score'), Runtime: 'python3.13' },
      { FunctionName: 'rotate', FunctionArn: arn('rotate'), Description: 'Rotates secrets' },
      { FunctionName: 'bare', FunctionArn: arn('bare') },
    ],
  });

  const source = lambdaFunctionChoices(endpoint);
  const page = await read();
  expect(page.items.map(source.optionOf)).toStrictEqual([
    { value: arn('resize'), label: 'resize', description: 'nodejs22.x · Resizes images' },
    { value: arn('score'), label: 'score', description: 'python3.13' },
    { value: arn('rotate'), label: 'rotate', description: 'Rotates secrets' },
    { value: arn('bare'), label: 'bare' },
  ]);
});

it('reads the next page with the NextMarker it was given as Marker', async () => {
  handlers.ListFunctions = ({ marker }) =>
    marker === 'page-2'
      ? { Functions: [{ FunctionName: 'second', FunctionArn: arn('second') }] }
      : { Functions: [{ FunctionName: 'first', FunctionArn: arn('first') }], NextMarker: 'page-2' };

  const first = await read();
  expect(first.items.map(({ name }) => name)).toEqual(['first']);
  expect(first.next).toBe('page-2');

  const second = await read(first.next);
  expect(second.items.map(({ name }) => name)).toEqual(['second']);
  expect(sent.map(({ marker }) => marker)).toEqual([null, 'page-2']);
});

it('marks the function source to read again on each opening', () => {
  expect(lambdaFunctionChoices(endpoint).readAgainOnOpen).toBe(true);
});

it('names ListFunctions when the read answers 501', async () => {
  handlers.ListFunctions = () => new Response(null, { status: 501 });
  await expect(read()).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation: 'ListFunctions' } });
});
