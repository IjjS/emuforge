import { EC2Client } from '@aws-sdk/client-ec2';
import { IAMClient } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditorSubject } from '../contracts';
import type { ClusterRecord } from '../requests/clusters';
import { IdentityFields, NetworkFields } from './fields';
import { networkModel, type NetworkDraft } from './model';

interface Input {
  Filters?: { Name: string; Values: string[] }[];
  NextToken?: string;
  Marker?: string;
}
type Answer = Record<string, unknown>;

const reads: { operation: string; input: Input; signal: AbortSignal }[] = [];
const respond = vi.fn<(operation: string, input: Input) => Answer | Promise<Answer>>();

const subnet = (id: string, zone: string, vpc = 'vpc-a') => ({
  SubnetId: id,
  AvailabilityZone: zone,
  CidrBlock: '10.0.1.0/24',
  VpcId: vpc,
  Tags: [{ Key: 'Name', Value: `name-${id}` }],
});
const group = (id: string, vpc = 'vpc-a') => ({
  GroupId: id,
  GroupName: `name-${id}`,
  Description: `about ${id}`,
  VpcId: vpc,
});
const role = (name: string, more: object = {}) => ({
  RoleName: name,
  Arn: `arn:aws:iam::000000000000:role/${name}`,
  Path: '/',
  ...more,
});

let roles: object[];
let vpcs: object[];
let subnets: ReturnType<typeof subnet>[];
let groups: ReturnType<typeof group>[];

function held(operation: string, { Filters: filters = [] }: Input): Answer {
  const values = (name: string) => filters.find((filter) => filter.Name === name)?.Values;
  const inVpc = ({ VpcId: vpc }: { VpcId: string }) => values('vpc-id')?.includes(vpc) ?? true;
  const text = values('group-name')?.[0]?.replaceAll('*', '') ?? '';
  switch (operation) {
    case 'ListRoles':
      return { Roles: roles };
    case 'DescribeVpcs':
      return { Vpcs: vpcs };
    case 'DescribeSubnets':
      return { Subnets: subnets.filter(inVpc) };
    case 'DescribeSecurityGroups':
      return { SecurityGroups: groups.filter(inVpc).filter(({ GroupName: name }) => name.includes(text)) };
    default:
      throw new Error(`Unexpected ${operation}`);
  }
}

beforeEach(() => {
  reads.length = 0;
  roles = [role('eks-role', { Path: '/team/', Description: 'For clusters' })];
  vpcs = [
    { VpcId: 'vpc-a', CidrBlock: '10.0.0.0/16', IsDefault: true, Tags: [{ Key: 'Name', Value: 'main' }] },
    { VpcId: 'vpc-b', CidrBlock: '10.1.0.0/16', IsDefault: false },
  ];
  subnets = [
    subnet('subnet-a1', 'zone-1'),
    subnet('subnet-a2', 'zone-1'),
    subnet('subnet-a3', 'zone-2'),
    subnet('subnet-b1', 'zone-1', 'vpc-b'),
    subnet('subnet-b2', 'zone-2', 'vpc-b'),
  ];
  groups = [1, 2, 3, 4, 5, 6].map((n) => group(`sg-a${String(n)}`));
  groups.push(group('sg-b1', 'vpc-b'));
  respond.mockReset().mockImplementation(held);
  for (const client of [EC2Client, IAMClient]) {
    vi.spyOn(
      client.prototype as unknown as { send: (...args: unknown[]) => Promise<unknown> },
      'send',
    ).mockImplementation(async (command, options) => {
      const { constructor, input } = command as { constructor: { name: string }; input: Input };
      const operation = constructor.name.replace(/Command$/, '');
      reads.push({ operation, input, signal: (options as { abortSignal: AbortSignal }).abortSignal });
      return respond(operation, input);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const cluster = (network: object = {}): EditorSubject => ({
  mode: 'edit',
  cluster: {
    name: 'orders',
    roleArn: 'arn:aws:iam::000000000000:role/eks-role',
    resourcesVpcConfig: {
      vpcId: 'vpc-a',
      subnetIds: ['subnet-a1', 'subnet-a3'],
      securityGroupIds: ['sg-a1'],
      endpointPublicAccess: true,
      endpointPrivateAccess: false,
      publicAccessCidrs: ['0.0.0.0/0'],
      controlPlaneEgressMode: 'AWS_MANAGED',
      ...network,
    },
    kubernetesNetworkConfig: { ipFamily: 'ipv4', serviceIpv4Cidr: '172.20.0.0/16' },
  } as ClusterRecord,
});

/** Both parts over one draft, as the editor page holds them, with its errors shown from the start or not. */
function open(subject: EditorSubject = { mode: 'create' }, { submitted = false, disabled = false } = {}) {
  const start = networkModel.initial(subject);
  let latest = start;
  const submit = vi.fn();
  function Page() {
    const [draft, setDraft] = useState<NetworkDraft>(start);
    latest = draft;
    const props = {
      connection: { result: undefined, engineOrigin: 'http://127.0.0.1:8113' },
      subject,
      draft,
      onChange: setDraft,
      errors: submitted ? networkModel.errors(subject, draft) : {},
      disabled,
    };
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <IdentityFields {...props} />
        <NetworkFields {...props} />
      </form>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return {
    submit,
    create: () => networkModel.createFragment(latest),
    update: () => networkModel.updateFragment(start, latest),
    changed: () => networkModel.isChanged(start, latest),
    confirmations: () => networkModel.confirmations(start, latest),
    errors: () => networkModel.errors(subject, latest),
  };
}

const labels = () =>
  createWrapper()
    .findAllFormFields()
    .map((each) => each.findLabel()?.getElement().textContent);

/** The field of `label`, marked optional or not. */
function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent?.replace(' - optional', '') === label);
  if (!found) throw new Error(`No field ${label}`);
  return found;
}
const inside = (label: string) => createWrapper(field(label).getElement());
const messageOf = (label: string) => field(label).findError()?.getElement().textContent;
const isMultiple = (label: string) => label === 'Subnets' || label === 'Security groups';
function picker(label: string) {
  const found = isMultiple(label) ? inside(label).findMultiselect() : inside(label).findSelect();
  if (!found) throw new Error(`No choices in ${label}`);
  return found;
}
const triggerOf = (label: string) => picker(label).findTrigger().getElement();
const listOf = (label: string) => picker(label).findDropdown();
const optionOf = (label: string, value: string) => listOf(label).findOptionByValue(value);
const optionText = (label: string, value: string) => optionOf(label, value)?.getElement().textContent;
const tokens = (label: string) =>
  inside(label)
    .findMultiselect()
    ?.findTokens()
    .map((token) => token.getElement().textContent);

async function openList(label: string, value: string) {
  picker(label).openDropdown();
  await waitFor(() => expect(optionOf(label, value)).not.toBeNull());
}

/** Choose `values` in `label`, or remove those already chosen. */
async function choose(label: string, ...values: string[]) {
  for (const value of values) {
    if (listOf(label).findOptions().length === 0) await openList(label, value);
    await waitFor(() => expect(optionOf(label, value)).not.toBeNull());
    picker(label).selectOptionByValue(value);
  }
  if (isMultiple(label)) picker(label).closeDropdown();
}

const type = (label: string, value: string) => field(label).findControl()?.findInput()?.setInputValue(value);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
function typeCidr(index: number, value: string) {
  const input = cidrInputs()[index];
  if (!input) throw new Error(`No CIDR row ${String(index)}`);
  fireEvent.change(input, { target: { value } });
}
const cidrInputs = () => screen.queryAllByPlaceholderText<HTMLInputElement>('203.0.113.0/24');
/** The error of a CIDR row, counted from 1. */
const cidrError = (row: number) =>
  createWrapper().findAttributeEditor()?.findRow(row)?.findField(1)?.findError()?.getElement().textContent;
const readsOf = (operation: string) => reads.filter((read) => read.operation === operation).map(({ input }) => input);
const scope = (vpc: string) => ({ Name: 'vpc-id', Values: [vpc] });

function hold() {
  let resolve!: (value: Answer) => void;
  const pending = new Promise<Answer>((settle) => {
    resolve = settle;
  });
  return { pending, answer: (value: Answer) => act(async () => resolve(value)) };
}

describe('name and role', () => {
  it('requires both, then sends the literal name and the ARN of a role made meanwhile', async () => {
    const page = open(undefined, { submitted: true });
    expect(messageOf('Cluster name')).toBe('Enter cluster name.');
    expect(messageOf('Cluster role')).toBe('Choose cluster role.');
    expect(page.changed()).toBe(false);

    type('Cluster name', ' Orders_1 ');
    await openList('Cluster role', 'arn:aws:iam::000000000000:role/eks-role');
    const listed = optionText('Cluster role', 'arn:aws:iam::000000000000:role/eks-role');
    expect(listed).toContain('eks-role');
    expect(listed).toContain('/team/');
    expect(listed).toContain('For clusters');
    picker('Cluster role').closeDropdown();

    roles.push(role('ec2-role', { AssumeRolePolicyDocument: '{"Statement":[]}' }));
    await choose('Cluster role', 'arn:aws:iam::000000000000:role/ec2-role');
    expect(readsOf('ListRoles')).toHaveLength(2);
    expect(messageOf('Cluster name')).toBeUndefined();
    expect(messageOf('Cluster role')).toBeUndefined();
    expect(page.create()).toMatchObject({ name: ' Orders_1 ', roleArn: 'arn:aws:iam::000000000000:role/ec2-role' });
    expect(page.changed()).toBe(true);
  });

  it('shows both on an edit without a way to change them', () => {
    const page = open(cluster());
    expect(screen.getByText('orders')).toBeInTheDocument();
    expect(createWrapper().findKeyValuePairs()?.getElement()).toHaveTextContent('role/eks-role');
    expect(screen.queryByRole('textbox', { name: 'Cluster name' })).not.toBeInTheDocument();
    expect(page.update()).toEqual({});
    expect(page.changed()).toBe(false);
  });
});

describe('optional settings', () => {
  const REQUIRED = ['Cluster name', 'Cluster role', 'VPC', 'Subnets'];
  const OPTIONAL = [
    'Security groups',
    'Public access',
    'Private access',
    'Public access CIDRs',
    'Control plane egress mode',
    'IP family',
    'Service IPv4 range',
  ];

  it('marks what a new cluster can go without, and nothing it needs', () => {
    open();
    expect(labels()).toEqual([...REQUIRED, ...OPTIONAL.map((label) => `${label} - optional`)]);
  });

  it('marks nothing on an edit', () => {
    open(cluster());
    expect(labels()).toContain('Security groups');
    expect(labels().filter((label) => label?.includes('optional'))).toEqual([]);
  });
});

describe('VPC scope', () => {
  it('locks subnets and groups until a VPC is chosen, scopes both reads to it and never sends it', async () => {
    const page = open();
    for (const label of ['Subnets', 'Security groups']) {
      expect(triggerOf(label)).toBeDisabled();
      expect(triggerOf(label)).toHaveTextContent('Choose VPC first');
    }
    await openList('VPC', 'vpc-a');
    expect(optionText('VPC', 'vpc-a')).toMatch(/main.*10\.0\.0\.0\/16.*Default VPC/);
    await choose('VPC', 'vpc-a');
    await choose('Subnets', 'subnet-a1', 'subnet-a3');
    await choose('Security groups', 'sg-a1');

    expect(readsOf('DescribeSubnets').map(({ Filters }) => Filters)).toEqual([[scope('vpc-a')]]);
    expect(readsOf('DescribeSecurityGroups').map(({ Filters }) => Filters)).toEqual([[scope('vpc-a')]]);
    expect(page.create().resourcesVpcConfig).toEqual({
      subnetIds: ['subnet-a1', 'subnet-a3'],
      securityGroupIds: ['sg-a1'],
    });
  });

  it('keeps choices of the new VPC, clears the others and asks for their replacement', async () => {
    // The emulator lists a group of another VPC under this one.
    respond.mockImplementation((operation, input) => {
      const answer = held(operation, input);
      return operation === 'DescribeSecurityGroups' ? { SecurityGroups: groups } : answer;
    });
    const page = open();
    await choose('VPC', 'vpc-a');
    await choose('Subnets', 'subnet-a1', 'subnet-a3');
    await choose('Security groups', 'sg-a1', 'sg-b1');
    await choose('VPC', 'vpc-a');
    expect(tokens('Subnets')).toHaveLength(2);

    await choose('VPC', 'vpc-b');
    expect(messageOf('Subnets')).toBe('Choose subnets for vpc-b');
    expect(messageOf('Security groups')).toBe('Choose security groups for vpc-b');
    expect(tokens('Subnets')).toHaveLength(0);
    expect(page.create().resourcesVpcConfig).toEqual({ subnetIds: [], securityGroupIds: ['sg-b1'] });
    expect(page.errors()).toMatchObject({
      subnets: 'Choose subnets for vpc-b',
      securityGroups: 'Choose security groups for vpc-b',
    });

    await choose('Subnets', 'subnet-b1', 'subnet-b2');
    expect(messageOf('Subnets')).toBeUndefined();
    press('Use emulator default');
    expect(messageOf('Security groups')).toBeUndefined();
    expect(triggerOf('Security groups')).toHaveFocus();
    expect(page.create().resourcesVpcConfig).toEqual({ subnetIds: ['subnet-b1', 'subnet-b2'] });
    expect(page.errors()).not.toHaveProperty('securityGroups');
  });

  it('ignores a page of the earlier VPC that arrives late', async () => {
    const late = hold();
    respond.mockImplementation((operation, input) =>
      operation === 'DescribeSubnets' && input.Filters?.[0]?.Values[0] === 'vpc-a'
        ? late.pending
        : held(operation, input),
    );
    open();
    await choose('VPC', 'vpc-a');
    picker('Subnets').openDropdown();
    await waitFor(() => expect(readsOf('DescribeSubnets')).toHaveLength(1));
    picker('Subnets').closeDropdown();
    await choose('VPC', 'vpc-b');
    await openList('Subnets', 'subnet-b1');
    await late.answer({ Subnets: subnets.filter(({ VpcId: vpc }) => vpc === 'vpc-a') });
    expect(optionOf('Subnets', 'subnet-a1')).toBeNull();
    expect(optionOf('Subnets', 'subnet-b1')).not.toBeNull();
  });

  it('searches groups by name within the VPC', async () => {
    open();
    await choose('VPC', 'vpc-a');
    await openList('Security groups', 'sg-a1');
    picker('Security groups').findFilteringInput()?.setInputValue('sg-a2');
    await waitFor(() => expect(optionOf('Security groups', 'sg-a1')).toBeNull());
    await waitFor(() => expect(optionOf('Security groups', 'sg-a2')).not.toBeNull());
    expect(readsOf('DescribeSecurityGroups').at(-1)?.Filters).toEqual([
      scope('vpc-a'),
      { Name: 'group-name', Values: ['*sg-a2*'] },
    ]);
  });
});

describe('subnets and groups', () => {
  it('needs two zones and takes five groups, not six', async () => {
    const page = open(undefined, { submitted: true });
    await choose('VPC', 'vpc-a');
    await choose('Subnets', 'subnet-a1', 'subnet-a2');
    const zones = 'Choose subnets in at least two different Availability Zones.';
    expect(messageOf('Subnets')).toBe(zones);
    await choose('Subnets', 'subnet-a3');
    expect(messageOf('Subnets')).toBeUndefined();
    expect(field('Subnets').findConstraint()?.getElement()).toHaveTextContent(zones);

    await choose('Security groups', 'sg-a1', 'sg-a2', 'sg-a3', 'sg-a4', 'sg-a5');
    expect(messageOf('Security groups')).toBeUndefined();
    expect(page.create().resourcesVpcConfig?.securityGroupIds).toHaveLength(5);
    await choose('Security groups', 'sg-a6');
    expect(messageOf('Security groups')).toBe('Choose up to five security groups.');
  });

  it('keeps unlisted choices of a cluster until replaced and sends only the changed list', async () => {
    const subject = cluster({ subnetIds: ['subnet-a1', 'subnet-gone'], securityGroupIds: ['sg-a1', 'sg-gone'] });
    const page = open(subject, { submitted: true });
    expect(createWrapper().findAllKeyValuePairs()[1]?.getElement()).toHaveTextContent('VPCvpc-a');
    await waitFor(() => expect(tokens('Subnets')?.[1]).toBe("subnet-goneNot in the emulator's list"));
    await waitFor(() => expect(tokens('Security groups')?.[1]).toContain("Not in the emulator's list"));
    expect(tokens('Subnets')?.[0]).toContain('zone-1');
    expect(page.changed()).toBe(false);
    expect(page.update()).toEqual({});
    expect(page.errors()).toEqual({});

    await choose('Security groups', 'sg-a2');
    expect(page.update()).toEqual({ resourcesVpcConfig: { securityGroupIds: ['sg-a1', 'sg-gone', 'sg-a2'] } });
    press('Remove name-sg-a2');
    expect(page.update()).toEqual({});

    press('Remove subnet-gone');
    expect(messageOf('Subnets')).toBe('Choose subnets in at least two different Availability Zones.');
    await choose('Subnets', 'subnet-a2');
    expect(messageOf('Subnets')).toBe('Choose subnets in at least two different Availability Zones.');
    await choose('Subnets', 'subnet-a3');
    expect(messageOf('Subnets')).toBeUndefined();
    expect(page.update()).toEqual({ resourcesVpcConfig: { subnetIds: ['subnet-a1', 'subnet-a2', 'subnet-a3'] } });
  });

  it('clears the groups of a cluster with an empty list', async () => {
    const page = open(cluster());
    await waitFor(() => expect(tokens('Security groups')?.[0]).toContain('name-sg-a1'));
    press('Remove name-sg-a1');
    expect(page.update()).toEqual({ resourcesVpcConfig: { securityGroupIds: [] } });
    expect(page.errors()).toEqual({});
  });

  it('reads the names of held choices again on Retry and hands the focus back', async () => {
    let refused = true;
    respond.mockImplementation((operation, input) => {
      if (operation === 'DescribeSubnets' && refused) throw new Error('refused');
      return held(operation, input);
    });
    const page = open(cluster());
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(tokens('Subnets')).toEqual(['subnet-a1', 'subnet-a3']);
    refused = false;
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(tokens('Subnets')?.[0]).toContain('zone-1'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument());
    expect(triggerOf('Subnets')).toHaveFocus();
    expect(page.submit).not.toHaveBeenCalled();
    expect(page.changed()).toBe(false);
  });
});

describe('endpoint access', () => {
  const NEEDS_ONE = 'Keep public or private access on.';

  it('counts an omitted setting as its default', async () => {
    const page = open(undefined, { submitted: true });
    expect(messageOf('Public access')).toBeUndefined();
    expect(page.create().resourcesVpcConfig).toEqual({ subnetIds: [] });
    await choose('Private access', 'false');
    expect(messageOf('Public access')).toBeUndefined();
    expect(page.create().resourcesVpcConfig).toEqual({ subnetIds: [], endpointPrivateAccess: false });

    await choose('Private access', '');
    await choose('Public access', 'false');
    expect(messageOf('Public access')).toBe(NEEDS_ONE);
    await choose('Private access', 'true');
    expect(messageOf('Public access')).toBeUndefined();
    expect(page.create().resourcesVpcConfig).toMatchObject({
      endpointPublicAccess: false,
      endpointPrivateAccess: true,
    });
    await choose('Public access', 'true');
    expect(page.create().resourcesVpcConfig).toMatchObject({ endpointPublicAccess: true, endpointPrivateAccess: true });
  });

  it('keeps the CIDRs while public access is off, and tells an empty list from none', async () => {
    const page = open(undefined, { submitted: true });
    expect(cidrInputs()).toHaveLength(0);
    await choose('Public access CIDRs', 'list');
    expect(cidrError(1)).toBe('Enter public access CIDR.');
    typeCidr(0, ' 203.0.113.0/24');
    press('Add CIDR');
    typeCidr(1, '::/0');
    await choose('Private access', 'true');
    await choose('Public access', 'false');
    expect(page.create().resourcesVpcConfig?.publicAccessCidrs).toEqual(['203.0.113.0/24', '::/0']);

    press('Remove public access CIDR 1');
    expect(cidrInputs().map(({ value }) => value)).toEqual(['::/0']);
    press('Remove public access CIDR 1');
    expect(page.create().resourcesVpcConfig?.publicAccessCidrs).toEqual([]);
    await choose('Public access CIDRs', '');
    expect(page.create().resourcesVpcConfig).not.toHaveProperty('publicAccessCidrs');
  });

  it('sends each isolated edit without its siblings, and nothing once restored', async () => {
    const page = open(cluster(), { submitted: true });
    await choose('Private access', 'true');
    expect(page.update()).toEqual({ resourcesVpcConfig: { endpointPrivateAccess: true } });
    await choose('Public access', 'false');
    await choose('Private access', 'false');
    expect(page.update()).toEqual({ resourcesVpcConfig: { endpointPublicAccess: false } });
    expect(messageOf('Public access')).toBe(NEEDS_ONE);
    await choose('Public access', 'true');
    expect(page.changed()).toBe(false);

    press('Remove public access CIDR 1');
    expect(page.update()).toEqual({ resourcesVpcConfig: { publicAccessCidrs: [] } });
    press('Add CIDR');
    typeCidr(0, '0.0.0.0/0');
    expect(page.changed()).toBe(false);
    expect(page.update()).toEqual({});
  });
});

describe('egress and IP settings', () => {
  const RANGE_RULE = 'Use a private IPv4 range with a /12 to /24 prefix outside the VPC range.';

  it('takes a service range with the default family or IPv4 and removes it for IPv6', async () => {
    const page = open();
    expect(field('Service IPv4 range').findConstraint()?.getElement()).toHaveTextContent(RANGE_RULE);
    type('Service IPv4 range', '10.100.0.0/16');
    expect(page.create().kubernetesNetworkConfig).toEqual({ serviceIpv4Cidr: '10.100.0.0/16' });
    await choose('IP family', 'ipv4');
    expect(page.create().kubernetesNetworkConfig).toEqual({ ipFamily: 'ipv4', serviceIpv4Cidr: '10.100.0.0/16' });
    await choose('IP family', 'ipv6');
    expect(screen.queryByText(RANGE_RULE)).not.toBeInTheDocument();
    expect(page.create().kubernetesNetworkConfig).toEqual({ ipFamily: 'ipv6' });
    await choose('IP family', '');
    expect(field('Service IPv4 range').findControl()?.findInput()?.getInputValue()).toBe('');
    expect(page.create()).not.toHaveProperty('kubernetesNetworkConfig');
  });

  it('offers neither range nor family on an edit', () => {
    open(cluster());
    expect(screen.queryByText(/^IP family/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Service IPv4 range/)).not.toBeInTheDocument();
  });

  it.each(['AWS_MANAGED', 'CUSTOMER_ROUTED', 'CUSTOMER_ISOLATED'])('creates with egress mode %s', async (mode) => {
    const page = open();
    await openList('Control plane egress mode', mode);
    expect(optionText('Control plane egress mode', mode)).toContain(`Sends ${mode} for egress mode.`);
    await choose('Control plane egress mode', mode);
    expect(page.create().resourcesVpcConfig).toEqual({ subnetIds: [], controlPlaneEgressMode: mode });
  });

  it('flags entering routed for confirmation, and only that', async () => {
    const page = open(cluster());
    await choose('Control plane egress mode', 'CUSTOMER_ISOLATED');
    expect(page.confirmations()).toEqual([]);
    await choose('Control plane egress mode', 'CUSTOMER_ROUTED');
    expect(page.confirmations()).toEqual([{ kind: 'customer-routed-egress' }]);
    expect(page.update()).toEqual({ resourcesVpcConfig: { controlPlaneEgressMode: 'CUSTOMER_ROUTED' } });
  });

  it.each([
    ['a new cluster', { mode: 'create' }],
    ['a cluster that is AWS_MANAGED', cluster()],
    ['a cluster that is CUSTOMER_ISOLATED', cluster({ controlPlaneEgressMode: 'CUSTOMER_ISOLATED' })],
  ] satisfies [string, EditorSubject][])('says nothing about leaving routed on %s', async (_, subject) => {
    open(subject);
    await choose('Control plane egress mode', 'CUSTOMER_ROUTED');
    expect(field('Control plane egress mode').findConstraint()).toBeNull();
  });

  it('leaves routed for isolated alone, never directly for managed', async () => {
    const page = open(cluster({ controlPlaneEgressMode: 'CUSTOMER_ROUTED' }));
    await openList('Control plane egress mode', 'CUSTOMER_ISOLATED');
    expect(optionOf('Control plane egress mode', 'AWS_MANAGED')).toBeNull();
    expect(field('Control plane egress mode').findConstraint()?.getElement()).toHaveTextContent(
      'You cannot switch directly from CUSTOMER_ROUTED to AWS_MANAGED.',
    );
    await choose('Control plane egress mode', 'CUSTOMER_ISOLATED');
    expect(page.update()).toEqual({ resourcesVpcConfig: { controlPlaneEgressMode: 'CUSTOMER_ISOLATED' } });
    expect(page.confirmations()).toEqual([]);

    await choose('Control plane egress mode', 'CUSTOMER_ROUTED');
    expect(page.changed()).toBe(false);
    expect(page.update()).toEqual({});
    expect(page.confirmations()).toEqual([]);
  });
});

describe('choice lists', () => {
  const sources = [
    {
      label: 'Cluster role',
      things: 'roles',
      operation: 'ListRoles',
      list: 'Roles',
      token: 'Marker',
      none: 'No roles',
    },
    { label: 'VPC', things: 'VPCs', operation: 'DescribeVpcs', list: 'Vpcs', token: 'NextToken', none: 'No VPCs' },
    {
      label: 'Subnets',
      things: 'subnets',
      operation: 'DescribeSubnets',
      list: 'Subnets',
      token: 'NextToken',
      none: 'No subnets in this VPC',
    },
    {
      label: 'Security groups',
      things: 'security groups',
      operation: 'DescribeSecurityGroups',
      list: 'SecurityGroups',
      token: 'NextToken',
      none: 'No security groups in this VPC',
    },
  ] as const;
  const items = {
    Roles: [role('one'), role('two')],
    Vpcs: [{ VpcId: 'one' }, { VpcId: 'two' }],
    Subnets: [subnet('one', 'zone-1'), subnet('two', 'zone-2')],
    SecurityGroups: [group('one'), group('two')],
  };

  it.each(sources)('$label: loads, pages, fails, retries and reads afresh when reopened', async (source) => {
    const { label, things, operation, list, token, none } = source;
    const [one, two] = items[list];
    const value = (name: string) => (list === 'Roles' ? `arn:aws:iam::000000000000:role/${name}` : name);
    const text = () => listOf(label).getElement().textContent;
    open();
    if (isMultiple(label)) await choose('VPC', 'vpc-a');
    const first = hold();
    const pages: (() => Answer | Promise<Answer>)[] = [
      () => first.pending,
      () => {
        throw new Error('page refused');
      },
      () => ({ [list]: [two] }),
      () => ({ [list]: [] }),
    ];
    respond.mockImplementation((asked, input) => (asked === operation && pages.shift()?.()) || held(asked, input));

    picker(label).openDropdown();
    await waitFor(() => expect(text()).toContain(`Loading ${things}`));
    await first.answer({ [list]: [one], [token]: 'next-1', ...(list === 'Roles' && { IsTruncated: true }) });
    await waitFor(() => expect(optionOf(label, value('one'))).not.toBeNull());

    press('Load more');
    await waitFor(() => expect(text()).toContain(`The ${things} could not be loaded`));
    expect(optionOf(label, value('one'))).not.toBeNull();
    press('Retry');
    await waitFor(() => expect(optionOf(label, value('two'))).not.toBeNull());
    expect(readsOf(operation).map((input) => input[token])).toEqual([undefined, 'next-1', 'next-1']);
    if (isMultiple(label)) {
      expect(readsOf(operation).map(({ Filters }) => Filters)).toEqual(Array(3).fill([scope('vpc-a')]));
    }
    picker(label).closeDropdown();

    picker(label).openDropdown();
    await waitFor(() => expect(text()).toContain(none));
    expect(optionOf(label, value('one'))).toBeNull();
    expect(readsOf(operation).at(-1)?.[token]).toBeUndefined();
  });

  it.each([
    { label: 'VPC', present: 'vpc-a' },
    { label: 'Subnets', present: 'subnet-a1' },
    { label: 'Security groups', present: 'sg-a1' },
  ])('$label: says when nothing matches the search', async ({ label, present }) => {
    open();
    if (label !== 'VPC') await choose('VPC', 'vpc-a');
    await openList(label, present);
    picker(label).findFilteringInput()?.setInputValue('nothing like it');
    const things = label === 'VPC' ? 'VPCs' : label.toLowerCase();
    await waitFor(() => expect(listOf(label).getElement()).toHaveTextContent(`No ${things} match`));
    expect(optionOf(label, present)).toBeNull();
  });

  it('describes what each fixed choice sends', async () => {
    open();
    const omitted = 'Leave this setting out of the request.';
    const described = {
      'Public access': { '': omitted, true: 'Sends true for public access.', false: 'Sends false for public access.' },
      'Private access': {
        '': omitted,
        true: 'Sends true for private access.',
        false: 'Sends false for private access.',
      },
      'IP family': { '': omitted, ipv4: 'Sends ipv4 for IP family.', ipv6: 'Sends ipv6 for IP family.' },
      'Public access CIDRs': { '': omitted, list: 'Sends the CIDRs below. Without any, sends an empty list.' },
    };
    for (const [label, options] of Object.entries(described)) {
      picker(label).openDropdown();
      for (const [value, description] of Object.entries(options)) {
        expect(optionText(label, value)).toContain(description);
      }
      picker(label).closeDropdown();
    }
  });

  it('locks every field while the page saves', () => {
    open(undefined, { disabled: true });
    for (const label of ['Cluster role', 'VPC', 'Public access', 'IP family']) expect(triggerOf(label)).toBeDisabled();
    expect(field('Cluster name').findControl()?.findInput()?.findNativeInput().getElement()).toBeDisabled();
  });
});
