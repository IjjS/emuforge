import type { ResourceRecordSet, ResourceRecordSetFailover, ResourceRecordSetRegion } from '@aws-sdk/client-route-53';

type GeographicLocation =
  { kind: 'continent'; continent: string } | { kind: 'country'; country: string; subdivision: string };

type ProximityLocation =
  | { kind: 'region'; region: string }
  | { kind: 'group'; group: string }
  | { kind: 'coordinates'; latitude: string; longitude: string };

export type RecordRouting =
  | { kind: 'simple' }
  | { kind: 'weighted'; weight: string }
  | { kind: 'latency'; region: string }
  | { kind: 'failover'; role: ResourceRecordSetFailover | '' }
  | { kind: 'geolocation'; location: GeographicLocation }
  | { kind: 'multivalue' }
  | { kind: 'geoproximity'; location: ProximityLocation; bias: string }
  | { kind: 'cidr'; collectionId: string; locationName: string };

type RoutingField =
  | 'weight'
  | 'region'
  | 'failoverRole'
  | 'continent'
  | 'country'
  | 'localZoneGroup'
  | 'latitude'
  | 'longitude'
  | 'bias'
  | 'collectionId'
  | 'locationName';

export type RoutingErrors = Partial<Record<RoutingField, string | undefined>>;

export const WEIGHT_RULE = 'Whole number from 0 to 255.';
export const BIAS_RULE = 'Whole number from -99 to 99.';
export const PRIMARY_CHECK_RULE = "For a primary record, choose a health check or evaluate the alias target's health.";

export function routingFromSet(set: ResourceRecordSet): RecordRouting {
  if (set.SetIdentifier === undefined) return { kind: 'simple' };
  if (set.Weight !== undefined) return { kind: 'weighted', weight: String(set.Weight) };
  if (set.Region !== undefined) return { kind: 'latency', region: set.Region };
  if (set.Failover !== undefined) return { kind: 'failover', role: set.Failover };
  if (set.GeoLocation !== undefined) {
    const { ContinentCode, CountryCode, SubdivisionCode } = set.GeoLocation;
    return {
      kind: 'geolocation',
      location:
        ContinentCode === undefined
          ? { kind: 'country', country: CountryCode ?? '', subdivision: SubdivisionCode ?? '' }
          : { kind: 'continent', continent: ContinentCode },
    };
  }
  if (set.MultiValueAnswer === true) return { kind: 'multivalue' };
  if (set.GeoProximityLocation !== undefined) {
    const { AWSRegion, LocalZoneGroup, Coordinates, Bias } = set.GeoProximityLocation;
    const bias = Bias?.toString() ?? '';
    if (AWSRegion !== undefined) return { kind: 'geoproximity', location: { kind: 'region', region: AWSRegion }, bias };
    if (LocalZoneGroup !== undefined) {
      return { kind: 'geoproximity', location: { kind: 'group', group: LocalZoneGroup }, bias };
    }
    return {
      kind: 'geoproximity',
      location: { kind: 'coordinates', latitude: Coordinates?.Latitude ?? '', longitude: Coordinates?.Longitude ?? '' },
      bias,
    };
  }
  if (set.CidrRoutingConfig !== undefined) {
    const { CollectionId, LocationName } = set.CidrRoutingConfig;
    return { kind: 'cidr', collectionId: CollectionId ?? '', locationName: LocationName ?? '' };
  }
  return { kind: 'simple' };
}

function wholeNumber(value: string, min: number, max: number): boolean {
  return /^-?\d+$/.test(value) && Number(value) >= min && Number(value) <= max;
}

export function routingErrors(routing: RecordRouting, checksHealth: boolean): RoutingErrors {
  switch (routing.kind) {
    case 'simple':
    case 'multivalue':
      return {};
    case 'weighted':
      return { weight: wholeNumber(routing.weight, 0, 255) ? undefined : 'Enter a whole number from 0 to 255.' };
    case 'latency':
      return { region: routing.region === '' ? 'Choose a Region.' : undefined };
    case 'failover':
      return {
        failoverRole:
          routing.role === ''
            ? 'Choose a failover role.'
            : routing.role === 'PRIMARY' && !checksHealth
              ? PRIMARY_CHECK_RULE
              : undefined,
      };
    case 'geolocation':
      return routing.location.kind === 'continent'
        ? { continent: routing.location.continent === '' ? 'Choose a continent.' : undefined }
        : { country: routing.location.country === '' ? 'Choose a country.' : undefined };
    case 'geoproximity': {
      const { location, bias } = routing;
      const biasError = bias === '' || wholeNumber(bias, -99, 99) ? undefined : 'Enter a whole number from -99 to 99.';
      switch (location.kind) {
        case 'region':
          return { bias: biasError, region: location.region === '' ? 'Choose a Region.' : undefined };
        case 'group':
          return { bias: biasError, localZoneGroup: location.group === '' ? 'Choose a local zone group.' : undefined };
        case 'coordinates':
          return {
            bias: biasError,
            latitude: location.latitude.trim() === '' ? 'Enter a latitude.' : undefined,
            longitude: location.longitude.trim() === '' ? 'Enter a longitude.' : undefined,
          };
      }
    }
    case 'cidr':
      return {
        collectionId: routing.collectionId === '' ? 'Choose a CIDR collection.' : undefined,
        locationName: routing.locationName === '' ? 'Choose a location.' : undefined,
      };
  }
}

function geographicLocation(location: GeographicLocation): ResourceRecordSet['GeoLocation'] {
  if (location.kind === 'continent') return { ContinentCode: location.continent };
  const { country, subdivision } = location;
  return {
    CountryCode: country,
    ...(country !== '*' && subdivision !== '' && { SubdivisionCode: subdivision }),
  };
}

function proximityLocation(location: ProximityLocation): NonNullable<ResourceRecordSet['GeoProximityLocation']> {
  switch (location.kind) {
    case 'region':
      return { AWSRegion: location.region };
    case 'group':
      return { LocalZoneGroup: location.group };
    case 'coordinates':
      return { Coordinates: { Latitude: location.latitude, Longitude: location.longitude } };
  }
}

export function routingMembers(routing: RecordRouting): Partial<ResourceRecordSet> {
  switch (routing.kind) {
    case 'simple':
      return {};
    case 'weighted':
      return { Weight: Number(routing.weight) };
    case 'latency':
      // The choices and starting value come from live APIs, which may know regions beyond the SDK enum.
      return routing.region === '' ? {} : { Region: routing.region as ResourceRecordSetRegion };
    case 'failover':
      return routing.role === '' ? {} : { Failover: routing.role };
    case 'geolocation':
      return { GeoLocation: geographicLocation(routing.location) };
    case 'multivalue':
      return { MultiValueAnswer: true };
    case 'geoproximity':
      return {
        GeoProximityLocation: {
          ...proximityLocation(routing.location),
          ...(routing.bias !== '' && { Bias: Number(routing.bias) }),
        },
      };
    case 'cidr':
      return { CidrRoutingConfig: { CollectionId: routing.collectionId, LocationName: routing.locationName } };
  }
}
