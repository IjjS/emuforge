import type { CidrCollection, HealthCheck, GeoLocationDetails } from '@aws-sdk/client-route-53';
import { expect, test, type StudioCode } from './support/request-check';
import { create, reported, simple, zoneIdOf } from './services/route53/route53';
import { seeded } from './services/route53/route53-requests';
import { address, choices, checkFixture, collection, failureOf, geoCatalogue } from './services/route53/routing';

type Page<T> = { items: readonly T[]; next?: string; readNext?: (signal: AbortSignal) => Promise<Page<T>> };
type Source<T> = {
  read: (e: string, text: string, token: string | undefined, signal: AbortSignal) => Promise<Page<T>>;
};

async function all<T>(studio: StudioCode, source: Source<T>, paged = false) {
  const read = (token?: string) => source.read(studio.endpoint, '', token, studio.signal);
  let page = await read();
  if (paged) expect(page.next).toBeTruthy();
  const items = [...page.items];
  for (let n = 0; page.next !== undefined; n++) {
    expect(n).toBeLessThan(50);
    page = await (page.readNext?.(studio.signal) ?? read(page.next));
    items.push(...page.items);
  }
  return items;
}
const sorted = <T>(list: T[]) => list.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

test('studio.route53-request-target-choices', async ({ ctx, studio }) => {
  test.setTimeout(180000);
  const g = seeded(ctx, 'tz');
  const api = await choices(studio);
  const gone = await g.zone('gone');
  await g.deleteZone(gone.id);
  const held = await g.zone('private', { vpcId: (await g.defaultVpc()).VpcId });
  for (let i = 0; i < 100; i++) await g.zone('z' + i);
  const source = api.targetZoneSource(studio.endpoint);
  const zones = (await all(studio, source, true)).filter((z) => z.name.startsWith(g.prefix));
  const direct = (await g.zones()).filter((z) => z.Name?.startsWith(g.prefix));
  expect(direct).toHaveLength(101);
  expect(sorted(zones.map((z) => ({ id: z.id, name: z.name, private: z.private })))).toEqual(
    sorted(direct.map((z) => ({ id: zoneIdOf(z.Id!), name: z.Name, private: z.Config?.PrivateZone === true }))),
  );
  expect(
    await api.readChoiceMembership(source, '/hostedzone/' + held.id, studio.signal, api.sameHostedZoneId),
  ).toMatchObject({ kind: 'present', item: { id: held.id, private: true } });
  expect(await api.readChoiceMembership(source, gone.id, studio.signal, api.sameHostedZoneId)).toEqual({
    kind: 'absent',
  });
});

test('studio.route53-request-target-records', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'tr');
  const api = await choices(studio);
  const zone = await g.zone('records');
  const row = address(zone, 'shared');
  for (let i = 0; i < 3; i++)
    await g.change(
      zone.id,
      Array.from({ length: 40 }, (_, j) => create({ ...row, SetIdentifier: 'id' + (40 * i + j), Weight: 1 })),
    );
  await g.change(zone.id, [create(simple('other.' + zone.name, 'TXT', 60, ['"text"'])), create(address(zone, 'z'))]);
  const source = api.targetRecordSource(studio.endpoint, '/hostedzone/' + zone.id, 'A');
  const direct = await g.route53.listResourceRecordSets({ HostedZoneId: zone.id, MaxItems: 100 });
  expect(direct.NextRecordIdentifier).toBeTruthy();
  const first = await source.read(studio.endpoint, '', undefined, studio.signal);
  expect(JSON.parse(first.next!)).toEqual({
    StartRecordName: direct.NextRecordName,
    StartRecordType: direct.NextRecordType,
    StartRecordIdentifier: direct.NextRecordIdentifier,
  });
  const names = new Set((await g.sets(zone.id)).filter((r) => r.Type === 'A').map((r) => r.Name));
  expect(sorted(await all(studio, source, true))).toEqual(sorted([...names].map((name) => ({ name, type: 'A' }))));
  expect(
    await api.readChoiceMembership(
      source,
      row.Name!.toUpperCase().replace(/\.$/, ''),
      studio.signal,
      api.sameRecordName,
    ),
  ).toMatchObject({ kind: 'present', item: { name: row.Name } });
  expect(await api.readChoiceMembership(source, 'other.' + zone.name, studio.signal, api.sameRecordName)).toEqual({
    kind: 'absent',
  });
  const gone = await g.zone('gone');
  await g.deleteZone(gone.id);
  const missing = api.targetRecordSource(studio.endpoint, gone.id, 'A');
  expect(api.missingChoiceResource(await failureOf(all(studio, missing)))).toBe('hosted-zone');
});

test('studio.route53-request-health-choices', async ({ ctx, studio }) => {
  test.setTimeout(180000);
  const g = seeded(ctx, 'hl');
  const api = await choices(studio);
  const gone = await checkFixture(g, { Type: 'TCP', IPAddress: '3fff::1', Port: 80, Disabled: true });
  await gone.remove();
  const ids = new Set<string>();
  for (let i = 0; i < 100; i++) ids.add(await g.healthCheck());
  const domain = await checkFixture(g, {
    Type: 'HTTPS',
    FullyQualifiedDomainName: g.zoneName('endpoint'),
    Port: 443,
    ResourcePath: '/',
  });
  ids.add(domain.id);
  ids.add((await checkFixture(g, { Type: 'CALCULATED', ChildHealthChecks: [domain.id], HealthThreshold: 1 })).id);
  const direct: HealthCheck[] = [];
  let Marker: string | undefined;
  do {
    const page = await g.route53.listHealthChecks({ Marker, MaxItems: 100 });
    direct.push(...(page.HealthChecks ?? []));
    Marker = page.NextMarker;
  } while (Marker);
  const expected = direct
    .filter((h) => ids.has(h.Id!))
    .map(({ Id, HealthCheckConfig: c }) => ({
      id: Id,
      type: c?.Type,
      address: c?.IPAddress,
      domain: c?.FullyQualifiedDomainName,
      port: c?.Port,
    }));
  expect(expected).toHaveLength(ids.size);
  const source = api.healthCheckSource(studio.endpoint);
  const results = (await all(studio, source, true)).filter((h) => ids.has(h.id));
  const byId = (a: { id?: string }, b: { id?: string }) => a.id!.localeCompare(b.id!);
  expect(results.sort(byId)).toEqual(expected.sort(byId));
  expect(await api.readChoiceMembership(source, gone.id, studio.signal)).toEqual({ kind: 'absent' });
});

test('studio.route53-request-geo-choices', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'geo');
  const api = await choices(studio);
  const locations = await geoCatalogue(g);
  const continent = (l: GeoLocationDetails) => !!l.ContinentCode && !l.CountryCode;
  const country = (l: GeoLocationDetails) => !!l.CountryCode && !l.SubdivisionCode;
  const subdivision = (l: GeoLocationDetails) => !!l.SubdivisionCode;
  // Request a page ending just before each kind of cursor and follow the returned token.
  for (const matches of [continent, country, subdivision]) {
    const size = locations.findIndex((l, i) => i > 0 && matches(l));
    expect(size).toBeGreaterThan(0);
    const first = await api.listGeoLocations(studio.endpoint, undefined, studio.signal, size);
    expect(first.items).toEqual(locations.slice(0, size));
    expect(first.next).toBeTruthy();
    const rest = await api.listGeoLocations(studio.endpoint, first.next, studio.signal);
    expect(rest.items).toEqual(locations.slice(size, size + 100));
  }
  const continents = await all(studio, api.continentSource(studio.endpoint));
  expect(sorted(continents)).toEqual(
    sorted(locations.filter(continent).map((l) => ({ code: l.ContinentCode, name: l.ContinentName }))),
  );
  const countries = await all(studio, api.countrySource(studio.endpoint));
  expect(countries.filter((c) => c.code === '*')).toEqual([{ code: '*', name: 'Default' }]);
  expect(sorted(countries.filter((c) => c.code !== '*'))).toEqual(
    sorted(
      locations
        .filter((l) => country(l) && l.CountryCode !== '*')
        .map((l) => ({ code: l.CountryCode, name: l.CountryName })),
    ),
  );
  const parents = new Set(locations.filter(subdivision).map((l) => l.CountryCode!));
  expect(parents.size).toBeGreaterThan(1);
  for (const parent of parents) {
    const subs = await all(studio, api.subdivisionSource(studio.endpoint, parent));
    expect(sorted(subs)).toEqual(
      sorted(
        locations
          .filter((l) => subdivision(l) && l.CountryCode === parent)
          .map((l) => ({ code: l.SubdivisionCode, name: l.SubdivisionName })),
      ),
    );
  }
});

test('studio.route53-request-cidr-choices', async ({ ctx, studio }) => {
  test.setTimeout(180000);
  const g = seeded(ctx, 'cl');
  const api = await choices(studio);
  const gone = await collection(g, 'gone');
  await gone.remove();
  const held = await collection(g, 'sites', 101);
  await collection(g, 'empty');
  await collection(g, 'other', 1);
  const direct: CidrCollection[] = [];
  let NextToken: string | undefined;
  do {
    const page = await g.route53.listCidrCollections({ NextToken, MaxResults: 100 });
    direct.push(...(page.CidrCollections ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  const expected = direct
    .filter((c) => c.Name?.startsWith(g.prefix))
    .map((c) => ({ id: c.Id, name: c.Name, version: c.Version }));
  expect(expected).toHaveLength(3);
  // Exercise the request's page-size parameter within the account's collection quota.
  const listed: CidrCollection[] = [];
  let token: string | undefined;
  do {
    const page = await api.listCidrCollections(studio.endpoint, token, studio.signal, 2);
    if (token === undefined) expect(page.next).toBeTruthy();
    listed.push(...page.items);
    token = page.next;
  } while (token);
  const mine = listed.filter((c) => c.Name?.startsWith(g.prefix));
  expect(sorted(mine.map((c) => ({ id: c.Id, name: c.Name, version: c.Version })))).toEqual(sorted(expected));
  const source = api.cidrCollectionSource(studio.endpoint);
  expect(sorted((await all(studio, source)).filter((c) => c.name?.startsWith(g.prefix)))).toEqual(sorted(expected));
  expect(await api.readChoiceMembership(source, held.id, studio.signal)).toMatchObject({
    kind: 'present',
    item: { id: held.id },
  });
  expect(await api.readChoiceMembership(source, gone.id, studio.signal)).toEqual({ kind: 'absent' });
});

test('studio.route53-request-location-choices', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'loc');
  const api = await choices(studio);
  const held = await collection(g, 'held', 101);
  const empty = await collection(g, 'empty');
  const gone = await collection(g, 'gone');
  await gone.remove();
  const source = api.cidrLocationSource(studio.endpoint, held.id);
  const names: string[] = [];
  let NextToken: string | undefined;
  do {
    const page = await g.route53.listCidrLocations({ CollectionId: held.id, NextToken, MaxResults: 40 });
    names.push(...(page.CidrLocations ?? []).map((l) => l.LocationName!));
    NextToken = page.NextToken;
  } while (NextToken);
  expect(names).toHaveLength(held.locations.length);
  expect((await all(studio, source, true)).sort()).toEqual(names.sort());
  expect(await api.readChoiceMembership(source, names[0]!, studio.signal)).toEqual({ kind: 'present', item: names[0] });
  expect(await api.readChoiceMembership(source, 'removed', studio.signal)).toEqual({ kind: 'absent' });
  expect(await all(studio, api.cidrLocationSource(studio.endpoint, empty.id))).toEqual([]);
  expect(
    api.missingChoiceResource(await failureOf(all(studio, api.cidrLocationSource(studio.endpoint, gone.id)))),
  ).toBe('cidr-collection');
});

test('studio.route53-request-routing-regions', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'reg');
  const api = await choices(studio);
  const defaults = (await g.ec2.describeRegions({})).Regions!;
  const expected = (await g.ec2.describeRegions({ AllRegions: true })).Regions!.map((r) => ({
    name: r.RegionName,
    optInStatus: r.OptInStatus,
  }));
  const extra = reported(
    expected.find((r) => !defaults.some((d) => d.RegionName === r.name)),
    'opt-in region',
  );
  const source = api.routingRegionSource(studio.endpoint);
  expect(sorted(await all(studio, source))).toEqual(sorted(expected));
  expect(await api.readChoiceMembership(source, extra.name!, studio.signal)).toEqual({ kind: 'present', item: extra });
  expect(await api.readChoiceMembership(source, g.prefix, studio.signal)).toEqual({ kind: 'absent' });
});

test('studio.route53-request-local-zone-groups', async ({ ctx, studio }) => {
  const g = seeded(ctx, 'lzg');
  const api = await choices(studio);
  const local = (await g.ec2.describeAvailabilityZones({ AllAvailabilityZones: true })).AvailabilityZones!.filter(
    (z) => z.ZoneType === 'local-zone',
  );
  const expected = [...new Set(local.map((z) => z.GroupName!))].map((name) => ({
    name,
    zones: [...new Set(local.filter((z) => z.GroupName === name).map((z) => z.ZoneName!))].sort(),
  }));
  const source = api.localZoneGroupSource(studio.endpoint);
  const actual = await all(studio, source);
  expect(sorted(actual.map((g) => ({ name: g.name, zones: [...g.zones].sort() })))).toEqual(sorted(expected));
  const group = reported(expected[0], 'local zone group');
  expect(await api.readChoiceMembership(source, group.name, studio.signal)).toMatchObject({
    kind: 'present',
    item: { name: group.name },
  });
  expect(await api.readChoiceMembership(source, g.prefix, studio.signal)).toEqual({ kind: 'absent' });
});
