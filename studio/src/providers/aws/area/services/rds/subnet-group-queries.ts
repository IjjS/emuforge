import { useQueryClient } from '@tanstack/react-query';

import type { ChoiceOption, ChoiceSource } from '../../components/use-paged-choices';
import { noEndpoint, useTokenListing, type TokenListing, type TokenPage } from '../../components/use-token-listing';
import {
  listSubnetChoices,
  listVpcChoices,
  NETWORK_CHOICE_OPERATIONS,
  type ChoicePage,
  type SubnetChoice,
  type VpcChoice,
} from '../../lib/ec2-network-choices';
import { RDS_KEY, RDS_KEYS } from './queries';
import {
  createSubnetGroup,
  deleteSubnetGroup,
  listSubnetGroups,
  SUBNET_GROUP_OPERATIONS,
  type NewSubnetGroup,
  type SubnetGroup,
} from './subnet-group-api';

/** The DB subnet group lists. */
const LISTS = [...RDS_KEY, 'db-subnet-groups'] as const;

/** Every read that offers or looks up DB subnet groups: the create and modify forms', and the restore's. */
const CHOICES = ['subnet-groups', 'subnet-group', 'restore-subnet-groups'].map((of) => RDS_KEYS.choices(of));

/** The DB subnet groups, a page at a time. */
export function useSubnetGroupListing(endpoint: string | undefined): TokenListing<SubnetGroup> {
  return useTokenListing({
    key: LISTS,
    endpoint,
    operation: SUBNET_GROUP_OPERATIONS.list,
    read: listSubnetGroups,
  });
}

export function useSubnetGroupActions(endpoint: string | undefined) {
  const client = useQueryClient();

  /** Reads the lists and the choices again once `request` is answered; a read that started before it is dropped. */
  const thenRefresh = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await request;
    } finally {
      const keys = [LISTS, ...CHOICES];
      await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
      for (const queryKey of keys) void client.invalidateQueries({ queryKey });
    }
  };

  return {
    create: async (group: NewSubnetGroup, signal: AbortSignal) =>
      thenRefresh(createSubnetGroup(endpoint ?? noEndpoint(), group, signal)),
    remove: async (name: string, signal: AbortSignal) =>
      thenRefresh(deleteSubnetGroup(endpoint ?? noEndpoint(), name, signal)),
  };
}

function tokenPage<T>({ choices, nextToken }: ChoicePage<T>): TokenPage<T> {
  return nextToken === undefined ? { items: choices } : { items: choices, next: nextToken };
}

function option(id: string, ...values: (string | undefined)[]): ChoiceOption {
  const description = values.filter(Boolean).join(' · ');
  return description === '' ? { value: id, label: id } : { value: id, label: id, description };
}

/** The VPCs, which only narrow the subnets offered. */
export function subnetGroupVpcChoices(endpoint: string | undefined): ChoiceSource<VpcChoice> {
  return {
    key: RDS_KEYS.choices('subnet-group-vpcs'),
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeVpcs,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => tokenPage(await listVpcChoices(at, token, signal)),
    optionOf: ({ id, name, cidr, isDefault }) => ({
      ...option(id, name, cidr),
      ...(isDefault ? { tags: ['Default VPC'] } : {}),
    }),
  };
}

/** The subnets of the VPC `vpcId`. */
export function subnetGroupSubnetChoices(endpoint: string | undefined, vpcId: string): ChoiceSource<SubnetChoice> {
  return {
    key: RDS_KEYS.choices('subnet-group-subnets', vpcId),
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeSubnets,
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => tokenPage(await listSubnetChoices(at, token, signal, vpcId)),
    optionOf: ({ id, name, zone, cidr }) => option(id, name, zone, cidr),
  };
}
