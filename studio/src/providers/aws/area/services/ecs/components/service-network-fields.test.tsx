import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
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
      read: () => readGroupList(vpc),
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
const readGroupList = vi.fn<(vpc: string | undefined) => Promise<{ items: typeof listedGroups }>>();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(subnets.listSubnetChoices).mockImplementation(async (_at, _token, _signal, vpc) => ({
    choices: listedSubnets.filter((subnet) => vpc === undefined || subnet.vpcId === vpc),
  }));
  vi.mocked(groups.readSecurityGroupsById).mockImplementation(async (_at, ids) =>
    listedGroups.filter(({ id }) => ids.includes(id)),
  );
  readGroupList.mockImplementation(async (vpc) => ({
    items: listedGroups.filter((group) => vpc === undefined || group.vpcId === vpc),
  }));
});

function open(starting?: ServiceNetworkDraft, onSubmit?: () => void) {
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
      <MemoryRouter>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit?.();
          }}
        >
          <Fields />
        </form>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function field(label: string) {
  const field = createWrapper(document.body)
    .findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`Missing ${label} field`);
  return field.getElement();
}

function pick(label: string) {
  const select = createWrapper(field(label)).findMultiselect();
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

it('allows groups with an unlisted starting subnet and narrows them when a subnet with a VPC is added', async () => {
  open(serviceNetworkStart({ subnets: ['subnet-missing'], securityGroups: ['sg-a'] }));
  expect(await within(field('Subnets')).findByText("subnet-missing · Not in the emulator's list")).toBeVisible();

  const picker = pick('Security groups');
  expect(picker.findTrigger().getElement()).toBeEnabled();
  expect(picker.findTrigger().getElement()).toHaveAccessibleDescription(
    'The VPC is unknown. Choose a listed subnet to narrow the security groups to its VPC.',
  );
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue('sg-b')).not.toBeNull());
  picker.closeDropdown();

  await choose('Subnets', 'subnet-b1');
  expect(picker.findTrigger().getElement()).toHaveAccessibleDescription(
    "Choose security groups for vpc-b Only groups of the chosen subnets' VPC.",
  );
  expect(picker.findTokens()).toHaveLength(0);
  expect(within(field('Security groups')).getByText('Choose security groups for vpc-b')).toBeVisible();
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue('sg-b')).not.toBeNull());
  expect(picker.findDropdown().findOptionByValue('sg-a')).toBeNull();
});

it.each([
  { kind: 'access-denied' as const, operation: 'DescribeSubnets', message: 'Starting subnet read denied' },
  { kind: 'not-implemented' as const, operation: 'DescribeSubnets' },
])('shows a $kind starting subnet lookup in its field and still allows groups', async (failure) => {
  vi.mocked(subnets.listSubnetChoices).mockRejectedValue(new RequestError(failure));
  open(serviceNetworkStart({ subnets: ['subnet-a1'], securityGroups: [] }));

  const words =
    failure.kind === 'access-denied'
      ? /DescribeSubnets was refused: Starting subnet read denied/
      : /501 Not Implemented for DescribeSubnets/;
  expect(await within(field('Subnets')).findByText(words)).toBeVisible();
  expect(within(field('Security groups')).queryByText(words)).not.toBeInTheDocument();
  expect(pick('Security groups').findTrigger().getElement()).toBeEnabled();
  expect(pick('Subnets').findTokens()[0]?.findLabel().getElement()).toHaveTextContent('subnet-a1');
  expect(within(field('Subnets')).queryByText(/Not in the emulator's list/)).not.toBeInTheDocument();
});

it('shows a rejected starting group lookup only in the security groups field and keeps the group selected', async () => {
  vi.mocked(groups.readSecurityGroupsById).mockRejectedValue(
    new RequestError({
      kind: 'access-denied',
      operation: 'DescribeSecurityGroups',
      message: 'Starting group read denied',
    }),
  );
  open(serviceNetworkStart({ subnets: ['subnet-a1'], securityGroups: ['sg-a'] }));

  const words = 'DescribeSecurityGroups was refused: Starting group read denied';
  expect(await within(field('Security groups')).findByText(words)).toBeVisible();
  expect(within(field('Subnets')).queryByText(words)).not.toBeInTheDocument();
  expect(pick('Security groups').findTokens()[0]?.findLabel().getElement()).toHaveTextContent('sg-a');
  expect(within(field('Security groups')).queryByText(/Not in the emulator's list/)).not.toBeInTheDocument();
});

it('shows a rejected group list only in its picker', async () => {
  readGroupList.mockRejectedValue(
    new RequestError({ kind: 'access-denied', operation: 'DescribeSecurityGroups', message: 'Group list denied' }),
  );
  open();
  await choose('Subnets', 'subnet-a1');
  pick('Security groups').openDropdown();

  const words = /DescribeSecurityGroups was refused: Group list denied/;
  expect(await within(field('Security groups')).findByText(words)).toBeVisible();
  expect(within(field('Subnets')).queryByText(words)).not.toBeInTheDocument();
});

it.each([
  { label: 'Subnets', moveFocus: false },
  { label: 'Subnets', moveFocus: true },
  { label: 'Security groups', moveFocus: false },
  { label: 'Security groups', moveFocus: true },
])('handles keyboard focus after a successful $label retry (Tab away: $moveFocus)', async ({ label, moveFocus }) => {
  const user = userEvent.setup();
  let finishRetry: () => void = () => undefined;
  const retryRead = new Promise<void>((resolve) => {
    finishRetry = resolve;
  });
  if (label === 'Subnets') {
    vi.mocked(subnets.listSubnetChoices)
      .mockRejectedValueOnce(
        new RequestError({
          kind: 'access-denied',
          operation: 'DescribeSubnets',
          message: 'Starting subnet read denied',
        }),
      )
      .mockImplementationOnce(async () => {
        await retryRead;
        return { choices: listedSubnets };
      });
  } else {
    vi.mocked(groups.readSecurityGroupsById)
      .mockRejectedValueOnce(
        new RequestError({
          kind: 'access-denied',
          operation: 'DescribeSecurityGroups',
          message: 'Starting group read denied',
        }),
      )
      .mockImplementationOnce(async () => {
        await retryRead;
        return listedGroups.filter(({ id }) => id === 'sg-a');
      });
  }
  const submit = vi.fn();
  open(serviceNetworkStart({ subnets: ['subnet-a1'], securityGroups: ['sg-a'] }), submit);

  const retry = await within(field(label)).findByRole('button', { name: 'Retry' });
  retry.focus();
  await user.keyboard('{Enter}');
  expect(submit).not.toHaveBeenCalled();
  expect(retry).toHaveFocus();
  if (moveFocus) {
    await user.tab();
    expect(retry).not.toHaveFocus();
    expect(document.body).not.toHaveFocus();
  }
  const expected = moveFocus ? document.activeElement : pick(label).findTrigger().getElement();
  finishRetry();
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(expected).toHaveFocus();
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
