import { CloudFrontClient } from '@aws-sdk/client-cloudfront';

import { createAwsClient } from '../../../../../lib/aws/client-factory';

const clients = new Map<string, CloudFrontClient>();

export function cloudFrontClient(endpoint: string): CloudFrontClient {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(CloudFrontClient, { endpoint }, { maxAttempts: 1 });
    clients.set(endpoint, client);
  }
  return client;
}
