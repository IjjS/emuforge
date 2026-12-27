import { DeleteHostedZoneCommand, GetHostedZoneCommand } from '@aws-sdk/client-route-53';

import { RequestError, UNREADABLE_ANSWER, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import {
  hostedZoneRow,
  LIST_HOSTED_ZONES,
  listHostedZones as listZones,
  type HostedZoneRow,
} from '../../components/hosted-zone-list';
import type { TokenPage } from '../../components/use-token-listing';
import { route53Client } from './client';

export type { HostedZoneRow } from '../../components/hosted-zone-list';

export const OPERATIONS = {
  listHostedZones: LIST_HOSTED_ZONES,
  readHostedZone: 'GetHostedZone',
  deleteHostedZone: 'DeleteHostedZone',
} as const;

export interface HostedZoneDetails extends HostedZoneRow {
  nameServers: string[];
  vpcs: { id: string | undefined; region: string | undefined }[];
}

export type HostedZoneRead = { found: true; zone: HostedZoneDetails } | { found: false };
type DeleteHostedZoneResult = { kind: 'deleted' } | { kind: 'not-empty' | 'not-found'; failure: RequestFailure };

export function listHostedZones(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<HostedZoneRow>> {
  return listZones(endpoint, marker, signal, undefined, route53Client(endpoint));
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
  const zone = hostedZoneRow(answer.HostedZone);
  if (zone === undefined) {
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
      ...zone,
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
