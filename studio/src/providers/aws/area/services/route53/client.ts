import { Route53Client } from '@aws-sdk/client-route-53';

import { createAwsClient } from '../../../../../lib/aws/client-factory';

const clients = new Map<string, Route53Client>();

export function route53Client(endpoint: string): Route53Client {
  let client = clients.get(endpoint);
  if (client === undefined) {
    client = createAwsClient(Route53Client, { endpoint });
    clients.set(endpoint, client);
  }
  return client;
}
