import {
  AllocateAddressCommand,
  AssociateAddressCommand,
  DescribeAddressesCommand,
  DisassociateAddressCommand,
  ReleaseAddressCommand,
  type Address as SdkAddress,
  type AllocateAddressCommandInput,
} from '@aws-sdk/client-ec2';

import { sendEc2, tagsOf, text, withValues, type Tag } from '../../lib/ec2-client';
import type { TagRow } from '../../lib/tag-rows';

// The calls of EC2's Elastic IP screens (issue 560), through the engine as every API file of the folder sends them.
// `DescribeAddresses` has no pages: one answer holds every address of the account.

/** The operations of the Elastic IP screens, as a failure names them. */
export const ADDRESS_OPERATIONS = {
  describeAddresses: 'DescribeAddresses',
  allocateAddress: 'AllocateAddress',
  associateAddress: 'AssociateAddress',
  disassociateAddress: 'DisassociateAddress',
  releaseAddress: 'ReleaseAddress',
} as const;

/** An Elastic IP address as the emulator reports it. A value the answer lacks is absent. */
export interface ElasticAddress {
  publicIp?: string;
  allocationId?: string;
  domain?: string;
  pool?: string;
  borderGroup?: string;
  /** Present while the address is associated. */
  associationId?: string;
  instanceId?: string;
  interfaceId?: string;
  privateIp?: string;
  tags: Tag[];
}

function addressOf(raw: SdkAddress): ElasticAddress {
  return withValues<ElasticAddress>(
    { tags: tagsOf(raw.Tags) },
    {
      publicIp: text(raw.PublicIp),
      allocationId: text(raw.AllocationId),
      domain: text(raw.Domain),
      pool: text(raw.PublicIpv4Pool),
      borderGroup: text(raw.NetworkBorderGroup),
      associationId: text(raw.AssociationId),
      instanceId: text(raw.InstanceId),
      interfaceId: text(raw.NetworkInterfaceId),
      privateIp: text(raw.PrivateIpAddress),
    },
  );
}

/** Every address of one `DescribeAddresses`, in the answer's order. */
export async function listAddresses(endpoint: string, signal: AbortSignal): Promise<ElasticAddress[]> {
  const output = await sendEc2(
    endpoint,
    ADDRESS_OPERATIONS.describeAddresses,
    (client, abortSignal) => client.send(new DescribeAddressesCommand({}), { abortSignal }),
    signal,
  );
  return (output.Addresses ?? []).map(addressOf);
}

/** What the allocate form sends; the domain, pool and border group are always left to the emulator. */
export interface NewAddress {
  tags?: readonly TagRow[];
}

export interface AllocatedAddress {
  publicIp: string;
  allocationId: string;
}

export async function allocateAddress(
  endpoint: string,
  { tags }: NewAddress,
  signal: AbortSignal,
): Promise<AllocatedAddress> {
  const input = withValues<AllocateAddressCommandInput>(
    {},
    {
      TagSpecifications: tags?.length
        ? [{ ResourceType: 'elastic-ip', Tags: tags.map(({ key, value }) => ({ Key: key, Value: value })) }]
        : undefined,
    },
  );
  const output = await sendEc2(
    endpoint,
    ADDRESS_OPERATIONS.allocateAddress,
    (client, abortSignal) => client.send(new AllocateAddressCommand(input), { abortSignal }),
    signal,
  );
  const publicIp = text(output.PublicIp);
  const allocationId = text(output.AllocationId);
  if (publicIp === undefined || allocationId === undefined) {
    throw new Error('AllocateAddress returned no public IP address or allocation ID.');
  }
  return { publicIp, allocationId };
}

export interface AssociationTarget {
  allocationId: string;
  instanceId: string;
}

/**
 * Associates the allocation with the instance's primary address and gives the association ID. Reassociation is always
 * refused, so an allocation associated elsewhere since the list was read is not moved.
 */
export async function associateAddress(
  endpoint: string,
  { allocationId, instanceId }: AssociationTarget,
  signal: AbortSignal,
): Promise<string | undefined> {
  const output = await sendEc2(
    endpoint,
    ADDRESS_OPERATIONS.associateAddress,
    (client, abortSignal) =>
      client.send(
        new AssociateAddressCommand({
          AllocationId: allocationId,
          InstanceId: instanceId,
          AllowReassociation: false,
        }),
        { abortSignal },
      ),
    signal,
  );
  return text(output.AssociationId);
}

export async function disassociateAddress(endpoint: string, associationId: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    ADDRESS_OPERATIONS.disassociateAddress,
    (client, abortSignal) =>
      client.send(new DisassociateAddressCommand({ AssociationId: associationId }), { abortSignal }),
    signal,
  );
}

export async function releaseAddress(endpoint: string, allocationId: string, signal: AbortSignal): Promise<void> {
  await sendEc2(
    endpoint,
    ADDRESS_OPERATIONS.releaseAddress,
    (client, abortSignal) => client.send(new ReleaseAddressCommand({ AllocationId: allocationId }), { abortSignal }),
    signal,
  );
}
