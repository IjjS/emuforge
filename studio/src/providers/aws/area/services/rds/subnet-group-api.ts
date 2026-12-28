import {
  CreateDBSubnetGroupCommand,
  DeleteDBSubnetGroupCommand,
  DescribeDBSubnetGroupsCommand,
  type DBSubnetGroup as SdkSubnetGroup,
} from '@aws-sdk/client-rds';

import type { TokenPage } from '../../components/use-token-listing';
import type { TagRow } from '../../lib/tag-rows';
import { sendRds, text, withValues } from './api';

// The calls of the DB subnet group screens (issue 581). The emulator may give a new group another name than the one
// asked for (it lowers its case), so a creation answers the name it gave and never the one asked for.

export const SUBNET_GROUP_OPERATIONS = {
  list: 'DescribeDBSubnetGroups',
  create: 'CreateDBSubnetGroup',
  delete: 'DeleteDBSubnetGroup',
} as const;

/** How many DB subnet groups one page of the list asks for. */
export const SUBNET_GROUPS_PAGE_SIZE = 20;

/** The fewest Availability Zones the subnets of a group are in. */
export const SUBNET_GROUP_ZONES_MIN = 2;

/** A subnet of a DB subnet group. */
export interface GroupSubnet {
  id: string;
  zone?: string;
}

/** A DB subnet group. A value the answer lacks is absent. */
export interface SubnetGroup {
  name: string;
  /** `SubnetGroupStatus` as the API names it; empty when the answer gave none. */
  status: string;
  /** Every subnet in the API's order, one it lists twice twice. */
  subnets: GroupSubnet[];
  description?: string;
  arn?: string;
  vpcId?: string;
}

/** What a new DB subnet group is made from. */
export interface NewSubnetGroup {
  name: string;
  description: string;
  subnetIds: readonly string[];
  tags: readonly TagRow[];
}

/** The distinct Availability Zones of `subnets`, in the order they come. */
export function zonesOf(subnets: readonly { zone?: string }[]): string[] {
  return [...new Set(subnets.flatMap(({ zone }) => zone ?? []))];
}

function subnetGroupOf(raw: SdkSubnetGroup): SubnetGroup | undefined {
  const name = text(raw.DBSubnetGroupName);
  if (name === undefined) return undefined;
  const subnets = (raw.Subnets ?? []).flatMap((subnet) => {
    const id = text(subnet.SubnetIdentifier);
    return id === undefined
      ? []
      : [withValues<GroupSubnet>({ id }, { zone: text(subnet.SubnetAvailabilityZone?.Name) })];
  });
  return withValues<SubnetGroup>(
    { name, status: text(raw.SubnetGroupStatus) ?? '', subnets },
    {
      description: text(raw.DBSubnetGroupDescription),
      arn: text(raw.DBSubnetGroupArn),
      vpcId: text(raw.VpcId),
    },
  );
}

/** One page of the DB subnet groups, whoever made them. */
export async function listSubnetGroups(
  endpoint: string,
  marker: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<SubnetGroup>> {
  const output = await sendRds(
    endpoint,
    SUBNET_GROUP_OPERATIONS.list,
    (client, abortSignal) =>
      client.send(
        new DescribeDBSubnetGroupsCommand({
          MaxRecords: SUBNET_GROUPS_PAGE_SIZE,
          ...(marker === undefined ? {} : { Marker: marker }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.DBSubnetGroups ?? []).flatMap((raw) => subnetGroupOf(raw) ?? []);
  const next = text(output.Marker);
  return next === undefined ? { items } : { items, next };
}

/** Creates a DB subnet group; answers the name the emulator gave it, `undefined` when its answer has none. */
export async function createSubnetGroup(
  endpoint: string,
  { name, description, subnetIds, tags }: NewSubnetGroup,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendRds(
    endpoint,
    SUBNET_GROUP_OPERATIONS.create,
    (client, abortSignal) =>
      client.send(
        new CreateDBSubnetGroupCommand({
          DBSubnetGroupName: name,
          DBSubnetGroupDescription: description,
          SubnetIds: [...subnetIds],
          ...(tags.length === 0 ? {} : { Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }),
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.DBSubnetGroup?.DBSubnetGroupName);
}

/** Deletes the one DB subnet group `name`. */
export async function deleteSubnetGroup(endpoint: string, name: string, signal: AbortSignal): Promise<void> {
  await sendRds(
    endpoint,
    SUBNET_GROUP_OPERATIONS.delete,
    (client, abortSignal) => client.send(new DeleteDBSubnetGroupCommand({ DBSubnetGroupName: name }), { abortSignal }),
    signal,
  );
}
