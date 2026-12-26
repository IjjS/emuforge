import { DescribeInstancesCommand, type Instance as SdkInstance } from '@aws-sdk/client-ec2';

import type { TokenPage } from '../../components/use-token-listing';
import { nameOf, sendEc2, tagsOf, text, withValues } from '../../lib/ec2-client';
import { INSTANCES_PAGE_SIZE, OPERATIONS } from './api';

/** A block device of an instance, as the instance reports it. */
export interface InstanceSourceDevice {
  device?: string;
  volumeId?: string;
}

/** An instance as a form offers it: the target of an address or the source of an image. */
export interface InstanceSource {
  id: string;
  name?: string;
  state?: string;
  type?: string;
  publicIp?: string;
  privateIp?: string;
  /** The device name of the root volume, which one of `devices` may carry at any place. */
  rootDeviceName?: string;
  devices: InstanceSourceDevice[];
}

function sourceOf(raw: SdkInstance): InstanceSource[] {
  const id = text(raw.InstanceId);
  if (id === undefined) return [];
  const devices = (raw.BlockDeviceMappings ?? []).map((mapping) =>
    withValues<InstanceSourceDevice>({}, { device: text(mapping.DeviceName), volumeId: text(mapping.Ebs?.VolumeId) }),
  );
  return [
    withValues<InstanceSource>(
      { id, devices },
      {
        name: nameOf(tagsOf(raw.Tags)),
        state: text(raw.State?.Name),
        type: text(raw.InstanceType),
        publicIp: text(raw.PublicIpAddress),
        privateIp: text(raw.PrivateIpAddress),
        rootDeviceName: text(raw.RootDeviceName),
      },
    ),
  ];
}

/** One page of every instance of the account, in any state. */
export async function listInstanceSources(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<InstanceSource>> {
  const output = await sendEc2(
    endpoint,
    OPERATIONS.describeInstances,
    (client, abortSignal) =>
      client.send(
        new DescribeInstancesCommand({
          MaxResults: INSTANCES_PAGE_SIZE,
          ...(token === undefined ? {} : { NextToken: token }),
        }),
        { abortSignal },
      ),
    signal,
  );
  const items = (output.Reservations ?? []).flatMap(({ Instances }) => (Instances ?? []).flatMap(sourceOf));
  return withValues<TokenPage<InstanceSource>>({ items }, { next: text(output.NextToken) });
}
