import { ListTagsForResourceCommand, TagResourceCommand, UntagResourceCommand, type Tag } from '@aws-sdk/client-acm';

import { sendRequest } from '../../../../../../../lib/aws/request';
import { acmClient } from '../../../../components/certificate-list';
import type { ChangedTag } from '../../shared/tags/changes';

/** The tag operations of the ACME resources. The emulator refuses a certificate's ARN here. */
export const RESOURCE_TAG_OPERATIONS = {
  read: 'ListTagsForResource',
  save: 'TagResource',
  remove: 'UntagResource',
} as const;

/** A tag without a value is sent as its key alone. */
export function tagInput(tags: readonly ChangedTag[]): Tag[] {
  return tags.map(({ key, value }) => ({ Key: key, ...(value !== undefined && { Value: value }) }));
}

export async function listTagsForResource(endpoint: string, arn: string, signal: AbortSignal): Promise<Tag[]> {
  const command = new ListTagsForResourceCommand({ ResourceArn: arn });
  const { Tags: tags } = await sendRequest(
    RESOURCE_TAG_OPERATIONS.read,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return tags ?? [];
}

export async function tagResource(
  endpoint: string,
  arn: string,
  tags: readonly ChangedTag[],
  signal: AbortSignal,
): Promise<void> {
  const command = new TagResourceCommand({ ResourceArn: arn, Tags: tagInput(tags) });
  await sendRequest(
    RESOURCE_TAG_OPERATIONS.save,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function untagResource(endpoint: string, arn: string, key: string, signal: AbortSignal): Promise<void> {
  const command = new UntagResourceCommand({ ResourceArn: arn, TagKeys: [key] });
  await sendRequest(
    RESOURCE_TAG_OPERATIONS.remove,
    (abortSignal) => acmClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
