import { useState } from 'react';

import {
  DESCRIBE_SECURITY_GROUPS,
  listSecurityGroupChoices,
  type SecurityGroupChoice,
} from '../../components/security-group-choices';
import { DESCRIBE_AVAILABILITY_ZONES, listAvailabilityZoneDetails } from '../../lib/ec2-availability-zones';
import type { CacheCluster } from './api';
import {
  CHOICE_OPERATIONS,
  findChoice,
  isSecurityGroupInVpc,
  isZoneInSubnet,
  listSubnetGroups,
  type SubnetGroupChoice,
} from './choice-api';
import { useChoiceCheck } from './choice-queries';

export function useHeldSubnet(endpoint: string | undefined, name: string | undefined) {
  return useChoiceCheck(
    endpoint,
    CHOICE_OPERATIONS.subnets,
    ['held-subnet', name],
    name !== undefined,
    async (at, signal) =>
      name === undefined
        ? null
        : ((await findChoice(
            (marker) => listSubnetGroups(at, marker, signal),
            (row) => row.CacheSubnetGroupName === name,
          )) ?? null),
  );
}

export function useGrowthZones(endpoint: string | undefined, subnet: SubnetGroupChoice | undefined, active: boolean) {
  const [visit, setVisit] = useState(0);
  const zones = useChoiceCheck(
    endpoint,
    DESCRIBE_AVAILABILITY_ZONES,
    ['growth-zones', subnet?.CacheSubnetGroupName, subnet?.Subnets, visit],
    active && visit > 0,
    async (at, signal) =>
      (await listAvailabilityZoneDetails(at, signal)).filter(({ name }) => isZoneInSubnet(name, subnet)),
  );
  return { ...zones, refresh: () => setVisit((generation) => generation + 1) };
}

export function cacheNodeChoices(cluster: CacheCluster | undefined) {
  return (cluster?.CacheNodes ?? []).flatMap((node) =>
    node.CacheNodeId ? [{ ...node, CacheNodeId: node.CacheNodeId }] : [],
  );
}

export type CacheNodeChoice = ReturnType<typeof cacheNodeChoices>[number];

export function useReplacementGroups(
  endpoint: string | undefined,
  vpcId: string | undefined,
  groups: readonly SecurityGroupChoice[],
  active: boolean,
) {
  const ids = groups.map(({ id }) => id);
  return useChoiceCheck(
    endpoint,
    DESCRIBE_SECURITY_GROUPS,
    ['replacement-security-groups', vpcId, ids],
    active && groups.some(({ vpcId }) => vpcId === undefined),
    async (at, signal) => {
      const found = new Map<string, SecurityGroupChoice>();
      let marker: string | undefined;
      do {
        const page = await listSecurityGroupChoices(at, { vpcId }, marker, signal);
        for (const row of page.choices) {
          if (ids.includes(row.id) && isSecurityGroupInVpc(row, vpcId)) found.set(row.id, row);
        }
        marker = page.nextToken;
      } while (found.size < ids.length && marker !== undefined);
      return groups.map((group) => found.get(group.id) ?? group);
    },
  );
}
