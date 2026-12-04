import {
  PutImageScanningConfigurationCommand,
  PutImageTagMutabilityCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type ImageTagMutability,
} from '@aws-sdk/client-ecr';

import type { TagRow } from '../../lib/tag-rows';
import { sendEcr } from './client';
import { exclusionFilterInputs } from './repository-form';

export const PUT_TAG_MUTABILITY = 'PutImageTagMutability';
export const PUT_SCAN_ON_PUSH = 'PutImageScanningConfiguration';
export const TAG_REPOSITORY = 'TagResource';
export const UNTAG_REPOSITORY = 'UntagResource';

export async function putTagMutability(
  endpoint: string,
  repositoryName: string,
  mutability: ImageTagMutability,
  filters: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const exclusions = exclusionFilterInputs(mutability, filters);
  await sendEcr(
    endpoint,
    PUT_TAG_MUTABILITY,
    (client, abortSignal) =>
      client.send(
        new PutImageTagMutabilityCommand({
          repositoryName,
          imageTagMutability: mutability,
          ...(exclusions === undefined ? {} : { imageTagMutabilityExclusionFilters: exclusions }),
        }),
        { abortSignal },
      ),
    signal,
  );
}

export async function putScanOnPush(
  endpoint: string,
  repositoryName: string,
  scanOnPush: boolean,
  signal: AbortSignal,
): Promise<void> {
  await sendEcr(
    endpoint,
    PUT_SCAN_ON_PUSH,
    (client, abortSignal) =>
      client.send(
        new PutImageScanningConfigurationCommand({ repositoryName, imageScanningConfiguration: { scanOnPush } }),
        { abortSignal },
      ),
    signal,
  );
}

export async function tagRepository(
  endpoint: string,
  resourceArn: string,
  tags: readonly TagRow[],
  signal: AbortSignal,
): Promise<void> {
  await sendEcr(
    endpoint,
    TAG_REPOSITORY,
    (client, abortSignal) =>
      client.send(
        new TagResourceCommand({ resourceArn, tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
        { abortSignal },
      ),
    signal,
  );
}

export async function untagRepository(
  endpoint: string,
  resourceArn: string,
  tagKeys: string[],
  signal: AbortSignal,
): Promise<void> {
  await sendEcr(
    endpoint,
    UNTAG_REPOSITORY,
    (client, abortSignal) => client.send(new UntagResourceCommand({ resourceArn, tagKeys }), { abortSignal }),
    signal,
  );
}
