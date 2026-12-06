import { ChangeTagsForResourceCommand, Route53Client, UpdateHostedZoneCommentCommand } from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { changeZoneTags, updateZoneComment } from './zone-changes-api';

const endpoint = 'http://127.0.0.1:8318';
const id = 'Z0123456789ABCD';
type Command = ChangeTagsForResourceCommand | UpdateHostedZoneCommentCommand;
const send = vi.fn<(command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>>();
const tag = { key: 'env', value: '' };

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

it.each([
  ['text', { Id: id, Comment: 'text' }],
  ['', { Id: id }],
])('updates the comment with %j', async (comment, input) => {
  await updateZoneComment(endpoint, id, comment, new AbortController().signal);
  expect(send).toHaveBeenCalledOnce();
  const command = send.mock.calls[0]?.[0];
  expect(command).toBeInstanceOf(UpdateHostedZoneCommentCommand);
  expect(command?.input).toStrictEqual(input);
});

it.each([
  { add: [tag], remove: ['old', ''], members: { AddTags: [{ Key: 'env', Value: '' }], RemoveTagKeys: ['old', ''] } },
  { add: [], remove: ['old'], members: { RemoveTagKeys: ['old'] } },
  { add: [tag], remove: [], members: { AddTags: [{ Key: 'env', Value: '' }] } },
])('changes only the given tags and keys ($members)', async ({ add, remove, members }) => {
  await changeZoneTags(endpoint, id, add, remove, new AbortController().signal);
  expect(send).toHaveBeenCalledOnce();
  const command = send.mock.calls[0]?.[0];
  expect(command).toBeInstanceOf(ChangeTagsForResourceCommand);
  expect(command?.input).toStrictEqual({ ResourceType: 'hostedzone', ResourceId: id, ...members });
});

it.each([
  {
    operation: 'UpdateHostedZoneComment',
    change: (signal: AbortSignal) => updateZoneComment(endpoint, id, 'text', signal),
  },
  {
    operation: 'ChangeTagsForResource',
    change: (signal: AbortSignal) => changeZoneTags(endpoint, id, [tag], [], signal),
  },
])('throws refusals and propagates aborts for $operation', async ({ operation, change }) => {
  const controller = new AbortController();
  send.mockRejectedValueOnce({ Code: 'InvalidInput', message: 'Bad input.', $metadata: { httpStatusCode: 400 } });
  await expect(change(controller.signal)).rejects.toMatchObject({
    failure: { kind: 'other', operation, code: 'InvalidInput', message: 'Bad input.' },
  });
  send.mockRejectedValueOnce({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  await expect(change(controller.signal)).rejects.toMatchObject({ failure: { kind: 'not-implemented', operation } });

  send.mockReturnValueOnce(new Promise(() => {}));
  const pending = change(controller.signal);
  expect(send.mock.lastCall?.[1].abortSignal).toBe(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
