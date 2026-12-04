import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { NetworkFields, type LambdaNetwork } from './network-fields';

const SUBNETS = 'Subnets';
const GROUPS = 'Security groups';
const A = { id: 'subnet-a', name: 'App subnet', vpcId: 'vpc-a', cidr: '10.0.0.0/24', zone: 'us-east-1a' };
const B = { id: 'subnet-b', vpcId: 'vpc-a' };
const C = { id: 'subnet-c', vpcId: 'vpc-c' };
const APP = { id: 'sg-app', name: 'App', vpcId: 'vpc-a', description: 'App traffic' };
const SHARED = { id: 'sg-shared', name: 'Shared', vpcId: 'vpc-a' };
const OTHER = { id: 'sg-other', name: 'Other', vpcId: 'vpc-c' };

type Answer = (params: URLSearchParams) => Response | Promise<Response>;

const xml = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/xml' } });

function subnetPage(...subnets: (typeof B)[]) {
  const items = subnets.map((each) => {
    const subnet = each.id === A.id ? A : undefined;
    const details =
      subnet === undefined
        ? ''
        : `<availabilityZone>${subnet.zone}</availabilityZone><cidrBlock>${subnet.cidr}</cidrBlock><tagSet><item><key>Name</key><value>${subnet.name}</value></item></tagSet>`;
    return `<item><subnetId>${each.id}</subnetId><vpcId>${each.vpcId}</vpcId>${details}</item>`;
  });
  return xml(`<DescribeSubnetsResponse><subnetSet>${items.join('')}</subnetSet></DescribeSubnetsResponse>`);
}

function groupPage(...groups: { id: string; name: string; vpcId: string; description?: string }[]) {
  const items = groups.map(
    ({ id, name, vpcId, description }) =>
      `<item><groupId>${id}</groupId><groupName>${name}</groupName><vpcId>${vpcId}</vpcId>${description === undefined ? '' : `<groupDescription>${description}</groupDescription>`}</item>`,
  );
  return xml(
    `<DescribeSecurityGroupsResponse><securityGroupInfo>${items.join('')}</securityGroupInfo></DescribeSecurityGroupsResponse>`,
  );
}

function filter(params: URLSearchParams | undefined, name: string): string[] {
  if (params === undefined) return [];
  const prefix = [...params.entries()]
    .find(([key, value]) => key.endsWith('.Name') && value === name)?.[0]
    .slice(0, -4);
  return prefix === undefined
    ? []
    : [...params.entries()].filter(([key]) => key.startsWith(`${prefix}Value.`)).map(([, value]) => value);
}

let port = 9830;
let endpoint: string;
let answerSubnets: Answer;
let answerGroups: Answer;
let requests: URLSearchParams[];

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  requests = [];
  answerSubnets = (params) => {
    const [vpc] = filter(params, 'vpc-id');
    return subnetPage(...[A, B, C].filter(({ vpcId }) => vpc === undefined || vpcId === vpc));
  };
  answerGroups = (params) => {
    const [vpc] = filter(params, 'vpc-id');
    const ids = filter(params, 'group-id');
    const groups = vpc === C.vpcId ? [OTHER, { ...SHARED, vpcId: C.vpcId }] : [APP, SHARED];
    return groupPage(...groups.filter(({ id }) => ids.length === 0 || ids.includes(id)));
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session') {
      return Response.json({ token: 'emuforge-test-token-lambda-network' });
    }
    const params = new URLSearchParams(await request.text());
    requests.push(params);
    return params.get('Action') === 'DescribeSubnets' ? answerSubnets(params) : answerGroups(params);
  });
});

afterEach(() => vi.unstubAllGlobals());

const empty: LambdaNetwork = { subnets: [], securityGroups: [] };

function renderNetwork(initial: LambdaNetwork = empty) {
  const connection = { engineOrigin: endpoint, result: undefined };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  function ControlledNetwork() {
    const [value, setValue] = useState(initial);
    return (
      <QueryClientProvider client={client}>
        <NetworkFields connection={connection} value={value} onChange={setValue} />
        <button type="button" onClick={() => setValue((current) => ({ ...current, subnets: [C] }))}>
          Change first subnet
        </button>
      </QueryClientProvider>
    );
  }

  return render(<ControlledNetwork />);
}

function picker(label: string) {
  const field = createWrapper()
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent === label);
  const input = field?.findControl()?.findMultiselect();
  if (input == null) throw new Error(`Missing ${label}`);
  return input;
}

async function selectSubnet(id: string) {
  const input = picker(SUBNETS);
  input.openDropdown();
  await waitFor(() => expect(input.findDropdown().findOptionByValue(id)).not.toBeNull());
  input.findDropdown().findOptionByValue(id)?.click();
  input.closeDropdown();
}

describe('the Lambda network fields', () => {
  it('locks Security groups until a subnet is chosen', () => {
    renderNetwork();
    expect(picker(GROUPS).findTrigger().getElement()).toBeDisabled();
    expect(picker(GROUPS).findTrigger().getElement()).toHaveTextContent('Choose Subnets first');
    expect(requests).toEqual([]);
  });

  it('describes the options and reads additional subnets and groups for the first subnet’s VPC', async () => {
    renderNetwork();
    const subnets = picker(SUBNETS);
    subnets.openDropdown();
    await waitFor(() => expect(subnets.findDropdown().findOptionByValue(A.id)).not.toBeNull());
    expect(subnets.findDropdown().findOptionByValue(A.id)?.findDescription()?.getElement()).toHaveTextContent(
      'subnet-a · 10.0.0.0/24 · us-east-1a · vpc-a',
    );
    subnets.findDropdown().findOptionByValue(A.id)?.click();
    subnets.closeDropdown();
    subnets.openDropdown();
    await waitFor(() => expect(subnets.findDropdown().findOptionByValue(B.id)).not.toBeNull());
    expect(subnets.findDropdown().findOptionByValue(C.id)).toBeNull();
    expect(filter(requests.at(-1), 'vpc-id')).toEqual([A.vpcId]);
    subnets.closeDropdown();

    const groups = picker(GROUPS);
    groups.openDropdown();
    await waitFor(() => expect(groups.findDropdown().findOptionByValue(APP.id)).not.toBeNull());
    expect(groups.findDropdown().findOptionByValue(APP.id)?.findDescription()?.getElement()).toHaveTextContent(
      'sg-app · App traffic',
    );
    expect(groups.findDropdown().findOptionByValue(OTHER.id)).toBeNull();
    expect(filter(requests.at(-1), 'vpc-id')).toEqual([A.vpcId]);
  });

  it('keeps only selected groups that the new VPC’s list holds', async () => {
    renderNetwork({ subnets: [A], securityGroups: [APP, SHARED] });
    expect(screen.getByRole('button', { name: 'Remove App' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Change first subnet' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove App' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Remove Shared' })).toBeInTheDocument();
    expect(filter(requests.at(-1), 'vpc-id')).toEqual([C.vpcId]);
    expect(filter(requests.at(-1), 'group-id')).toEqual([APP.id, SHARED.id]);
  });

  it('clears the groups when the last subnet is removed', () => {
    renderNetwork({ subnets: [A], securityGroups: [APP] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove App subnet' }));
    expect(screen.queryByRole('button', { name: 'Remove App' })).toBeNull();
    expect(picker(GROUPS).findTrigger().getElement()).toBeDisabled();
  });

  it('shows the later VPC’s groups even if the earlier read finishes last', async () => {
    let finishEarlier: (response: Response) => void = () => undefined;
    const earlier = new Promise<Response>((resolve) => {
      finishEarlier = resolve;
    });
    answerGroups = (params) => (filter(params, 'vpc-id').includes(A.vpcId) ? earlier : groupPage(OTHER));
    renderNetwork({ subnets: [A], securityGroups: [] });

    const groups = picker(GROUPS);
    groups.openDropdown();
    await waitFor(() => expect(requests.some((params) => filter(params, 'vpc-id').includes(A.vpcId))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Change first subnet' }));
    await waitFor(() => expect(groups.findDropdown().findOptionByValue(OTHER.id)).not.toBeNull());
    await act(async () => {
      finishEarlier(groupPage(APP));
    });
    expect(groups.findDropdown().findOptionByValue(OTHER.id)).not.toBeNull();
    expect(groups.findDropdown().findOptionByValue(APP.id)).toBeNull();
  });

  it.each([
    [SUBNETS, 'DescribeSubnets', 403, 'AccessDenied', 'Access denied'],
    [SUBNETS, 'DescribeSubnets', 501, 'NotImplemented', 'Not implemented by the emulator'],
    [GROUPS, 'DescribeSecurityGroups', 403, 'AccessDenied', 'Access denied'],
    [GROUPS, 'DescribeSecurityGroups', 501, 'NotImplemented', 'Not implemented by the emulator'],
  ])('shows the failure of %s in that picker alone (%s %s)', async (label, operation, status, code, message) => {
    const failure = () =>
      xml(
        `<Response><Errors><Error><Code>${code}</Code><Message>Refused</Message></Error></Errors></Response>`,
        status,
      );
    if (label === SUBNETS) answerSubnets = failure;
    else answerGroups = failure;
    renderNetwork();
    if (label === GROUPS) await selectSubnet(A.id);

    const failed = picker(label);
    failed.openDropdown();
    await waitFor(() => expect(failed.findDropdown().findFooterRegion()?.getElement()).toHaveTextContent(message));
    expect(failed.findDropdown().findFooterRegion()?.getElement()).toHaveTextContent(operation);
    const other = picker(label === SUBNETS ? GROUPS : SUBNETS);
    expect(other.getElement()).not.toHaveTextContent(message);
  });
});
