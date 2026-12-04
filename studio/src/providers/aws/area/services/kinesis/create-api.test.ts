import { CreateStreamCommand, KinesisClient, type CreateStreamCommandInput } from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createStream } from './create-api';

const ENDPOINT = 'http://127.0.0.1:9300';
const INPUT: CreateStreamCommandInput = {
  StreamName: 'orders',
  StreamModeDetails: { StreamMode: 'PROVISIONED' },
  ShardCount: 2,
  MaxRecordSizeInKiB: 2048,
  Tags: { team: 'core', empty: '' },
};

const mockSend = () =>
  vi
    .spyOn(
      KinesisClient.prototype as {
        send: (command: CreateStreamCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({ $metadata: { httpStatusCode: 200 } });
let send: ReturnType<typeof mockSend>;
beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

function refuse(name: string, message: string) {
  send.mockRejectedValueOnce({ name, message, $fault: 'client', $metadata: { httpStatusCode: 400 } });
}

it('sends the input members in a CreateStream command and returns created on HTTP 200', async () => {
  const signal = new AbortController().signal;
  await expect(createStream(ENDPOINT, INPUT, signal)).resolves.toEqual({ kind: 'created' });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(CreateStreamCommand), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].input).toStrictEqual(INPUT);
});

it.each([
  ['ResourceInUseException', 'Stream orders already exists.', 'name-held'],
  ['LimitExceededException', 'The shard limit was exceeded.', 'shard-limit'],
])('returns the refusal for %s as a result', async (code, message, kind) => {
  refuse(code, message);
  await expect(createStream(ENDPOINT, INPUT, new AbortController().signal)).resolves.toMatchObject({
    kind,
    failure: { code, message },
  });
});

it.each(['ValidationException', 'InvalidArgumentException'])(
  'rejects with the operation and refusal for %s',
  async (code) => {
    const message = 'The emulator refused the request.';
    refuse(code, message);
    await expect(createStream(ENDPOINT, INPUT, new AbortController().signal)).rejects.toMatchObject({
      failure: { kind: 'other', operation: 'CreateStream', code, message },
    });
  },
);

it('rejects without sending when the signal has already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(createStream(ENDPOINT, INPUT, controller.signal)).rejects.toBe(controller.signal.reason);
  expect(send).not.toHaveBeenCalled();
});
