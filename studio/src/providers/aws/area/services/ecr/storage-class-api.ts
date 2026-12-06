import { UpdateImageStorageClassCommand, type TargetStorageClass } from '@aws-sdk/client-ecr';

import { sendEcr } from './client';
import { classifyImageStatus, type ImageStatus } from './image-api';

export const UPDATE_IMAGE_STORAGE_CLASS = 'UpdateImageStorageClass';

export async function updateImageStorageClass(
  endpoint: string,
  name: string,
  digest: string,
  target: TargetStorageClass,
  signal: AbortSignal,
): Promise<ImageStatus> {
  const output = await sendEcr(
    endpoint,
    UPDATE_IMAGE_STORAGE_CLASS,
    (client, abortSignal) =>
      client.send(
        new UpdateImageStorageClassCommand({
          repositoryName: name,
          imageId: { imageDigest: digest },
          targetStorageClass: target,
        }),
        { abortSignal },
      ),
    signal,
  );
  return classifyImageStatus(output.imageStatus);
}

export function isActivating(status: ImageStatus): boolean {
  return status.kind === 'known' && status.value === 'ACTIVATING';
}

export function storageClassActions(status: ImageStatus): { archive: boolean; restore: boolean } {
  return {
    archive: status.kind === 'given' || status.value === 'ACTIVE',
    restore: status.kind === 'given' || status.value === 'ARCHIVED',
  };
}
