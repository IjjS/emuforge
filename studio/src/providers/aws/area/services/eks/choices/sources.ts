import { kmsKeyChoices } from '../../../components/kms-key-choices';
import { roleChoices, type RoleChoice } from '../../../components/role-choices';
import { securityGroupChoices, type SecurityGroupChoice } from '../../../components/security-group-choices';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import type { TokenPage } from '../../../components/use-token-listing';
import {
  listSubnetChoices,
  listVpcChoices,
  NETWORK_CHOICE_OPERATIONS,
  type ChoicePage,
  type SubnetChoice,
  type VpcChoice,
} from '../../../lib/ec2-network-choices';
import {
  DESCRIBE_INSTANCE_TYPES,
  listInstanceTypeChoices,
  type InstanceTypeChoice,
} from '../../../lib/instance-type-choices';
import { OPERATIONS } from '../requests/client';
import {
  describeClusterVersions,
  isSupportedVersion,
  isVersionTarget,
  versionDirection,
  type ClusterVersion,
} from '../requests/versions';
import { LIST_OUTPOSTS, listOutposts, type OutpostChoice } from './outposts';
import { DESCRIBE_PLACEMENT_GROUPS, describePlacementGroups, type PlacementGroupChoice } from './placement-groups';

const choiceKey = (...parts: readonly unknown[]) => ['aws', 'eks', 'choices', ...parts];

/** What the emulator returned beside an option's name, with the values it left out skipped. */
function described(...details: readonly (string | undefined)[]): Pick<ChoiceOption, 'description'> {
  const description = details.filter((detail) => detail !== undefined && detail !== '').join(' · ');
  return description === '' ? {} : { description };
}

function tokenPage<T>({ choices, nextToken }: ChoicePage<T>): TokenPage<T> {
  return { items: choices, ...(nextToken === undefined ? {} : { next: nextToken }) };
}

function describeRole({ arn, path, description }: RoleChoice) {
  return described(arn, path, description);
}

/** Every IAM role. EKS checks the trust of neither a cluster role nor a node role. */
export function clusterRoleChoices(endpoint: string | undefined): ChoiceSource<RoleChoice> {
  return roleChoices(endpoint, describeRole);
}

export const CONNECTOR_PRINCIPAL = 'ssm.amazonaws.com';

/** The roles a registration accepts. */
export function connectorRoleChoices(endpoint: string | undefined): ChoiceSource<RoleChoice> {
  return roleChoices(endpoint, describeRole, CONNECTOR_PRINCIPAL);
}

export function vpcChoices(endpoint: string | undefined): ChoiceSource<VpcChoice> {
  return {
    key: choiceKey('vpcs'),
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeVpcs,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => tokenPage(await listVpcChoices(at, token, signal)),
    optionOf: ({ id, name, cidr, isDefault }) => ({
      value: id,
      label: id,
      ...described(name, cidr),
      ...(isDefault ? { tags: ['Default VPC'] } : {}),
    }),
  };
}

/** The subnets of one VPC. Nothing is read before the VPC is known. */
export function subnetChoices(endpoint: string | undefined, vpcId: string | undefined): ChoiceSource<SubnetChoice> {
  return {
    key: choiceKey('subnets', vpcId),
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeSubnets,
    filtering: 'local',
    ready: Boolean(vpcId),
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => tokenPage(await listSubnetChoices(at, token, signal, vpcId)),
    optionOf: ({ id, name, zone, cidr }) => ({ value: id, label: id, ...described(name, zone, cidr) }),
  };
}

/** The security groups of one VPC, searched by name. Nothing is read before the VPC is known. */
export function groupChoices(
  endpoint: string | undefined,
  vpcId: string | undefined,
): ChoiceSource<SecurityGroupChoice> {
  return { ...securityGroupChoices(endpoint, vpcId), ready: Boolean(vpcId) };
}

/** The enabled KMS keys, by ARN. */
export const encryptionKeyChoices = (endpoint: string | undefined) => kmsKeyChoices(endpoint);

export function outpostChoices(endpoint: string | undefined): ChoiceSource<OutpostChoice> {
  return {
    key: choiceKey('outposts'),
    endpoint,
    operation: LIST_OUTPOSTS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listOutposts(at, token, signal),
    optionOf: ({ arn, name, zone, lifecycle }) => ({
      value: arn,
      label: name || arn,
      ...described(name ? arn : undefined, zone, lifecycle),
    }),
  };
}

export function instanceTypeChoices(endpoint: string | undefined): ChoiceSource<InstanceTypeChoice> {
  return {
    key: choiceKey('instance-types'),
    endpoint,
    operation: DESCRIBE_INSTANCE_TYPES,
    filtering: 'sent',
    readAgainOnOpen: true,
    read: async (at, text, token, signal) => tokenPage(await listInstanceTypeChoices(at, text, token, signal)),
    optionOf: ({ type, vcpus, memoryMiB, architectures }) => ({
      value: type,
      label: type,
      ...described(
        vcpus === undefined ? undefined : `${String(vcpus)} vCPU`,
        memoryMiB === undefined ? undefined : `${String(memoryMiB / 1024)} GiB`,
        architectures.join(', '),
      ),
    }),
  };
}

export function placementGroupChoices(endpoint: string | undefined): ChoiceSource<PlacementGroupChoice> {
  return {
    key: choiceKey('placement-groups'),
    endpoint,
    operation: DESCRIBE_PLACEMENT_GROUPS,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, _token, signal) => ({ items: await describePlacementGroups(at, signal) }),
    optionOf: ({ name, id, state, strategy }) => ({ value: name, label: name, ...described(id, state, strategy) }),
  };
}

function versionOption(info: ClusterVersion): ChoiceOption {
  const { clusterVersion, kubernetesPatchVersion: patch, versionStatus, defaultVersion } = info;
  return {
    value: clusterVersion,
    label: clusterVersion,
    ...described(patch && `Patch ${patch}`, versionStatus),
    ...(defaultVersion ? { tags: ['Default version'] } : {}),
  };
}

/** Pages of the catalogue holding a version `offered` takes, past pages that hold none. */
function versionSource(
  endpoint: string | undefined,
  scope: readonly unknown[],
  offered: (info: ClusterVersion) => boolean,
): ChoiceSource<ClusterVersion> {
  return {
    key: choiceKey('versions', ...scope),
    endpoint,
    operation: OPERATIONS.describeClusterVersions,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      let page = await describeClusterVersions(at, { kind: 'supported' }, token, signal);
      let items = page.items.filter(offered);
      while (items.length === 0 && page.next !== undefined) {
        page = await describeClusterVersions(at, { kind: 'supported' }, page.next, signal);
        items = page.items.filter(offered);
      }
      return { ...page, items };
    },
    optionOf: versionOption,
  };
}

export function versionChoices(endpoint: string | undefined): ChoiceSource<ClusterVersion> {
  return versionSource(endpoint, ['supported'], isSupportedVersion);
}

/** The supported minors directly above and below `current`, each marked with its direction. */
export function versionTargetChoices(
  endpoint: string | undefined,
  current: string | undefined,
): ChoiceSource<ClusterVersion> {
  return {
    ...versionSource(endpoint, ['targets', current], (info) => isVersionTarget(current, info)),
    optionOf: (info) => {
      const option = versionOption(info);
      const direction = versionDirection(current, info.clusterVersion) === 'rollback' ? 'Rollback' : 'Upgrade';
      return { ...option, tags: [direction, ...(option.tags ?? [])] };
    },
  };
}
