import type { ControlPlaneEgressModeType, IpFamily } from '@aws-sdk/client-eks';

import type { RoleChoice } from '../../../components/role-choices';
import type { SecurityGroupChoice } from '../../../components/security-group-choices';
import type { SubnetChoice, VpcChoice } from '../../../lib/ec2-network-choices';
import { EGRESS_MODES, nextEgressModes } from '../api';
import type { EditorSubject, FieldErrors, SectionModel } from '../contracts';

/** A choice between true, false and leaving the member out (`''`). */
export type SwitchValue = '' | 'true' | 'false';

export interface NetworkDraft {
  name: string;
  role: RoleChoice | undefined;
  /** Only scopes the subnets and groups. It is never sent. */
  vpc: VpcChoice | undefined;
  subnets: readonly SubnetChoice[];
  securityGroups: readonly SecurityGroupChoice[];
  /** Set while choices a VPC change cleared still wait for a replacement. */
  replaceSubnets: boolean;
  replaceGroups: boolean;
  publicAccess: SwitchValue;
  privateAccess: SwitchValue;
  /** `undefined` leaves the list out. An empty list is sent. */
  publicAccessCidrs: readonly string[] | undefined;
  egressMode: ControlPlaneEgressModeType | '';
  ipFamily: IpFamily | '';
  serviceCidr: string;
}

export type NetworkField =
  'name' | 'role' | 'vpc' | 'subnets' | 'securityGroups' | 'endpointAccess' | `publicAccessCidrs.${number}`;

export const SUBNET_RULE = 'Choose subnets in at least two different Availability Zones.';
export const GROUP_RULE = 'Choose up to five security groups.';
const MAX_GROUPS = 5;

const switchValue = (value: boolean | undefined): SwitchValue => (value === undefined ? '' : value ? 'true' : 'false');

const idsOf = (choices: readonly { id: string }[]) => choices.map(({ id }) => id);
const trimmed = (cidrs: readonly string[]) => cidrs.map((cidr) => cidr.trim());

/** Whether two lists hold the same values. Neither order nor a repeated value changes what the cluster does. */
function sameValues(first: readonly string[], second: readonly string[]): boolean {
  return first.every((value) => second.includes(value)) && second.every((value) => first.includes(value));
}

const sameChoices = (first: readonly { id: string }[], second: readonly { id: string }[]) =>
  sameValues(idsOf(first), idsOf(second));

function sameCidrs(first: NetworkDraft['publicAccessCidrs'], second: NetworkDraft['publicAccessCidrs']): boolean {
  if (first === undefined || second === undefined) return first === second;
  return sameValues(trimmed(first), trimmed(second));
}

function initial(subject: EditorSubject): NetworkDraft {
  const cluster = subject.mode === 'edit' ? subject.cluster : undefined;
  const { vpcId, subnetIds, securityGroupIds, ...network } = cluster?.resourcesVpcConfig ?? {};
  const held = (ids: readonly string[] | undefined) =>
    [...new Set(ids)].map((id) => ({ id, ...(vpcId !== undefined && { vpcId }) }));
  return {
    name: cluster?.name ?? '',
    role: cluster?.roleArn === undefined ? undefined : { name: cluster.roleArn, arn: cluster.roleArn },
    vpc: vpcId === undefined ? undefined : { id: vpcId, isDefault: false },
    subnets: held(subnetIds),
    securityGroups: held(securityGroupIds),
    replaceSubnets: false,
    replaceGroups: false,
    publicAccess: switchValue(network.endpointPublicAccess),
    privateAccess: switchValue(network.endpointPrivateAccess),
    publicAccessCidrs: network.publicAccessCidrs,
    egressMode: network.controlPlaneEgressMode ?? '',
    ipFamily: cluster?.kubernetesNetworkConfig?.ipFamily ?? '',
    serviceCidr: cluster?.kubernetesNetworkConfig?.serviceIpv4Cidr ?? '',
  };
}

/** Scope the draft to `vpc`, keeping the subnets and groups that belong to it. */
export function chooseVpc(draft: NetworkDraft, vpc: VpcChoice): NetworkDraft {
  if (vpc.id === draft.vpc?.id) return { ...draft, vpc };
  const inVpc = (choice: { vpcId?: string }) => choice.vpcId === vpc.id;
  const subnets = draft.subnets.filter(inVpc);
  const securityGroups = draft.securityGroups.filter(inVpc);
  return {
    ...draft,
    vpc,
    subnets,
    securityGroups,
    replaceSubnets: draft.replaceSubnets || subnets.length < draft.subnets.length,
    replaceGroups: draft.replaceGroups || securityGroups.length < draft.securityGroups.length,
  };
}

/** An IPv6 cluster takes no IPv4 service range, so choosing IPv6 removes it. */
export function chooseIpFamily(draft: NetworkDraft, ipFamily: NetworkDraft['ipFamily']): NetworkDraft {
  return { ...draft, ipFamily, serviceCidr: ipFamily === 'ipv6' ? '' : draft.serviceCidr };
}

const movesFrom = ({ egressMode }: NetworkDraft) => nextEgressModes(egressMode === '' ? undefined : egressMode);

/** The mode the cluster started with, which restores it, and those it can move to. */
export function egressChoices(start: NetworkDraft): readonly ControlPlaneEgressModeType[] {
  const moves = movesFrom(start);
  return EGRESS_MODES.filter((mode) => mode === start.egressMode || moves.includes(mode));
}

/** Public access is on and private access off where the request leaves them out. */
function hasEndpointAccess({ publicAccess, privateAccess }: NetworkDraft): boolean {
  return publicAccess !== 'false' || privateAccess === 'true';
}

/** A subnet the emulator no longer lists has no known zone. The emulator then decides whether the zones differ. */
function spansTwoZones(subnets: readonly SubnetChoice[]): boolean {
  const zones = new Set(subnets.map(({ zone }) => zone));
  return subnets.length > 1 && (zones.size > 1 || zones.has(undefined));
}

/** The messages that ask to replace what a VPC change cleared. They show at once, before any submission. */
export function replacementErrors(draft: NetworkDraft): FieldErrors<'subnets' | 'securityGroups'> {
  if (draft.vpc === undefined) return {};
  return {
    ...(draft.replaceSubnets && { subnets: `Choose subnets for ${draft.vpc.id}` }),
    ...(draft.replaceGroups && { securityGroups: `Choose security groups for ${draft.vpc.id}` }),
  };
}

function errors(subject: EditorSubject, draft: NetworkDraft): FieldErrors<NetworkField> {
  const found: FieldErrors<NetworkField> = {};
  const start = subject.mode === 'edit' ? initial(subject) : undefined;
  if (start === undefined) {
    if (draft.name === '') found.name = 'Enter cluster name.';
    if (draft.role === undefined) found.role = 'Choose cluster role.';
    if (draft.vpc === undefined) found.vpc = 'Choose VPC.';
  }
  // Settings the cluster already runs with are not checked again.
  if (!(start && sameChoices(start.subnets, draft.subnets)) && !spansTwoZones(draft.subnets)) {
    found.subnets = SUBNET_RULE;
  }
  if (!(start && sameChoices(start.securityGroups, draft.securityGroups)) && draft.securityGroups.length > MAX_GROUPS) {
    found.securityGroups = GROUP_RULE;
  }
  if (!hasEndpointAccess(draft)) found.endpointAccess = 'Keep public or private access on.';
  draft.publicAccessCidrs?.forEach((cidr, index) => {
    if (cidr.trim() === '') found[`publicAccessCidrs.${index}`] = 'Enter public access CIDR.';
  });
  return { ...found, ...replacementErrors(draft) };
}

function createFragment(draft: NetworkDraft) {
  const { publicAccess, privateAccess, publicAccessCidrs, egressMode, ipFamily, securityGroups } = draft;
  const serviceCidr = draft.serviceCidr.trim();
  return {
    name: draft.name,
    ...(draft.role && { roleArn: draft.role.arn }),
    resourcesVpcConfig: {
      subnetIds: idsOf(draft.subnets),
      ...(securityGroups.length > 0 && { securityGroupIds: idsOf(securityGroups) }),
      ...(publicAccess !== '' && { endpointPublicAccess: publicAccess === 'true' }),
      ...(privateAccess !== '' && { endpointPrivateAccess: privateAccess === 'true' }),
      ...(publicAccessCidrs && { publicAccessCidrs: trimmed(publicAccessCidrs) }),
      ...(egressMode !== '' && { controlPlaneEgressMode: egressMode }),
    },
    ...((ipFamily !== '' || serviceCidr !== '') && {
      kubernetesNetworkConfig: {
        ...(ipFamily !== '' && { ipFamily }),
        ...(serviceCidr !== '' && { serviceIpv4Cidr: serviceCidr }),
      },
    }),
  };
}

function updateFragment(start: NetworkDraft, draft: NetworkDraft) {
  const { publicAccess, privateAccess, publicAccessCidrs, egressMode } = draft;
  const resourcesVpcConfig = {
    ...(!sameChoices(start.subnets, draft.subnets) && { subnetIds: idsOf(draft.subnets) }),
    ...(!sameChoices(start.securityGroups, draft.securityGroups) && { securityGroupIds: idsOf(draft.securityGroups) }),
    ...(publicAccess !== start.publicAccess &&
      publicAccess !== '' && { endpointPublicAccess: publicAccess === 'true' }),
    ...(privateAccess !== start.privateAccess &&
      privateAccess !== '' && { endpointPrivateAccess: privateAccess === 'true' }),
    ...(publicAccessCidrs &&
      !sameCidrs(start.publicAccessCidrs, publicAccessCidrs) && { publicAccessCidrs: trimmed(publicAccessCidrs) }),
    ...(egressMode !== start.egressMode && egressMode !== '' && { controlPlaneEgressMode: egressMode }),
  };
  return Object.keys(resourcesVpcConfig).length === 0 ? {} : { resourcesVpcConfig };
}

function isChanged(start: NetworkDraft, draft: NetworkDraft): boolean {
  return (
    start.name !== draft.name ||
    start.role?.arn !== draft.role?.arn ||
    start.vpc?.id !== draft.vpc?.id ||
    !sameChoices(start.subnets, draft.subnets) ||
    !sameChoices(start.securityGroups, draft.securityGroups) ||
    start.publicAccess !== draft.publicAccess ||
    start.privateAccess !== draft.privateAccess ||
    !sameCidrs(start.publicAccessCidrs, draft.publicAccessCidrs) ||
    start.egressMode !== draft.egressMode ||
    start.ipFamily !== draft.ipFamily ||
    start.serviceCidr !== draft.serviceCidr
  );
}

/** The cluster's name, role, VPC scope, subnets, groups, endpoint access, egress and IP settings. */
export const networkModel: SectionModel<NetworkDraft, NetworkField> = {
  initial,
  isChanged,
  errors,
  createFragment,
  updateFragment,
  confirmations: (start, draft) =>
    draft.egressMode === 'CUSTOMER_ROUTED' && movesFrom(start).includes(draft.egressMode)
      ? [{ kind: 'customer-routed-egress' }]
      : [],
};
