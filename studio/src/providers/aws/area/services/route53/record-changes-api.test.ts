import { ChangeResourceRecordSetsCommand, Route53Client, type ResourceRecordSet } from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { changeRecord } from './record-changes-api';

const endpoint = 'http://127.0.0.1:8322';
const zoneId = 'Z0123456789ABCD';
const set: ResourceRecordSet = {
  Name: 'www.example.test.',
  Type: 'A',
  TTL: 60,
  ResourceRecords: [{ Value: '192.0.2.1' }],
};

const sdk = Route53Client.prototype as {
  send: (command: ChangeResourceRecordSetsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
};

function mockSend() {
  return vi.spyOn(sdk, 'send').mockResolvedValue({ $metadata: { httpStatusCode: 200 } });
}

let send: ReturnType<typeof mockSend>;
const refusal = (name: string, httpStatusCode: number) => ({
  name,
  message: 'Refusal from emulator',
  $fault: 'client',
  $metadata: { httpStatusCode },
});

beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

it.each(['CREATE', 'UPSERT', 'DELETE'] as const)('sends a single %s change using the set as given', async (action) => {
  const abortSignal = new AbortController().signal;
  await expect(changeRecord(endpoint, zoneId, action, set, abortSignal)).resolves.toStrictEqual({ kind: 'changed' });
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: { Changes: [{ Action: action, ResourceRecordSet: set }] },
  });
  expect(command?.input.ChangeBatch?.Changes?.[0]?.ResourceRecordSet).toBe(set);
  expect(options).toEqual({ abortSignal });
});

it('returns the batch refusal with its failure', async () => {
  send.mockRejectedValueOnce(refusal('InvalidChangeBatch', 400));
  await expect(changeRecord(endpoint, zoneId, 'CREATE', set, new AbortController().signal)).resolves.toStrictEqual({
    kind: 'batch-refused',
    failure: {
      kind: 'other',
      operation: 'ChangeResourceRecordSets',
      code: 'InvalidChangeBatch',
      message: 'Refusal from emulator',
    },
  });
});

it.each([
  ['InvalidInput', 400, 'other'],
  ['NoSuchHostedZone', 404, 'other'],
  ['InternalFailure', 500, 'other'],
  ['NotImplemented', 501, 'not-implemented'],
])('throws the %s failure for ChangeResourceRecordSets', async (code, status, kind) => {
  send.mockRejectedValueOnce(refusal(code, status));
  await expect(changeRecord(endpoint, zoneId, 'CREATE', set, new AbortController().signal)).rejects.toMatchObject({
    failure: {
      kind,
      operation: 'ChangeResourceRecordSets',
      ...(kind === 'other' ? { code, message: 'Refusal from emulator' } : {}),
    },
  });
});

it('rejects immediately when the pending change is aborted', async () => {
  send.mockReturnValueOnce(new Promise(() => undefined));
  const controller = new AbortController();
  const pending = changeRecord(endpoint, zoneId, 'DELETE', set, controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
