import { DescribeAvailabilityZonesCommand, DescribeRegionsCommand } from '@aws-sdk/client-ec2';

import { DESCRIBE_AVAILABILITY_ZONES } from '../../../lib/ec2-availability-zones';
import { sendEc2, text } from '../../../lib/ec2-client';

export const DESCRIBE_REGIONS = 'DescribeRegions';

export interface RoutingRegion {
  name: string;
  optInStatus?: string;
}

export interface LocalZoneGroup {
  name: string;
  zones: string[];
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

export async function listLocalZoneGroups(endpoint: string, signal: AbortSignal): Promise<LocalZoneGroup[]> {
  const output = await sendEc2(
    endpoint,
    DESCRIBE_AVAILABILITY_ZONES,
    (client, abortSignal) =>
      client.send(new DescribeAvailabilityZonesCommand({ AllAvailabilityZones: true }), { abortSignal }),
    signal,
  );
  const groups = new Map<string, Set<string>>();
  for (const { ZoneType, GroupName, ZoneName } of output.AvailabilityZones ?? []) {
    const group = text(GroupName);
    if (ZoneType !== 'local-zone' || group === undefined) continue;
    const zones = groups.get(group) ?? new Set<string>();
    groups.set(group, zones);
    const name = text(ZoneName);
    if (name !== undefined) zones.add(name);
  }
  return Array.from(groups, ([name, zones]) => ({ name, zones: [...zones] }));
}
