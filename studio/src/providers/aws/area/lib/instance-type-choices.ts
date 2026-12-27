import { DescribeInstanceTypesCommand } from '@aws-sdk/client-ec2';

import { sendEc2, text, withValues } from './ec2-client';
import { paged, pageOf, type ChoicePage } from './ec2-network-choices';

// The EC2 instance types a form chooses from, for EC2's launch form and the control plane placement of EKS.

export const DESCRIBE_INSTANCE_TYPES = 'DescribeInstanceTypes';

export interface InstanceTypeChoice {
  type: string;
  vcpus?: number;
  memoryMiB?: number;
  architectures: string[];
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Instance types: `DescribeInstanceTypes`, the filter `instance-type` when a text is typed. */
export async function listInstanceTypeChoices(
  endpoint: string,
  typed: string | undefined,
  token: string | undefined,
  signal: AbortSignal,
): Promise<ChoicePage<InstanceTypeChoice>> {
  const filters = typed === undefined || typed === '' ? [] : [{ Name: 'instance-type', Values: [`*${typed}*`] }];
  const output = await sendEc2(
    endpoint,
    DESCRIBE_INSTANCE_TYPES,
    (client, abortSignal) => client.send(new DescribeInstanceTypesCommand(paged(filters, token)), { abortSignal }),
    signal,
  );
  const choices = (output.InstanceTypes ?? []).flatMap((info) => {
    const type = text(info.InstanceType);
    return type === undefined
      ? []
      : [
          withValues<InstanceTypeChoice>(
            {
              type,
              architectures: (info.ProcessorInfo?.SupportedArchitectures ?? []).flatMap((each) => {
                const architecture = text(each);
                return architecture === undefined ? [] : [architecture];
              }),
            },
            { vcpus: number(info.VCpuInfo?.DefaultVCpus), memoryMiB: number(info.MemoryInfo?.SizeInMiB) },
          ),
        ];
  });
  return pageOf(choices, output.NextToken);
}
