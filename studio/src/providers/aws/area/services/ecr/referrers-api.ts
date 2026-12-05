import { ListImageReferrersCommand } from '@aws-sdk/client-ecr';

import type { TokenPage } from '../../components/use-token-listing';
import { sendEcr } from './client';
import { classifyImageStatus, type ImageStatus } from './image-api';

export const LIST_IMAGE_REFERRERS = 'ListImageReferrers';
export const REFERRERS_PAGE_SIZE = 25;

export interface Referrer {
  digest: string | undefined;
  artifactType: string | undefined;
  mediaType: string | undefined;
  size: number | undefined;
  annotations: { key: string; value: string }[];
  status: ImageStatus;
}

export async function listReferrers(
  endpoint: string,
  name: string,
  digest: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<Referrer>> {
  const output = await sendEcr(
    endpoint,
    LIST_IMAGE_REFERRERS,
    (client, abortSignal) =>
      client.send(
        new ListImageReferrersCommand({
          repositoryName: name,
          subjectId: { imageDigest: digest },
          filter: { artifactStatus: 'ANY' },
          maxResults: REFERRERS_PAGE_SIZE,
          ...(token === undefined ? {} : { nextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return {
    items: (output.referrers ?? []).map(({ digest, artifactType, mediaType, size, annotations, artifactStatus }) => ({
      digest,
      artifactType,
      mediaType,
      size,
      annotations: Object.entries(annotations ?? {})
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, value]) => ({ key, value })),
      status: classifyImageStatus(artifactStatus),
    })),
    ...(output.nextToken === undefined ? {} : { next: output.nextToken }),
  };
}
