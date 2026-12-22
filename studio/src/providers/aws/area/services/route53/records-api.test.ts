import { ListResourceRecordSetsCommand, Route53Client, type ResourceRecordSet } from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { editBlock, isZoneOwnRecord, listRecords } from './records-api';

const endpoint = 'http://127.0.0.1:8318';
const zoneId = 'Z0123456789ABCD';
const name = 'example.test.';
const simple: ResourceRecordSet = {
  Name: name,
  Type: 'TXT',
  TTL: 0,
  ResourceRecords: [{ Value: 'z' }, { Value: 'a' }],
};
const alias = { DNSName: 'target.test.', HostedZoneId: 'Z2', EvaluateTargetHealth: false };
const send =
  vi.fn<(command: ListResourceRecordSetsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();

beforeEach(() => {
  send.mockReset();
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

function read(start?: string, signal = new AbortController().signal) {
  return listRecords(endpoint, zoneId, start, signal);
}

async function readSet(set: ResourceRecordSet) {
  send.mockResolvedValueOnce({ ResourceRecordSets: [set] });
  const [row] = (await read()).items;
  if (row === undefined) throw new Error('Expected one record row');
  return row;
}

it.each([undefined, 'blue'])('uses the returned cursor, including identifier %s when given', async (identifier) => {
  const nextName = String.raw`\052.example\040test.`;
  send.mockResolvedValueOnce({
    IsTruncated: true,
    NextRecordName: nextName,
    NextRecordType: 'TXT',
    NextRecordIdentifier: identifier,
  });
  send.mockResolvedValueOnce({});
  const { next } = await read();
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ListResourceRecordSetsCommand);
  expect(send.mock.calls[0]?.[0].input).toStrictEqual({ HostedZoneId: zoneId, MaxItems: 100 });
  const cursor = {
    StartRecordName: nextName,
    StartRecordType: 'TXT',
    ...(identifier === undefined ? {} : { StartRecordIdentifier: identifier }),
  };
  expect(next).toBe(JSON.stringify(cursor));
  await read(next);
  expect(send.mock.calls[1]?.[0].input).toStrictEqual({ HostedZoneId: zoneId, MaxItems: 100, ...cursor });
});

it.each([false, undefined])('has no next page for IsTruncated=%s', async (IsTruncated) => {
  send.mockResolvedValueOnce({ IsTruncated, NextRecordName: name, NextRecordType: 'A' });
  expect(await read()).not.toHaveProperty('next');
});

it('keeps the complete set and the order of its values', async () => {
  const set = { ...simple, HealthCheckId: 'check-123' };
  const row = await readSet(set);
  expect(row).toEqual({
    set,
    name,
    type: 'TXT',
    ttl: 0,
    values: ['z', 'a'],
    routing: { kind: 'Simple' },
    alias: undefined,
    healthCheckId: 'check-123',
  });
  expect(row.set).toBe(set);
});

it('reads an alias without a TTL', async () => {
  const row = await readSet({ ...simple, AliasTarget: alias });
  expect(row.alias).toStrictEqual({
    dnsName: alias.DNSName,
    hostedZoneId: alias.HostedZoneId,
    evaluateTargetHealth: false,
  });
  expect(row.ttl).toBeUndefined();
});

const routingCases: [Partial<ResourceRecordSet>, string | undefined, string | undefined][] = [
  [{ Weight: 0 }, 'Weighted', '0'],
  [{ Region: 'us-east-1' }, 'Latency', 'us-east-1'],
  [{ Failover: 'SECONDARY' }, 'Failover', 'SECONDARY'],
  [{ GeoLocation: { ContinentCode: 'NA' } }, 'Geolocation', 'NA'],
  [{ GeoLocation: { CountryCode: 'US' } }, 'Geolocation', 'US'],
  [{ GeoLocation: { CountryCode: 'US', SubdivisionCode: 'WA' } }, 'Geolocation', 'US, WA'],
  [{ MultiValueAnswer: true }, 'Multivalue answer', undefined],
  [{ CidrRoutingConfig: { CollectionId: 'cidr', LocationName: 'west' } }, 'CIDR', 'west'],
  [{}, undefined, undefined],
];

it.each(routingCases)('reads the routing for %j', async (routing, kind, value) => {
  const row = await readSet({ ...simple, ...routing, SetIdentifier: 'primary' });
  expect(row.routing).toEqual({ kind, value, identifier: 'primary' });
});

const locations = [
  { location: { AWSRegion: 'us-east-1' }, text: 'us-east-1' },
  { location: { LocalZoneGroup: 'us-west-2-lax-1' }, text: 'us-west-2-lax-1' },
  { location: { Coordinates: { Latitude: '37', Longitude: '-122' } }, text: '37, -122' },
];

it.each(locations)('reads Geoproximity at $text with and without bias', async ({ location, text }) => {
  for (const Bias of [undefined, 0, -10]) {
    const row = await readSet({ ...simple, SetIdentifier: 'geo', GeoProximityLocation: { ...location, Bias } });
    expect(row.routing).toEqual({
      kind: 'Geoproximity',
      value: Bias === undefined ? text : `${text}, bias ${String(Bias)}`,
      identifier: 'geo',
    });
  }
});

const blocks: [Partial<ResourceRecordSet>, ReturnType<typeof editBlock>][] = [
  [{ AliasTarget: alias }, undefined],
  [{ AliasTarget: alias, SetIdentifier: 'route', Weight: 0 }, undefined],
  [{ SetIdentifier: 'route' }, undefined],
  [{ TrafficPolicyInstanceId: 'policy' }, 'traffic policy instance'],
  [{ AliasTarget: alias, SetIdentifier: 'route', TrafficPolicyInstanceId: 'policy' }, 'traffic policy instance'],
  [{ HealthCheckId: 'check-123' }, undefined],
  [{}, undefined],
];

it.each(blocks)('gives the edit block for %j', async (fields, block) => {
  expect(editBlock(await readSet({ ...simple, ...fields }))).toBe(block);
});

const apexCases: [Partial<ResourceRecordSet>, boolean][] = [
  [{ Type: 'NS' }, true],
  [{ Type: 'SOA' }, true],
  [{ Type: 'TXT' }, false],
  [{ Name: 'sub.example.test.', Type: 'NS' }, false],
  [{ Type: 'NS', SetIdentifier: 'route' }, false],
];

it.each(apexCases)('identifies the zone-owned records for %j', async (fields, own) => {
  expect(isZoneOwnRecord(await readSet({ ...simple, ...fields }), name)).toBe(own);
});

it('throws the refusal for the records operation', async () => {
  send.mockRejectedValueOnce({ Code: 'InvalidInput', message: 'Unknown cursor.', $metadata: { httpStatusCode: 400 } });
  await expect(read()).rejects.toMatchObject({
    failure: { kind: 'other', operation: 'ListResourceRecordSets', code: 'InvalidInput', message: 'Unknown cursor.' },
  });
});

it('rejects an aborted records read without a result', async () => {
  const controller = new AbortController();
  send.mockReturnValueOnce(new Promise(() => {}));
  const pending = read(undefined, controller.signal);
  expect(send.mock.calls[0]?.[1].abortSignal).toBe(controller.signal);
  controller.abort();
  await expect(pending).rejects.toBe(controller.signal.reason);
});
