import { ListHostedZonesCommand, Route53Client, type HostedZone } from '@aws-sdk/client-route-53';

import { createAwsClient } from '../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../lib/aws/request';
import type { TokenPage } from './use-token-listing';

export const LIST_HOSTED_ZONES = 'ListHostedZones';

const PAGE_SIZE = 100;

export interface HostedZoneRow {
  /** The bare ID, as other operations take it. */
  id: string;
  name: string;
  private: boolean;
  recordCount: number | undefined;
  comment: string | undefined;
}

const clients = new Map<string, Route53Client>();

function route53Client(endpoint: string): Route53Client {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(Route53Client, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** A zone as the emulator returned it, or `undefined` for one without an ID or a name. */
export function hostedZoneRow(zone: HostedZone | undefined): HostedZoneRow | undefined {
  if (zone?.Id === undefined || zone.Name === undefined) return undefined;
  return {
    id: zone.Id.replace(/^\/hostedzone\//, ''),
    name: zone.Name,
    private: zone.Config?.PrivateZone === true,
    recordCount: zone.ResourceRecordSetCount,
    comment: zone.Config?.Comment,
  };
}

/** One page of the zones. A service with a Route 53 client of its own sends through that `client`. */
export async function listHostedZones(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
  pageSize = PAGE_SIZE,
  client = route53Client(endpoint),
): Promise<TokenPage<HostedZoneRow>> {
  const command = new ListHostedZonesCommand({
    MaxItems: pageSize,
    ...(marker === undefined ? {} : { Marker: marker }),
  });
  const answer = await sendRequest(LIST_HOSTED_ZONES, (abortSignal) => client.send(command, { abortSignal }), signal);
  return {
    items: (answer.HostedZones ?? []).flatMap((zone) => hostedZoneRow(zone) ?? []),
    ...(answer.IsTruncated === true && answer.NextMarker !== undefined ? { next: answer.NextMarker } : {}),
  };
}
