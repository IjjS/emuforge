import type { ChoiceSource } from '../../components/use-paged-choices';
import { listVpcChoices, NETWORK_CHOICE_OPERATIONS, type VpcChoice } from '../../lib/ec2-network-choices';
import { ROUTE53_KEY } from './queries';

export function vpcChoices(endpoint: string | undefined): ChoiceSource<VpcChoice> {
  return {
    key: [...ROUTE53_KEY, 'vpc-choices'],
    endpoint,
    operation: NETWORK_CHOICE_OPERATIONS.describeVpcs,
    filtering: 'local',
    readAgainOnOpen: true,
    read: async (at, _text, token, signal) => {
      const { choices, nextToken } = await listVpcChoices(at, token, signal);
      return { items: choices, ...(nextToken === undefined ? {} : { next: nextToken }) };
    },
    optionOf: (vpc) => ({
      value: vpc.id,
      label: vpc.id,
      ...(vpc.name === undefined ? {} : { description: vpc.name }),
      tags: [...(vpc.cidr === undefined ? [] : [vpc.cidr]), ...(vpc.isDefault ? ['Default VPC'] : [])],
    }),
  };
}
