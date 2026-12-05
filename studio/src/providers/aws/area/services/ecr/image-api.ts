import { BatchDeleteImageCommand, DescribeImagesCommand } from '@aws-sdk/client-ecr';

import { RequestError } from '../../../../../lib/aws/request';
import { classify } from './classify';
import { sendEcr } from './client';
import { DELETE_IMAGE, DESCRIBE_IMAGES, type RepositoryImage } from './images-api';
import { policyNotFound } from './policy-api';

const IMAGE_STATUSES = ['ACTIVE', 'ARCHIVED', 'ACTIVATING'] as const;

export function classifyImageStatus(value: string | undefined) {
  return classify(IMAGE_STATUSES, value);
}

export type ImageStatus = ReturnType<typeof classifyImageStatus>;
export type ImageRow = Omit<RepositoryImage, 'imageStatus'> & { imageStatus: ImageStatus };

export type ImageRead =
  { kind: 'found'; image: ImageRow } | { kind: 'image-not-found' } | { kind: 'repository-not-found' };

export type RemoveTagResult =
  { kind: 'removed' } | { kind: 'moved' } | { kind: 'refused'; code?: string | undefined; reason?: string | undefined };

function describeImage(
  endpoint: string,
  name: string,
  imageId: { imageDigest: string; imageTag?: string },
  signal: AbortSignal,
) {
  return sendEcr(
    endpoint,
    DESCRIBE_IMAGES,
    (client, abortSignal) =>
      client.send(new DescribeImagesCommand({ repositoryName: name, imageIds: [imageId] }), { abortSignal }),
    signal,
  );
}

export async function readImage(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<ImageRead> {
  try {
    const output = await describeImage(endpoint, name, { imageDigest: digest }, signal);
    const row = output.imageDetails?.[0];
    if (row === undefined) return { kind: 'image-not-found' };

    return {
      kind: 'found',
      image: { ...row, imageTags: row.imageTags ?? [], imageStatus: classifyImageStatus(row.imageStatus) },
    };
  } catch (error) {
    if (
      !signal.aborted &&
      error instanceof RequestError &&
      error.failure.kind === 'other' &&
      error.failure.sessionRefused !== true
    ) {
      if (error.failure.code === 'ImageNotFoundException') return { kind: 'image-not-found' };
      if (error.failure.code === 'RepositoryNotFoundException') return { kind: 'repository-not-found' };
    }
    throw error;
  }
}

export async function removeTag(
  endpoint: string,
  name: string,
  digest: string,
  tag: string,
  signal: AbortSignal,
): Promise<RemoveTagResult> {
  const read = await describeImage(endpoint, name, { imageDigest: digest, imageTag: tag }, signal).catch(
    (error: unknown) => policyNotFound(error, signal, 'ImageNotFoundException'),
  );
  if (read?.imageDetails?.[0] === undefined) return { kind: 'moved' };

  const output = await sendEcr(
    endpoint,
    DELETE_IMAGE,
    (client, abortSignal) =>
      client.send(new BatchDeleteImageCommand({ repositoryName: name, imageIds: [{ imageTag: tag }] }), {
        abortSignal,
      }),
    signal,
  );
  if (output.imageIds?.some(({ imageTag }) => imageTag === tag)) return { kind: 'removed' };

  const failure = output.failures?.[0];
  return { kind: 'refused', code: failure?.failureCode, reason: failure?.failureReason };
}
