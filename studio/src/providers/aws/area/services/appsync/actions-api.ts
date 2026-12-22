import {
  DeleteGraphqlApiCommand,
  ListTagsForResourceCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from '@aws-sdk/client-appsync';

import { sendRequest } from '../../../../../lib/aws/request';
import type { TagRow } from '../../lib/tag-rows';
import { appsyncClient } from './api';

export const ACTION_OPERATIONS = {
  listTags: 'ListTagsForResource',
  saveTag: 'TagResource',
  removeTag: 'UntagResource',
  delete: 'DeleteGraphqlApi',
} as const;

export async function listTagsForResource(
  endpoint: string,
  arn: string,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const command = new ListTagsForResourceCommand({ resourceArn: arn });
  const { tags } = await sendRequest(
    ACTION_OPERATIONS.listTags,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return tags ?? {};
}

export async function tagResource(endpoint: string, arn: string, tag: TagRow, signal: AbortSignal): Promise<void> {
  const command = new TagResourceCommand({ resourceArn: arn, tags: { [tag.key]: tag.value } });
  await sendRequest(
    ACTION_OPERATIONS.saveTag,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function untagResource(endpoint: string, arn: string, key: string, signal: AbortSignal): Promise<void> {
  const command = new UntagResourceCommand({ resourceArn: arn, tagKeys: [key] });
  await sendRequest(
    ACTION_OPERATIONS.removeTag,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function deleteGraphqlApi(endpoint: string, id: string, signal: AbortSignal): Promise<void> {
  const command = new DeleteGraphqlApiCommand({ apiId: id });
  await sendRequest(
    ACTION_OPERATIONS.delete,
    (abortSignal) => appsyncClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
