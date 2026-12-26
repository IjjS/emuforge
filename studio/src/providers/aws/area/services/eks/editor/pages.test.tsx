import { EC2Client } from '@aws-sdk/client-ec2';
import { EKSClient } from '@aws-sdk/client-eks';
import { IAMClient } from '@aws-sdk/client-iam';
import { KMSClient } from '@aws-sdk/client-kms';
import { OutpostsClient } from '@aws-sdk/client-outposts';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { HandOverNoteContext, PageFlashContext, usePageFlash } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { patternParams } from '../../../screen-paths';
import { EMULATOR_DEFAULT } from '../choices/fixed';
import {
  CLUSTER_PATH,
  clusterPath,
  CLUSTERS_PATH,
  CREATE_CLUSTER_PATH,
  EDIT_CLUSTER_PATH,
  editClusterPath,
} from '../contracts';
import { CreateClusterPage } from '../pages/create-page';
import { EditClusterPage } from '../pages/edit-page';
import { useSubmittedUpdateId } from './handoff';

// Both pages in a frame that holds the area's own flash. The list and the cluster's page are stand-ins: they show the
// address, the flash and the update handed over.

const ENGINE = 'http://127.0.0.1:9951';
const OTHER_ENGINE = 'http://127.0.0.1:9952';
const NAME = 'orders/%2F';
const DETAIL = clusterPath(NAME);
const EDIT = editClusterPath(NAME);

type Input = Record<string, unknown>;
type Answer = Record<string, unknown>;

const calls: { operation: string; input: Input }[] = [];
const respond = vi.fn<(operation: string, input: Input) => Answer | Promise<Answer>>();

const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;
const OUTPOST = 'arn:aws:outposts:us-east-1:000000000000:outpost/op-1';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/k-1';
const subnet = (id: string, zone: string) => ({ SubnetId: id, AvailabilityZone: zone, VpcId: 'vpc-a' });
const group = (id: string) => ({ GroupId: id, GroupName: `name-${id}`, Description: id, VpcId: 'vpc-a' });
const instanceType = (type: string) => ({ InstanceType: type, ProcessorInfo: { SupportedArchitectures: ['x86_64'] } });
const VERSION = {
  clusterVersion: '1.36',
  versionStatus: 'STANDARD_SUPPORT',
  defaultVersion: true,
  controlPlaneScalingTiers: [{ tierName: 'tier-xl' }],
};

const MANAGED = {
  name: NAME,
  status: 'ACTIVE',
  version: '1.36',
  roleArn: roleArn('eks-role'),
  resourcesVpcConfig: {
    vpcId: 'vpc-a',
    subnetIds: ['subnet-1', 'subnet-2'],
    securityGroupIds: ['sg-1'],
    endpointPublicAccess: true,
    endpointPrivateAccess: false,
    publicAccessCidrs: ['0.0.0.0/0'],
    controlPlaneEgressMode: 'AWS_MANAGED',
  },
  kubernetesNetworkConfig: {
    ipFamily: 'ipv4',
    serviceIpv4Cidr: '172.20.0.0/16',
    elasticLoadBalancing: { enabled: false, gatewayApi: { crds: { managed: false } } },
  },
  computeConfig: { enabled: false, nodePools: ['system'], nodeRoleArn: roleArn('node-role') },
  storageConfig: { blockStorage: { enabled: false } },
  logging: { clusterLogging: [{ types: ['api', 'audit'], enabled: true }] },
  accessConfig: { authenticationMode: 'CONFIG_MAP' },
  upgradePolicy: { supportType: 'EXTENDED' },
  zonalShiftConfig: { enabled: false },
  deletionProtection: false,
  controlPlaneScalingConfig: { tier: 'standard' },
  remoteNetworkConfig: {
    remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16'] }],
    remotePodNetworks: [{ cidrs: ['10.90.0.0/16'] }],
  },
  kubeApiServerConfig: { eventTtl: '1h', serviceNodePortRange: { minPort: 30000, maxPort: 32767 } },
  kubeSchedulerConfig: {
    nodeResourcesFit: { scoringStrategy: { type: 'LeastAllocated', resources: [{ name: 'cpu', weight: 1 }] } },
  },
  kubeControllerManagerConfig: {
    podGcControllerConfig: { terminatedPodGcThreshold: 100 },
    horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '15s' },
  },
};

function held(operation: string, input: Input): Answer {
  switch (operation) {
    case 'ListRoles':
      return { Roles: ['eks-role', 'node-role'].map((name) => ({ RoleName: name, Arn: roleArn(name), Path: '/' })) };
    case 'DescribeVpcs':
      return { Vpcs: [{ VpcId: 'vpc-a', CidrBlock: '10.0.0.0/16' }] };
    case 'DescribeSubnets':
      return { Subnets: [subnet('subnet-1', 'zone-1'), subnet('subnet-2', 'zone-2'), subnet('subnet-3', 'zone-3')] };
    case 'DescribeSecurityGroups':
      return { SecurityGroups: [group('sg-1'), group('sg-2')] };
    case 'DescribeInstanceTypes':
      return { InstanceTypes: [instanceType('m5.large'), instanceType('c5.large')] };
    case 'DescribePlacementGroups':
      return { PlacementGroups: [{ GroupName: 'racks', GroupId: 'pg-1', State: 'available', Strategy: 'spread' }] };
    case 'ListOutposts':
      return { Outposts: [{ OutpostArn: OUTPOST, Name: 'lab', LifeCycleStatus: 'ACTIVE' }] };
    case 'ListKeys':
      return { Keys: [{ KeyId: 'k-1' }] };
    case 'ListAliases':
      return { Aliases: [] };
    case 'DescribeKey':
      return {
        KeyMetadata: { Arn: KEY, KeyState: 'Enabled', KeyUsage: 'ENCRYPT_DECRYPT', KeySpec: 'SYMMETRIC_DEFAULT' },
      };
    case 'DescribeClusterVersions':
      return { clusterVersions: [VERSION] };
    case 'DescribeCluster':
      return { cluster: MANAGED };
    case 'CreateCluster':
      return { cluster: { name: input.name, status: 'CREATING' } };
    case 'UpdateClusterConfig':
      return { update: { id: 'u-1', status: 'InProgress' } };
    default:
      throw new Error(`Unexpected ${operation}`);
  }
}

/** Answer `operation` with `answer`, and the rest as the emulator holds it. */
function answering(operation: string, answer: () => Answer | Promise<Answer>) {
  respond.mockImplementation((asked, input) => (asked === operation ? answer() : held(asked, input)));
}

beforeEach(() => {
  calls.length = 0;
  respond.mockReset().mockImplementation(held);
  for (const client of [EC2Client, EKSClient, IAMClient, KMSClient, OutpostsClient]) {
    vi.spyOn(
      client.prototype as unknown as { send: (command: { input: Input }) => Promise<unknown> },
      'send',
    ).mockImplementation(async (command) => {
      const operation = command.constructor.name.replace(/Command$/, '');
      calls.push({ operation, input: command.input });
      return respond(operation, command.input);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

function StandIn({ title }: { title: string }) {
  const flash = usePageFlash();
  return (
    <>
      <h1>{title}</h1>
      <output aria-label="Update handed over">{useSubmittedUpdateId() ?? 'none'}</output>
      <button onClick={() => flash.show([{ type: 'info', content: 'A newer result' }])}>Publish</button>
    </>
  );
}

function EditRoute({ engineOrigin }: { engineOrigin: string }) {
  const params = patternParams(EDIT_CLUSTER_PATH, useLocation().pathname) ?? {};
  return <EditClusterPage connection={{ result: undefined, engineOrigin }} params={params} />;
}

function Frame({ engineOrigin }: { engineOrigin: string }) {
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [visit, setVisit] = useState({ pathname, routeChanges: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, routeChanges: visit.routeChanges + 1 });
  const flash = useAreaFlash(pathname, visit.routeChanges, true);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <PageFlashContext value={flash.pageFlash}>
          <HandOverNoteContext value={flash.note}>
            <output aria-label="Address">{pathname}</output>
            <div data-testid="flash">
              {flash.shown?.items.map(({ key, item }) => (
                <p key={key}>{item.content}</p>
              ))}
            </div>
            {[CLUSTERS_PATH, CREATE_CLUSTER_PATH, EDIT].map((to) => (
              <Link key={to} to={to}>{`Go to ${to}`}</Link>
            ))}
            <Routes>
              <Route path={CLUSTERS_PATH} element={<StandIn title="The list" />} />
              <Route
                path={CREATE_CLUSTER_PATH}
                element={<CreateClusterPage connection={{ result: undefined, engineOrigin }} />}
              />
              <Route path={CLUSTER_PATH.replace('{name}', ':name')} element={<StandIn title="The cluster" />} />
              <Route
                path={EDIT_CLUSTER_PATH.replace('{name}', ':name')}
                element={<EditRoute engineOrigin={engineOrigin} />}
              />
            </Routes>
          </HandOverNoteContext>
        </PageFlashContext>
      </AreaRootContext>
    </div>
  );
}

function open(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  const tree = (engineOrigin: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Frame engineOrigin={engineOrigin} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(ENGINE));
  return { switchTarget: () => view.rerender(tree(OTHER_ENGINE)) };
}

/** Open the edit page and wait for the settings and what the held subnets and version add to them. */
async function openEdit() {
  const view = open(EDIT);
  await screen.findByRole('button', { name: 'Save changes' });
  // The group's name comes with the details of what the cluster holds.
  await screen.findByRole('button', { name: 'Remove name-sg-1' });
  await waitFor(() => expect(screen.queryByText('Loading version details')).not.toBeInTheDocument());
  return view;
}

function hold() {
  let resolve!: (value: Answer) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Answer>((settle, refuse) => {
    resolve = settle;
    reject = refuse;
  });
  return {
    promise,
    answer: (value: Answer) => act(async () => resolve(value)),
    refuse: (failure: RequestFailure) => act(async () => reject(new RequestError(failure))),
  };
}

const sent = (operation: string) => calls.filter((call) => call.operation === operation).map(({ input }) => input);
const address = () => screen.getByLabelText('Address').textContent;
const flashText = () => screen.getByTestId('flash').textContent;
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const go = (to: string) => fireEvent.click(screen.getByRole('link', { name: `Go to ${to}` }));

function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent?.replace(' - optional', '') === label);
  if (!found) throw new Error(`No field ${label}`);
  return found;
}
const errorOf = (label: string) => field(label).findError()?.getElement().textContent;
const inside = (label: string) => createWrapper(field(label).getElement());
const MULTIPLE = ['Subnets', 'Security groups'];
function picker(label: string) {
  const found = MULTIPLE.includes(label) ? inside(label).findMultiselect() : inside(label).findSelect();
  if (!found) throw new Error(`No choices in ${label}`);
  return found;
}
const option = (label: string, value: string) => picker(label).findDropdown().findOptionByValue(value);

async function choose(label: string, ...values: string[]) {
  picker(label).openDropdown();
  for (const value of values) {
    await waitFor(() => expect(option(label, value)).not.toBeNull());
    picker(label).selectOptionByValue(value);
  }
  if (MULTIPLE.includes(label)) picker(label).closeDropdown();
}

function type(label: string, value: string) {
  const input = inside(label).findInput();
  if (!input) throw new Error(`No input in ${label}`);
  input.setInputValue(value);
}
const textOf = (label: string) => inside(label).findInput()?.getInputValue();

function pick(label: string, value: string) {
  const input = inside(label).findRadioGroup()?.findInputByValue(value);
  if (!input) throw new Error(`No choice ${value} in ${label}`);
  fireEvent.click(input.getElement());
}

function fill(name: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}
const check = (name: RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));

const SETTINGS = 'Access, logs, protection and remote networks';
const COMPUTE = 'Compute and control plane components';
const LABELS = 'Outpost placement, secrets encryption and tags';
const GROUPS = [SETTINGS, COMPUTE, LABELS];
const openGroups = () => GROUPS.filter((name) => button(name).getAttribute('aria-expanded') === 'true');
function expand(...names: string[]) {
  for (const name of names) press(name);
  expect(openGroups()).toEqual(expect.arrayContaining(names));
}

const REQUIRED = {
  name: 'web',
  roleArn: roleArn('eks-role'),
  resourcesVpcConfig: { subnetIds: ['subnet-1', 'subnet-2'] },
};

async function fillRequired() {
  type('Cluster name', 'web');
  await choose('Cluster role', roleArn('eks-role'));
  await choose('VPC', 'vpc-a');
  await choose('Subnets', 'subnet-1', 'subnet-2');
}

const discardDialog = () => screen.findByRole('dialog', { name: 'Discard what you entered?' });
const confirmDialog = () => screen.findByRole('dialog', { name: 'Confirm changes' });

describe('a new cluster', () => {
  it('names what is missing before it sends, then sends the required members alone and leads to the cluster', async () => {
    open(CREATE_CLUSTER_PATH);
    expect(screen.getByRole('heading', { level: 1, name: 'Create cluster' })).toBeInTheDocument();
    expect(screen.getByText('Choose a role and subnets for the cluster.')).toBeInTheDocument();
    expect(errorOf('Cluster name')).toBeUndefined();

    press('Create cluster');
    expect(errorOf('Cluster name')).toBe('Enter cluster name.');
    expect(errorOf('Cluster role')).toBe('Choose cluster role.');
    expect(errorOf('VPC')).toBe('Choose VPC.');
    expect(screen.getByText('4 fields need attention.')).toBeInTheDocument();
    expect(inside('Cluster name').findInput()?.findNativeInput().getElement()).toHaveFocus();

    await fillRequired();
    expect(screen.queryByText(/need(s)? attention/)).not.toBeInTheDocument();
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(flashText()).toBe('Creation requested for web.');
    expect(sent('CreateCluster')).toStrictEqual([REQUIRED]);
  });

  it('shows the errors of every section, each at its field, and sends nothing', async () => {
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    expand(...GROUPS);
    press('Add node pool');
    press('Add node network');
    type('Terminated pod threshold', '1.5');
    check(/^Place the control plane/);
    press('Add tag');
    press('Create cluster');

    expect(errorOf('Node pool name')).toBe('Enter node pool name.');
    expect(errorOf('Node role')).toBe('Supply both node pools and a node role, or neither.');
    expect(errorOf('CIDR blocks of node network 1')).toBe('Enter CIDR block.');
    expect(errorOf('Terminated pod threshold')).toBe('Enter a whole number.');
    expect(errorOf('Outpost')).toBe('Choose an Outpost.');
    expect(errorOf('Key')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /CIDR block 1 of node network 1/ })).toHaveFocus();
    expect(sent('CreateCluster')).toHaveLength(0);
  });

  it('keeps every setting of every section in one request', async () => {
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    await choose('Security groups', 'sg-1');
    await choose('Public access', 'true');
    await choose('Private access', 'true');
    await choose('Public access CIDRs', 'list');
    type('CIDR', '203.0.113.0/24');
    await choose('Control plane egress mode', 'CUSTOMER_ROUTED');
    await choose('IP family', 'ipv4');
    type('Service IPv4 range', '172.21.0.0/16');

    await choose('Kubernetes version', '1.36');
    await waitFor(() => expect(screen.queryByText('Loading version details')).not.toBeInTheDocument());
    await choose('Support type', 'STANDARD');
    await choose('Control plane scaling tier', 'tier-xl');
    expand(...GROUPS);
    await choose('Authentication mode', 'API');
    await choose('Creator administrator access', 'false');
    pick('Logging', 'choose');
    check(/^audit/);
    await choose('Zonal shift', 'true');
    await choose('Deletion protection', 'true');
    press('Add node network');
    fill('CIDR block 1 of node network 1', '10.80.0.0/16');
    press('Add pod network');
    fill('CIDR block 1 of pod network 1', '10.90.0.0/16');

    pick('Auto Mode', 'on');
    press('Add node pool');
    type('Node pool name', 'system');
    await choose('Node role', roleArn('node-role'));
    pick('Managed Gateway API definitions', 'true');

    type('Event TTL', '2h');
    type('Minimum node port', '30000');
    type('Maximum node port', '31000');
    pick('Scoring type', 'MostAllocated');
    press('Add resource');
    type('Resource name', 'cpu');
    type('Weight', '5');
    type('Terminated pod threshold', '500');
    type('Autoscaler sync period', '30s');

    check(/^Place the control plane/);
    await choose('Outpost', OUTPOST);
    await choose('Control plane instance type', 'm5.large');
    await choose('Control plane placement group', 'racks');
    await choose('Control plane spread level', 'host');
    await choose('etcd instance type', 'c5.large');
    await choose('etcd spread level', 'rack');
    await choose('KMS key', KEY);
    press('Add tag');
    type('Key', 'team');
    type('Value', 'platform');

    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(sent('CreateCluster')).toStrictEqual([
      {
        name: 'web',
        roleArn: roleArn('eks-role'),
        version: '1.36',
        resourcesVpcConfig: {
          subnetIds: ['subnet-1', 'subnet-2'],
          securityGroupIds: ['sg-1'],
          endpointPublicAccess: true,
          endpointPrivateAccess: true,
          publicAccessCidrs: ['203.0.113.0/24'],
          controlPlaneEgressMode: 'CUSTOMER_ROUTED',
        },
        kubernetesNetworkConfig: {
          ipFamily: 'ipv4',
          serviceIpv4Cidr: '172.21.0.0/16',
          elasticLoadBalancing: { enabled: true, gatewayApi: { crds: { managed: true } } },
        },
        upgradePolicy: { supportType: 'STANDARD' },
        controlPlaneScalingConfig: { tier: 'tier-xl' },
        accessConfig: { authenticationMode: 'API', bootstrapClusterCreatorAdminPermissions: false },
        logging: { clusterLogging: [{ types: ['audit'], enabled: true }] },
        zonalShiftConfig: { enabled: true },
        deletionProtection: true,
        remoteNetworkConfig: {
          remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16'] }],
          remotePodNetworks: [{ cidrs: ['10.90.0.0/16'] }],
        },
        computeConfig: { enabled: true, nodePools: ['system'], nodeRoleArn: roleArn('node-role') },
        storageConfig: { blockStorage: { enabled: true } },
        kubeApiServerConfig: { eventTtl: '2h', serviceNodePortRange: { minPort: 30000, maxPort: 31000 } },
        kubeSchedulerConfig: {
          nodeResourcesFit: { scoringStrategy: { type: 'MostAllocated', resources: [{ name: 'cpu', weight: 5 }] } },
        },
        kubeControllerManagerConfig: {
          podGcControllerConfig: { terminatedPodGcThreshold: 500 },
          horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '30s' },
        },
        outpostConfig: {
          outpostArns: [OUTPOST],
          controlPlaneInstanceType: 'm5.large',
          controlPlanePlacement: { groupName: 'racks', spreadLevel: 'host' },
          etcdInstanceType: 'c5.large',
          etcdPlacement: { spreadLevel: 'rack' },
        },
        encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: KEY } }],
        tags: { team: 'platform' },
      },
    ]);
  });

  it('keeps explicit false and empty values, and drops the IPv4 range with IPv6', async () => {
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    type('Service IPv4 range', '172.21.0.0/16');
    await choose('IP family', 'ipv6');
    await choose('Public access', 'false');
    await choose('Private access', 'true');
    await choose('Public access CIDRs', 'list');
    press('Remove public access CIDR 1');
    expand(SETTINGS, COMPUTE);
    pick('Logging', 'choose');
    await choose('Zonal shift', 'false');
    await choose('Deletion protection', 'false');
    pick('Auto Mode', 'off');
    pick('Managed Gateway API definitions', 'false');
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(sent('CreateCluster')).toStrictEqual([
      {
        ...REQUIRED,
        resourcesVpcConfig: {
          ...REQUIRED.resourcesVpcConfig,
          endpointPublicAccess: false,
          endpointPrivateAccess: true,
          publicAccessCidrs: [],
        },
        kubernetesNetworkConfig: {
          ipFamily: 'ipv6',
          elasticLoadBalancing: { enabled: false, gatewayApi: { crds: { managed: false } } },
        },
        logging: { clusterLogging: [] },
        zonalShiftConfig: { enabled: false },
        deletionProtection: false,
        computeConfig: { enabled: false },
        storageConfig: { blockStorage: { enabled: false } },
      },
    ]);
  });

  it('sends the managed Gateway API definitions without any Auto Mode switch', async () => {
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    expand(COMPUTE);
    pick('Managed Gateway API definitions', 'true');
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(sent('CreateCluster')).toStrictEqual([
      {
        ...REQUIRED,
        kubernetesNetworkConfig: { elasticLoadBalancing: { gatewayApi: { crds: { managed: true } } } },
      },
    ]);
  });
});

describe('the optional groups of a new cluster', () => {
  /** What each group keeps out of reach while it is closed. Cloudscape sets the property alone. */
  const isReachable = (element: HTMLElement) => {
    for (let at: HTMLElement | null = element; at; at = at.parentElement) if (at.inert) return false;
    return true;
  };

  it('start closed below the name, role, networking and version, under names without an optional mark', () => {
    open(CREATE_CLUSTER_PATH);
    expect(openGroups()).toEqual([]);
    for (const name of GROUPS) expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    for (const label of ['Cluster name', 'Cluster role', 'VPC', 'Subnets', 'Kubernetes version', 'Support type']) {
      expect(isReachable(field(label).getElement())).toBe(true);
    }
    for (const label of ['Authentication mode', 'Zonal shift', 'Auto Mode', 'Event TTL', 'KMS key']) {
      expect(isReachable(field(label).getElement())).toBe(false);
    }
    expand(COMPUTE);
    expect(openGroups()).toEqual([COMPUTE]);
    expect(isReachable(field('Event TTL').getElement())).toBe(true);
    press(COMPUTE);
    expect(openGroups()).toEqual([]);
  });

  it.each<[string, string, () => unknown, () => unknown]>([
    [
      'an access setting',
      SETTINGS,
      () => choose('Authentication mode', 'API'),
      () => choose('Authentication mode', EMULATOR_DEFAULT.value),
    ],
    ['a remote network', SETTINGS, () => press('Add pod network'), () => press('Remove pod network 1')],
    ['a compute setting', COMPUTE, () => pick('Auto Mode', 'off'), () => pick('Auto Mode', EMULATOR_DEFAULT.value)],
    ['a control plane setting', COMPUTE, () => type('Event TTL', '2h'), () => type('Event TTL', '')],
    ['a placement', LABELS, () => check(/^Place the control plane/), () => check(/^Place the control plane/)],
    ['a tag', LABELS, () => press('Add tag'), () => press('Remove tag 1')],
  ])('stay open while they hold %s, and can close once it is taken back', async (_, name, change, takeBack) => {
    open(CREATE_CLUSTER_PATH);
    expand(name);
    await change();
    press(name);
    expect(openGroups()).toEqual([name]);
    await takeBack();
    expect(openGroups()).toEqual([name]);
    press(name);
    expect(openGroups()).toEqual([]);
  });

  it('keep a chosen key in view', async () => {
    open(CREATE_CLUSTER_PATH);
    expand(LABELS);
    await choose('KMS key', KEY);
    press(LABELS);
    expect(openGroups()).toEqual([LABELS]);
  });

  it('take focus to the first error inside, and keep it there once the error is corrected', async () => {
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    expand(LABELS);
    press('Add tag');
    press(LABELS);
    press('Create cluster');
    const key = inside('Key').findInput()?.findNativeInput().getElement() as HTMLInputElement;
    expect(openGroups()).toEqual([LABELS]);
    expect(isReachable(key)).toBe(true);
    expect(key).toHaveFocus();
    expect(errorOf('Key')).toBeTruthy();

    type('Key', 'team');
    expect(errorOf('Key')).toBeUndefined();
    expect(key).toHaveFocus();
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(sent('CreateCluster')).toStrictEqual([{ ...REQUIRED, tags: { team: '' } }]);
  });
});

describe('Cancel', () => {
  it('leaves at once when nothing differs, also after a value was typed and removed', () => {
    open(CREATE_CLUSTER_PATH);
    type('Cluster name', 'web');
    type('Cluster name', '');
    expand(LABELS);
    press('Add tag');
    press('Remove tag 1');
    press('Cancel');
    expect(address()).toBe(CLUSTERS_PATH);
  });

  it.each<[string, () => unknown]>([
    ['network', () => type('Cluster name', 'web')],
    ['settings', () => choose('Zonal shift', 'false')],
    ['remote network row', () => press('Add pod network')],
    ['compute', () => pick('Auto Mode', 'off')],
    ['control plane', () => type('Event TTL', '2h')],
    ['placement', () => check(/^Place the control plane/)],
    ['encryption', () => choose('KMS key', KEY)],
    ['tag row', () => press('Add tag')],
  ])('asks before it discards a change of the %s', async (_section, change) => {
    open(CREATE_CLUSTER_PATH);
    expand(...GROUPS);
    await change();
    press('Cancel');
    const dialog = await discardDialog();
    expect(address()).toBe(CREATE_CLUSTER_PATH);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(address()).toBe(CLUSTERS_PATH);
    expect(sent('CreateCluster')).toHaveLength(0);
  });

  it.each<[string, (dialog: HTMLElement) => unknown]>([
    ['Keep editing', (dialog) => fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))],
    ['Esc', () => fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 })],
  ])('keeps what was entered on %s and gives focus back', async (_way, keep) => {
    open(CREATE_CLUSTER_PATH);
    type('Cluster name', 'web');
    button('Cancel').focus();
    press('Cancel');
    keep(await discardDialog());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(address()).toBe(CREATE_CLUSTER_PATH);
    expect(textOf('Cluster name')).toBe('web');
    expect(button('Cancel')).toHaveFocus();
  });

  it('leads from an edit back to the cluster, asking only when something differs', async () => {
    await openEdit();
    press('Cancel');
    expect(address()).toBe(DETAIL);
    go(EDIT);
    await screen.findByRole('button', { name: 'Save changes' });
    type('Event TTL', '3h');
    press('Cancel');
    fireEvent.click(within(await discardDialog()).getByRole('button', { name: 'Discard' }));
    expect(address()).toBe(DETAIL);
    expect(sent('UpdateClusterConfig')).toHaveLength(0);
  });
});

describe('opening an edit', () => {
  it('reads the cluster each time and shows no settings before the answer', async () => {
    const first = hold();
    answering('DescribeCluster', () => first.promise);
    open(EDIT);
    expect(screen.getByRole('heading', { level: 1, name: 'Edit cluster' })).toBeInTheDocument();
    expect(screen.getByText('Only changed settings are sent.')).toBeInTheDocument();
    expect(await screen.findByText('Loading cluster')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await first.answer({ cluster: MANAGED });
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    expect(textOf('Event TTL')).toBe('1h');

    answering('DescribeCluster', async () => ({ cluster: { ...MANAGED, kubeApiServerConfig: { eventTtl: '9h' } } }));
    go(CLUSTERS_PATH);
    go(EDIT);
    await screen.findByRole('button', { name: 'Save changes' });
    expect(textOf('Event TTL')).toBe('9h');
    expect(sent('DescribeCluster')).toEqual([{ name: NAME }, { name: NAME }]);
  });

  it('says a missing cluster was not found', async () => {
    answering('DescribeCluster', async () => {
      throw Object.assign(new Error('gone'), {
        name: 'ResourceNotFoundException',
        $fault: 'client',
        $metadata: { httpStatusCode: 404 },
      });
    });
    open(EDIT);
    fireEvent.click(await screen.findByRole('link', { name: 'Back to clusters' }));
    expect(address()).toBe(CLUSTERS_PATH);
  });

  it('shows why the read was denied, and the settings after Retry', async () => {
    answering('DescribeCluster', async () => {
      throw new RequestError({
        kind: 'access-denied',
        operation: 'DescribeCluster',
        message: 'No statement allows it',
      });
    });
    open(EDIT);
    expect(await screen.findByText(/No statement allows it/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    respond.mockImplementation(held);
    press('Retry');
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeInTheDocument();
  });

  it('offers no settings for a registration', async () => {
    answering('DescribeCluster', async () => ({ cluster: { name: NAME, connectorConfig: { provider: 'OTHER' } } }));
    open(EDIT);
    expect(await screen.findByText('Registered clusters have no cluster settings to edit.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Back to cluster' }));
    expect(address()).toBe(DETAIL);
  });
});

const save = () => press('Save changes');
const isSaveDisabled = () => button('Save changes').getAttribute('aria-disabled') === 'true';

describe('saving an edit', () => {
  it('has nothing to save before a change and after it was taken back', async () => {
    await openEdit();
    expect(isSaveDisabled()).toBe(true);
    type('Event TTL', '3h');
    expect(isSaveDisabled()).toBe(false);
    type('Event TTL', '1h');
    expect(isSaveDisabled()).toBe(true);
    save();
    expect(sent('UpdateClusterConfig')).toHaveLength(0);
  });

  it.each<[string, () => unknown, object]>([
    [
      'subnets',
      () => choose('Subnets', 'subnet-3'),
      { resourcesVpcConfig: { subnetIds: ['subnet-1', 'subnet-2', 'subnet-3'] } },
    ],
    [
      'public access CIDRs',
      () => press('Remove public access CIDR 1'),
      { resourcesVpcConfig: { publicAccessCidrs: [] } },
    ],
    ['security groups', () => press('Remove name-sg-1'), { resourcesVpcConfig: { securityGroupIds: [] } }],
    ['private access', () => choose('Private access', 'true'), { resourcesVpcConfig: { endpointPrivateAccess: true } }],
    ['node pools', () => type('Node pool name', 'general'), { computeConfig: { nodePools: ['general'] } }],
    [
      'node role',
      () => choose('Node role', roleArn('eks-role')),
      { computeConfig: { nodeRoleArn: roleArn('eks-role') } },
    ],
    ['event TTL', () => type('Event TTL', '3h'), { kubeApiServerConfig: { eventTtl: '3h' } }],
    [
      'scoring resources',
      () => type('Weight', '7'),
      { kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: { resources: [{ name: 'cpu', weight: 7 }] } } } },
    ],
    [
      'terminated pod threshold',
      () => type('Terminated pod threshold', '200'),
      { kubeControllerManagerConfig: { podGcControllerConfig: { terminatedPodGcThreshold: 200 } } },
    ],
    [
      'log types',
      () => check(/^scheduler/),
      { logging: { clusterLogging: [{ types: ['api', 'audit', 'scheduler'], enabled: true }] } },
    ],
    [
      'remote networks',
      () => press('Remove pod network 1'),
      { remoteNetworkConfig: { remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16'] }], remotePodNetworks: [] } },
    ],
    ['support type', () => choose('Support type', 'STANDARD'), { upgradePolicy: { supportType: 'STANDARD' } }],
    [
      'scaling tier',
      () => choose('Control plane scaling tier', 'tier-xl'),
      { controlPlaneScalingConfig: { tier: 'tier-xl' } },
    ],
    ['zonal shift', () => choose('Zonal shift', 'true'), { zonalShiftConfig: { enabled: true } }],
    ['deletion protection', () => choose('Deletion protection', 'true'), { deletionProtection: true }],
    [
      'Auto Mode',
      () => pick('Auto Mode', 'on'),
      {
        computeConfig: { enabled: true },
        kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: true } },
        storageConfig: { blockStorage: { enabled: true } },
      },
    ],
    [
      'Gateway API definitions',
      () => pick('Managed Gateway API definitions', 'true'),
      { kubernetesNetworkConfig: { elasticLoadBalancing: { gatewayApi: { crds: { managed: true } } } } },
    ],
    [
      'one node port',
      () => type('Maximum node port', '31000'),
      { kubeApiServerConfig: { serviceNodePortRange: { minPort: 30000, maxPort: 31000 } } },
    ],
    [
      'scoring type',
      () => pick('Scoring type', 'MostAllocated'),
      { kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: { type: 'MostAllocated' } } } },
    ],
    [
      'autoscaler sync period',
      () => type('Autoscaler sync period', '30s'),
      {
        kubeControllerManagerConfig: {
          horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '30s' },
        },
      },
    ],
  ])('sends the name and a change of the %s alone', async (_setting, change, changes) => {
    await openEdit();
    await change();
    save();
    await waitFor(() => expect(address()).toBe(DETAIL));
    expect(sent('UpdateClusterConfig')).toStrictEqual([{ ...changes, name: NAME }]);
  });

  it('merges changes that share a parent, leaves out fixed members and hands the update over', async () => {
    await openEdit();
    await choose('Private access', 'true');
    pick('Auto Mode', 'on');
    pick('Managed Gateway API definitions', 'true');
    type('Event TTL', '3h');
    type('Minimum node port', '30100');
    save();
    await waitFor(() => expect(address()).toBe(DETAIL));
    expect(sent('UpdateClusterConfig')).toStrictEqual([
      {
        name: NAME,
        resourcesVpcConfig: { endpointPrivateAccess: true },
        computeConfig: { enabled: true },
        kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: true, gatewayApi: { crds: { managed: true } } } },
        storageConfig: { blockStorage: { enabled: true } },
        kubeApiServerConfig: { eventTtl: '3h', serviceNodePortRange: { minPort: 30100, maxPort: 32767 } },
      },
    ]);
    expect(flashText()).toBe(`Update u-1 requested for ${NAME}.`);
    expect(screen.getByLabelText('Update handed over')).toHaveTextContent('u-1');
  });
});

describe('changes that cannot be taken back', () => {
  const ACCESS = /changes from CONFIG_MAP to API\. You cannot return to the earlier authentication mode\./;
  const EGRESS = /changes to CUSTOMER_ROUTED\. You cannot switch directly from CUSTOMER_ROUTED to AWS_MANAGED\./;
  const access = () => choose('Authentication mode', 'API');
  const egress = () => choose('Control plane egress mode', 'CUSTOMER_ROUTED');

  it.each<[string, (() => Promise<void>)[], RegExp[], object]>([
    ['access', [access], [ACCESS], { accessConfig: { authenticationMode: 'API' } }],
    ['egress', [egress], [EGRESS], { resourcesVpcConfig: { controlPlaneEgressMode: 'CUSTOMER_ROUTED' } }],
    [
      'both',
      [access, egress],
      [ACCESS, EGRESS],
      {
        accessConfig: { authenticationMode: 'API' },
        resourcesVpcConfig: { controlPlaneEgressMode: 'CUSTOMER_ROUTED' },
      },
    ],
  ])(
    'asks once about %s, keeps the change when dismissed and sends it when confirmed',
    async (_, change, warnings, changes) => {
      await openEdit();
      for (const each of change) await each();
      save();
      const dialog = await confirmDialog();
      for (const warning of [ACCESS, EGRESS]) {
        expect(warning.test(dialog.textContent)).toBe(warnings.includes(warning));
      }
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(sent('UpdateClusterConfig')).toHaveLength(0);
      expect(button('Save changes')).toHaveFocus();

      save();
      fireEvent.click(within(await confirmDialog()).getByRole('button', { name: 'Confirm and save' }));
      await waitFor(() => expect(address()).toBe(DETAIL));
      expect(sent('UpdateClusterConfig')).toStrictEqual([{ ...changes, name: NAME }]);
    },
  );
});

describe('a write', () => {
  const failure = (operation: string, code: string, message: string): RequestFailure => ({
    kind: 'other',
    operation,
    code,
    message,
  });

  it.each([
    ['InvalidParameterException', 'The name holds a character that is not allowed.'],
    ['ResourceInUseException', 'Cluster already exists with name: web'],
  ])('keeps the draft and focus when a creation is refused with %s', async (code, message) => {
    const write = hold();
    answering('CreateCluster', () => write.promise);
    open(CREATE_CLUSTER_PATH);
    await fillRequired();
    const name = inside('Cluster name').findInput()?.findNativeInput().getElement();
    // As Enter in the field does.
    act(() => name?.focus());
    fireEvent.submit(button('Create cluster').closest('form') as HTMLFormElement);
    const submit = await screen.findByRole('button', { name: /Create cluster|Requesting the cluster/ });
    await waitFor(() => expect(submit).toHaveAttribute('aria-disabled', 'true'));
    expect(submit).toHaveFocus();
    expect(name).toBeDisabled();
    expect(button('Cancel')).toBeDisabled();
    fireEvent.submit(submit.closest('form') as HTMLFormElement);
    fireEvent.click(submit);

    await write.refuse(failure('CreateCluster', code, message));
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('alert')).toHaveTextContent(code);
    expect(button('Create cluster')).toHaveFocus();
    expect(address()).toBe(CREATE_CLUSTER_PATH);
    expect(textOf('Cluster name')).toBe('web');
    expect(sent('CreateCluster')).toHaveLength(1);

    respond.mockImplementation(held);
    type('Cluster name', 'web-2');
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web-2')));
  });

  it('keeps the draft and focus when an update is denied', async () => {
    const write = hold();
    answering('UpdateClusterConfig', () => write.promise);
    await openEdit();
    type('Event TTL', '3h');
    button('Save changes').focus();
    save();
    await waitFor(() => expect(sent('UpdateClusterConfig')).toHaveLength(1));
    await write.refuse({ kind: 'access-denied', operation: 'UpdateClusterConfig', message: 'No statement allows it' });
    expect(screen.getByRole('alert')).toHaveTextContent('UpdateClusterConfig was refused: No statement allows it');
    expect(button('Save changes')).toHaveFocus();
    expect(isSaveDisabled()).toBe(false);
    expect(textOf('Event TTL')).toBe('3h');
    expect(address()).toBe(EDIT);
  });

  it.each<[string, string, () => Promise<unknown>]>([
    ['CreateCluster', 'Create cluster', async () => (open(CREATE_CLUSTER_PATH), fillRequired())],
    ['UpdateClusterConfig', 'Save changes', async () => (await openEdit(), type('Event TTL', '3h'))],
  ])('leaves %s unavailable when the emulator does not implement it', async (operation, action, prepare) => {
    answering(operation, async () => {
      throw new RequestError({ kind: 'not-implemented', operation });
    });
    await prepare();
    button(action).focus();
    press(action);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Not implemented by the emulator');
    expect(alert).toHaveTextContent(operation);
    expect(button(action)).toHaveAttribute('aria-disabled', 'true');
    expect(button(action)).toHaveFocus();
    press(action);
    expect(sent(operation)).toHaveLength(1);
  });

  it.each<[string, string, string, () => Promise<unknown>, Answer]>([
    [
      'creation',
      'CreateCluster',
      CREATE_CLUSTER_PATH,
      async () => (open(CREATE_CLUSTER_PATH), await fillRequired(), press('Create cluster')),
      { cluster: { name: 'web' } },
    ],
    [
      'edit',
      'UpdateClusterConfig',
      EDIT,
      async () => (await openEdit(), type('Event TTL', '3h'), save()),
      { update: { id: 'u-late' } },
    ],
  ])('leaves a newer visit alone when an older %s is accepted', async (_, operation, path, start, accepted) => {
    const first = hold();
    const second = hold();
    const pending = [first, second];
    answering(operation, () => pending[sent(operation).length - 1]?.promise ?? {});
    await start();
    await waitFor(() => expect(sent(operation)).toHaveLength(1));
    go(CLUSTERS_PATH);
    press('Publish');
    await first.answer(accepted);
    expect(address()).toBe(CLUSTERS_PATH);
    expect(flashText()).toBe('A newer result');

    // Leave again with a write pending, and come back to the same path before its answer.
    go(path);
    if (operation === 'CreateCluster') {
      await fillRequired();
      press('Create cluster');
    } else {
      await screen.findByRole('button', { name: 'Save changes' });
      type('Event TTL', '4h');
      save();
    }
    await waitFor(() => expect(sent(operation)).toHaveLength(2));
    go(CLUSTERS_PATH);
    go(path);
    await screen.findByRole('button', { name: operation === 'CreateCluster' ? 'Create cluster' : 'Save changes' });
    await second.answer(accepted);
    expect(address()).toBe(path);
    expect(flashText()).toBe('');
  });

  it('drops the draft and the answer of the target before', async () => {
    const write = hold();
    answering('CreateCluster', () => write.promise);
    const { switchTarget } = open(CREATE_CLUSTER_PATH);
    await fillRequired();
    press('Create cluster');
    await waitFor(() => expect(sent('CreateCluster')).toHaveLength(1));
    switchTarget();
    expect(textOf('Cluster name')).toBe('');
    await write.answer({ cluster: { name: 'web' } });
    expect(address()).toBe(CREATE_CLUSTER_PATH);
    expect(flashText()).toBe('');
  });

  it('reads the cluster of another target again and drops the edit', async () => {
    const { switchTarget } = await openEdit();
    type('Event TTL', '3h');
    switchTarget();
    await screen.findByRole('button', { name: 'Save changes' });
    expect(textOf('Event TTL')).toBe('1h');
    expect(sent('DescribeCluster')).toHaveLength(2);
  });
});

describe('a choice that could not be read', () => {
  it.each<[string, string, string, () => unknown]>([
    ['ListRoles', 'Cluster role', roleArn('eks-role'), () => undefined],
    ['DescribeVpcs', 'VPC', 'vpc-a', () => undefined],
    ['DescribeSubnets', 'Subnets', 'subnet-1', () => choose('VPC', 'vpc-a')],
    ['DescribeSecurityGroups', 'Security groups', 'sg-1', () => choose('VPC', 'vpc-a')],
    ['ListOutposts', 'Outpost', OUTPOST, () => check(/^Place the control plane/)],
    ['DescribeInstanceTypes', 'Control plane instance type', 'm5.large', () => check(/^Place the control plane/)],
    ['DescribePlacementGroups', 'Control plane placement group', 'racks', () => check(/^Place the control plane/)],
    ['ListKeys', 'KMS key', KEY, () => undefined],
  ])('%s fails in its own field, and Retry reads it again', async (operation, label, value, prepare) => {
    open(CREATE_CLUSTER_PATH);
    expand(...GROUPS);
    await prepare();
    answering(operation, async () => {
      throw new RequestError(failureOf(operation));
    });
    picker(label).openDropdown();
    await waitFor(() => expect(picker(label).findDropdown().getElement()).toHaveTextContent('could not be loaded'));
    type('Event TTL', '2h');
    expect(textOf('Event TTL')).toBe('2h');
    respond.mockImplementation(held);
    press('Retry');
    await waitFor(() => expect(option(label, value)).not.toBeNull());
    expect(textOf('Event TTL')).toBe('2h');
  });

  it('the version details fail in their own section, and Retry reads them again', async () => {
    answering('DescribeClusterVersions', async () => {
      throw new RequestError(failureOf('DescribeClusterVersions'));
    });
    open(CREATE_CLUSTER_PATH);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('DescribeClusterVersions failed.');
    await fillRequired();
    respond.mockImplementation(held);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(sent('CreateCluster')).toHaveLength(0);
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(sent('CreateCluster')).toStrictEqual([REQUIRED]);
  });
});

function failureOf(operation: string): RequestFailure {
  return { kind: 'other', operation, code: 'ServerException', message: 'Try later' };
}
