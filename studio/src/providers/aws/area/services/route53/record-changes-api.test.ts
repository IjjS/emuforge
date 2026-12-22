import { ChangeResourceRecordSetsCommand, Route53Client, type ResourceRecordSet } from '@aws-sdk/client-route-53';
import { afterEach, assert, beforeEach, expect, it, vi } from 'vitest';

import { reportedNotImplementedMessage, RequestError } from '../../../../../lib/aws/request';
import { CHANGE_RECORDS, changeRecord, missingRecordChangeResource } from './record-changes-api';

const endpoint = 'http://127.0.0.1:8322';
const zoneId = 'Z0123456789ABCD';
const set: ResourceRecordSet = {
  Name: 'www.example.test.',
  Type: 'A',
  SetIdentifier: ' external ID ',
  Weight: 0,
  AliasTarget: { HostedZoneId: '/hostedzone/ZEXTERNAL', DNSName: 'target.example.test.', EvaluateTargetHealth: false },
  HealthCheckId: 'check-1',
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
  ['InternalFailure', 500, 'other'],
  ['AccessDenied', 403, 'access-denied'],
  ['EmulatorUnavailable', 502, 'emulator-did-not-answer'],
])('throws the %s failure for ChangeResourceRecordSets', async (code, status, kind) => {
  send.mockRejectedValueOnce(refusal(code, status));
  await expect(changeRecord(endpoint, zoneId, 'CREATE', set, new AbortController().signal)).rejects.toMatchObject({
    failure: {
      kind,
      operation: CHANGE_RECORDS,
      message: 'Refusal from emulator',
      ...(kind === 'other' ? { code } : {}),
    },
  });
});

it.each([
  ['NoSuchHealthCheck', { kind: 'missing-health-check' }],
  ['NoSuchHostedZone', { kind: 'missing-zone', zoneId }],
] as const)('reads the affected resource from a %s refusal and retains the service failure', async (code, reading) => {
  send.mockRejectedValueOnce(refusal(code, 404));
  const error: unknown = await changeRecord(endpoint, zoneId, 'UPSERT', set, new AbortController().signal).catch(
    (error: unknown) => error,
  );
  assert(error instanceof RequestError);
  const affected = missingRecordChangeResource(error.failure, zoneId);
  expect(affected).toStrictEqual({
    ...reading,
    failure: { kind: 'other', operation: CHANGE_RECORDS, code, message: 'Refusal from emulator' },
  });
  expect(affected?.failure).toBe(error.failure);
  expect(
    missingRecordChangeResource({ ...error.failure, operation: 'ListResourceRecordSets' }, zoneId),
  ).toBeUndefined();
  expect(
    missingRecordChangeResource({ kind: 'other', operation: CHANGE_RECORDS, code, sessionRefused: true }, zoneId),
  ).toBeUndefined();
});

it('keeps the name of the unsupported operation and its returned reason', async () => {
  send.mockRejectedValueOnce(refusal('NotImplemented', 501));
  const error: unknown = await changeRecord(endpoint, zoneId, 'CREATE', set, new AbortController().signal).catch(
    (error: unknown) => error,
  );
  assert(error instanceof RequestError);
  expect(error.failure).toStrictEqual({ kind: 'not-implemented', operation: CHANGE_RECORDS });
  expect(reportedNotImplementedMessage(error.failure)).toBe('Refusal from emulator');
  expect(missingRecordChangeResource(error.failure, zoneId)).toBeUndefined();
});

it('keeps an unreachable engine separate from an unreachable emulator', async () => {
  send.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(changeRecord(endpoint, zoneId, 'CREATE', set, new AbortController().signal)).rejects.toMatchObject({
    failure: { kind: 'engine-did-not-answer', operation: CHANGE_RECORDS },
  });
});

it('rejects immediately when the pending change is aborted', async () => {
  send.mockReturnValueOnce(new Promise(() => undefined));
  const controller = new AbortController();
  const pending = changeRecord(endpoint, zoneId, 'DELETE', set, controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
