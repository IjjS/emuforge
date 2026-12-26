import { ListOutpostsCommand, OutpostsClient } from '@aws-sdk/client-outposts';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { sendRequest } from '../../../../../../lib/aws/request';
import type { TokenPage } from '../../../components/use-token-listing';

export const LIST_OUTPOSTS = 'ListOutposts';

const PAGE_SIZE = 50;

/** An Outpost in any state: the emulator keeps a new one pending and still accepts it. */
export interface OutpostChoice {
  arn: string;
  name: string | undefined;
  zone: string | undefined;
  lifecycle: string | undefined;
}

const clients = new Map<string, OutpostsClient>();

function outpostsClient(endpoint: string): OutpostsClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(OutpostsClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

export async function listOutposts(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<OutpostChoice>> {
  const command = new ListOutpostsCommand({
    MaxResults: PAGE_SIZE,
    ...(token === undefined ? {} : { NextToken: token }),
  });
  const { Outposts: outposts, NextToken: next } = await sendRequest(
    LIST_OUTPOSTS,
    (abortSignal) => outpostsClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    items: (outposts ?? []).flatMap((outpost) =>
      outpost.OutpostArn
        ? [
            {
              arn: outpost.OutpostArn,
              name: outpost.Name,
              zone: outpost.AvailabilityZone,
              lifecycle: outpost.LifeCycleStatus,
            },
          ]
        : [],
    ),
    ...(next ? { next } : {}),
  };
}
