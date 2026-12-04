import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import * as groups from '../../../components/security-group-choices';
import * as subnets from '../../../lib/ec2-network-choices';
import { serviceNetworkStart, type ServiceNetworkDraft } from '../update-form';
import { ServiceNetworkFields } from './service-network-fields';

vi.mock('../../../lib/ec2-network-choices', async (original) => ({
  ...(await original<typeof subnets>()),
  listSubnetChoices: vi.fn(),
}));
vi.mock('../../../components/security-group-choices', async (original) => {
  const real = await original<typeof groups>();
  return {
    ...real,
    readSecurityGroupsById: vi.fn(),
    securityGroupChoices: (endpoint: string | undefined, vpc: string | undefined) => ({
      ...real.securityGroupChoices(endpoint, vpc),
      read: async () => ({ items: listedGroups.filter((group) => group.vpcId === vpc) }),
    }),
  };
});

const endpoint = 'http://127.0.0.1:8320';
const listedSubnets = [
  { id: 'subnet-a1', vpcId: 'vpc-a' },
  { id: 'subnet-a2', vpcId: 'vpc-a' },
  { id: 'subnet-b1', vpcId: 'vpc-b' },
];
const listedGroups = [
  { id: 'sg-a', vpcId: 'vpc-a' },
  { id: 'sg-b', vpcId: 'vpc-b' },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(subnets.listSubnetChoices).mockImplementation(async (_at, _token, _signal, vpc) => ({
    choices: listedSubnets.filter((subnet) => vpc === undefined || subnet.vpcId === vpc),
  }));
  vi.mocked(groups.readSecurityGroupsById).mockImplementation(async (_at, ids) =>
    listedGroups.filter(({ id }) => ids.includes(id)),
  );
});

function open(starting?: ServiceNetworkDraft) {
  function Fields() {
    const [value, setValue] = useState(starting ?? serviceNetworkStart(undefined));
    return (
      <ServiceNetworkFields
        connection={{ engineOrigin: endpoint, result: undefined }}
        {...(starting === undefined ? {} : { starting })}
        value={value}
        onChange={setValue}
      />
    );
  }
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Fields />
    </QueryClientProvider>,
  );
}

function pick(label: string) {
  const field = createWrapper(document.body)
    .findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  const select = field && createWrapper(field.getElement()).findMultiselect();
  if (!select) throw new Error(`Missing ${label} picker`);
  return select;
}

async function choose(label: string, id: string) {
  const picker = pick(label);
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue(id)).not.toBeNull());
  picker.selectOptionByValue(id);
  picker.closeDropdown();
}

it('spaces the subnet, security group and public IP fields together', () => {
  open();
  const publicIp = screen.getByRole('checkbox', { name: 'Assign public IP' });
  const layout = createWrapper(publicIp).findClosestSpaceBetween();
  if (!layout) throw new Error('Missing service network field spacing');

  const fields = createWrapper(layout.getElement()).findAllFormFields();
  expect(fields.map((field) => field.findLabel()?.getElement().textContent)).toEqual(['Subnets', 'Security groups']);
});

it('locks security groups until a subnet is chosen and describes the public IP checkbox', () => {
  open();
  const trigger = pick('Security groups').findTrigger().getElement();
  expect(trigger).toBeDisabled();
  expect(trigger).toHaveTextContent('Choose Subnets first');
  expect(screen.getByRole('checkbox', { name: 'Assign public IP' })).toHaveAccessibleDescription(
    "Without a public IP the emulator ends the task before it starts, as a task that cannot reach its image's registry.",
  );
});

it('limits later subnets and groups to the first subnet’s VPC', async () => {
  open();
  await choose('Subnets', 'subnet-a1');
  const subnet = pick('Subnets');
  subnet.openDropdown();
  await waitFor(() => expect(subnet.findDropdown().findOptionByValue('subnet-a2')).not.toBeNull());
  expect(subnet.findDropdown().findOptionByValue('subnet-b1')).toBeNull();
  subnet.closeDropdown();

  const group = pick('Security groups');
  group.openDropdown();
  await waitFor(() => expect(group.findDropdown().findOptionByValue('sg-a')).not.toBeNull());
  expect(group.findDropdown().findOptionByValue('sg-b')).toBeNull();
  expect(group.findTrigger().getElement()).toHaveAccessibleDescription("Only groups of the chosen subnets' VPC.");
});

it('keeps only selected groups in the newly chosen VPC after replacing the first subnet', async () => {
  open(serviceNetworkStart({ subnets: ['subnet-a1'], securityGroups: ['sg-a', 'sg-b'] }));
  await waitFor(() => expect(screen.queryByText('Reading the service’s network choices')).not.toBeInTheDocument());
  const remove = pick('Subnets').findTokens()[0]?.findDismiss();
  if (!remove) throw new Error('Missing subnet removal control');
  remove.click();
  await choose('Subnets', 'subnet-b1');
  expect(
    pick('Security groups')
      .findTokens()
      .map((token) => token.findLabel().getElement().textContent),
  ).toEqual(['sg-b']);
  expect(screen.getByText('Choose security groups for vpc-b')).toBeVisible();
});

it.each([
  { kind: 'access-denied' as const, operation: 'DescribeSubnets', message: 'Subnet read denied' },
  { kind: 'not-implemented' as const, operation: 'DescribeSubnets' },
])('shows a $kind read failure in the subnet list only', async (failure) => {
  vi.mocked(subnets.listSubnetChoices).mockRejectedValue(new RequestError(failure));
  open();
  pick('Subnets').openDropdown();
  const words =
    failure.kind === 'access-denied'
      ? /DescribeSubnets was refused: Subnet read denied/
      : /Not implemented by the emulator.*DescribeSubnets/;
  const error = await screen.findByText(words);
  expect(pick('Subnets').getElement()).toContainElement(error);
  expect(pick('Security groups').getElement()).not.toContainElement(error);
  expect(screen.getByRole('checkbox', { name: 'Assign public IP' })).toBeEnabled();
});
