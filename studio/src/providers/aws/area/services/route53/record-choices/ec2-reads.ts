import { DescribeAvailabilityZonesCommand } from '@aws-sdk/client-ec2';

import { DESCRIBE_AVAILABILITY_ZONES } from '../../../lib/ec2-availability-zones';
import { sendEc2, text } from '../../../lib/ec2-client';

export { DESCRIBE_REGIONS, listRoutingRegions, type RoutingRegion } from '../../../lib/ec2-regions';

export interface LocalZoneGroup {
  name: string;
  zones: string[];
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
