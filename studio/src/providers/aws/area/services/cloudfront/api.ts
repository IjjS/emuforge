import {
  GetDistributionCommand,
  ListDistributionsCommand,
  type Distribution,
  type DistributionConfig,
  type DistributionSummary,
} from '@aws-sdk/client-cloudfront';

import { RequestError, reportedServiceCode, sendRequest } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { cloudFrontClient } from './client';

export const OPERATIONS = {
  listDistributions: 'ListDistributions',
  readDistribution: 'GetDistribution',
} as const;

export type DistributionRead =
  { found: false } | { found: true; distribution: Distribution; etag: string | undefined; standard: boolean };

const PAGE_SIZE = 20;

export async function listDistributions(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<DistributionSummary>> {
  const command = new ListDistributionsCommand({
    MaxItems: PAGE_SIZE,
    ...(marker === undefined ? {} : { Marker: marker }),
  });
  const { DistributionList: list } = await sendRequest(
    OPERATIONS.listDistributions,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: list?.Items ?? [],
    ...(list?.IsTruncated && list.NextMarker ? { next: list.NextMarker } : {}),
  };
}

export function isStandardDistribution(config: Pick<DistributionConfig, 'ConnectionMode' | 'Staging'>): boolean {
  return config.Staging !== true && (config.ConnectionMode === undefined || config.ConnectionMode === 'direct');
}

export function isDistributionMissing(error: unknown): boolean {
  return (
    error instanceof RequestError &&
    error.failure.kind === 'other' &&
    reportedServiceCode(error.failure) === 'NoSuchDistribution'
  );
}

export async function readDistribution(endpoint: string, id: string, signal: AbortSignal): Promise<DistributionRead> {
  const command = new GetDistributionCommand({ Id: id });
  try {
    const { Distribution: distribution, ETag: etag } = await sendRequest(
      OPERATIONS.readDistribution,
      (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    if (distribution === undefined || distribution.Id !== id) {
      throw new RequestError({
        kind: 'other',
        operation: OPERATIONS.readDistribution,
        code: 'The response did not identify the requested distribution',
      });
    }
    const config = distribution.DistributionConfig;
    return { found: true, distribution, etag, standard: config !== undefined && isStandardDistribution(config) };
  } catch (error) {
    if (isDistributionMissing(error)) return { found: false };
    throw error;
  }
}
