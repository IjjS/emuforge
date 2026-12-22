import { DescribeRegionsCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text } from './ec2-client';

export const DESCRIBE_REGIONS = 'DescribeRegions';

export interface RoutingRegion {
  name: string;
  optInStatus?: string;
}

export async function listRoutingRegions(endpoint: string, signal: AbortSignal): Promise<RoutingRegion[]> {
  const output = await sendEc2(
    endpoint,
    DESCRIBE_REGIONS,
    (client, abortSignal) => client.send(new DescribeRegionsCommand({ AllRegions: true }), { abortSignal }),
    signal,
  );
  return (output.Regions ?? []).flatMap(({ RegionName, OptInStatus }) => {
    const name = text(RegionName);
    const optInStatus = text(OptInStatus);
    return name === undefined ? [] : [{ name, ...(optInStatus === undefined ? {} : { optInStatus }) }];
  });
}
