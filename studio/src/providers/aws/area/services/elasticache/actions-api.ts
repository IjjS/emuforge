import {
  AddTagsToResourceCommand,
  DeleteCacheClusterCommand,
  RebootCacheClusterCommand,
  RemoveTagsFromResourceCommand,
  type Tag,
} from '@aws-sdk/client-elasticache';

import { sendRequest } from '../../../../../lib/aws/request';
import type { TagRow } from '../../lib/tag-rows';
import { elasticacheClient } from './api';

export const ACTION_OPERATIONS = {
  reboot: 'RebootCacheCluster',
  delete: 'DeleteCacheCluster',
  saveTag: 'AddTagsToResource',
  removeTag: 'RemoveTagsFromResource',
} as const;

export function isTagKey(key: string | undefined): key is string {
  return key !== undefined && key !== '';
}

export function hasTagKey(tags: readonly Tag[], key: string): boolean {
  return isTagKey(key) && tags.some((tag) => tag.Key === key);
}

export function rebootCluster(endpoint: string, id: string, nodes: readonly string[], signal: AbortSignal) {
  const command = new RebootCacheClusterCommand({ CacheClusterId: id, CacheNodeIdsToReboot: [...nodes] });
  return sendRequest(
    ACTION_OPERATIONS.reboot,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function deleteCluster(endpoint: string, id: string, signal: AbortSignal) {
  const command = new DeleteCacheClusterCommand({ CacheClusterId: id });
  return sendRequest(
    ACTION_OPERATIONS.delete,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function saveTag(endpoint: string, arn: string, tag: TagRow, signal: AbortSignal) {
  const command = new AddTagsToResourceCommand({ ResourceName: arn, Tags: [{ Key: tag.key, Value: tag.value }] });
  return sendRequest(
    ACTION_OPERATIONS.saveTag,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export function removeTag(endpoint: string, arn: string, key: string, signal: AbortSignal) {
  const command = new RemoveTagsFromResourceCommand({ ResourceName: arn, TagKeys: [key] });
  return sendRequest(
    ACTION_OPERATIONS.removeTag,
    (abortSignal) => elasticacheClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
