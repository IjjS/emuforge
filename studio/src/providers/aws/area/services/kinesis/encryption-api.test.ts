import { KinesisClient } from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { ENCRYPTION_OPERATIONS, startStreamEncryption, stopStreamEncryption } from './encryption-api';
import { isMissingKinesisResource } from './streams-api';

const endpoint = 'http://127.0.0.1:8310';
const stream = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const keyArn = 'arn:aws:kms:us-east-1:000000000000:key/test-key';
const calls = [
  { request: startStreamEncryption, operation: ENCRYPTION_OPERATIONS.start, key: keyArn },
  ...[keyArn, 'test-key', 'alias/orders', 'arn:aws:kms:us-east-1:000000000000:alias/orders'].map((key) => ({
    request: stopStreamEncryption,
    operation: ENCRYPTION_OPERATIONS.stop,
    key,
  })),
];

type Send = (command: object, options: { abortSignal: AbortSignal }) => Promise<unknown>;
const send = vi.fn<Send>();

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(KinesisClient.prototype as { send: Send }, 'send').mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

it.each(calls)('sends $operation with the exact reference $key', async ({ request, operation, key }) => {
  const { signal } = new AbortController();
  await expect(request(endpoint, stream, key, signal)).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ input: { StreamARN: stream, EncryptionType: 'KMS', KeyId: key } }),
    { abortSignal: signal },
  );
  expect(send.mock.calls[0]?.[0].constructor.name).toBe(`${operation}Command`);
});

it.each([
  ['ResourceNotFoundException', true],
  ['KMSNotFoundException', false],
  ['InvalidArgumentException', false],
])('distinguishes %s from a missing stream', async (code, missing) => {
  send.mockRejectedValue({
    name: code,
    message: 'Operation refused.',
    $fault: 'client',
    $metadata: { httpStatusCode: 400 },
  });
  const error: unknown = await startStreamEncryption(endpoint, stream, keyArn, new AbortController().signal).catch(
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(RequestError);
  if (!(error instanceof RequestError)) throw error;
  expect(error.failure).toMatchObject({ operation: ENCRYPTION_OPERATIONS.start, code, message: 'Operation refused.' });
  expect(isMissingKinesisResource(error.failure)).toBe(missing);
});

it('honors an aborted signal without sending', async () => {
  const signal = AbortSignal.abort();
  await expect(stopStreamEncryption(endpoint, stream, keyArn, signal)).rejects.toBe(signal.reason);
  expect(send).not.toHaveBeenCalled();
});
