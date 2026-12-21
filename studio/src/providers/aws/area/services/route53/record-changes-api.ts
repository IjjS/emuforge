import { ChangeResourceRecordSetsCommand, type ChangeAction, type ResourceRecordSet } from '@aws-sdk/client-route-53';

import { RequestError, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import { route53Client } from './client';

export const CHANGE_RECORDS = 'ChangeResourceRecordSets';

type ChangeRecordResult = { kind: 'changed' } | { kind: 'batch-refused'; failure: RequestFailure };

function recordChangeCode(failure: RequestFailure): string | undefined {
  if (failure.operation === CHANGE_RECORDS && failure.kind === 'other' && failure.sessionRefused !== true) {
    return failure.code;
  }
  return undefined;
}

type MissingRecordChangeResource =
  | { kind: 'missing-health-check'; failure: RequestFailure }
  | { kind: 'missing-zone'; zoneId: string; failure: RequestFailure };

export function missingRecordChangeResource(
  failure: RequestFailure,
  zoneId: string,
): MissingRecordChangeResource | undefined {
  switch (recordChangeCode(failure)) {
    case 'NoSuchHealthCheck':
      return { kind: 'missing-health-check', failure };
    case 'NoSuchHostedZone':
      return { kind: 'missing-zone', zoneId, failure };
    default:
      return undefined;
  }
}

export async function changeRecord(
  endpoint: string,
  zoneId: string,
  action: ChangeAction,
  set: ResourceRecordSet,
  signal: AbortSignal,
): Promise<ChangeRecordResult> {
  const command = new ChangeResourceRecordSetsCommand({
    HostedZoneId: zoneId,
    ChangeBatch: { Changes: [{ Action: action, ResourceRecordSet: set }] },
  });
  try {
    await sendRequest(CHANGE_RECORDS, (abortSignal) => route53Client(endpoint).send(command, { abortSignal }), signal);
    return { kind: 'changed' };
  } catch (error) {
    if (error instanceof RequestError && recordChangeCode(error.failure) === 'InvalidChangeBatch') {
      return { kind: 'batch-refused', failure: error.failure };
    }
    throw error;
  }
}
