import { KinesisClient } from '@aws-sdk/client-kinesis';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  addStreamTags,
  decreaseRetention,
  increaseRetention,
  removeStreamTags,
  updateShardCount,
  updateStreamMode,
} from './update-api';

const endpoint = 'http://127.0.0.1:8310';
const arn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const name = 'orders';
const requests = [
  {
    operation: 'IncreaseStreamRetentionPeriod',
    call: (signal: AbortSignal) => increaseRetention(endpoint, name, 48, signal),
    input: { StreamName: name, RetentionPeriodHours: 48 },
  },
  {
    operation: 'DecreaseStreamRetentionPeriod',
    call: (signal: AbortSignal) => decreaseRetention(endpoint, name, 48, signal),
    input: { StreamName: name, RetentionPeriodHours: 48 },
  },
  {
    operation: 'UpdateShardCount',
    call: (signal: AbortSignal) => updateShardCount(endpoint, name, 4, signal),
    input: { StreamName: name, TargetShardCount: 4, ScalingType: 'UNIFORM_SCALING' },
  },
  {
    operation: 'UpdateStreamMode',
    call: (signal: AbortSignal) => updateStreamMode(endpoint, arn, 'ON_DEMAND', signal),
    input: { StreamARN: arn, StreamModeDetails: { StreamMode: 'ON_DEMAND' } },
  },
  {
    operation: 'UpdateStreamMode',
    call: (signal: AbortSignal) => updateStreamMode(endpoint, arn, 'PROVISIONED', signal),
    input: { StreamARN: arn, StreamModeDetails: { StreamMode: 'PROVISIONED' } },
  },
  {
    operation: 'AddTagsToStream',
    call: (signal: AbortSignal) => addStreamTags(endpoint, name, { env: 'local', empty: '' }, signal),
    input: { StreamName: name, Tags: { env: 'local', empty: '' } },
  },
  {
    operation: 'RemoveTagsFromStream',
    call: (signal: AbortSignal) => removeStreamTags(endpoint, name, ['env'], signal),
    input: { StreamName: name, TagKeys: ['env'] },
  },
];

type Send = (command: object, options: { abortSignal: AbortSignal }) => Promise<unknown>;

const send = vi.fn<Send>();

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(KinesisClient.prototype as { send: Send }, 'send').mockImplementation(send);
});

afterEach(() => vi.restoreAllMocks());

it.each(requests)('sends $operation with $input', async ({ operation, call, input }) => {
  const signal = new AbortController().signal;
  await expect(call(signal)).resolves.toBeUndefined();
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input }), { abortSignal: signal });
  expect(send.mock.calls[0]?.[0].constructor.name).toBe(`${operation}Command`);
});

it.each(requests)('reports a refusal of $operation with its code and message', async ({ operation, call }) => {
  const code = 'ResourceInUseException';
  const message = 'The stream is not active.';
  send.mockRejectedValue({ name: code, message, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  await expect(call(new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation, code, message },
  });
});

it.each(requests)('rejects $operation with an aborted signal', async ({ call }) => {
  const signal = AbortSignal.abort();
  await expect(call(signal)).rejects.toBe(signal.reason);
  expect(send).not.toHaveBeenCalled();
});
