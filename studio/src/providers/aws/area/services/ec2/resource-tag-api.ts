import { CreateTagsCommand, DeleteTagsCommand } from '@aws-sdk/client-ec2';

import { sendEc2, type Tag } from '../../lib/ec2-client';

// The two tag requests of an existing security group or key pair (issue 868, requirement R4): one resource by its ID
// and one tag per request, so nothing else the resource holds is sent.

/** The operations of a tag action, as a failure names them. */
export const TAG_OPERATIONS = { put: 'CreateTags', delete: 'DeleteTags' } as const;

/** `CreateTags` with one tag: adds its key, or replaces the value the key has. An empty value is sent as one. */
export async function putResourceTag(endpoint: string, id: string, tag: Tag, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    TAG_OPERATIONS.put,
    (client, abortSignal) =>
      client.send(new CreateTagsCommand({ Resources: [id], Tags: [{ Key: tag.key, Value: tag.value }] }), {
        abortSignal,
      }),
    signal,
  );
}

/**
 * `DeleteTags` with one key and no value: with a value that is not the stored one the emulator answers 200 and keeps
 * the tag. It answers 200 for a resource it does not hold too, so its success says nothing of the resource.
 */
export async function deleteResourceTag(endpoint: string, id: string, key: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    TAG_OPERATIONS.delete,
    (client, abortSignal) =>
      client.send(new DeleteTagsCommand({ Resources: [id], Tags: [{ Key: key }] }), { abortSignal }),
    signal,
  );
}
