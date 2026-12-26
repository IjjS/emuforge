import { ListTagsForResourceCommand, TagResourceCommand, UntagResourceCommand } from '@aws-sdk/client-eks';

import { OPERATIONS, sendEks } from './client';

export type ClusterTags = Readonly<Record<string, string>>;

export async function listTagsForResource(
  endpoint: string,
  resourceArn: string,
  signal: AbortSignal,
): Promise<ClusterTags> {
  const command = new ListTagsForResourceCommand({ resourceArn });
  const { tags } = await sendEks(
    endpoint,
    OPERATIONS.listTagsForResource,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return tags ?? {};
}

/** Add or change the given pairs. Keys left out keep their values. */
export async function tagResource(
  endpoint: string,
  resourceArn: string,
  tags: ClusterTags,
  signal: AbortSignal,
): Promise<void> {
  const command = new TagResourceCommand({ resourceArn, tags });
  await sendEks(
    endpoint,
    OPERATIONS.tagResource,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

export async function untagResource(
  endpoint: string,
  resourceArn: string,
  tagKeys: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const command = new UntagResourceCommand({ resourceArn, tagKeys: [...tagKeys] });
  await sendEks(
    endpoint,
    OPERATIONS.untagResource,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}
