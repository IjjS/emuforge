import {
  ListResourceRecordSetsCommand,
  type ResourceRecordSet,
  type RRType,
} from '@aws-sdk/client-route-53';

import { sendRequest } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { route53Client } from './client';

export const LIST_RECORDS = 'ListResourceRecordSets';

type RecordStart = Pick<
  ListResourceRecordSetsCommand['input'],
  'StartRecordName' | 'StartRecordType' | 'StartRecordIdentifier'
>;

interface Routing {
  kind?: string;
  value?: string;
  identifier?: string;
}

export interface RecordRow {
  set: ResourceRecordSet;
  name: string;
  type: RRType;
  ttl: number | undefined;
  values: string[];
  alias: { dnsName: string | undefined; hostedZoneId: string | undefined; evaluateTargetHealth: boolean } | undefined;
  routing: Routing;
  healthCheckId: string | undefined;
}

function routingOf(set: ResourceRecordSet): Routing {
  const identifier = set.SetIdentifier;
  if (identifier === undefined) return { kind: 'Simple' };
  if (set.Weight !== undefined) return { identifier, kind: 'Weighted', value: String(set.Weight) };
  if (set.Region !== undefined) return { identifier, kind: 'Latency', value: set.Region };
  if (set.Failover !== undefined) return { identifier, kind: 'Failover', value: set.Failover };
  if (set.GeoLocation !== undefined) {
    const { ContinentCode, CountryCode, SubdivisionCode } = set.GeoLocation;
    return {
      identifier,
      kind: 'Geolocation',
      value: [ContinentCode, CountryCode, SubdivisionCode].filter((code) => code !== undefined).join(', '),
    };
  }
  if (set.MultiValueAnswer === true) return { identifier, kind: 'Multivalue answer' };
  if (set.GeoProximityLocation !== undefined) {
    const { AWSRegion, LocalZoneGroup, Coordinates, Bias } = set.GeoProximityLocation;
    const coordinates = [Coordinates?.Latitude, Coordinates?.Longitude]
      .filter((coordinate) => coordinate !== undefined)
      .join(', ');
    const location = AWSRegion ?? LocalZoneGroup ?? coordinates;
    return {
      identifier,
      kind: 'Geoproximity',
      value: [location, Bias === undefined ? '' : `bias ${String(Bias)}`].filter(Boolean).join(', '),
    };
  }
  if (set.CidrRoutingConfig?.LocationName !== undefined) {
    return { identifier, kind: 'CIDR', value: set.CidrRoutingConfig.LocationName };
  }
  if (set.CidrRoutingConfig !== undefined) return { identifier, kind: 'CIDR' };
  return { identifier };
}

function rowOf(set: ResourceRecordSet, name: string, type: RRType): RecordRow {
  const target = set.AliasTarget;
  return {
    set,
    name,
    type,
    ttl: target === undefined ? set.TTL : undefined,
    values: (set.ResourceRecords ?? []).map(({ Value }) => Value ?? ''),
    alias:
      target === undefined
        ? undefined
        : {
            dnsName: target.DNSName,
            hostedZoneId: target.HostedZoneId,
            evaluateTargetHealth: target.EvaluateTargetHealth === true,
          },
    routing: routingOf(set),
    healthCheckId: set.HealthCheckId,
  };
}

export async function listRecords(
  endpoint: string,
  zoneId: string,
  start: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RecordRow>> {
  // The listing carries all three cursor members as one token. Only tokens returned below are passed back.
  const cursor = start === undefined ? {} : (JSON.parse(start) as RecordStart);
  const command = new ListResourceRecordSetsCommand({ HostedZoneId: zoneId, MaxItems: 100, ...cursor });
  const answer = await sendRequest(
    LIST_RECORDS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  const items = (answer.ResourceRecordSets ?? []).flatMap((set) =>
    set.Name === undefined || set.Type === undefined ? [] : [rowOf(set, set.Name, set.Type)],
  );
  const { IsTruncated, NextRecordName, NextRecordType, NextRecordIdentifier } = answer;
  if (IsTruncated !== true || NextRecordName === undefined || NextRecordType === undefined) return { items };
  const next: RecordStart = {
    StartRecordName: NextRecordName,
    StartRecordType: NextRecordType,
    ...(NextRecordIdentifier === undefined ? {} : { StartRecordIdentifier: NextRecordIdentifier }),
  };
  return { items, next: JSON.stringify(next) };
}

export function editBlock({ set }: RecordRow): 'alias' | 'routing' | 'traffic policy instance' | undefined {
  if (set.AliasTarget !== undefined) return 'alias';
  if (set.SetIdentifier !== undefined) return 'routing';
  if (set.TrafficPolicyInstanceId !== undefined) return 'traffic policy instance';
  return undefined;
}

export function isZoneOwnRecord({ name, type, set }: RecordRow, zoneName: string): boolean {
  return name === zoneName && (type === 'NS' || type === 'SOA') && set.SetIdentifier === undefined;
}
