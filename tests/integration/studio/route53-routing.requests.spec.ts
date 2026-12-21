import type { ResourceRecordSet, ResourceRecordSetRegion, TestDNSAnswerResponse } from '@aws-sdk/client-route-53';
import { expect, test } from './support/request-check';
import { create, reported, simple, type Given } from './services/route53/route53';
import { seeded } from './services/route53/route53-requests';
import {
  address,
  alias,
  checkFixture,
  choices,
  client,
  collection,
  dns,
  editor,
  failureOf,
  targetZone,
} from './services/route53/routing';

async function regions(g: Given) {
  const list = (await g.ec2.describeRegions({})).Regions!.map((r) => r.RegionName as ResourceRecordSetRegion);
  expect(new Set(list).size).toBeGreaterThan(1);
  return list;
}

async function geography(g: Given) {
  const locations = (await g.route53.listGeoLocations({})).GeoLocationDetailsList!;
  const ContinentCode = reported(locations.find((l) => l.ContinentCode && !l.CountryCode)?.ContinentCode, 'continent');
  const CountryCode = reported(
    locations.find((l) => l.CountryCode && l.CountryCode !== '*' && !l.SubdivisionCode)?.CountryCode,
    'country',
  );
  const subdivision = reported(
    locations.find((l) => l.SubdivisionCode && l.CountryCode),
    'subdivision',
  );
  return [
    { ContinentCode },
    { CountryCode },
    { CountryCode: subdivision.CountryCode, SubdivisionCode: subdivision.SubdivisionCode },
    { CountryCode: '*' },
  ];
}

test('studio.route53-request-alias-changes', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ac');
  const zone = await targetZone(g, 'here');
  const other = await targetZone(g, 'there');
  const { read, save } = await editor(studio, g, zone);
  const values = address(zone, 'values');
  await g.change(zone.id, [create(values)]);
  const first = await save(alias(zone, 'link', zone, false));
  await save(alias(zone, 'link', other, true), first);
  const converted = await save(alias(zone, 'values', zone, true), await read(values));
  await save(values, converted);
  const weighted = await save({ ...alias(zone, 'split', zone, true), SetIdentifier: 'one', Weight: 0 });
  await save({ ...alias(zone, 'split', other, false), SetIdentifier: 'one', Weight: 12 }, weighted);
});

test('studio.route53-request-routed-aliases', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'ra');
  const zone = await targetZone(g, 'here');
  const { save } = await editor(studio, g, zone);
  const Region = (await regions(g))[0]!;
  const cidr = await collection(ctx, g, 'alias', 1);
  const policies = [
    { Region },
    { GeoLocation: (await geography(g))[0]! },
    { GeoProximityLocation: { AWSRegion: Region, Bias: 4 } },
    { CidrRoutingConfig: { CollectionId: cidr.id, LocationName: cidr.locations[0]!.LocationName } },
  ];
  for (const [i, policy] of policies.entries()) {
    const set = (evaluate: boolean) => ({
      ...alias(zone, 'link' + i, zone, evaluate),
      SetIdentifier: 'one',
      ...policy,
    });
    await save(set(true), await save(set(false)));
  }
});

test('studio.route53-request-routing-changes', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rc');
  const zone = await targetZone(g, 'policy');
  const { save } = await editor(studio, g, zone);
  const [east, west] = await regions(g);
  const row = (label: string, ip?: string) => ({ ...address(zone, label, ip), SetIdentifier: 'route one' });
  const weighted = await save({ ...row('weighted'), Weight: 0 });
  const raised = await save({ ...row('weighted'), Weight: 40 }, weighted);
  await save({ ...row('weighted'), Region: east! }, raised);
  await save({ ...row('latency'), Region: west! }, await save({ ...row('latency'), Region: east! }));
  await save(
    { ...row('multi', '192.0.2.33'), MultiValueAnswer: true },
    await save({ ...row('multi'), MultiValueAnswer: true }),
  );
  const secondary = await save({ ...row('fail'), Failover: 'SECONDARY' });
  await save({ ...row('fail'), Failover: 'PRIMARY', HealthCheckId: await g.healthCheck() }, secondary);
  const primary = await save({ ...alias(zone, 'link', zone, true), SetIdentifier: 'one', Failover: 'PRIMARY' });
  await save({ ...alias(zone, 'link', zone, false), SetIdentifier: 'one', Failover: 'SECONDARY' }, primary);
});

test('studio.route53-request-geographic-changes', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'gc');
  const zone = await g.zone('geo');
  const { save } = await editor(studio, g, zone);
  const geo = await geography(g);
  for (const [i, GeoLocation] of geo.entries()) {
    const base = { ...address(zone, 'geo' + i), SetIdentifier: 'one' };
    await save({ ...base, GeoLocation: geo[(i + 1) % geo.length]! }, await save({ ...base, GeoLocation }));
  }
  const AWSRegion = (await regions(g))[0]!;
  const LocalZoneGroup = reported(
    (await g.ec2.describeAvailabilityZones({ AllAvailabilityZones: true })).AvailabilityZones?.find(
      (z) => z.ZoneType === 'local-zone',
    )?.GroupName,
    'local group',
  );
  const proximity = [
    { AWSRegion },
    { LocalZoneGroup, Bias: 0 },
    { Coordinates: { Latitude: '37.77', Longitude: '-122.42' }, Bias: -12 },
    { AWSRegion, Bias: 9 },
  ];
  const control = { ...address(zone, 'control'), SetIdentifier: 'one', GeoProximityLocation: { AWSRegion } };
  await g.change(zone.id, [create(control)]);
  const defaultBias = reported(
    (await g.sets(zone.id)).find((r) => r.Name === control.Name)?.GeoProximityLocation?.Bias,
    'default bias',
  );
  for (const i of proximity.keys()) {
    const set = (j: number, stored = false) => ({
      ...address(zone, 'near' + i),
      SetIdentifier: 'one',
      GeoProximityLocation: stored && j === 0 ? { AWSRegion, Bias: defaultBias } : proximity[j]!,
    });
    const first = await save(set(i), undefined, set(i, true));
    const next = (i + 1) % proximity.length;
    await save(set(next), first, set(next, true));
  }
});

test('studio.route53-request-cidr-changes', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'cc');
  const zone = await g.zone('cidr');
  const { save } = await editor(studio, g, zone);
  const a = await collection(ctx, g, 'one', 1);
  const b = await collection(ctx, g, 'two', 2);
  for (const [label, start, end] of [
    ['named', a.locations[0]!.LocationName, '*'],
    ['default', '*', b.locations[1]!.LocationName],
  ] as const) {
    const set = (CollectionId: string, LocationName: string) => ({
      ...address(zone, label),
      SetIdentifier: 'one',
      CidrRoutingConfig: { CollectionId, LocationName },
    });
    await save(set(b.id, end), await save(set(a.id, start)));
  }
});

test('studio.route53-request-health-changes', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'hc');
  const zone = await targetZone(g, 'health');
  const { read, save } = await editor(studio, g, zone);
  const a = await g.healthCheck(),
    b = await g.healthCheck();
  for (const set of [
    address(zone, 'simple'),
    alias(zone, 'link', zone, false),
    { ...address(zone, 'weighted'), SetIdentifier: 'one', Weight: 0 },
  ]) {
    const first = await save({ ...set, HealthCheckId: a });
    await save(set, await save({ ...set, HealthCheckId: b }, first));
  }
  const unchecked = address(zone, 'target');
  await save({ ...unchecked, HealthCheckId: a }, await read(unchecked));
});

test('studio.route53-request-record-loss', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'rloss');
  const zone = await targetZone(g, 'loss');
  const { read, refuse } = await editor(studio, g, zone);
  const sibling = { ...address(zone, 'split'), Weight: 10, SetIdentifier: 'one' };
  await g.change(zone.id, [create(sibling), create({ ...sibling, SetIdentifier: 'two' })]);
  const row = await read(sibling);
  const api = await choices(studio);
  const targets = api.targetRecordSource(studio.endpoint, zone.id, 'A');
  const link = alias(zone, 'lost', zone, false);
  expect((await api.readChoiceMembership(targets, link.AliasTarget!.DNSName!, studio.signal)).kind).toBe('present');
  await g.change(zone.id, [{ Action: 'DELETE', ResourceRecordSet: address(zone, 'target') }]);
  await refuse(link, 'batch-refused');
  await refuse(
    { ...address(zone, 'split'), SetIdentifier: 'one', Region: (await regions(g))[0]! },
    'batch-refused',
    row,
  );
  const check = await checkFixture(ctx, g, { Type: 'TCP', IPAddress: '192.0.2.14', Port: 80 });
  await check.remove();
  await refuse({ ...address(zone, 'missing'), HealthCheckId: check.id }, 'missing-health-check');
  await refuse({ ...sibling, HealthCheckId: check.id }, 'missing-health-check', row);
  const gone = await g.zone('gone');
  await g.deleteZone(gone.id);
  await (await editor(studio, g, gone)).refuse(address(gone, 'missing'), 'missing-zone');
});

test('studio.route53-request-test-dns-answer', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'dns');
  const zone = await targetZone(g, 'answers');
  const weighted = { ...address(zone, 'split'), SetIdentifier: 'one', Weight: 10 };
  await g.change(zone.id, [
    create(simple(zone.name, 'A', 60, ['192.0.2.32'])),
    create(address(zone, '*.wild')),
    create(alias(zone, 'link', zone, false)),
    create(weighted),
    create({ ...weighted, SetIdentifier: 'two', ResourceRecords: [{ Value: '192.0.2.44' }] }),
  ]);
  const api = await dns(studio);
  // Observe each SDK result before Studio projects it. A second query may return different data.
  const sdk = (await client(studio)).route53Client(studio.endpoint);
  const answers: TestDNSAnswerResponse[] = [];
  sdk.middlewareStack.add(
    (next) => async (args) => {
      const result = await next(args);
      answers.push(structuredClone(result.output) as TestDNSAnswerResponse);
      return result;
    },
    { step: 'initialize', name: 'observeDnsAnswer' },
  );
  for (const [prefix, type, empty] of [
    ['', 'A', false],
    ['target.', 'A', false],
    ['hit.wild.', 'A', false],
    ['link.', 'A', false],
    ['split.', 'A', false],
    ['target.', 'AAAA', true],
    ['absent.', 'A', true],
  ] as const) {
    for (let ask = 0; ask < 2; ask++) {
      const name = prefix + zone.name;
      const answer = await api.testDnsAnswer(studio.endpoint, zone.id, name, type, studio.signal);
      expect(answers).toHaveLength(1);
      const { RecordName, RecordType, Nameserver, Protocol, ResponseCode, RecordData } = answers.shift()!;
      expect(answer).toEqual({ RecordName, RecordType, Nameserver, Protocol, ResponseCode, RecordData });
      expect([RecordName, RecordType]).toEqual([name, type]);
      expect(ResponseCode).toBeTruthy();
      expect((RecordData ?? []).length === 0).toBe(empty);
    }
  }
  const gone = await g.zone('gone');
  await g.deleteZone(gone.id);
  const failure = await failureOf(api.testDnsAnswer(studio.endpoint, gone.id, gone.name, 'A', studio.signal));
  expect(api.isMissingDnsAnswerZone(failure)).toBe(true);
  expect(failure.message).toBe(
    await g.refusalOf('missing DNS zone', () =>
      g.route53.testDNSAnswer({ HostedZoneId: gone.id, RecordName: gone.name, RecordType: 'A' }),
    ),
  );
});
