import {
  CreateDistributionCommand,
  CreateDistributionWithTagsCommand,
  GetDistributionConfigCommand,
  UpdateDistributionCommand,
  type CreateDistributionResult,
  type DistributionConfig,
} from '@aws-sdk/client-cloudfront';

import { RequestError, sendRequest } from '../../../../../../../lib/aws/request';
import { isDistributionMissing } from '../../api';
import { cloudFrontClient } from '../../client';

export const CONFIG_OPERATIONS = {
  create: 'CreateDistribution',
  createTagged: 'CreateDistributionWithTags',
  read: 'GetDistributionConfig',
  update: 'UpdateDistribution',
} as const;

type CreateOperation = typeof CONFIG_OPERATIONS.create | typeof CONFIG_OPERATIONS.createTagged;

function createdDistribution(result: CreateDistributionResult, operation: CreateOperation) {
  const id = result.Distribution?.Id;
  if (!id) {
    throw new RequestError({
      kind: 'other',
      operation,
      code: 'The response did not identify the created distribution',
    });
  }
  return { id, arn: result.Distribution?.ARN };
}

export async function createDistribution(endpoint: string, config: DistributionConfig, signal: AbortSignal) {
  const command = new CreateDistributionCommand({ DistributionConfig: config });
  const result = await sendRequest(
    CONFIG_OPERATIONS.create,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return createdDistribution(result, CONFIG_OPERATIONS.create);
}

export async function createTaggedDistribution(
  endpoint: string,
  config: DistributionConfig,
  items: { Key: string; Value: string }[],
  signal: AbortSignal,
) {
  const command = new CreateDistributionWithTagsCommand({
    DistributionConfigWithTags: { DistributionConfig: config, Tags: { Items: items } },
  });
  const result = await sendRequest(
    CONFIG_OPERATIONS.createTagged,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return createdDistribution(result, CONFIG_OPERATIONS.createTagged);
}

export type ConfigRead =
  { found: false } | { found: true; config: DistributionConfig | undefined; etag: string | undefined };

export async function readConfig(endpoint: string, id: string, signal: AbortSignal): Promise<ConfigRead> {
  const command = new GetDistributionConfigCommand({ Id: id });
  try {
    const { DistributionConfig: config, ETag: etag } = await sendRequest(
      CONFIG_OPERATIONS.read,
      (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
      signal,
    );
    return { found: true, config, etag };
  } catch (error) {
    if (isDistributionMissing(error)) return { found: false };
    throw error;
  }
}

export async function updateDistribution(
  endpoint: string,
  id: string,
  etag: string,
  config: DistributionConfig,
  signal: AbortSignal,
) {
  const command = new UpdateDistributionCommand({ Id: id, IfMatch: etag, DistributionConfig: config });
  await sendRequest(
    CONFIG_OPERATIONS.update,
    (abortSignal) => cloudFrontClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
