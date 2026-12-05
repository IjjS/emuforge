import {
  DeleteHostedZoneCommand,
  GetHostedZoneCommand,
  ListHostedZonesCommand,
  Route53Client,
} from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deleteHostedZone, listHostedZones, readHostedZone } from './zones-api';

const ENDPOINT = 'http://127.0.0.1:8310';
const ID = 'Z0123456789ABCD';
const zone = {
  Id: `/hostedzone/${ID}`,
  Name: 'example.test.',
  ResourceRecordSetCount: 5,
  Config: { PrivateZone: true, Comment: 'A private zone' },
};
const row = { id: ID, name: 'example.test.', private: true, recordCount: 5, comment: 'A private zone' };
type Command = ListHostedZonesCommand | GetHostedZoneCommand | DeleteHostedZoneCommand;

function mockSend() {
  return vi
    .spyOn(
      Route53Client.prototype as {
        send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    )
    .mockResolvedValue({});
}

let send: ReturnType<typeof mockSend>;
const signal = () => new AbortController().signal;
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

function sent(command: typeof ListHostedZonesCommand | typeof GetHostedZoneCommand | typeof DeleteHostedZoneCommand) {
  expect(send).toHaveBeenCalledTimes(1);
  const sentCommand = send.mock.calls[0]?.[0];
  expect(sentCommand).toBeInstanceOf(command);
  return sentCommand?.input;
}

it.each([undefined, 'marker'])('requests a page with marker %s and gives its zones in answer order', async (marker) => {
  send.mockResolvedValueOnce({
    HostedZones: [zone, { Id: '/hostedzone/Z2', Name: 'another.test.' }],
    IsTruncated: true,
    NextMarker: 'following',
  });
  const abortSignal = signal();
  await expect(listHostedZones(ENDPOINT, marker, abortSignal)).resolves.toStrictEqual({
    items: [row, { id: 'Z2', name: 'another.test.', private: false, recordCount: undefined, comment: undefined }],
    next: 'following',
  });
  expect(sent(ListHostedZonesCommand)).toStrictEqual(
    marker === undefined ? { MaxItems: 100 } : { MaxItems: 100, Marker: marker },
  );
  expect(send.mock.calls[0]?.[1]).toEqual({ abortSignal });
});

it.each([false, undefined])('omits the next marker when IsTruncated is %s', async (IsTruncated) => {
  send.mockResolvedValueOnce({ HostedZones: [], IsTruncated, NextMarker: 'unused' });
  await expect(listHostedZones(ENDPOINT, undefined, signal())).resolves.toStrictEqual({ items: [] });
});

it('reads a zone by ID and preserves the servers and VPCs in the answer', async () => {
  const nameServers = ['ns2.example.test.', 'ns1.example.test.'];
  send.mockResolvedValueOnce({
    HostedZone: zone,
    DelegationSet: { NameServers: nameServers },
    VPCs: [
      { VPCId: 'vpc-1', VPCRegion: 'us-east-1' },
      { VPCId: 'vpc-2', VPCRegion: 'us-west-2' },
    ],
  });
  await expect(readHostedZone(ENDPOINT, ID, signal())).resolves.toStrictEqual({
    found: true,
    zone: {
      ...row,
      nameServers,
      vpcs: [
        { id: 'vpc-1', region: 'us-east-1' },
        { id: 'vpc-2', region: 'us-west-2' },
      ],
    },
  });
  expect(sent(GetHostedZoneCommand)).toStrictEqual({ Id: ID });
});

it('reads missing delegation and VPC lists as empty', async () => {
  send.mockResolvedValueOnce({ HostedZone: zone });
  await expect(readHostedZone(ENDPOINT, ID, signal())).resolves.toStrictEqual({
    found: true,
    zone: { ...row, nameServers: [], vpcs: [] },
  });
});

it('reports a missing zone as not found', async () => {
  send.mockRejectedValueOnce(refusal('NoSuchHostedZone', 404));
  await expect(readHostedZone(ENDPOINT, ID, signal())).resolves.toStrictEqual({ found: false });
});

it('keeps another read refusal as a GetHostedZone failure', async () => {
  send.mockRejectedValueOnce(refusal('InvalidInput', 400));
  await expect(readHostedZone(ENDPOINT, ID, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'GetHostedZone', code: 'InvalidInput', message: 'Refusal from emulator' },
  });
});

it('reports a successful reply missing the zone as a GetHostedZone failure', async () => {
  send.mockResolvedValueOnce({ $metadata: { httpStatusCode: 200 } });
  await expect(readHostedZone(ENDPOINT, ID, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'GetHostedZone' },
  });
});

it('deletes by ID and reports success', async () => {
  await expect(deleteHostedZone(ENDPOINT, ID, signal())).resolves.toStrictEqual({ kind: 'deleted' });
  expect(sent(DeleteHostedZoneCommand)).toStrictEqual({ Id: ID });
});

it.each([
  ['HostedZoneNotEmpty', 400, 'not-empty'],
  ['NoSuchHostedZone', 404, 'not-found'],
] as const)('reports %s separately with its failure', async (code, status, kind) => {
  send.mockRejectedValueOnce(refusal(code, status));
  await expect(deleteHostedZone(ENDPOINT, ID, signal())).resolves.toStrictEqual({
    kind,
    failure: { kind: 'other', operation: 'DeleteHostedZone', code, message: 'Refusal from emulator' },
  });
});

it('keeps another delete refusal as a DeleteHostedZone failure', async () => {
  send.mockRejectedValueOnce(refusal('InvalidInput', 400));
  await expect(deleteHostedZone(ENDPOINT, ID, signal())).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'DeleteHostedZone', code: 'InvalidInput', message: 'Refusal from emulator' },
  });
});

it.each([
  ['list', (abortSignal: AbortSignal) => listHostedZones(ENDPOINT, undefined, abortSignal)],
  ['read', (abortSignal: AbortSignal) => readHostedZone(ENDPOINT, ID, abortSignal)],
  ['delete', (abortSignal: AbortSignal) => deleteHostedZone(ENDPOINT, ID, abortSignal)],
] as const)('rejects a pending %s as soon as its signal aborts', async (_action, request) => {
  send.mockReturnValueOnce(new Promise(() => undefined));
  const controller = new AbortController();
  const pending = request(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
