import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../lib/aws/request';
import { deleteResourceTag, putResourceTag, TAG_OPERATIONS } from './resource-tag-api';

// The test plays the engine behind the page's `fetch`: its session route, and each request as it leaves the browser,
// answered in EC2's query protocol (form in, XML out) as the emulator answers.

type Sent = Record<string, string>;

let sent: Sent[];
let answer: { status: number; body: string } | 'hold';
let endpoint: string;
let nextPort = 9900;

beforeEach(() => {
  sent = [];
  answer = { status: 200, body: '<Response><return>true</return></Response>' };
  nextPort += 1;
  endpoint = engineEndpoint(nextPort);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return new Response(JSON.stringify({ token: 'emuforge-test-token-868' }), { status: 200 });
    }
    sent.push(
      Object.fromEntries([...new URLSearchParams(await request.text())].filter(([name]) => name !== 'Version')),
    );
    if (answer === 'hold') {
      return new Promise<Response>((_, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    }
    return new Response(answer.body, { status: answer.status, headers: { 'content-type': 'text/xml' } });
  });
});

afterEach(() => vi.unstubAllGlobals());

const signal = () => new AbortController().signal;

async function failureOf(pending: Promise<unknown>) {
  const error: unknown = await pending.then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(RequestError);
  return (error as RequestError).failure;
}

describe.each([
  ['a security group', 'sg-0a'],
  ['a key pair', 'key-0a'],
])('the tag requests of %s', (_, id) => {
  it.each([
    ['a value', { key: 'env', value: 'dev' }],
    ['a value of spaces', { key: ' Team  A ', value: '  x  y ' }],
    ['an empty value', { key: 'blank', value: '' }],
  ])('%s → one CreateTags with that ID, key and value alone', async (_name, tag) => {
    await putResourceTag(endpoint, id, tag, signal());
    expect(sent).toEqual([
      { Action: 'CreateTags', 'ResourceId.1': id, 'Tag.1.Key': tag.key, 'Tag.1.Value': tag.value },
    ]);
  });

  it('a deletion → one DeleteTags with that ID and key, and no value', async () => {
    await deleteResourceTag(endpoint, id, ' Team  A ', signal());
    expect(sent).toEqual([{ Action: 'DeleteTags', 'ResourceId.1': id, 'Tag.1.Key': ' Team  A ' }]);
  });
});

describe.each([
  [TAG_OPERATIONS.put, (abort: AbortSignal) => putResourceTag(endpoint, 'sg-0a', { key: 'aws:x', value: 'y' }, abort)],
  [TAG_OPERATIONS.delete, (abort: AbortSignal) => deleteResourceTag(endpoint, 'sg-0a', 'aws:x', abort)],
])('%s', (operation, call) => {
  it('a refusal → its code and message', async () => {
    answer = {
      status: 400,
      body: '<Response><Errors><Error><Code>InvalidParameterValue</Code><Message>Tag keys starting with aws: are reserved</Message></Error></Errors><RequestID>r</RequestID></Response>',
    };
    expect(await failureOf(call(signal()))).toEqual({
      kind: 'other',
      operation,
      code: 'InvalidParameterValue',
      message: 'Tag keys starting with aws: are reserved',
    });
  });

  it('a 501 → "not implemented" with the operation named', async () => {
    answer = { status: 501, body: '' };
    expect(await failureOf(call(signal()))).toEqual({ kind: 'not-implemented', operation });
  });

  it('an aborted signal ends the request', async () => {
    answer = 'hold';
    const controller = new AbortController();
    const pending = call(controller.signal);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const reason = new Error('left the page');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });
});
