import {
  ListCidrCollectionsCommand,
  ListCidrLocationsCommand,
  ListGeoLocationsCommand,
  ListHealthChecksCommand,
  type CidrCollection,
  type GeoLocationDetails,
  type HealthCheck,
  type ListGeoLocationsRequest,
} from '@aws-sdk/client-route-53';

import { sendRequest, type RequestFailure } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';
import { text } from '../../../lib/ec2-client';
import { route53Client } from '../client';

export const LIST_HEALTH_CHECKS = 'ListHealthChecks';
export const LIST_GEO_LOCATIONS = 'ListGeoLocations';
export const LIST_CIDR_COLLECTIONS = 'ListCidrCollections';
export const LIST_CIDR_LOCATIONS = 'ListCidrLocations';

const PAGE_SIZE = 100;

export async function listHealthChecks(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
  maxItems = PAGE_SIZE,
): Promise<TokenPage<HealthCheck>> {
  const command = new ListHealthChecksCommand({
    MaxItems: maxItems,
    ...(marker === undefined ? {} : { Marker: marker }),
  });
  const answer = await sendRequest(
    LIST_HEALTH_CHECKS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: answer.HealthChecks ?? [],
    ...(answer.IsTruncated === true && answer.NextMarker !== undefined ? { next: answer.NextMarker } : {}),
  };
}

type GeoCursor = Pick<ListGeoLocationsRequest, 'StartContinentCode' | 'StartCountryCode' | 'StartSubdivisionCode'>;

export async function listGeoLocations(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  maxItems = PAGE_SIZE,
): Promise<TokenPage<GeoLocationDetails>> {
  const cursor = token === undefined ? {} : (JSON.parse(token) as GeoCursor);
  const command = new ListGeoLocationsCommand({ MaxItems: maxItems, ...cursor });
  const answer = await sendRequest(
    LIST_GEO_LOCATIONS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  const { NextContinentCode, NextCountryCode, NextSubdivisionCode } = answer;
  const next: GeoCursor = {
    ...(NextContinentCode === undefined ? {} : { StartContinentCode: NextContinentCode }),
    ...(NextCountryCode === undefined ? {} : { StartCountryCode: NextCountryCode }),
    ...(NextSubdivisionCode === undefined ? {} : { StartSubdivisionCode: NextSubdivisionCode }),
  };
  return {
    items: answer.GeoLocationDetailsList ?? [],
    ...(answer.IsTruncated === true && Object.keys(next).length > 0 ? { next: JSON.stringify(next) } : {}),
  };
}

export async function listCidrCollections(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  maxResults = PAGE_SIZE,
): Promise<TokenPage<CidrCollection>> {
  const command = new ListCidrCollectionsCommand({
    MaxResults: maxResults,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    LIST_CIDR_COLLECTIONS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: answer.CidrCollections ?? [],
    ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }),
  };
}

export async function listCidrLocations(
  endpoint: string,
  collectionId: string,
  token: string | undefined,
  signal: AbortSignal,
  maxResults = PAGE_SIZE,
): Promise<TokenPage<string>> {
  const command = new ListCidrLocationsCommand({
    CollectionId: collectionId,
    MaxResults: maxResults,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const answer = await sendRequest(
    LIST_CIDR_LOCATIONS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  const items = (answer.CidrLocations ?? []).flatMap(({ LocationName }) => {
    const name = text(LocationName);
    return name === undefined ? [] : [name];
  });
  return { items, ...(answer.NextToken === undefined ? {} : { next: answer.NextToken }) };
}

export function missingChoiceResource(failure: RequestFailure): 'hosted-zone' | 'cidr-collection' | undefined {
  if (failure.kind !== 'other' || failure.sessionRefused === true) return undefined;
  if (failure.operation === 'ListResourceRecordSets' && failure.code === 'NoSuchHostedZone') return 'hosted-zone';
  if (failure.operation === LIST_CIDR_LOCATIONS && failure.code === 'NoSuchCidrCollectionException') {
    return 'cidr-collection';
  }
  return undefined;
}
