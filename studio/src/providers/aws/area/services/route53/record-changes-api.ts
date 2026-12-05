import { ChangeResourceRecordSetsCommand, type ChangeAction, type ResourceRecordSet } from '@aws-sdk/client-route-53';

import { RequestError, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import { route53Client } from './client';

export const CHANGE_RECORDS = 'ChangeResourceRecordSets';

type ChangeRecordResult = { kind: 'changed' } | { kind: 'batch-refused'; failure: RequestFailure };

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
    if (
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true &&
      error.failure.code === 'InvalidChangeBatch'
    ) {
      return { kind: 'batch-refused', failure: error.failure };
    }
    throw error;
  }
}
