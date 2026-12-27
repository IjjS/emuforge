import { DescribeVpcEndpointServiceConfigurationsCommand } from '@aws-sdk/client-ec2';

import type { TokenPage } from '../../../../components/use-token-listing';
import { sendEc2, text, withValues } from '../../../../lib/ec2-client';

export const DESCRIBE_ENDPOINT_SERVICES = 'DescribeVpcEndpointServiceConfigurations';

/** How many services one page of the form asks for; the emulator refuses fewer than 5. */
export const ENDPOINT_SERVICE_PAGE_SIZE = 50;

/** An endpoint service the account itself holds. */
export interface EndpointServiceChoice {
  /** `ServiceName`, what a stream takes. It takes neither the service's ID nor an endpoint's. */
  name: string;
  id?: string;
  state?: string;
}

/** One page of the account's own endpoint services, without the services AWS offers. */
export async function describeVpcEndpointServiceConfigurations(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
  pageSize: number = ENDPOINT_SERVICE_PAGE_SIZE,
): Promise<TokenPage<EndpointServiceChoice>> {
  const output = await sendEc2(
    endpoint,
    DESCRIBE_ENDPOINT_SERVICES,
    (client, abortSignal) =>
      client.send(
        new DescribeVpcEndpointServiceConfigurationsCommand({
          MaxResults: pageSize,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.ServiceConfigurations ?? []).flatMap(({ ServiceName, ServiceId, ServiceState }) => {
    const name = text(ServiceName);
    return name === undefined
      ? []
      : [withValues<EndpointServiceChoice>({ name }, { id: text(ServiceId), state: text(ServiceState) })];
  });
  const next = text(output.NextToken);
  return next === undefined ? { items } : { items, next };
}
