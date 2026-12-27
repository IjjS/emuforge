import {
  ListTagsForDeliveryStreamCommand,
  TagDeliveryStreamCommand,
  UntagDeliveryStreamCommand,
} from '@aws-sdk/client-firehose';

import type { Tag } from '../../../components/tags';
import type { TokenPage } from '../../../components/use-token-listing';
import { OPERATIONS, sendFirehose } from './client';

/** How many tags a page asks for unless the caller chooses another size. The emulator takes up to 50. */
export const TAG_PAGE_SIZE = 10;

export interface TagPageRequest {
  /** The last key of the page before. */
  after?: string | undefined;
  limit?: number;
}

/** Tags in the emulator's order. The last key starts the next page when the emulator holds more. */
export async function listTagsForDeliveryStream(
  endpoint: string,
  name: string,
  { after, limit = TAG_PAGE_SIZE }: TagPageRequest,
  signal: AbortSignal,
): Promise<TokenPage<Tag>> {
  const command = new ListTagsForDeliveryStreamCommand({
    DeliveryStreamName: name,
    Limit: limit,
    ...(after !== undefined && { ExclusiveStartTagKey: after }),
  });
  const answer = await sendFirehose(
    endpoint,
    OPERATIONS.listTagsForDeliveryStream,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  const items = (answer.Tags ?? []).flatMap(({ Key: key, Value: value }) =>
    key === undefined ? [] : [{ key, value: value ?? '' }],
  );
  const last = items.at(-1)?.key;
  return { items, ...(answer.HasMoreTags === true && last !== undefined && { next: last }) };
}

/** Add the given tags, or overwrite the ones with the same key. Others keep their values. */
export async function tagDeliveryStream(
  endpoint: string,
  name: string,
  tags: readonly Tag[],
  signal: AbortSignal,
): Promise<void> {
  const command = new TagDeliveryStreamCommand({
    DeliveryStreamName: name,
    Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })),
  });
  await sendFirehose(
    endpoint,
    OPERATIONS.tagDeliveryStream,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}

export async function untagDeliveryStream(
  endpoint: string,
  name: string,
  keys: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const command = new UntagDeliveryStreamCommand({ DeliveryStreamName: name, TagKeys: [...keys] });
  await sendFirehose(
    endpoint,
    OPERATIONS.untagDeliveryStream,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
}
