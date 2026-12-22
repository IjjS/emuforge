import {
  DESCRIBE_SECURITY_GROUPS,
  listSecurityGroupChoices,
  type SecurityGroupChoice,
} from '../../components/security-group-choices';
import type { ChoiceOption, ChoiceSource } from '../../components/use-paged-choices';
import type { TokenPage } from '../../components/use-token-listing';
import {
  DESCRIBE_AVAILABILITY_ZONES,
  listAvailabilityZoneDetails,
  type AvailabilityZone,
} from '../../lib/ec2-availability-zones';
import {
  CHOICE_OPERATIONS,
  isCompatibleParameterGroup,
  isSecurityGroupInVpc,
  isZoneInSubnet,
  listEngines,
  listParameterGroups,
  listReplicationGroups,
  listSubnetGroups,
  listVersions,
  securityGroupsShareVpc,
  type EngineChoice,
  type ParameterGroupChoice,
  type ReplicationGroupChoice,
  type SubnetGroupChoice,
  type VersionChoice,
} from './choice-api';

function option(value: string, description?: string, details: readonly (string | undefined)[] = []): ChoiceOption {
  const tags = details.filter((part): part is string => Boolean(part));
  return { value, label: value, ...(description ? { description } : {}), ...(tags.length ? { tags } : {}) };
}

export function clusterChoiceSource<T>(
  endpoint: string | undefined,
  operation: string,
  scope: readonly unknown[],
  read: (endpoint: string, marker: string | undefined, signal: AbortSignal) => Promise<TokenPage<T>>,
  optionOf: (item: T) => ChoiceOption,
): ChoiceSource<T> {
  return {
    endpoint,
    operation,
    key: ['aws', 'elasticache', 'choices', ...scope],
    readAgainOnOpen: true,
    read: async (at, _text, marker, signal) => {
      let page = await read(at, marker, signal);
      while (page.items.length === 0 && page.next !== undefined) {
        page = await read(at, page.next, signal);
      }
      return page;
    },
    optionOf,
  };
}

export function engineChoices(endpoint: string | undefined): ChoiceSource<EngineChoice> {
  return clusterChoiceSource(
    endpoint,
    CHOICE_OPERATIONS.engines,
    ['engines'],
    async (at, _marker, signal) => ({ items: await listEngines(at, signal) }),
    (row) => option(row.Engine, row.CacheEngineDescription),
  );
}

export function versionChoices(endpoint: string | undefined, engine: string | undefined): ChoiceSource<VersionChoice> {
  return clusterChoiceSource<VersionChoice>(
    endpoint,
    CHOICE_OPERATIONS.engines,
    ['versions', engine],
    (at, marker, signal) =>
      engine === undefined ? Promise.resolve({ items: [] }) : listVersions(at, engine, marker, signal),
    (row) => option(row.EngineVersion, row.CacheEngineVersionDescription, [row.CacheParameterGroupFamily]),
  );
}

export function parameterGroupChoices(
  endpoint: string | undefined,
  family: string | undefined,
  creating: boolean,
): ChoiceSource<ParameterGroupChoice> {
  return clusterChoiceSource(
    endpoint,
    CHOICE_OPERATIONS.parameters,
    ['parameters', family, creating],
    async (at, marker, signal) => {
      const page = await listParameterGroups(at, marker, signal);
      return { ...page, items: page.items.filter((row) => isCompatibleParameterGroup(row, family, creating)) };
    },
    (row) => option(row.CacheParameterGroupName, row.Description, [row.CacheParameterGroupFamily]),
  );
}

export function subnetGroupChoices(endpoint: string | undefined): ChoiceSource<SubnetGroupChoice> {
  return clusterChoiceSource(endpoint, CHOICE_OPERATIONS.subnets, ['subnets'], listSubnetGroups, (row) =>
    option(row.CacheSubnetGroupName, row.CacheSubnetGroupDescription, [row.VpcId]),
  );
}

export function replicationGroupChoices(endpoint: string | undefined): ChoiceSource<ReplicationGroupChoice> {
  return clusterChoiceSource(endpoint, CHOICE_OPERATIONS.replication, ['replication'], listReplicationGroups, (row) =>
    option(row.ReplicationGroupId, row.Description, [row.Status, row.MemberClusters?.join(', ')]),
  );
}

export function clusterSecurityGroupChoices(
  endpoint: string | undefined,
  vpcId: string | undefined,
  selected: readonly SecurityGroupChoice[],
  replacing = false,
): ChoiceSource<SecurityGroupChoice> {
  const known = replacing ? selected.filter(({ vpcId }) => vpcId !== undefined) : selected;
  return clusterChoiceSource(
    endpoint,
    DESCRIBE_SECURITY_GROUPS,
    ['security-groups', vpcId],
    async (at, marker, signal) => {
      const page = await listSecurityGroupChoices(at, { vpcId }, marker, signal);
      return {
        items: page.choices.filter((row) => isSecurityGroupInVpc(row, vpcId)),
        ...(page.nextToken ? { next: page.nextToken } : {}),
      };
    },
    (row) => ({
      ...option(row.id, row.description, [row.name, row.vpcId]),
      ...(!selected.some((group) => group.id === row.id) && !securityGroupsShareVpc([...known, row])
        ? { disabled: true, disabledReason: 'Choose security groups in one VPC.' }
        : {}),
    }),
  );
}

export function clusterZoneChoices(
  endpoint: string | undefined,
  subnet: SubnetGroupChoice | undefined,
): ChoiceSource<AvailabilityZone> {
  return clusterChoiceSource(
    endpoint,
    DESCRIBE_AVAILABILITY_ZONES,
    ['zones', subnet?.CacheSubnetGroupName, subnet?.Subnets?.map((row) => row.SubnetAvailabilityZone?.Name)],
    async (at, _marker, signal) => ({
      items: (await listAvailabilityZoneDetails(at, signal)).filter(({ name }) => isZoneInSubnet(name, subnet)),
    }),
    (row) => option(row.name, undefined, [row.id, row.state]),
  );
}
