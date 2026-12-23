import { DeleteDistributionCommand } from '@aws-sdk/client-cloudfront';

import { reportedServiceCode, sendRequest, type RequestFailure } from '../../../../../../lib/aws/request';
import { cloudFrontClient } from '../client';

export const DELETE_DISTRIBUTION = 'DeleteDistribution';

export function isDistributionVersionConflict(failure: RequestFailure): boolean {
  return failure.kind === 'other' && reportedServiceCode(failure) === 'PreconditionFailed';
}

export function isDistributionNotDisabled(failure: RequestFailure): boolean {
  return failure.kind === 'other' && reportedServiceCode(failure) === 'DistributionNotDisabled';
}

export async function deleteDistribution(endpoint: string, id: string, etag: string, signal: AbortSignal) {
  const command = new DeleteDistributionCommand({ Id: id, IfMatch: etag });
  await sendRequest(
    DELETE_DISTRIBUTION,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
