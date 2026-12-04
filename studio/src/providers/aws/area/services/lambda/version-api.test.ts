import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { changeRelease, listAliases, listVersions } from './version-api';

let port = 9870;
let endpoint: string;
let answer: (request: Request) => Response;
const requests: Request[] = [];
const signal = new AbortController().signal;

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  requests.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session')
      return Response.json({ token: 'release-test-session' });
    requests.push(request.clone());
    return answer(request);
  });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps the existing release listings in emulator order and includes only nonempty descriptions', async () => {
  answer = (request) =>
    request.url.endsWith('/versions')
      ? Response.json({
          Versions: [
            { Version: '$LATEST', Description: '' },
            { Version: '2', Description: 'release' },
            { Version: '1' },
          ],
        })
      : Response.json({
          Aliases: [
            { Name: 'plain', FunctionVersion: '2' },
            { Name: 'empty', FunctionVersion: '1', Description: '' },
            { Name: 'live', FunctionVersion: '2', Description: 'release' },
          ],
        });
  expect(await listVersions(endpoint, 'orders', signal)).toStrictEqual([
    { version: '$LATEST' },
    { version: '2', description: 'release' },
    { version: '1' },
  ]);
  expect(await listAliases(endpoint, 'orders', signal)).toStrictEqual([
    { name: 'plain', version: '2' },
    { name: 'empty', version: '1' },
    { name: 'live', version: '2', description: 'release' },
  ]);
});

it('keeps the existing publish and alias mutation calls and their results', async () => {
  answer = (request) => {
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.url.endsWith('/versions')) return Response.json({ Version: '2' });
    return Response.json({ Name: 'live', FunctionVersion: '2' });
  };
  const alias = { name: 'live', version: '2' };
  expect(await changeRelease(endpoint, 'orders', { operation: 'PublishVersion' }, signal)).toStrictEqual({
    operation: 'PublishVersion',
    version: '2',
  });
  expect(await changeRelease(endpoint, 'orders', { operation: 'CreateAlias', alias }, signal)).toStrictEqual({
    operation: 'CreateAlias',
    alias,
  });
  expect(await changeRelease(endpoint, 'orders', { operation: 'UpdateAlias', alias }, signal)).toStrictEqual({
    operation: 'UpdateAlias',
    alias,
  });
  expect(await changeRelease(endpoint, 'orders', { operation: 'DeleteAlias', name: 'live' }, signal)).toStrictEqual({
    operation: 'DeleteAlias',
    name: 'live',
  });
  expect(await requests[1]?.json()).toStrictEqual({ Name: 'live', FunctionVersion: '2' });
  expect(await requests[2]?.json()).toStrictEqual({ FunctionVersion: '2' });
  expect(requests.map(({ method, url }) => [method, new URL(url).pathname])).toStrictEqual([
    ['POST', '/2015-03-31/functions/orders/versions'],
    ['POST', '/2015-03-31/functions/orders/aliases'],
    ['PUT', '/2015-03-31/functions/orders/aliases/live'],
    ['DELETE', '/2015-03-31/functions/orders/aliases/live'],
  ]);
});

it('sends only changed alias fields on edit and supports clearing a description', async () => {
  answer = () => Response.json({ Name: 'live', FunctionVersion: '2', Description: 'release' });
  const previous = { name: 'live', version: '2', description: 'release' };
  await changeRelease(endpoint, 'orders', { operation: 'CreateAlias', alias: previous }, signal);
  for (const description of ['updated', '', 'release']) {
    await changeRelease(
      endpoint,
      'orders',
      { operation: 'UpdateAlias', alias: { ...previous, description }, previous },
      signal,
    );
  }
  expect(await Promise.all(requests.map((request) => request.json()))).toStrictEqual([
    { Name: 'live', FunctionVersion: '2', Description: 'release' },
    { Description: 'updated' },
    { Description: '' },
    {},
  ]);
});
