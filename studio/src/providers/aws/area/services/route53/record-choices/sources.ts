import type { GeoLocationDetails, RRType } from '@aws-sdk/client-route-53';

import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import type { TokenPage } from '../../../components/use-token-listing';
import { DESCRIBE_AVAILABILITY_ZONES } from '../../../lib/ec2-availability-zones';
import { text, withValues } from '../../../lib/ec2-client';
import { hostedZoneId } from '../paths';
import { LIST_RECORDS, listRecords } from '../records-api';
import { ROUTE53_KEY } from '../queries';
import { listHostedZones, OPERATIONS } from '../zones-api';
import { DESCRIBE_REGIONS, listLocalZoneGroups, listRoutingRegions } from './ec2-reads';
import { recordNameKey } from './membership';
import {
  LIST_CIDR_COLLECTIONS,
  LIST_CIDR_LOCATIONS,
  LIST_GEO_LOCATIONS,
  LIST_HEALTH_CHECKS,
  listCidrCollections,
  listCidrLocations,
  listGeoLocations,
  listHealthChecks,
} from './route53-reads';

type ChoicePage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;
type ReadPage<T> = (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<ChoicePage<T>>;

function sourceOf<T>(
  endpoint: string | undefined,
  key: readonly string[],
  operation: string,
  read: ReadPage<T>,
  optionOf: ChoiceSource<T>['optionOf'],
): ChoiceSource<T> {
  return {
    endpoint,
    key: [...ROUTE53_KEY, 'record-choices', ...key],
    operation,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => readUntilChoices(token, (cursor) => read(at, cursor, signal)),
    optionOf,
  };
}

// The shared pager stops at an empty later page. Keep a continuation reachable when filtering dropped the whole page.
async function readUntilChoices<T>(
  token: string | undefined,
  read: (token: string | undefined) => Promise<ChoicePage<T>>,
): Promise<ChoicePage<T>> {
  let page = await read(token);
  while (page.items.length === 0 && page.next !== undefined) {
    page = await read(page.next);
  }
  return page;
}

function mapPage<T, U>(page: TokenPage<T>, project: (item: T) => U[]): TokenPage<U> {
  return { ...page, items: page.items.flatMap(project) };
}

function described(value: string, parts: (string | undefined)[], label = value): ChoiceOption {
  const description = parts.filter(Boolean).join(' · ');
  return { value, label, ...(description === '' ? {} : { description }) };
}

export function targetZoneSource(endpoint: string | undefined) {
  return sourceOf(endpoint, ['target-zones'], OPERATIONS.listHostedZones, listHostedZones, (zone) =>
    described(zone.id, [zone.id, zone.private ? 'Private hosted zone' : 'Public hosted zone'], zone.name),
  );
}

export interface TargetRecord {
  name: string;
  type: RRType;
}

export function targetRecordSource(endpoint: string | undefined, zoneId: string, type: RRType) {
  const id = hostedZoneId(zoneId);
  async function readTargets(
    at: string,
    token: string | undefined,
    signal: AbortSignal,
    priorNames: ReadonlySet<string> = new Set(),
  ): Promise<ChoicePage<TargetRecord>> {
    // A continuation can be retried. Keep the names from prior successful pages intact.
    const seen = new Set(priorNames);
    const page = await readUntilChoices(token, async (cursor) =>
      mapPage(await listRecords(at, id, cursor, signal), ({ name, type: listedType }) => {
        const key = recordNameKey(name);
        if (listedType !== type || seen.has(key)) return [];
        seen.add(key);
        return [{ name, type: listedType }];
      }),
    );
    const { next } = page;
    return next === undefined ? page : { ...page, readNext: (nextSignal) => readTargets(at, next, nextSignal, seen) };
  }
  return sourceOf(endpoint, ['target-records', id, type], LIST_RECORDS, readTargets, (record) =>
    described(record.name, [record.type]),
  );
}

export interface HealthCheckChoice {
  id: string;
  type?: string;
  address?: string;
  domain?: string;
  port?: number;
}

export function healthCheckSource(endpoint: string | undefined) {
  return sourceOf(
    endpoint,
    ['health-checks'],
    LIST_HEALTH_CHECKS,
    async (at, marker, signal) =>
      mapPage(await listHealthChecks(at, marker, signal), ({ Id, HealthCheckConfig }) => {
        const id = text(Id);
        if (id === undefined) return [];
        return [
          withValues<HealthCheckChoice>(
            { id },
            {
              type: text(HealthCheckConfig?.Type),
              address: text(HealthCheckConfig?.IPAddress),
              domain: text(HealthCheckConfig?.FullyQualifiedDomainName),
              port: HealthCheckConfig?.Port,
            },
          ),
        ];
      }),
    ({ id, type, address, domain, port }) =>
      described(id, [type, address, domain, port === undefined ? undefined : `Port ${String(port)}`]),
  );
}

export interface GeographicChoice {
  code: string;
  name?: string;
}

function geoChoice(code: string | undefined, name: string | undefined): GeographicChoice[] {
  return code === undefined ? [] : [withValues<GeographicChoice>({ code }, { name: text(name) })];
}

function geographicSource(
  endpoint: string | undefined,
  key: readonly string[],
  project: (location: GeoLocationDetails) => GeographicChoice[],
  includeDefault = false,
) {
  return sourceOf(
    endpoint,
    key,
    LIST_GEO_LOCATIONS,
    async (at, token, signal) => {
      const page = mapPage(await listGeoLocations(at, token, signal), project);
      if (includeDefault && token === undefined) page.items.unshift({ code: '*', name: 'Default' });
      return page;
    },
    ({ code, name }) =>
      code === '*' ? described(code, ['Send * as the country code.'], 'Default') : described(code, [name]),
  );
}

export function continentSource(endpoint: string | undefined) {
  return geographicSource(endpoint, ['continents'], ({ ContinentCode, ContinentName, CountryCode, SubdivisionCode }) =>
    text(CountryCode) === undefined && text(SubdivisionCode) === undefined
      ? geoChoice(text(ContinentCode), ContinentName)
      : [],
  );
}

export function countrySource(endpoint: string | undefined) {
  return geographicSource(
    endpoint,
    ['countries'],
    ({ CountryCode, CountryName, SubdivisionCode }) =>
      CountryCode !== '*' && text(SubdivisionCode) === undefined ? geoChoice(text(CountryCode), CountryName) : [],
    true,
  );
}

export function subdivisionSource(endpoint: string | undefined, countryCode: string) {
  return geographicSource(
    endpoint,
    ['subdivisions', countryCode],
    ({ CountryCode, SubdivisionCode, SubdivisionName }) =>
      CountryCode === countryCode ? geoChoice(text(SubdivisionCode), SubdivisionName) : [],
  );
}

export interface CidrCollectionChoice {
  id: string;
  name?: string;
  version?: number;
}

export function cidrCollectionSource(endpoint: string | undefined) {
  return sourceOf(
    endpoint,
    ['cidr-collections'],
    LIST_CIDR_COLLECTIONS,
    async (at, token, signal) =>
      mapPage(await listCidrCollections(at, token, signal), ({ Id, Name, Version }) => {
        const id = text(Id);
        return id === undefined
          ? []
          : [withValues<CidrCollectionChoice>({ id }, { name: text(Name), version: Version })];
      }),
    ({ id, name, version }) => described(id, [name, version === undefined ? undefined : `Version ${String(version)}`]),
  );
}

export function cidrLocationSource(endpoint: string | undefined, collectionId: string) {
  return sourceOf(
    endpoint,
    ['cidr-locations', collectionId],
    LIST_CIDR_LOCATIONS,
    (at, token, signal) => listCidrLocations(at, collectionId, token, signal),
    (name) => ({ value: name, label: name }),
  );
}

export function routingRegionSource(endpoint: string | undefined) {
  return sourceOf(
    endpoint,
    ['routing-regions'],
    DESCRIBE_REGIONS,
    async (at, _token, signal) => ({ items: await listRoutingRegions(at, signal) }),
    ({ name, optInStatus }) => described(name, [optInStatus]),
  );
}

export function localZoneGroupSource(endpoint: string | undefined) {
  return sourceOf(
    endpoint,
    ['local-zone-groups'],
    DESCRIBE_AVAILABILITY_ZONES,
    async (at, _token, signal) => ({ items: await listLocalZoneGroups(at, signal) }),
    ({ name, zones }) => described(name, [zones.join(', ')]),
  );
}
