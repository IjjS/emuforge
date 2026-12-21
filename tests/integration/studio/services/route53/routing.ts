import { randomUUID } from 'node:crypto';
import type {
  GeoLocationDetails,
  ListGeoLocationsRequest,
  HealthCheckConfig,
  ResourceRecordSet as SetRecord,
} from '@aws-sdk/client-route-53';
import { expect, type StudioCode } from '../../support/request-check';
import { create, reported, setKey, simple, type Given, type MadeZone } from './route53';
import { everyRecord, route53Api, type RecordRow } from './route53-requests';

const root = 'providers/aws/area/services/route53';
type Choices = typeof import('../../../../../studio/src/providers/aws/area/services/route53/record-choices');
type Form = typeof import('../../../../../studio/src/providers/aws/area/services/route53/record-form');
type Changes = typeof import('../../../../../studio/src/providers/aws/area/services/route53/record-changes-api');
type Dns = typeof import('../../../../../studio/src/providers/aws/area/services/route53/dns-answer-api');
type Client = typeof import('../../../../../studio/src/providers/aws/area/services/route53/client');

export const choices = (s: StudioCode) => s.load<Choices>(root + '/record-choices/index.ts');
export const dns = (s: StudioCode) => s.load<Dns>(root + '/dns-answer-api.ts');
export const client = (s: StudioCode) => s.load<Client>(root + '/client.ts');

export async function failureOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    if (error instanceof Error && 'failure' in error && error.failure) {
      return error.failure as Parameters<Changes['missingRecordChangeResource']>[0];
    }
    throw error;
  }
  throw new Error('Expected a refused request');
}

export async function geoCatalogue(g: Given) {
  const locations: GeoLocationDetails[] = [];
  let cursor: ListGeoLocationsRequest = {};
  for (let i = 0; i < 100; i++) {
    const page = await g.route53.listGeoLocations({ ...cursor, MaxItems: 40 });
    locations.push(...(page.GeoLocationDetailsList ?? []));
    if (!page.IsTruncated) return locations;
    const { NextContinentCode, NextCountryCode, NextSubdivisionCode } = page;
    cursor = {
      ...(NextContinentCode && { StartContinentCode: NextContinentCode }),
      ...(NextCountryCode && { StartCountryCode: NextCountryCode }),
      ...(NextSubdivisionCode && { StartSubdivisionCode: NextSubdivisionCode }),
    };
    if (!Object.keys(cursor).length) throw new Error('Truncated geography catalogue without a cursor');
  }
  throw new Error('Direct geography catalogue exceeded the page bound');
}

export async function checkFixture(g: Given, HealthCheckConfig: HealthCheckConfig) {
  const made = await g.route53.createHealthCheck({ CallerReference: randomUUID(), HealthCheckConfig });
  const id = reported(made.HealthCheck?.Id, 'health check');
  let held = true;
  async function remove() {
    if (held) await g.route53.deleteHealthCheck({ HealthCheckId: id });
    held = false;
  }
  g.removeAfterZones(remove);
  return { id, remove };
}

export async function collection(g: Given, suffix: string, count = 0) {
  const made = await g.route53.createCidrCollection({ Name: g.prefix + '-' + suffix, CallerReference: randomUUID() });
  const id = reported(made.Collection?.Id, 'collection');
  const locations = Array.from({ length: count }, (_, i) => ({
    LocationName: 'site' + i,
    CidrList: [`10.1.${i}.0/24`],
  }));
  async function change(Action: 'PUT' | 'DELETE_IF_EXISTS') {
    const batchSize = 40;
    for (let start = 0; start < locations.length; start += batchSize) {
      const batch = locations.slice(start, start + batchSize);
      await g.route53.changeCidrCollection({ Id: id, Changes: batch.map((item) => ({ ...item, Action })) });
    }
  }
  let held = true;
  async function remove() {
    if (!held) return;
    await change('DELETE_IF_EXISTS');
    await g.route53.deleteCidrCollection({ Id: id });
    held = false;
  }
  g.removeAfterZones(remove);
  await change('PUT');
  return { id, remove, locations };
}

export const address = (zone: MadeZone, label: string, ip = '192.0.2.12') =>
  simple(label + '.' + zone.name, 'A', 60, [ip]);
export const alias = (zone: MadeZone, label: string, target: MadeZone, evaluate: boolean): SetRecord => ({
  Name: label + '.' + zone.name,
  Type: 'A',
  AliasTarget: { DNSName: 'target.' + target.name, HostedZoneId: target.id, EvaluateTargetHealth: evaluate },
});
export async function targetZone(g: Given, label: string) {
  const zone = await g.zone(label);
  await g.change(zone.id, [create(address(zone, 'target'))]);
  return zone;
}

// Derive the screen inputs independently from the intended wire members.
function policy(set: SetRecord): ReturnType<Form['initialRecordDraft']>['routing'] {
  if (set.Weight !== undefined) return { kind: 'weighted', weight: String(set.Weight) };
  if (set.Region) return { kind: 'latency', region: set.Region };
  if (set.Failover) return { kind: 'failover', role: set.Failover };
  if (set.MultiValueAnswer) return { kind: 'multivalue' };
  if (set.CidrRoutingConfig)
    return {
      kind: 'cidr',
      collectionId: set.CidrRoutingConfig.CollectionId!,
      locationName: set.CidrRoutingConfig.LocationName!,
    };
  if (set.GeoLocation) {
    const { ContinentCode, CountryCode, SubdivisionCode } = set.GeoLocation;
    return {
      kind: 'geolocation',
      location: ContinentCode
        ? { kind: 'continent', continent: ContinentCode }
        : { kind: 'country', country: CountryCode!, subdivision: SubdivisionCode ?? '' },
    };
  }
  if (set.GeoProximityLocation) {
    const { Bias, Coordinates, LocalZoneGroup, AWSRegion } = set.GeoProximityLocation;
    return {
      kind: 'geoproximity',
      bias: Bias?.toString() ?? '',
      location: Coordinates
        ? { kind: 'coordinates', latitude: Coordinates.Latitude!, longitude: Coordinates.Longitude! }
        : LocalZoneGroup
          ? { kind: 'group', group: LocalZoneGroup }
          : { kind: 'region', region: AWSRegion! },
    };
  }
  return { kind: 'simple' };
}

function fields(set: SetRecord) {
  const a = set.AliasTarget;
  return {
    recordId: set.SetIdentifier ?? '',
    healthCheckId: set.HealthCheckId ?? '',
    routing: policy(set),
    ...(a
      ? {
          target: {
            kind: 'alias' as const,
            hostedZoneId: a.HostedZoneId!,
            dnsName: a.DNSName!,
            evaluateTargetHealth: a.EvaluateTargetHealth!,
          },
        }
      : {
          target: { kind: 'values' as const },
          ttl: String(set.TTL),
          value: set.ResourceRecords!.map((r) => r.Value).join('\n'),
        }),
  };
}

const ordered = (sets: SetRecord[]) => [...sets].sort((a, b) => setKey(a).localeCompare(setKey(b)));

export async function editor(s: StudioCode, g: Given, zone: MadeZone) {
  const api = await route53Api(s);
  const form = await s.load<Form>(root + '/record-form.ts');
  const changes = await s.load<Changes>(root + '/record-changes-api.ts');

  async function read(set: SetRecord) {
    const rows = (await everyRecord(api, s, zone.id, 10)).filter((row) => setKey(row.set) === setKey(set));
    expect(rows.map((row) => row.set)).toEqual([set]);
    const row = rows[0]!;
    expect(form.initialRecordDraft(row)).toMatchObject(fields(set));
    return row;
  }

  function build(set: SetRecord, row?: RecordRow) {
    const draft = { ...form.initialRecordDraft(row), ...fields(set) };
    if (!row) draft.name = set.Name!.slice(0, -zone.name.length - 1);
    expect(Object.values(form.recordDraftErrors(draft, row)).filter(Boolean)).toEqual([]);
    if (row) expect(form.recordDraftChanged(draft, row)).toBe(true);
    const result = form.recordDraftSet(draft, zone.name, row);
    expect(result).toEqual(set);
    return result;
  }

  async function save(set: SetRecord, row?: RecordRow, stored = set) {
    const before = await g.sets(zone.id);
    const result = await api.changeRecord(s.endpoint, zone.id, row ? 'UPSERT' : 'CREATE', build(set, row), s.signal);
    expect(result).toEqual({ kind: 'changed' });
    const others = before.filter((item) => setKey(item) !== setKey(set));
    expect(ordered(await g.sets(zone.id))).toEqual(ordered([...others, stored]));
    return read(stored);
  }

  async function refuse(
    set: SetRecord,
    kind: 'batch-refused' | 'missing-health-check' | 'missing-zone',
    row?: RecordRow,
  ) {
    const before = kind === 'missing-zone' ? [] : await g.sets(zone.id);
    const action = row ? 'UPSERT' : 'CREATE';
    const call = api.changeRecord(s.endpoint, zone.id, action, build(set, row), s.signal);
    const reason =
      kind === 'batch-refused' ? await call : changes.missingRecordChangeResource(await failureOf(call), zone.id);
    expect(reason?.kind).toBe(kind);
    if (kind === 'missing-zone') expect(reason).toMatchObject({ zoneId: zone.id });
    const direct = await g.refusalOf(kind, () => g.change(zone.id, [{ Action: action, ResourceRecordSet: set }]));
    expect(reason).toMatchObject({ failure: { message: direct } });
    if (kind === 'missing-zone') expect(await g.named(zone.name)).toEqual([]);
    else expect(ordered(await g.sets(zone.id))).toEqual(ordered(before));
  }
  return { save, read, refuse };
}
