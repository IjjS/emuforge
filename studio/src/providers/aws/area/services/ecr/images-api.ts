import { BatchDeleteImageCommand, DescribeImagesCommand, type ImageDetail } from '@aws-sdk/client-ecr';

import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';

export const IMAGES_PAGE_SIZE = 25;
export const DESCRIBE_IMAGES = 'DescribeImages';
export const DELETE_IMAGE = 'BatchDeleteImage';

export type ImageChoice = 'all' | 'tagged' | 'untagged';
export type RepositoryImage = Omit<ImageDetail, 'imageTags'> & { imageTags: string[] };
export type DeleteImageResult =
  { kind: 'deleted' } | { kind: 'refused'; code?: string | undefined; reason?: string | undefined };

const TAG_STATUS = { tagged: 'TAGGED', untagged: 'UNTAGGED' } as const;

export async function listImages(
  endpoint: string,
  name: string,
  choice: ImageChoice,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<RepositoryImage>> {
  const output = await sendEcr(
    endpoint,
    DESCRIBE_IMAGES,
    (client, abortSignal) =>
      client.send(
        new DescribeImagesCommand({
          repositoryName: name,
          maxResults: IMAGES_PAGE_SIZE,
          ...(choice === 'all' ? {} : { filter: { tagStatus: TAG_STATUS[choice] } }),
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: (output.imageDetails ?? []).map((image) => ({ ...image, imageTags: image.imageTags ?? [] })),
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}

export async function deleteImage(
  endpoint: string,
  name: string,
  digest: string,
  signal: AbortSignal,
): Promise<DeleteImageResult> {
  const output = await sendEcr(
    endpoint,
    DELETE_IMAGE,
    (client, abortSignal) =>
      client.send(new BatchDeleteImageCommand({ repositoryName: name, imageIds: [{ imageDigest: digest }] }), {
        abortSignal,
      }),
    signal,
  );
  if (output.imageIds?.some(({ imageDigest }) => imageDigest === digest)) return { kind: 'deleted' };
  const failure = output.failures?.[0];
  return { kind: 'refused', code: failure?.failureCode, reason: failure?.failureReason };
}
