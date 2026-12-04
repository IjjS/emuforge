import { KinesisClient } from '@aws-sdk/client-kinesis';

import { createAwsClient } from '../../../../../lib/aws/client-factory';

const clients = new Map<string, KinesisClient>();

export function kinesisClient(endpoint: string): KinesisClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(KinesisClient, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}
