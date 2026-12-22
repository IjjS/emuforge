import type { AZMode, CreateCacheClusterCommandInput, IpDiscovery, NetworkType } from '@aws-sdk/client-elasticache';

import type { SecurityGroupChoice } from '../../components/security-group-choices';
import type { AvailabilityZone } from '../../lib/ec2-availability-zones';
import type { TagRow } from '../../lib/tag-rows';
import {
  discoveryTypesFor,
  isMemcached,
  isSecurityGroupInVpc,
  isZoneInSubnet,
  networkTypesFor,
  type EngineChoice,
  type ParameterGroupChoice,
  type ReplicationGroupChoice,
  type SubnetGroupChoice,
  type VersionChoice,
} from './choice-api';
import type { OrderedZones, Placement } from './components/form-placement-fields';
import { clusterPort, positiveInteger } from './create-api';

export type CreateMode = 'standalone' | 'membership';

export interface StandaloneFields {
  engine?: EngineChoice | undefined;
  version?: VersionChoice | undefined;
  versionFor?: string | undefined;
  parameter?: ParameterGroupChoice | undefined;
  type: string;
  count: string;
  azMode?: AZMode | undefined;
  placement: Placement;
  zone?: AvailabilityZone | undefined;
  zones: OrderedZones;
  subnet?: SubnetGroupChoice | undefined;
  securityGroups: SecurityGroupChoice[];
  network?: NetworkType | undefined;
  discovery?: IpDiscovery | undefined;
  port: string;
  encryption?: 'enabled' | 'disabled' | undefined;
  tags: TagRow[];
}

export const INITIAL_STANDALONE: StandaloneFields = {
  type: '',
  count: '1',
  placement: 'automatic',
  zones: {},
  securityGroups: [],
  port: '',
  tags: [],
};

export function standaloneDiffers(form: StandaloneFields): boolean {
  return (
    form.engine !== undefined ||
    form.version !== undefined ||
    form.parameter !== undefined ||
    form.type !== '' ||
    form.count !== '1' ||
    form.azMode !== undefined ||
    form.placement !== 'automatic' ||
    form.subnet !== undefined ||
    form.securityGroups.length > 0 ||
    form.network !== undefined ||
    form.discovery !== undefined ||
    form.port !== '' ||
    form.encryption !== undefined ||
    form.tags.length > 0
  );
}

export function reconcileNetwork(
  form: StandaloneFields,
  subnet: SubnetGroupChoice | undefined,
  network: NetworkType | undefined,
) {
  const compatible = network !== undefined && networkTypesFor(subnet).includes(network) ? network : undefined;
  const discovery = form.discovery;
  return {
    network: compatible,
    discovery:
      discovery !== undefined && discoveryTypesFor(compatible, subnet).includes(discovery) ? discovery : undefined,
  };
}

export function changeSubnet(form: StandaloneFields, subnet: SubnetGroupChoice | undefined): StandaloneFields {
  const inSubnet = (zone: AvailabilityZone | undefined) => zone !== undefined && isZoneInSubnet(zone.name, subnet);
  return {
    ...form,
    subnet,
    ...reconcileNetwork(form, subnet, form.network),
    securityGroups: form.securityGroups.filter((group) => isSecurityGroupInVpc(group, subnet?.VpcId)),
    zone: inSubnet(form.zone) ? form.zone : undefined,
    zones: Object.fromEntries(Object.entries(form.zones).filter(([, zone]) => inSubnet(zone))),
  };
}

export function changeCount(form: StandaloneFields, count: string): StandaloneFields {
  const parsed = positiveInteger(count);
  return {
    ...form,
    count,
    zones:
      parsed === undefined
        ? form.zones
        : Object.fromEntries(Object.entries(form.zones).filter(([index]) => Number(index) < parsed)),
  };
}

export function setOrderedZone(zones: OrderedZones, index: number, zone: AvailabilityZone | undefined): OrderedZones {
  return zone === undefined
    ? Object.fromEntries(Object.entries(zones).filter(([position]) => Number(position) !== index))
    : { ...zones, [index]: zone };
}

export function standaloneRequest(
  id: string,
  form: StandaloneFields,
  tags: readonly TagRow[],
  token: string,
): CreateCacheClusterCommandInput {
  const memcached = isMemcached(form.engine?.Engine);
  const port = clusterPort(form.port);
  return {
    CacheClusterId: id,
    Engine: form.engine?.Engine,
    EngineVersion: form.version?.EngineVersion,
    CacheNodeType: form.type,
    NumCacheNodes: memcached ? positiveInteger(form.count) : 1,
    ...(memcached && form.azMode !== undefined ? { AZMode: form.azMode } : {}),
    ...(form.placement === 'single' && form.zone !== undefined ? { PreferredAvailabilityZone: form.zone.name } : {}),
    ...(form.placement === 'per-node' && memcached
      ? {
          PreferredAvailabilityZones: Object.values(form.zones).flatMap((zone) =>
            zone === undefined ? [] : [zone.name],
          ),
        }
      : {}),
    ...(form.parameter === undefined ? {} : { CacheParameterGroupName: form.parameter.CacheParameterGroupName }),
    ...(form.subnet === undefined ? {} : { CacheSubnetGroupName: form.subnet.CacheSubnetGroupName }),
    ...(form.securityGroups.length === 0 ? {} : { SecurityGroupIds: form.securityGroups.map(({ id }) => id) }),
    ...(form.network === undefined ? {} : { NetworkType: form.network }),
    ...(form.discovery === undefined ? {} : { IpDiscovery: form.discovery }),
    ...(port === undefined ? {} : { Port: port }),
    ...(form.encryption === undefined ? {} : { TransitEncryptionEnabled: form.encryption === 'enabled' }),
    ...(token === '' ? {} : { AuthToken: token }),
    ...(tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
  };
}

export function membershipRequest(id: string, group: ReplicationGroupChoice): CreateCacheClusterCommandInput {
  return { CacheClusterId: id, ReplicationGroupId: group.ReplicationGroupId };
}
