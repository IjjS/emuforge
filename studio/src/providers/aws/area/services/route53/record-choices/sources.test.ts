import { DescribeAvailabilityZonesCommand, DescribeRegionsCommand, EC2Client } from '@aws-sdk/client-ec2';
import {
  ListCidrCollectionsCommand,
  ListCidrLocationsCommand,
  ListGeoLocationsCommand,
  ListHealthChecksCommand,
  ListHostedZonesCommand,
  ListResourceRecordSetsCommand,
  Route53Client,
} from '@aws-sdk/client-route-53';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { refusalMessage, RequestError } from '../../../../../../lib/aws/request';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import {
  cidrCollectionSource,
  cidrLocationSource,
  continentSource,
  countrySource,
  healthCheckSource,
  listGeoLocations,
  localZoneGroupSource,
  missingChoiceResource,
  readChoiceMembership,
  routingRegionSource,
  sameHostedZoneId,
  sameRecordName,
  subdivisionSource,
  targetRecordSource,
  targetZoneSource,
} from './index';

const endpoint = 'http://127.0.0.1:8311';
const anotherEndpoint = 'http://127.0.0.1:8312';
const signal = new AbortController().signal;

type Route53Command =
  | ListHostedZonesCommand
  | ListResourceRecordSetsCommand
  | ListHealthChecksCommand
  | ListGeoLocationsCommand
  | ListCidrCollectionsCommand
  | ListCidrLocationsCommand;
type Ec2Command = DescribeRegionsCommand | DescribeAvailabilityZonesCommand;

function route53Mock() {
  return vi.spyOn(
    Route53Client.prototype as {
      send: (command: Route53Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  );
}

function ec2Mock() {
  return vi.spyOn(
    EC2Client.prototype as {
      send: (command: Ec2Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  );
}

let route53: ReturnType<typeof route53Mock>;
let ec2: ReturnType<typeof ec2Mock>;

beforeEach(() => {
  route53 = route53Mock().mockResolvedValue({});
  ec2 = ec2Mock().mockResolvedValue({});
});
afterEach(() => vi.restoreAllMocks());

function open<T>(source: ChoiceSource<T>) {
  expect(source.readAgainOnOpen).toBe(true);
  if (source.endpoint === undefined) throw new Error('Expected an engine endpoint.');
  return source.read(source.endpoint, '', undefined, signal);
}

async function options<T>(source: ChoiceSource<T>) {
  return (await open(source)).items.map(source.optionOf);
}

type Page<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

function nextPage<T>(source: ChoiceSource<T>, page: Page<T>) {
  expect(page.next).toBeDefined();
  if (source.endpoint === undefined) throw new Error('Expected an engine endpoint.');
  return page.readNext?.(signal) ?? source.read(source.endpoint, '', page.next, signal);
}

function sdkRefusal(code: string, httpStatusCode: number, message?: string) {
  return { name: code, $fault: 'client', $metadata: { httpStatusCode }, message };
}

function recordPage(name: string, items: unknown[], identifier?: string) {
  return {
    ResourceRecordSets: items,
    IsTruncated: true,
    NextRecordName: name,
    NextRecordType: 'A',
    ...(identifier === undefined ? {} : { NextRecordIdentifier: identifier }),
  };
}

it('reads fresh choices for each opening, using the active engine client', async () => {
  async function readAll(at: string, version: string) {
    route53
      .mockResolvedValueOnce({ HostedZones: [{ Id: `/hostedzone/Z${version}`, Name: `${version}.test.` }] })
      .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: `${version}.test.`, Type: 'A' }] })
      .mockResolvedValueOnce({ HealthChecks: [{ Id: `check-${version}` }] })
      .mockResolvedValueOnce({ GeoLocationDetailsList: [{ ContinentCode: `continent-${version}` }] })
      .mockResolvedValueOnce({ GeoLocationDetailsList: [{ CountryCode: `country-${version}` }] })
      .mockResolvedValueOnce({ GeoLocationDetailsList: [{ CountryCode: 'US', SubdivisionCode: version }] })
      .mockResolvedValueOnce({ CidrCollections: [{ Id: `collection-${version}` }] })
      .mockResolvedValueOnce({ CidrLocations: [{ LocationName: `location-${version}` }] });
    ec2
      .mockResolvedValueOnce({ Regions: [{ RegionName: `region-${version}` }] })
      .mockResolvedValueOnce({ AvailabilityZones: [{ ZoneType: 'local-zone', GroupName: `group-${version}` }] });

    const pages = [
      await options(targetZoneSource(at)),
      await options(targetRecordSource(at, 'Z1', 'A')),
      await options(healthCheckSource(at)),
      await options(continentSource(at)),
      await options(countrySource(at)),
      await options(subdivisionSource(at, 'US')),
      await options(cidrCollectionSource(at)),
      await options(cidrLocationSource(at, 'collection')),
      await options(routingRegionSource(at)),
      await options(localZoneGroupSource(at)),
    ];
    expect(pages.map((page) => page.map(({ value }) => value))).toStrictEqual([
      [`Z${version}`],
      [`${version}.test.`],
      [`check-${version}`],
      [`continent-${version}`],
      ['*', `country-${version}`],
      [version],
      [`collection-${version}`],
      [`location-${version}`],
      [`region-${version}`],
      [`group-${version}`],
    ]);
    const routeClient = route53.mock.contexts.at(-1) as Route53Client;
    const ec2Client = ec2.mock.contexts.at(-1) as EC2Client;
    await expect(routeClient.config.endpoint?.()).resolves.toMatchObject({
      hostname: '127.0.0.1',
      port: Number(new URL(at).port),
    });
    await expect(ec2Client.config.endpoint?.()).resolves.toMatchObject({
      hostname: '127.0.0.1',
      port: Number(new URL(at).port),
    });
    expect(route53.mock.contexts.slice(-8).every((client) => client === routeClient)).toBe(true);
    expect(ec2.mock.contexts.slice(-2).every((client) => client === ec2Client)).toBe(true);
  }

  await readAll(endpoint, 'first');
  await readAll(endpoint, 'updated');
  await readAll(anotherEndpoint, 'switched');
  expect(route53.mock.calls).toHaveLength(24);
  expect(ec2.mock.calls).toHaveLength(6);
});

it('advances by returned zone and check markers and describes only the available details', async () => {
  route53
    .mockResolvedValueOnce({
      HostedZones: [{ Id: '/hostedzone/Z1', Name: 'shared.test.' }],
      IsTruncated: true,
      NextMarker: 'zone-more',
    })
    .mockResolvedValueOnce({
      HostedZones: [{ Id: '/hostedzone/Z2', Name: 'shared.test.', Config: { PrivateZone: true } }],
    })
    .mockResolvedValueOnce({
      HealthChecks: [
        { Id: 'address', HealthCheckConfig: { Type: 'TCP', IPAddress: '192.0.2.1', Port: 443 } },
        { Id: 'domain', HealthCheckConfig: { Type: 'HTTPS', FullyQualifiedDomainName: 'check.test.' } },
      ],
      IsTruncated: true,
      NextMarker: 'check-more',
    })
    .mockResolvedValueOnce({
      HealthChecks: [
        { Id: 'computed', HealthCheckConfig: { Type: 'CALCULATED' } },
        { Id: 'bare' },
        { HealthCheckConfig: { Type: 'TCP' } },
      ],
    });

  const zones = targetZoneSource(endpoint);
  const firstZones = await open(zones);
  const nextZones = await nextPage(zones, firstZones);
  expect([...firstZones.items, ...nextZones.items].map(zones.optionOf)).toStrictEqual([
    { value: 'Z1', label: 'shared.test.', description: 'Z1 · Public hosted zone' },
    { value: 'Z2', label: 'shared.test.', description: 'Z2 · Private hosted zone' },
  ]);

  const checks = healthCheckSource(endpoint);
  const firstChecks = await open(checks);
  const nextChecks = await nextPage(checks, firstChecks);
  expect([...firstChecks.items, ...nextChecks.items].map(checks.optionOf)).toStrictEqual([
    { value: 'address', label: 'address', description: 'TCP · 192.0.2.1 · Port 443' },
    { value: 'domain', label: 'domain', description: 'HTTPS · check.test.' },
    { value: 'computed', label: 'computed', description: 'CALCULATED' },
    { value: 'bare', label: 'bare' },
  ]);

  expect(route53.mock.calls.map(([command]) => [command.constructor, command.input])).toStrictEqual([
    [ListHostedZonesCommand, { MaxItems: 100 }],
    [ListHostedZonesCommand, { MaxItems: 100, Marker: 'zone-more' }],
    [ListHealthChecksCommand, { MaxItems: 100 }],
    [ListHealthChecksCommand, { MaxItems: 100, Marker: 'check-more' }],
  ]);
});

it('keeps the full record cursor and reaches a match after two filtered or duplicate-only pages', async () => {
  route53
    .mockResolvedValueOnce(
      recordPage(
        'same.test.',
        [
          { Name: 'same.test.', Type: 'A', SetIdentifier: 'red' },
          { Name: 'same.test.', Type: 'A', SetIdentifier: 'green' },
        ],
        'blue',
      ),
    )
    .mockResolvedValueOnce(recordPage('different.test.', [{ Name: 'different.test.', Type: 'AAAA' }]))
    .mockResolvedValueOnce(recordPage('last.test.', [{ Name: 'SAME.test', Type: 'A', SetIdentifier: 'blue' }], 'last'))
    .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: 'last.test.', Type: 'A' }] });

  const source = targetRecordSource(endpoint, '/hostedzone/Z1', 'A');
  const first = await open(source);
  const next = await nextPage(source, first);
  expect(first.items.map(source.optionOf)).toStrictEqual([
    { value: 'same.test.', label: 'same.test.', description: 'A' },
  ]);
  expect(next.items).toStrictEqual([{ name: 'last.test.', type: 'A' }]);
  expect(next.next).toBeUndefined();
  expect(
    route53.mock.calls.map(([command, args]) => [command.constructor, command.input, args.abortSignal]),
  ).toStrictEqual([
    [ListResourceRecordSetsCommand, { HostedZoneId: 'Z1', MaxItems: 100 }, signal],
    [
      ListResourceRecordSetsCommand,
      {
        HostedZoneId: 'Z1',
        MaxItems: 100,
        StartRecordName: 'same.test.',
        StartRecordType: 'A',
        StartRecordIdentifier: 'blue',
      },
      signal,
    ],
    [
      ListResourceRecordSetsCommand,
      { HostedZoneId: 'Z1', MaxItems: 100, StartRecordName: 'different.test.', StartRecordType: 'A' },
      signal,
    ],
    [
      ListResourceRecordSetsCommand,
      {
        HostedZoneId: 'Z1',
        MaxItems: 100,
        StartRecordName: 'last.test.',
        StartRecordType: 'A',
        StartRecordIdentifier: 'last',
      },
      signal,
    ],
  ]);

  const differentType = targetRecordSource(endpoint, 'Z1', 'AAAA');
  const differentZone = targetRecordSource(endpoint, 'Z2', 'A');
  expect(differentType.key).not.toEqual(source.key);
  expect(differentZone.key).not.toEqual(source.key);
  expect(targetRecordSource(anotherEndpoint, 'Z1', 'A').endpoint).toBe(anotherEndpoint);
  route53
    .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: 'same.test.', Type: 'AAAA' }] })
    .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: 'zone-two.test.', Type: 'A' }] })
    .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: 'same.test.', Type: 'A' }] });
  expect((await open(differentType)).items).toStrictEqual([{ name: 'same.test.', type: 'AAAA' }]);
  expect((await open(differentZone)).items).toStrictEqual([{ name: 'zone-two.test.', type: 'A' }]);
  expect((await open(source)).items).toStrictEqual([{ name: 'same.test.', type: 'A' }]);
  expect(route53.mock.calls.at(-2)?.[0].input).toMatchObject({ HostedZoneId: 'Z2' });
});

it('distinguishes exhaustion from a failed record continuation', async () => {
  const filtered = recordPage('more.test.', [{ Name: 'skip.test.', Type: 'AAAA' }]);
  route53
    .mockResolvedValueOnce(filtered)
    .mockResolvedValueOnce({ ResourceRecordSets: [{ Name: 'more.test.', Type: 'AAAA' }] })
    .mockResolvedValueOnce(filtered)
    .mockRejectedValueOnce(sdkRefusal('NoSuchHostedZone', 404, 'Zone was deleted.'));
  const source = targetRecordSource(endpoint, 'Z1', 'A');
  await expect(open(source)).resolves.toStrictEqual({ items: [] });
  try {
    await open(source);
    throw new Error('Expected a missing zone error.');
  } catch (error) {
    expect(error).toBeInstanceOf(RequestError);
    if (!(error instanceof RequestError)) throw error;
    expect(missingChoiceResource(error.failure)).toBe('hosted-zone');
    expect(refusalMessage(error.failure)).toBe('Zone was deleted.');
  }
});

it('forwards exactly the returned geography cursor members', async () => {
  route53
    .mockResolvedValueOnce({ IsTruncated: true, NextContinentCode: 'AF' })
    .mockResolvedValueOnce({ IsTruncated: true, NextCountryCode: 'US' })
    .mockResolvedValueOnce({ IsTruncated: true, NextCountryCode: 'US', NextSubdivisionCode: 'CA' })
    .mockResolvedValueOnce({ IsTruncated: false, NextCountryCode: 'unused' });

  let page = await listGeoLocations(endpoint, undefined, signal, 2);
  for (let index = 0; index < 3; index += 1) {
    expect(page.next).toBeDefined();
    page = await listGeoLocations(endpoint, page.next, signal, 2);
  }
  expect(page).toStrictEqual({ items: [] });
  expect(route53.mock.calls.map(([command]) => [command.constructor, command.input])).toStrictEqual([
    [ListGeoLocationsCommand, { MaxItems: 2 }],
    [ListGeoLocationsCommand, { MaxItems: 2, StartContinentCode: 'AF' }],
    [ListGeoLocationsCommand, { MaxItems: 2, StartCountryCode: 'US' }],
    [ListGeoLocationsCommand, { MaxItems: 2, StartCountryCode: 'US', StartSubdivisionCode: 'CA' }],
  ]);
});

it('projects separate geography levels across pages, with one default and only the chosen country’s children', async () => {
  const first = {
    GeoLocationDetailsList: [
      { CountryCode: '*', CountryName: 'Default' },
      { CountryCode: 'US', CountryName: 'United States' },
      { CountryCode: 'CA' },
    ],
    IsTruncated: true,
    NextCountryCode: 'US',
    NextSubdivisionCode: 'CA',
  };
  const second = {
    GeoLocationDetailsList: [
      { CountryCode: 'US', SubdivisionCode: 'CA', SubdivisionName: 'California' },
      { CountryCode: 'UA', SubdivisionCode: '43', SubdivisionName: 'Crimea' },
      { CountryCode: 'CA', SubdivisionCode: 'BC', SubdivisionName: 'British Columbia' },
    ],
    IsTruncated: true,
    NextContinentCode: 'NA',
  };
  const third = {
    GeoLocationDetailsList: [{ ContinentCode: 'NA', ContinentName: 'North America' }, { CountryCode: '*' }],
  };
  route53.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(third);
  expect(await options(continentSource(endpoint))).toStrictEqual([
    { value: 'NA', label: 'NA', description: 'North America' },
  ]);

  route53.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(third);
  const country = countrySource(endpoint);
  const countryPage = await open(country);
  const lastCountries = await nextPage(country, countryPage);
  expect([...countryPage.items, ...lastCountries.items].map(country.optionOf)).toStrictEqual([
    { value: '*', label: 'Default', description: 'Send * as the country code.' },
    { value: 'US', label: 'US', description: 'United States' },
    { value: 'CA', label: 'CA' },
  ]);
  expect(lastCountries.next).toBeUndefined();

  const us = subdivisionSource(endpoint, 'US');
  const ca = subdivisionSource(endpoint, 'CA');
  expect(ca.key).not.toEqual(us.key);
  route53.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  expect(await options(us)).toStrictEqual([{ value: 'CA', label: 'CA', description: 'California' }]);
  route53.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  expect(await options(ca)).toStrictEqual([{ value: 'BC', label: 'BC', description: 'British Columbia' }]);
});

it('uses both CIDR tokens and distinguishes an empty collection from a missing one without a message', async () => {
  route53
    .mockResolvedValueOnce({
      CidrCollections: [{ Id: 'collection-1', Name: 'External', Version: 4 }],
      NextToken: 'collections-more',
    })
    .mockResolvedValueOnce({ CidrCollections: [{ Id: 'collection-2' }] })
    .mockResolvedValueOnce({ CidrLocations: [{ LocationName: 'west' }], NextToken: 'locations-more' })
    .mockResolvedValueOnce({ CidrLocations: [{ LocationName: 'east' }] })
    .mockResolvedValueOnce({ CidrLocations: [] })
    .mockRejectedValueOnce(sdkRefusal('NoSuchCidrCollectionException', 404, 'UnknownError'));

  const collections = cidrCollectionSource(endpoint);
  const firstCollections = await open(collections);
  const lastCollections = await nextPage(collections, firstCollections);
  expect([...firstCollections.items, ...lastCollections.items].map(collections.optionOf)).toStrictEqual([
    { value: 'collection-1', label: 'collection-1', description: 'External · Version 4' },
    { value: 'collection-2', label: 'collection-2' },
  ]);
  const locations = cidrLocationSource(endpoint, 'collection-1');
  const firstLocations = await open(locations);
  const lastLocations = await nextPage(locations, firstLocations);
  expect([...firstLocations.items, ...lastLocations.items].map(locations.optionOf)).toStrictEqual([
    { value: 'west', label: 'west' },
    { value: 'east', label: 'east' },
  ]);
  const empty = cidrLocationSource(endpoint, 'collection-2');
  expect(empty.key).not.toEqual(locations.key);
  await expect(open(empty)).resolves.toStrictEqual({ items: [] });
  try {
    await open(cidrLocationSource(endpoint, 'deleted'));
    throw new Error('Expected a missing collection error.');
  } catch (error) {
    expect(error).toBeInstanceOf(RequestError);
    if (!(error instanceof RequestError)) throw error;
    expect(missingChoiceResource(error.failure)).toBe('cidr-collection');
    expect(refusalMessage(error.failure)).toBeUndefined();
  }

  expect(route53.mock.calls.map(([command]) => [command.constructor, command.input])).toStrictEqual([
    [ListCidrCollectionsCommand, { MaxResults: 100 }],
    [ListCidrCollectionsCommand, { MaxResults: 100, NextToken: 'collections-more' }],
    [ListCidrLocationsCommand, { MaxResults: 100, CollectionId: 'collection-1' }],
    [ListCidrLocationsCommand, { MaxResults: 100, CollectionId: 'collection-1', NextToken: 'locations-more' }],
    [ListCidrLocationsCommand, { MaxResults: 100, CollectionId: 'collection-2' }],
    [ListCidrLocationsCommand, { MaxResults: 100, CollectionId: 'deleted' }],
  ]);
});

it('requests all regions and all availability zones and groups only local zones', async () => {
  const regions = {
    Regions: [
      { RegionName: 'us-east-1', OptInStatus: 'opt-in-not-required' },
      { RegionName: 'af-south-1', OptInStatus: 'not-opted-in' },
      { RegionName: 'us-west-1' },
    ],
  };
  ec2
    .mockResolvedValueOnce(regions)
    .mockResolvedValueOnce(regions)
    .mockResolvedValueOnce({
      AvailabilityZones: [
        { ZoneType: 'availability-zone', GroupName: 'regional', ZoneName: 'us-east-1a' },
        { ZoneType: 'local-zone', GroupName: 'us-east-1-bos-1', ZoneName: 'us-east-1-bos-1a' },
        { ZoneType: 'wavelength-zone', GroupName: 'wavelength', ZoneName: 'us-east-1-wl1-bos-wlz-1' },
        { ZoneType: 'local-zone', GroupName: 'us-east-1-bos-1', ZoneName: 'us-east-1-bos-1b' },
        { ZoneType: 'local-zone', GroupName: 'us-east-1-atl-1' },
      ],
    });
  for (const source of [routingRegionSource(endpoint), routingRegionSource(endpoint)]) {
    expect(await options(source)).toStrictEqual([
      { value: 'us-east-1', label: 'us-east-1', description: 'opt-in-not-required' },
      { value: 'af-south-1', label: 'af-south-1', description: 'not-opted-in' },
      { value: 'us-west-1', label: 'us-west-1' },
    ]);
  }
  expect(await options(localZoneGroupSource(endpoint))).toStrictEqual([
    { value: 'us-east-1-bos-1', label: 'us-east-1-bos-1', description: 'us-east-1-bos-1a, us-east-1-bos-1b' },
    { value: 'us-east-1-atl-1', label: 'us-east-1-atl-1' },
  ]);
  expect(ec2.mock.calls.map(([command, args]) => [command.constructor, command.input, args.abortSignal])).toStrictEqual(
    [
      [DescribeRegionsCommand, { AllRegions: true }, signal],
      [DescribeRegionsCommand, { AllRegions: true }, signal],
      [DescribeAvailabilityZonesCommand, { AllAvailabilityZones: true }, signal],
    ],
  );
});

it('matches a later starting alias without rewriting it and never treats a failed list as absence', async () => {
  const original = Object.freeze({
    HostedZoneId: '/hostedzone/Z2',
    DNSName: 'Later.TEST',
    EvaluateTargetHealth: false,
  });
  const zones = targetZoneSource(endpoint);
  const firstZone = {
    HostedZones: [{ Id: '/hostedzone/Z1', Name: 'first.test.' }],
    IsTruncated: true,
    NextMarker: 'Z1',
  };
  const secondZone = { HostedZones: [{ Id: '/hostedzone/Z2', Name: 'later.test.' }] };
  route53.mockResolvedValueOnce(firstZone).mockResolvedValueOnce(secondZone);
  await expect(readChoiceMembership(zones, original.HostedZoneId, signal, sameHostedZoneId)).resolves.toMatchObject({
    kind: 'present',
    item: { id: 'Z2' },
  });

  const records = targetRecordSource(endpoint, original.HostedZoneId, 'A');
  const firstRecord = recordPage('next.test.', [{ Name: 'first.test.', Type: 'A' }]);
  const secondRecord = { ResourceRecordSets: [{ Name: 'later.test.', Type: 'A' }] };
  route53.mockResolvedValueOnce(firstRecord).mockResolvedValueOnce(secondRecord);
  await expect(readChoiceMembership(records, original.DNSName, signal, sameRecordName)).resolves.toStrictEqual({
    kind: 'present',
    item: { name: 'later.test.', type: 'A' },
  });
  expect(original).toStrictEqual({
    HostedZoneId: '/hostedzone/Z2',
    DNSName: 'Later.TEST',
    EvaluateTargetHealth: false,
  });

  route53.mockResolvedValueOnce(firstRecord).mockResolvedValueOnce(secondRecord);
  await expect(readChoiceMembership(records, 'gone.test.', signal, sameRecordName)).resolves.toStrictEqual({
    kind: 'absent',
  });

  route53
    .mockResolvedValueOnce(firstRecord)
    .mockRejectedValueOnce(sdkRefusal('AccessDenied', 403, 'Cannot read the next page.'));
  await expect(readChoiceMembership(records, original.DNSName, signal, sameRecordName)).rejects.toMatchObject({
    failure: {
      kind: 'access-denied',
      operation: 'ListResourceRecordSets',
      message: 'Cannot read the next page.',
    },
  });
});
