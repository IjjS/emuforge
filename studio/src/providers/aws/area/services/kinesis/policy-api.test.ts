import {
  DeleteResourcePolicyCommand,
  GetResourcePolicyCommand,
  KinesisClient,
  PutResourcePolicyCommand,
} from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deleteResourcePolicy, putResourcePolicy, readResourcePolicy } from './policy-api';

const endpoint = 'http://127.0.0.1:8310';
const arn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const document = '{ "Statement": [] }\n';
type Send = (command: object, options: { abortSignal: AbortSignal }) => Promise<object>;
const send = vi.fn<Send>();

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(KinesisClient.prototype as { send: Send }, 'send').mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

const calls = [
  {
    operation: 'GetResourcePolicy',
    command: GetResourcePolicyCommand,
    request: (signal: AbortSignal) => readResourcePolicy(endpoint, arn, signal),
    input: { ResourceARN: arn },
  },
  {
    operation: 'PutResourcePolicy',
    command: PutResourcePolicyCommand,
    request: (signal: AbortSignal) => putResourcePolicy(endpoint, arn, document, signal),
    input: { ResourceARN: arn, Policy: document },
  },
  {
    operation: 'DeleteResourcePolicy',
    command: DeleteResourcePolicyCommand,
    request: (signal: AbortSignal) => deleteResourcePolicy(endpoint, arn, signal),
    input: { ResourceARN: arn },
  },
];

it.each(calls)('sends $operation with the exact input and signal', async ({ command, request, input }) => {
  const { signal } = new AbortController();
  await request(signal);
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(command), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0]).toHaveProperty('input', input);
});

it.each(calls)('preserves a failed $operation and its reason', async ({ operation, request }) => {
  send.mockRejectedValue({
    name: 'AccessDeniedException',
    message: 'Policy operation refused.',
    $fault: 'client',
    $metadata: { httpStatusCode: 403 },
  });
  await expect(request(new AbortController().signal)).rejects.toMatchObject({
    failure: { operation, kind: 'access-denied', message: 'Policy operation refused.' },
  });
});

it.each([
  [{ Policy: '{}' }, { kind: 'none' }],
  [{ Policy: '{ }\n' }, { kind: 'set', text: '{ }\n' }],
  [{ Policy: '' }, { kind: 'set', text: '' }],
  [{ Policy: document }, { kind: 'set', text: document }],
  [{}, { kind: 'unavailable' }],
])('distinguishes a policy response of %j', async (answer, expected) => {
  send.mockResolvedValue(answer);
  await expect(readResourcePolicy(endpoint, arn, new AbortController().signal)).resolves.toEqual(expected);
});
