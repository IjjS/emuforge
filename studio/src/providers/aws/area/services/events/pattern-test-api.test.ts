import { EventBridgeClient, TestEventPatternCommand } from '@aws-sdk/client-eventbridge';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { TEST_EVENT_PATTERN, testEventPattern } from './pattern-test-api';

vi.mock('../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: TestEventPatternCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const endpoint = 'http://127.0.0.1:8306';
const pattern = '  {"source": ["shop"]}\n';
const event = '\n { "source": "shop" } ';

beforeEach(() => {
  send.mockReset();
  const client = Object.assign(Object.create(EventBridgeClient.prototype) as EventBridgeClient, { send });
  vi.mocked(createAwsClient).mockReturnValue(client);
});

function testPattern(signal = new AbortController().signal) {
  return testEventPattern(endpoint, pattern, event, signal);
}

it.each([
  [true, 'matches'],
  [false, 'does-not-match'],
])('sends the unchanged texts and reports result %s as %s', async (Result, kind) => {
  send.mockResolvedValueOnce({ Result });
  const { signal } = new AbortController();
  await expect(testPattern(signal)).resolves.toStrictEqual({ kind });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(TestEventPatternCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ EventPattern: pattern, Event: event });
});

it.each([
  ['InvalidEventPatternException', 'pattern'],
  ['ValidationException', 'event'],
])('places a %s refusal at the %s field', async (code, field) => {
  const message = 'The emulator refused this text.';
  send.mockRejectedValueOnce({ name: code, message, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  await expect(testPattern()).resolves.toStrictEqual({
    kind: 'refused',
    field,
    failure: { kind: 'other', operation: TEST_EVENT_PATTERN, code, message },
  });
});

it.each([
  [501, { kind: 'not-implemented' }],
  [400, { kind: 'other', code: 'UnexpectedError' }],
])('throws HTTP %s with the operation name', async (httpStatusCode, failure) => {
  send.mockRejectedValueOnce({ name: 'UnexpectedError', $fault: 'client', $metadata: { httpStatusCode } });
  await expect(testPattern()).rejects.toMatchObject({ failure: { ...failure, operation: TEST_EVENT_PATTERN } });
});
