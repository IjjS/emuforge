import { ChangeTagsForResourceCommand, UpdateHostedZoneCommentCommand } from '@aws-sdk/client-route-53';

import { sendRequest } from '../../../../../lib/aws/request';
import { route53Client } from './client';
import type { ZoneTag } from './tags-api';

export const UPDATE_ZONE_COMMENT = 'UpdateHostedZoneComment';
export const CHANGE_ZONE_TAGS = 'ChangeTagsForResource';

export async function updateZoneComment(
  endpoint: string,
  zoneId: string,
  comment: string,
  signal: AbortSignal,
): Promise<void> {
  const command = new UpdateHostedZoneCommentCommand({ Id: zoneId, ...(comment !== '' && { Comment: comment }) });
  await sendRequest(
    UPDATE_ZONE_COMMENT,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function changeZoneTags(
  endpoint: string,
  zoneId: string,
  addTags: readonly ZoneTag[],
  removeKeys: string[],
  signal: AbortSignal,
): Promise<void> {
  const command = new ChangeTagsForResourceCommand({
    ResourceType: 'hostedzone',
    ResourceId: zoneId,
    ...(addTags.length > 0 && { AddTags: addTags.map(({ key, value }) => ({ Key: key, Value: value })) }),
    ...(removeKeys.length > 0 && { RemoveTagKeys: removeKeys }),
  });
  await sendRequest(CHANGE_ZONE_TAGS, (abortSignal) => route53Client(endpoint).send(command, { abortSignal }), signal);
}
