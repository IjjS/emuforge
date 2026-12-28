import type { SubnetChoice, VpcChoice } from '../../lib/ec2-network-choices';
import type { TagRow } from '../../lib/tag-rows';
import { SUBNET_GROUP_ZONES_MIN, zonesOf } from './subnet-group-api';

export const SUBNET_GROUP_NAME_LABEL = 'DB subnet group name';
export const SUBNET_GROUP_DESCRIPTION_LABEL = 'Description';

export const SUBNETS_CONSTRAINT = 'Choose subnets in at least two Availability Zones in one VPC.';

/** What "Create DB subnet group" holds. The VPC narrows the subnets offered and is never sent. */
export interface SubnetGroupDraft {
  name: string;
  description: string;
  vpc: VpcChoice | undefined;
  subnets: readonly SubnetChoice[];
  tags: readonly TagRow[];
}

export const SUBNET_GROUP_START: SubnetGroupDraft = {
  name: '',
  description: '',
  vpc: undefined,
  subnets: [],
  tags: [],
};

/** Whether the form differs from how it opened. */
export function subnetGroupDiffers({ name, description, vpc, subnets, tags }: SubnetGroupDraft): boolean {
  return name !== '' || description !== '' || vpc !== undefined || subnets.length > 0 || tags.length > 0;
}

/** `draft` with the VPC `vpc`, keeping only the subnets that are in it. */
export function withVpc(draft: SubnetGroupDraft, vpc: VpcChoice | undefined): SubnetGroupDraft {
  return { ...draft, vpc, subnets: draft.subnets.filter(({ vpcId }) => vpcId !== undefined && vpcId === vpc?.id) };
}

/** Why `subnets` cannot make a group. */
export function subnetsError(subnets: readonly SubnetChoice[]): string | undefined {
  if (new Set(subnets.map(({ id }) => id)).size < subnets.length) return 'Choose each subnet only once.';
  const zones = zonesOf(subnets);
  if (zones.length >= SUBNET_GROUP_ZONES_MIN) return undefined;
  return zones[0] === undefined
    ? 'Choose subnets in at least two Availability Zones.'
    : `Every chosen subnet is in ${zones[0]}. Choose one in another Availability Zone.`;
}

/** The message of each field that is not ready to send; the tags are checked by their own rules. */
export function subnetGroupErrors({ name, description, vpc, subnets }: SubnetGroupDraft) {
  return {
    name: name === '' ? `Enter a value for ${SUBNET_GROUP_NAME_LABEL}.` : undefined,
    description: description === '' ? `Enter a value for ${SUBNET_GROUP_DESCRIPTION_LABEL}.` : undefined,
    vpc: vpc === undefined ? 'Choose a VPC.' : undefined,
    // Without a VPC there is nothing to choose from, so only the VPC is asked for.
    subnets: vpc === undefined ? undefined : subnetsError(subnets),
  };
}
