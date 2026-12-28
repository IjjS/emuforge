import {
  AddTagsToResourceCommand,
  ListTagsForResourceCommand,
  RemoveTagsFromResourceCommand,
} from '@aws-sdk/client-rds';

import { sendRds, text } from './api';

// The tags of one resource of RDS, by the ARN the emulator returned for it (issue 584). Each write changes one tag
// and leaves the others as they are.

export const RESOURCE_TAG_OPERATIONS = {
  list: 'ListTagsForResource',
  save: 'AddTagsToResource',
  remove: 'RemoveTagsFromResource',
} as const;

/** A tag as the answer gives it: no value and the empty string are two answers. */
export interface ResourceTag {
  key: string;
  value?: string;
}

/** Every tag of the resource `arn`, in the answer's order. */
export async function listResourceTags(endpoint: string, arn: string, signal: AbortSignal): Promise<ResourceTag[]> {
  const output = await sendRds(
    endpoint,
    RESOURCE_TAG_OPERATIONS.list,
    (client, abortSignal) => client.send(new ListTagsForResourceCommand({ ResourceName: arn }), { abortSignal }),
    signal,
  );
  return (output.TagList ?? []).flatMap(({ Key, Value }) => {
    const key = text(Key);
    if (key === undefined) return [];
    return [Value === undefined ? { key } : { key, value: Value }];
  });
}

/** Whether `tags` hold `key`, so that saving it would replace a value: keys that differ by case are two keys. */
export function holdsTagKey(tags: readonly ResourceTag[], key: string): boolean {
  return tags.some((tag) => tag.key === key);
}

/** Adds the one tag, or replaces the value of its key. */
export async function saveResourceTag(
  endpoint: string,
  arn: string,
  { key, value }: Required<ResourceTag>,
  signal: AbortSignal,
): Promise<void> {
  await sendRds(
    endpoint,
    RESOURCE_TAG_OPERATIONS.save,
    (client, abortSignal) =>
      client.send(new AddTagsToResourceCommand({ ResourceName: arn, Tags: [{ Key: key, Value: value }] }), {
        abortSignal,
      }),
    signal,
  );
}

/** Removes the tag of the one `key`. */
export async function removeResourceTag(
  endpoint: string,
  arn: string,
  key: string,
  signal: AbortSignal,
): Promise<void> {
  await sendRds(
    endpoint,
    RESOURCE_TAG_OPERATIONS.remove,
    (client, abortSignal) =>
      client.send(new RemoveTagsFromResourceCommand({ ResourceName: arn, TagKeys: [key] }), { abortSignal }),
    signal,
  );
}
