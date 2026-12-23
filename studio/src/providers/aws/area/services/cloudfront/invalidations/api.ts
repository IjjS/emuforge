import {
  CreateInvalidationCommand,
  GetInvalidationCommand,
  ListInvalidationsCommand,
  type Invalidation,
  type InvalidationSummary,
} from '@aws-sdk/client-cloudfront';

import { RequestError, reportedServiceCode, sendRequest } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';
import { cloudFrontClient } from '../client';

export const INVALIDATION_OPERATIONS = {
  list: 'ListInvalidations',
  read: 'GetInvalidation',
  create: 'CreateInvalidation',
} as const;

const PAGE_SIZE = 20;

export function isInvalidationMissing(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    error.failure.sessionRefused !== true &&
    reportedServiceCode(error.failure) === 'NoSuchInvalidation'
  );
}

export async function listInvalidations(
  endpoint: string,
  distributionId: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<InvalidationSummary>> {
  const command = new ListInvalidationsCommand({
    DistributionId: distributionId,
    MaxItems: PAGE_SIZE,
    ...(marker === undefined ? {} : { Marker: marker }),
  });
  const { InvalidationList: list } = await sendRequest(
    INVALIDATION_OPERATIONS.list,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );

  return {
    items: list?.Items ?? [],
    ...(list?.IsTruncated && list.NextMarker ? { next: list.NextMarker } : {}),
  };
}

export type InvalidationRead = { found: false } | { found: true; invalidation: Invalidation };

export async function readInvalidation(
  endpoint: string,
  distributionId: string,
  id: string,
  signal: AbortSignal,
): Promise<InvalidationRead> {
  const command = new GetInvalidationCommand({ DistributionId: distributionId, Id: id });
  try {
    const { Invalidation: invalidation } = await sendRequest(
      INVALIDATION_OPERATIONS.read,
      (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (invalidation?.Id !== id) {
      throw new RequestError({
        kind: 'other',
        operation: INVALIDATION_OPERATIONS.read,
        code: 'The response did not identify the requested invalidation',
      });
    }
    return { found: true, invalidation };
  } catch (error) {
    if (isInvalidationMissing(error)) return { found: false };
    throw error;
  }
}

export async function createInvalidation(
  endpoint: string,
  distributionId: string,
  callerReference: string,
  paths: string[],
  signal: AbortSignal,
) {
  const command = new CreateInvalidationCommand({
    DistributionId: distributionId,
    InvalidationBatch: {
      CallerReference: callerReference,
      Paths: { Quantity: paths.length, Items: paths },
    },
  });
  const { Invalidation: invalidation } = await sendRequest(
    INVALIDATION_OPERATIONS.create,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!invalidation?.Id) {
    throw new RequestError({
      kind: 'other',
      operation: INVALIDATION_OPERATIONS.create,
      code: 'The response did not identify the submitted invalidation',
    });
  }
  return { id: invalidation.Id };
}
