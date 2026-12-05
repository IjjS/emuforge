import {
  DeleteHostedZoneCommand,
  GetHostedZoneCommand,
  ListHostedZonesCommand,
  type HostedZone,
} from '@aws-sdk/client-route-53';

import { RequestError, UNREADABLE_ANSWER, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { route53Client } from './client';
import { hostedZoneId } from './paths';

export const OPERATIONS = {
  listHostedZones: 'ListHostedZones',
  readHostedZone: 'GetHostedZone',
  deleteHostedZone: 'DeleteHostedZone',
} as const;

export interface HostedZoneRow {
  id: string;
  name: string;
  private: boolean;
  recordCount: number | undefined;
  comment: string | undefined;
}

export interface HostedZoneDetails extends HostedZoneRow {
  nameServers: string[];
  vpcs: { id: string | undefined; region: string | undefined }[];
}

export type HostedZoneRead = { found: true; zone: HostedZoneDetails } | { found: false };
type DeleteHostedZoneResult = { kind: 'deleted' } | { kind: 'not-empty' | 'not-found'; failure: RequestFailure };

function rowOf(zone: HostedZone, id: string, name: string): HostedZoneRow {
  return {
    id: hostedZoneId(id),
    name,
    private: zone.Config?.PrivateZone === true,
    recordCount: zone.ResourceRecordSetCount,
    comment: zone.Config?.Comment,
  };
}

export async function listHostedZones(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<HostedZoneRow>> {
  const command = new ListHostedZonesCommand({ MaxItems: 100, ...(marker === undefined ? {} : { Marker: marker }) });
  const answer = await sendRequest(
    OPERATIONS.listHostedZones,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (answer.HostedZones ?? []).flatMap((zone) =>
      zone.Id === undefined || zone.Name === undefined ? [] : [rowOf(zone, zone.Id, zone.Name)],
    ),
    ...(answer.IsTruncated === true && answer.NextMarker !== undefined ? { next: answer.NextMarker } : {}),
  };
}

export async function readHostedZone(endpoint: string, id: string, signal: AbortSignal): Promise<HostedZoneRead> {
  const operation = OPERATIONS.readHostedZone;
  const command = new GetHostedZoneCommand({ Id: id });
  const answer = await sendRequest(
    operation,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  ).catch((error: unknown) => {
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true &&
      error.failure.code === 'NoSuchHostedZone'
    ) {
      return undefined;
    }
    throw error;
  });
  if (answer === undefined) return { found: false };
  const zone = answer.HostedZone;
  if (zone?.Id === undefined || zone.Name === undefined) {
    throw new RequestError({
      kind: 'other',
      operation,
      code: UNREADABLE_ANSWER,
      message: 'No complete hosted zone returned.',
    });
  }
  return {
    found: true,
    zone: {
      ...rowOf(zone, zone.Id, zone.Name),
      nameServers: answer.DelegationSet?.NameServers ?? [],
      vpcs: (answer.VPCs ?? []).map(({ VPCId, VPCRegion }) => ({ id: VPCId, region: VPCRegion })),
    },
  };
}

export async function deleteHostedZone(
  endpoint: string,
  id: string,
  signal: AbortSignal,
): Promise<DeleteHostedZoneResult> {
  const command = new DeleteHostedZoneCommand({ Id: id });
  try {
    await sendRequest(
      OPERATIONS.deleteHostedZone,
      (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
      signal,
    );
    return { kind: 'deleted' };
  } catch (error) {
    if (error instanceof RequestError && error.failure.kind === 'other' && error.failure.sessionRefused !== true) {
      const { failure } = error;
      if (failure.code === 'HostedZoneNotEmpty') return { kind: 'not-empty', failure };
      if (failure.code === 'NoSuchHostedZone') return { kind: 'not-found', failure };
    }
    throw error;
  }
}
