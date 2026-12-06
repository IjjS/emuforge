import { ListTagsForResourceCommand, Route53Client } from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { listZoneTags } from './tags-api';

const endpoint = 'http://127.0.0.1:8318';
const zoneId = 'Z0123456789ABCD';
const send = vi.fn<(command: ListTagsForResourceCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();

beforeEach(() => {
  send.mockReset();
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

function read(signal = new AbortController().signal) {
  return listZoneTags(endpoint, zoneId, signal);
}

it('reads the tags in answer order and keeps missing keys and values as empty text', async () => {
  send.mockResolvedValueOnce({
    ResourceTagSet: { Tags: [{ Key: 'z', Value: 'last' }, { Value: 'empty key' }, { Key: 'a' }] },
  });
  expect(await read()).toEqual([
    { key: 'z', value: 'last' },
    { key: '', value: 'empty key' },
    { key: 'a', value: '' },
  ]);
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ListTagsForResourceCommand);
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ ResourceType: 'hostedzone', ResourceId: zoneId });
});

it('returns an empty list when no tag set is returned', async () => {
  send.mockResolvedValueOnce({});
  expect(await read()).toEqual([]);
});

it('throws the refusal for the tags operation', async () => {
  send.mockRejectedValueOnce({ Code: 'NoSuchHostedZone', message: 'No zone.', $metadata: { httpStatusCode: 404 } });
  await expect(read()).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'ListTagsForResource', code: 'NoSuchHostedZone', message: 'No zone.' },
  });
});

it('rejects an aborted tags read', async () => {
  const controller = new AbortController();
  send.mockReturnValueOnce(new Promise(() => {}));
  const pending = read(controller.signal);
  expect(send.mock.calls[0]?.[1].abortSignal).toBe(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
