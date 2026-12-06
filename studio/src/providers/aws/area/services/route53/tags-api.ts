import { ListTagsForResourceCommand } from '@aws-sdk/client-route-53';

import { sendRequest } from '../../../../../lib/aws/request';
import { route53Client } from './client';

export const LIST_ZONE_TAGS = 'ListTagsForResource';

export interface ZoneTag {
  key: string;
  value: string;
}

export async function listZoneTags(endpoint: string, zoneId: string, signal: AbortSignal): Promise<ZoneTag[]> {
  const command = new ListTagsForResourceCommand({ ResourceType: 'hostedzone', ResourceId: zoneId });
  const answer = await sendRequest(
    LIST_ZONE_TAGS,
    (abortSignal) => route53Client(endpoint).send(command, { abortSignal }),
    signal,
  );
  return (answer.ResourceTagSet?.Tags ?? []).map(({ Key, Value }) => ({ key: Key ?? '', value: Value ?? '' }));
}
