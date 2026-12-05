import { EventBridgeClient, ListTargetsByRuleCommand, PutTargetsCommand } from '@aws-sdk/client-eventbridge';
import { expect, it, vi } from 'vitest';

import { putRuleTargets, saveTarget } from './target-api';
import { emptyTarget } from './target-form';

it('puts the built targets and reports a failed entry with the operation, code and reason', async () => {
  const entry = { TargetId: 'delivery', ErrorCode: 'Refused', ErrorMessage: 'Target refused' };
  const send = vi
    .spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ FailedEntryCount: 0 } as never)
    .mockResolvedValueOnce({ FailedEntryCount: 1, FailedEntries: [entry] } as never);
  const targets = [{ Id: 'delivery', Arn: 'arn:target', InputPath: '$.detail' }];
  const put = () => putRuleTargets('http://127.0.0.1:8327', 'orders', 'route', targets, new AbortController().signal);
  await expect(put()).resolves.toBeUndefined();
  await expect(put()).rejects.toMatchObject({
    failure: { operation: 'PutTargets', code: 'Refused', message: 'Target refused' },
    entries: [entry],
  });
  expect(send).toHaveBeenCalledTimes(2);
  for (const [command] of send.mock.calls) {
    expect(command).toBeInstanceOf(PutTargetsCommand);
    expect(command).toMatchObject({ input: { EventBusName: 'orders', Rule: 'route', Targets: targets } });
  }
  send.mockRestore();
});

const endpoint = 'http://127.0.0.1:8327';
const target = { Id: 'delivery', Arn: 'arn:new', HttpParameters: { PathParameterValues: ['held'] } };
const edit = () =>
  saveTarget(
    endpoint,
    'orders',
    'route',
    {
      ...emptyTarget(),
      id: 'delivery',
      inputKind: 'path',
      path: '$.detail',
    },
    new AbortController().signal,
  );

it('rereads all pages and sends only the edited target, based on that read', async () => {
  const send = vi
    .spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ Targets: [{ Id: 'other', Arn: 'arn:other' }], NextToken: 'next' } as never)
    .mockResolvedValueOnce({ Targets: [target] } as never)
    .mockResolvedValueOnce({ FailedEntryCount: 0 } as never);
  await expect(edit()).resolves.toEqual({ kind: 'saved' });
  expect(send.mock.calls.map(([command]) => command)).toEqual([
    expect.any(ListTargetsByRuleCommand),
    expect.any(ListTargetsByRuleCommand),
    expect.any(PutTargetsCommand),
  ]);
  expect(send.mock.calls[1]?.[0]).toMatchObject({
    input: { EventBusName: 'orders', Rule: 'route', NextToken: 'next' },
  });
  expect(send.mock.calls[2]?.[0]).toMatchObject({
    input: { EventBusName: 'orders', Rule: 'route', Targets: [{ ...target, InputPath: '$.detail' }] },
  });
  send.mockRestore();
});

it('reports a removed target and sends nothing', async () => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send').mockResolvedValueOnce({ Targets: [] } as never);
  await expect(edit()).resolves.toEqual({ kind: 'gone' });
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ListTargetsByRuleCommand);
  send.mockRestore();
});

it('keeps the failed entry reason when the edit write is refused', async () => {
  const send = vi
    .spyOn(EventBridgeClient.prototype, 'send')
    .mockResolvedValueOnce({ Targets: [target] } as never)
    .mockResolvedValueOnce({
      FailedEntryCount: 1,
      FailedEntries: [{ ErrorCode: 'Refused', ErrorMessage: 'Unknown placeholder' }],
    } as never);
  await expect(edit()).rejects.toMatchObject({
    failure: { operation: 'PutTargets', code: 'Refused', message: 'Unknown placeholder' },
  });
  send.mockRestore();
});

it('reports a failed read with its operation and sends nothing', async () => {
  const send = vi.spyOn(EventBridgeClient.prototype, 'send').mockRejectedValueOnce({
    name: 'ValidationException',
    $fault: 'client',
    message: 'Read refused',
    $metadata: { httpStatusCode: 400 },
  });
  await expect(edit()).rejects.toMatchObject({
    failure: { operation: 'ListTargetsByRule', code: 'ValidationException', message: 'Read refused' },
  });
  expect(send).toHaveBeenCalledOnce();
  send.mockRestore();
});
