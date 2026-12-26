import { EC2Client } from '@aws-sdk/client-ec2';
import { EKSClient, ResourceNotFoundException } from '@aws-sdk/client-eks';
import { IAMClient } from '@aws-sdk/client-iam';
import { KMSClient } from '@aws-sdk/client-kms';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { creationDateText } from '../../../components/format-date';
import { HandOverNoteContext, PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { matchesPattern, patternParams } from '../../../screen-paths';
import { clusterPath, CLUSTERS_PATH, CREATE_CLUSTER_PATH, editClusterPath } from '../contracts';
import { SCREENS } from '../screens';

// The service's own pages in a frame that holds the area's flash and mounts the page again for another target, as the
// area does.

const ENGINE = 'http://127.0.0.1:9971';
const NAME = 'orders/%2F';
const ARN = 'arn:aws:eks:us-east-1:000000000000:cluster/orders';
const CREATED = new Date('2026-12-01T08:00:00Z');
const EXPIRES = new Date('2026-12-04T08:00:00Z');
const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;
const OUTPOST = 'arn:aws:outposts:us-east-1:000000000000:outpost/op-1';
const KEY = 'arn:aws:kms:us-east-1:000000000000:key/k-1';
const CA_DATA = 'Y2VydGlmaWNhdGUtZGF0YQ==';

type Input = Record<string, unknown>;
type Answer = Record<string, unknown>;

const MANAGED = {
  name: NAME,
  arn: ARN,
  status: 'ACTIVE',
  createdAt: CREATED,
  version: '1.36',
  platformVersion: 'eks.7',
  roleArn: roleArn('eks-role'),
  endpoint: 'https://127.0.0.1:41234/cluster',
  identity: { oidc: { issuer: 'https://oidc.example.test/id/ABC' } },
  certificateAuthority: { data: CA_DATA, active: { id: 'ca-1', activatedBy: 'EKS' } },
  resourcesVpcConfig: {
    vpcId: 'vpc-a',
    subnetIds: ['subnet-1', 'subnet-2'],
    securityGroupIds: ['sg-1'],
    clusterSecurityGroupId: 'sg-cluster',
    endpointPublicAccess: true,
    endpointPrivateAccess: false,
    publicAccessCidrs: ['203.0.113.0/24', '198.51.100.0/24'],
    controlPlaneEgressMode: 'AWS_MANAGED',
  },
  kubernetesNetworkConfig: {
    ipFamily: 'ipv4',
    serviceIpv4Cidr: '172.20.0.0/16',
    serviceIpv6Cidr: 'fd00::/108',
    elasticLoadBalancing: { enabled: true, gatewayApi: { crds: { managed: true } } },
  },
  computeConfig: { enabled: true, nodePools: ['system', 'gpu'], nodeRoleArn: roleArn('node-role') },
  storageConfig: { blockStorage: { enabled: true } },
  logging: {
    clusterLogging: [
      { types: ['api', 'audit'], enabled: true },
      { types: ['scheduler'], enabled: false },
    ],
  },
  accessConfig: { authenticationMode: 'API' },
  upgradePolicy: { supportType: 'EXTENDED' },
  zonalShiftConfig: { enabled: true },
  deletionProtection: true,
  controlPlaneScalingConfig: { tier: 'tier-xl' },
  remoteNetworkConfig: {
    remoteNodeNetworks: [{ cidrs: ['10.80.0.0/16', '10.81.0.0/16'] }, { cidrs: ['10.82.0.0/16'] }],
    remotePodNetworks: [{ cidrs: ['10.90.0.0/16'] }],
  },
  kubeApiServerConfig: { eventTtl: '1h', serviceNodePortRange: { minPort: 30000, maxPort: 32767 } },
  kubeSchedulerConfig: {
    nodeResourcesFit: {
      scoringStrategy: {
        type: 'LeastAllocated',
        resources: [
          { name: 'cpu', weight: 1 },
          { name: 'memory', weight: 0 },
        ],
      },
    },
  },
  kubeControllerManagerConfig: {
    podGcControllerConfig: { terminatedPodGcThreshold: 100 },
    horizontalPodAutoscalerControllerConfig: { horizontalPodAutoscalerSyncPeriod: '15s' },
  },
  outpostConfig: {
    outpostArns: [OUTPOST],
    controlPlaneInstanceType: 'm5.large',
    controlPlanePlacement: { groupName: 'racks', spreadLevel: 'host' },
    etcdInstanceType: 'c5.large',
    etcdPlacement: { spreadLevel: 'rack' },
  },
  encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: KEY } }],
};

/** A managed cluster an edit and an association can start from. */
const PLAIN = { ...MANAGED, encryptionConfig: undefined, outpostConfig: undefined };

const CONNECTOR = {
  name: NAME,
  arn: ARN,
  status: 'PENDING',
  createdAt: CREATED,
  connectorConfig: {
    provider: 'GKE',
    roleArn: roleArn('connector'),
    activationExpiry: EXPIRES,
    activationId: 'act-id-1',
  },
};

const calls: { operation: string; input: Input }[] = [];
const respond = vi.fn<(operation: string, input: Input) => Answer | Promise<Answer>>();
let cluster: Answer | undefined;

function missing(message = 'No cluster found.') {
  return new ResourceNotFoundException({ message, clusterName: NAME, $metadata: { httpStatusCode: 404 } });
}

function held(operation: string, input: Input): Answer {
  switch (operation) {
    case 'ListClusters':
      return { clusters: [NAME, 'other'] };
    case 'DescribeCluster':
      if (cluster === undefined) throw missing();
      return { cluster: { ...cluster, name: input.name } };
    case 'ListTagsForResource':
      return { tags: { team: 'platform' } };
    case 'ListUpdates':
      return { updateIds: ['u-old'] };
    case 'DescribeUpdate':
      return { update: { id: input.updateId, type: 'ConfigUpdate', status: 'InProgress' } };
    case 'ListInsights':
      return { insights: [] };
    case 'DescribeInsightsRefresh':
      return { status: 'COMPLETED' };
    case 'DescribeClusterVersions':
      return { clusterVersions: [{ clusterVersion: '1.36', versionStatus: 'STANDARD_SUPPORT', defaultVersion: true }] };
    case 'ListRoles':
      return { Roles: [{ RoleName: 'eks-role', Arn: roleArn('eks-role'), Path: '/' }] };
    case 'DescribeVpcs':
      return { Vpcs: [{ VpcId: 'vpc-a', CidrBlock: '10.0.0.0/16' }] };
    case 'DescribeSubnets':
      return {
        Subnets: ['1', '2'].map((each) => ({
          SubnetId: `subnet-${each}`,
          AvailabilityZone: `zone-${each}`,
          VpcId: 'vpc-a',
        })),
      };
    case 'DescribeSecurityGroups':
      return { SecurityGroups: [{ GroupId: 'sg-1', GroupName: 'group-1', Description: 'one', VpcId: 'vpc-a' }] };
    case 'ListKeys':
      return { Keys: [{ KeyId: 'k-1' }] };
    case 'ListAliases':
      return { Aliases: [] };
    case 'DescribeKey':
      return { KeyMetadata: { Arn: KEY, KeyState: 'Enabled', KeyUsage: 'ENCRYPT_DECRYPT' } };
    case 'CreateCluster':
      return { cluster: { name: input.name, status: 'CREATING' } };
    case 'UpdateClusterConfig':
      return { update: { id: 'u-edit', status: 'InProgress' } };
    case 'AssociateEncryptionConfig':
      return { update: { id: 'u-key', status: 'InProgress' } };
    case 'DeleteCluster':
    case 'DeregisterCluster':
      return {};
    default:
      throw new Error(`Unexpected ${operation}`);
  }
}

/** Answer the operations named in `answers`, and the rest as the emulator holds it. */
function answering(answers: Record<string, (input: Input) => Answer | Promise<Answer>>) {
  respond.mockImplementation((operation, input) => (answers[operation] ?? ((asked) => held(operation, asked)))(input));
}

beforeEach(() => {
  calls.length = 0;
  cluster = MANAGED;
  respond.mockReset().mockImplementation(held);
  for (const client of [EC2Client, EKSClient, IAMClient, KMSClient]) {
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

function Frame({ generation }: { generation: number }) {
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [visit, setVisit] = useState({ pathname, routeChanges: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, routeChanges: visit.routeChanges + 1 });
  const flash = useAreaFlash(pathname, visit.routeChanges, true, generation);
  const opened = SCREENS.flatMap(({ paths, Page }) =>
    paths
      .filter((path) => matchesPattern(path, pathname))
      .map((path) => ({ Page, params: patternParams(path, pathname) ?? {} })),
  )[0];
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
            {[CLUSTERS_PATH, clusterPath(NAME), clusterPath('other')].map((to) => (
              <Link key={to} to={to}>{`Go to ${to}`}</Link>
            ))}
            <div key={`${pathname} ${String(generation)}`}>
              {opened && (
                <opened.Page connection={{ result: undefined, engineOrigin: ENGINE }} params={opened.params} />
              )}
            </div>
          </HandOverNoteContext>
        </PageFlashContext>
      </AreaRootContext>
    </div>
  );
}

function open(path = clusterPath(NAME)) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  const tree = (generation: number) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Frame generation={generation} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(0));
  return {
    switchTarget: () => {
      // Studio drops what it cached of the target before.
      client.clear();
      view.rerender(tree(1));
    },
  };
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
    answer: (value: Answer = {}) => act(async () => resolve(value)),
    refuse: (reason: unknown) => act(async () => reject(reason)),
  };
}

const sent = (operation: string) => calls.filter((call) => call.operation === operation).map(({ input }) => input);
const address = () => screen.getByLabelText('Address').textContent;
const flashText = () => screen.getByTestId('flash').textContent;
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const go = (to: string) => fireEvent.click(screen.getByRole('link', { name: `Go to ${to}` }));

/** What stands beside each label, a list's values a line each. */
function values(): Record<string, string> {
  return Object.fromEntries(
    createWrapper()
      .findAllKeyValuePairs()
      .flatMap((pairs) => pairs.findItems())
      .map((item) => {
        const value = item.findValue()?.getElement();
        const lines = [...(value?.querySelectorAll('div') ?? [])].filter(
          (line) => line.parentElement?.querySelector(':scope > div + div') && line.querySelector('div') === null,
        );
        const texts = lines.length > 0 ? lines.map((line) => line.textContent) : [value?.textContent];
        return [item.findLabel()?.getElement().textContent, texts.join('\n')];
      }),
  );
}

const tab = (id: string) => {
  const link = createWrapper().findTabs()?.findTabLinkById(id);
  if (!link) throw new Error(`No tab ${id}`);
  act(() => link.click());
};
/** The row of an update, once its own read has filled it. */
const updateRowRead = (id: string) =>
  waitFor(() => {
    const row = createWrapper()
      .findAllTables()
      .flatMap((table) => table.findRows())
      .find((each) => each.getElement().textContent.includes(id));
    expect(row?.getElement()).toHaveTextContent('InProgress');
  });
const loaded = () => screen.findByRole('heading', { level: 2, name: /^(Overview|Registration)$/ });

function field(label: string) {
  const found = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  if (!found) throw new Error(`No field ${label}`);
  return createWrapper(found.getElement());
}
async function choose(label: string, ...options: string[]) {
  const picker = field(label).findMultiselect() ?? field(label).findSelect();
  if (!picker) throw new Error(`No choices in ${label}`);
  picker.openDropdown();
  for (const value of options) {
    await waitFor(() => expect(picker.findDropdown().findOptionByValue(value)).not.toBeNull());
    picker.selectOptionByValue(value);
  }
}

describe('a managed cluster', () => {
  it('is read by its exact name and shows every returned setting', async () => {
    open();
    await loaded();
    expect(sent('DescribeCluster')).toEqual([{ name: NAME }]);
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument();
    expect(values()).toEqual({
      Status: 'ACTIVE',
      'Kubernetes version': '1.36',
      'Platform version': 'eks.7',
      Created: creationDateText(CREATED),
      'Cluster ARN': ARN,
      'Cluster role ARN': roleArn('eks-role'),
      'API server endpoint': 'https://127.0.0.1:41234/cluster',
      'OIDC issuer': 'https://oidc.example.test/id/ABC',
      'Active signer ID': 'ca-1',
      'Signer activated by': 'EKS',
      VPC: 'vpc-a',
      Subnets: 'subnet-1\nsubnet-2',
      'Security groups': 'sg-1',
      'Cluster security group': 'sg-cluster',
      'Public access': 'On',
      'Private access': 'Off',
      'Public access CIDRs': '203.0.113.0/24\n198.51.100.0/24',
      'Control plane egress mode': 'AWS_MANAGED',
      'IP family': 'ipv4',
      'Service IPv4 range': '172.20.0.0/16',
      'Service IPv6 range': 'fd00::/108',
      'Support type': 'EXTENDED',
      'Control plane scaling tier': 'tier-xl',
      'Authentication mode': 'API',
      'Zonal shift': 'On',
      'Deletion protection': 'On',
      'Enabled log types': 'api\naudit',
      'Disabled log types': 'scheduler',
      'Auto Mode compute': 'On',
      'Auto Mode load balancing': 'On',
      'Auto Mode block storage': 'On',
      'Managed Gateway API definitions': 'On',
      'Node pools': 'system\ngpu',
      'Node role ARN': roleArn('node-role'),
      'Event TTL': '1h',
      'Minimum node port': '30000',
      'Maximum node port': '32767',
      'Scoring type': 'LeastAllocated',
      'Scoring resources and weights': 'cpu: 1\nmemory: 0',
      'Terminated pod threshold': '100',
      'Autoscaler sync period': '15s',
      'Node network 1': '10.80.0.0/16\n10.81.0.0/16',
      'Node network 2': '10.82.0.0/16',
      'Pod network 1': '10.90.0.0/16',
      Outposts: OUTPOST,
      'Control plane instance type': 'm5.large',
      'Control plane placement group': 'racks',
      'Control plane spread level': 'host',
      'etcd instance type': 'c5.large',
      'etcd spread level': 'rack',
      'KMS key ARN': KEY,
      'Encrypted resources': 'secrets',
    });
    expect(document.body.innerHTML).not.toContain(CA_DATA);

    for (const label of [
      'Cluster ARN',
      'Cluster role ARN',
      'API server endpoint',
      'OIDC issuer',
      'Active signer ID',
      'VPC',
      'subnet subnet-1',
      'security group sg-1',
      'Cluster security group',
      'Node role ARN',
      `Outpost ARN ${OUTPOST}`,
      'KMS key ARN',
    ]) {
      expect(button(`Copy ${label}`)).toBeInTheDocument();
    }
    // A returned address is text to copy, never a way out of Studio.
    const targets = screen.getAllByRole('link').map((link) => link.getAttribute('href') ?? '');
    expect(targets.filter((href) => !href.startsWith('/aws/eks/'))).toEqual([]);
  });

  it('tells an absent setting from false, zero and an empty list', async () => {
    cluster = { status: 'CREATING' };
    open();
    await loaded();
    const absent = values();
    expect(absent.Status).toBe('CREATING');
    expect(Object.entries(absent).filter(([label, value]) => label !== 'Status' && value !== '–')).toEqual([]);
    expect(screen.queryByRole('heading', { name: 'Remote networks' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Outpost placement' })).not.toBeInTheDocument();
    expect(screen.getByText('No KMS key is associated with secrets.')).toBeInTheDocument();

    cluster = {
      status: 'ACTIVE',
      resourcesVpcConfig: {
        securityGroupIds: [],
        publicAccessCidrs: [],
        endpointPublicAccess: false,
        endpointPrivateAccess: false,
      },
      kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: false, gatewayApi: { crds: { managed: false } } } },
      computeConfig: { enabled: false, nodePools: [] },
      storageConfig: { blockStorage: { enabled: false } },
      logging: { clusterLogging: [] },
      zonalShiftConfig: { enabled: false },
      deletionProtection: false,
      remoteNetworkConfig: { remoteNodeNetworks: [], remotePodNetworks: [{ cidrs: [] }] },
      kubeSchedulerConfig: { nodeResourcesFit: { scoringStrategy: { resources: [] } } },
      kubeControllerManagerConfig: { podGcControllerConfig: { terminatedPodGcThreshold: 0 } },
    };
    press('Refresh');
    await waitFor(() => expect(values().Status).toBe('ACTIVE'));
    expect(values()).toMatchObject({
      Subnets: '–',
      'Security groups': 'None',
      'Public access CIDRs': 'None',
      'Public access': 'Off',
      'Private access': 'Off',
      'Auto Mode compute': 'Off',
      'Auto Mode load balancing': 'Off',
      'Auto Mode block storage': 'Off',
      'Managed Gateway API definitions': 'Off',
      'Node pools': 'None',
      'Enabled log types': 'None',
      'Zonal shift': 'Off',
      'Deletion protection': 'Off',
      'Node networks': 'None',
      'Pod network 1': 'None',
      'Scoring resources and weights': 'None',
      'Terminated pod threshold': '0',
      'Scoring type': '–',
    });
  });

  it('shows the new values after Refresh, in the record and in every section opened', async () => {
    cluster = { ...PLAIN, status: 'UPDATING', deletionProtection: false };
    open();
    await loaded();
    expect(values()).toMatchObject({ Status: 'UPDATING', 'Deletion protection': 'Off' });
    tab('tags');
    expect(await screen.findByText('platform')).toBeInTheDocument();
    tab('activity');
    await screen.findByRole('radio', { name: /u-old/ });

    cluster = { ...PLAIN, version: '1.37' };
    answering({
      ListTagsForResource: () => ({ tags: { team: 'storage' } }),
      ListUpdates: () => ({ updateIds: ['u-new'] }),
    });
    press('Refresh');
    await waitFor(() =>
      expect(values()).toMatchObject({ Status: 'ACTIVE', 'Kubernetes version': '1.37', 'Deletion protection': 'On' }),
    );
    expect(await screen.findByText('storage')).toBeInTheDocument();
    expect(await screen.findByRole('radio', { name: /u-new/ })).toBeInTheDocument();
    expect(new Set(sent('ListTagsForResource').map((input) => input.resourceArn))).toEqual(new Set([ARN]));
  });
});

describe('a cluster that cannot be shown', () => {
  it('says a missing cluster was not found and leads back to the list', async () => {
    cluster = undefined;
    open();
    expect(await screen.findByText(/was not found\./)).toHaveTextContent(`Cluster ${NAME} was not found.`);
    expect(screen.queryByRole('button', { name: 'Delete cluster' })).not.toBeInTheDocument();
    expect(new Set(calls.map(({ operation }) => operation))).toEqual(new Set(['DescribeCluster']));
    fireEvent.click(screen.getByRole('link', { name: 'Back to clusters' }));
    expect(address()).toBe(CLUSTERS_PATH);
  });

  const operation = 'DescribeCluster';
  it.each<[RequestFailure, string]>([
    [{ kind: 'access-denied', operation, message: 'No policy allows it.' }, 'No policy allows it.'],
    [{ kind: 'engine-did-not-answer', operation }, 'The engine is not answering. Start the engine and retry.'],
    [
      { kind: 'emulator-did-not-answer', operation, message: 'refused' },
      'The emulator is not answering. Check the emulator and retry.',
    ],
  ])('says why a read failed and shows the cluster after Retry: $kind', async (failure, text) => {
    answering({ DescribeCluster: () => Promise.reject(new RequestError(failure)) });
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    respond.mockImplementation(held);
    press('Retry');
    await loaded();
    expect(sent('DescribeCluster')).toHaveLength(2);
  });

  it('names an unavailable read and offers no other', async () => {
    answering({ DescribeCluster: () => Promise.reject(new RequestError({ kind: 'not-implemented', operation })) });
    open();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(button('Refresh')).toBeDisabled();
  });

  it('keeps the activity in use while the record cannot be read again', async () => {
    open();
    await loaded();
    tab('activity');
    fireEvent.click(await screen.findByRole('radio', { name: /u-old/ }));
    expect(await screen.findByRole('group', { name: 'Update u-old' })).toBeInTheDocument();

    answering({
      DescribeCluster: () => Promise.reject(new RequestError({ kind: 'access-denied', operation, message: 'No.' })),
    });
    press('Refresh');
    expect(await screen.findByRole('alert')).toHaveTextContent('No.');
    expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Networking' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /u-old/ })).toBeChecked();

    respond.mockImplementation(held);
    press('Retry');
    await loaded();
    expect(screen.getByRole('radio', { name: /u-old/ })).toBeChecked();
  });

  it('leaves DescribeCluster alone once it answers 501, and still refreshes the updates', async () => {
    open();
    await loaded();
    tab('activity');
    await updateRowRead('u-old');
    answering({
      DescribeCluster: () => Promise.reject(new RequestError({ kind: 'not-implemented', operation })),
      ListUpdates: () => ({ updateIds: ['u-new'] }),
    });
    press('Refresh');
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    await updateRowRead('u-new');
    expect(sent('DescribeCluster')).toHaveLength(2);

    answering({ ListUpdates: () => ({ updateIds: ['u-newer'] }) });
    press('Refresh updates');
    await updateRowRead('u-newer');
    expect(sent('DescribeCluster')).toHaveLength(2);
    expect(screen.getByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(button('Refresh')).toBeDisabled();
  });

  it.each([
    ['activity', 'ListUpdates', /u-old/, 'radio'],
    ['activity', 'ListInsights', /No insights/, undefined],
    ['tags', 'ListTagsForResource', /platform/, undefined],
  ] as const)('a failed read in %s (%s) stays there and recovers on Retry', async (section, failing, shown, role) => {
    answering({
      [failing]: () =>
        Promise.reject(new RequestError({ kind: 'access-denied', operation: failing, message: 'Not here.' })),
    });
    open();
    await loaded();
    tab(section);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(failing);
    expect(alert).toHaveTextContent('Not here.');
    expect(values()['Cluster ARN']).toBe(ARN);
    expect(button('Delete cluster')).toBeEnabled();
    // The list of updates reads its row after it answers, so that read belongs to what was asked before Retry.
    if (failing === 'ListInsights') await updateRowRead('u-old');
    const others = calls.filter((call) => call.operation !== failing);

    respond.mockImplementation(held);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    if (role === undefined) expect(await screen.findByText(shown)).toBeInTheDocument();
    else expect(await screen.findByRole(role, { name: shown })).toBeInTheDocument();
    if (failing === 'ListUpdates') await updateRowRead('u-old');
    // The recovered list of updates reads its one row. Nothing else is asked again.
    const rows =
      failing === 'ListUpdates' ? [{ operation: 'DescribeUpdate', input: { name: NAME, updateId: 'u-old' } }] : [];
    expect(calls.filter((call) => call.operation !== failing)).toEqual([...others, ...rows]);
  });
});

describe('a registration', () => {
  beforeEach(() => {
    cluster = CONNECTOR;
  });

  it('shows the connector and tags alone, and its activation ID only when asked', async () => {
    open();
    await loaded();
    expect(await screen.findByText('platform')).toBeInTheDocument();
    expect(values()).toEqual({
      Status: 'PENDING',
      Provider: 'GKE',
      Created: creationDateText(CREATED),
      'Cluster ARN': ARN,
      'Connector role ARN': roleArn('connector'),
      'Activation expires': creationDateText(EXPIRES),
      'Activation ID': 'Show activation ID',
    });
    expect(document.body.innerHTML).not.toContain('act-id-1');
    press('Show activation ID');
    expect(screen.getByText('act-id-1')).toBeInTheDocument();
    expect(button('Copy Activation ID')).toBeInTheDocument();
    press('Hide activation ID');
    expect(document.body.innerHTML).not.toContain('act-id-1');

    for (const name of ['Edit cluster', 'Delete cluster', 'Change version', 'Associate encryption key']) {
      expect(screen.queryByText(name)).not.toBeInTheDocument();
    }
    expect(createWrapper().findTabs()).toBeNull();
    expect(new Set(calls.map((call) => call.operation))).toEqual(new Set(['DescribeCluster', 'ListTagsForResource']));
  });

  it.each([
    ['name', () => go(clusterPath('other'))],
    ['target', (switchTarget: () => void) => switchTarget()],
  ])('leaves nothing revealed or selected for another %s', async (_what, change) => {
    const { switchTarget } = open();
    await loaded();
    press('Show activation ID');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select tag team' }));
    expect(button('Remove tags')).toBeEnabled();

    const next = hold();
    answering({ DescribeCluster: () => next.promise });
    change(switchTarget);
    expect(await screen.findByText('Loading cluster')).toBeInTheDocument();
    expect(screen.queryByText(ARN)).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('act-id-1');
    await next.answer({ cluster: { ...CONNECTOR, name: sent('DescribeCluster').at(-1)?.name } });
    await loaded();
    expect(button('Show activation ID')).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Select tag team' })).not.toBeChecked();
  });
});

const REMOVALS = [
  {
    action: 'Delete cluster',
    operation: 'DeleteCluster',
    record: MANAGED,
    warning: `Delete ${NAME} from your local emulator? This can also remove add-ons and capabilities. Log groups can remain.`,
    accepted: `Deletion requested for ${NAME}.`,
  },
  {
    action: 'Deregister cluster',
    operation: 'DeregisterCluster',
    record: CONNECTOR,
    warning: `Remove the registration for ${NAME} from your local emulator?`,
    accepted: `Deregistration requested for ${NAME}.`,
  },
];

describe.each(REMOVALS)('$action', ({ action, operation, record, warning, accepted }) => {
  beforeEach(() => {
    cluster = record;
  });

  const removals = () => calls.filter((call) => /^(Delete|Deregister)Cluster$/.test(call.operation));
  const dialog = () => screen.findByRole('dialog', { name: action });
  const nameInput = async () => within(await dialog()).getByRole('textbox');
  const submit = async () => within(await dialog()).getByRole('button', { name: new RegExp(`^${action}`) });
  async function openDialog(typed = NAME) {
    await loaded();
    press(action);
    fireEvent.change(await nameInput(), { target: { value: typed } });
  }

  it('warns, and sends nothing for another name or after Cancel', async () => {
    open();
    await openDialog('orders');
    expect(await dialog()).toHaveTextContent(warning);
    expect(await submit()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(await submit());
    fireEvent.submit((await nameInput()).closest('form') as HTMLFormElement);
    fireEvent.change(await nameInput(), { target: { value: NAME } });
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(removals()).toEqual([]);

    press(action);
    expect(await nameInput()).toHaveValue('');
  });

  it('sends once, keeps focus while pending, and leads to the list with its result', async () => {
    const write = hold();
    answering({ [operation]: () => write.promise });
    open();
    await openDialog();
    (await submit()).focus();
    fireEvent.click(await submit());
    fireEvent.click(await submit());
    fireEvent.submit((await nameInput()).closest('form') as HTMLFormElement);
    expect(await submit()).toHaveFocus();
    expect(await nameInput()).toHaveAttribute('readonly');
    expect(removals()).toEqual([{ operation, input: { name: NAME } }]);

    await write.answer();
    await waitFor(() => expect(address()).toBe(CLUSTERS_PATH));
    expect(await screen.findByRole('link', { name: NAME })).toBeInTheDocument();
    expect(flashText()).toBe(accepted);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['detail', 'list'])('keeps the result when the read of the %s answers first', async (first) => {
    const write = hold();
    const detail = hold();
    const list = hold();
    open();
    await openDialog();
    answering({
      [operation]: () => write.promise,
      ListClusters: () => list.promise,
      DescribeCluster: () => detail.promise,
    });
    press('Refresh');
    fireEvent.click(await submit());
    if (first === 'detail') {
      // The record is gone before the removal is answered, and the dialog with it.
      await detail.refuse(missing());
      expect(await screen.findByText(/was not found\./)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await write.answer();
      await list.answer({ clusters: [NAME] });
    } else {
      await write.answer();
      await list.answer({ clusters: [NAME] });
      await detail.refuse(missing());
    }
    expect(address()).toBe(CLUSTERS_PATH);
    // A cluster being deleted can still be listed.
    expect(await screen.findByRole('link', { name: NAME })).toBeInTheDocument();
    expect(flashText()).toBe(accepted);
  });

  it.each([
    'Cluster has deletion protection enabled.',
    'Cluster has nodegroups attached',
    'Cluster has Fargate profiles attached',
  ])('stays with the reason of a refusal: %s', async (message) => {
    answering({
      [operation]: () =>
        Promise.reject(new RequestError({ kind: 'other', operation, code: 'ResourceInUseException', message })),
    });
    open();
    await openDialog();
    fireEvent.click(await submit());
    await waitFor(async () => expect(await dialog()).toHaveTextContent(message));
    expect(await dialog()).toHaveTextContent('ResourceInUseException');
    expect(await nameInput()).toHaveValue(NAME);
    expect(address()).toBe(clusterPath(NAME));
    expect(values()['Cluster ARN']).toBe(ARN);
    expect(removals()).toHaveLength(1);
    expect(flashText()).toBe('');
  });

  it('keeps the reason of a denial, and becomes unavailable once not implemented', async () => {
    const denied: RequestFailure = { kind: 'access-denied', operation, message: 'No policy allows it.' };
    answering({ [operation]: () => Promise.reject(new RequestError(denied)) });
    open();
    await openDialog();
    fireEvent.click(await submit());
    await waitFor(async () => expect(await dialog()).toHaveTextContent('No policy allows it.'));

    answering({ [operation]: () => Promise.reject(new RequestError({ kind: 'not-implemented', operation })) });
    fireEvent.click(await submit());
    await waitFor(async () => expect(await dialog()).toHaveTextContent('Not implemented by the emulator'));
    expect(await submit()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(await dialog()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button(action)).toHaveAttribute('aria-disabled', 'true');
    expect(removals()).toHaveLength(2);
  });

  it.each([
    ['a target change', (switchTarget: () => void) => switchTarget()],
    ['a move to another cluster', () => go(clusterPath('other'))],
    ['leaving and coming back', () => (go(CLUSTERS_PATH), go(clusterPath(NAME)))],
  ])('drops an answer that comes after %s', async (_what, leave) => {
    const write = hold();
    answering({ [operation]: () => write.promise });
    const { switchTarget } = open();
    await openDialog();
    fireEvent.click(await submit());
    leave(switchTarget);
    await loaded();
    const at = address();
    await write.answer();
    expect(address()).toBe(at);
    expect(flashText()).toBe('');
  });
});

describe('results of other pages and sections', () => {
  const selected = (id: string) => screen.findByRole('group', { name: `Update ${id}` });

  it('shows the result of a creation while the cluster is still being read', async () => {
    const record = hold();
    answering({ DescribeCluster: () => record.promise });
    open(CREATE_CLUSTER_PATH);
    field('Cluster name').findInput()?.setInputValue('web');
    await choose('Cluster role', roleArn('eks-role'));
    await choose('VPC', 'vpc-a');
    await choose('Subnets', 'subnet-1', 'subnet-2');
    press('Create cluster');
    await waitFor(() => expect(address()).toBe(clusterPath('web')));
    expect(flashText()).toBe('Creation requested for web.');
    await record.answer({ cluster: { name: 'web', status: 'CREATING' } });
    await loaded();
    expect(values().Status).toBe('CREATING');
    expect(flashText()).toBe('Creation requested for web.');
  });

  it.each(['record', 'update'])('opens the update of an edit when the %s answers first', async (first) => {
    cluster = PLAIN;
    open(editClusterPath(NAME));
    await screen.findByRole('button', { name: 'Save changes' });
    field('Event TTL').findInput()?.setInputValue('2h');
    const record = hold();
    const update = hold();
    const listing = hold();
    answering({
      DescribeCluster: () => record.promise,
      DescribeUpdate: () => update.promise,
      ListUpdates: () => listing.promise,
    });
    press('Save changes');
    await waitFor(() => expect(address()).toBe(clusterPath(NAME)));
    expect(flashText()).toBe(`Update u-edit requested for ${NAME}.`);
    // The section opens with the record. Its own two reads are independent of each other.
    await record.answer({ cluster: PLAIN });
    expect(await selected('u-edit')).toBeInTheDocument();
    const answers = [
      () => listing.answer({ updateIds: ['u-old'] }),
      () => update.answer({ update: { id: 'u-edit', type: 'ConfigUpdate', status: 'Successful' } }),
    ];
    for (const answer of first === 'record' ? answers : answers.reverse()) await answer();
    expect(await selected('u-edit')).toHaveTextContent('Successful');
    expect(sent('DescribeUpdate')[0]).toEqual({ name: NAME, updateId: 'u-edit' });
    expect(flashText()).toBe(`Update u-edit requested for ${NAME}.`);
  });

  const association = () => createWrapper().findModal();
  function associationButton(text: string) {
    const found = association()
      ?.findFooter()
      ?.findAllButtons()
      .find((each) => each.getElement().textContent === text);
    if (!found) throw new Error(`No button ${text} in the dialog`);
    return found;
  }
  async function openAssociation() {
    // As a click in a browser does, which the dialog takes focus from.
    button('Associate encryption key').focus();
    press('Associate encryption key');
    await waitFor(() => expect(association()?.findHeader().getElement()).toHaveTextContent('Associate encryption key'));
  }
  async function associate() {
    await openAssociation();
    await choose('KMS key', KEY);
    fireEvent.click(associationButton('Associate key').getElement());
  }

  /** What holds the page's sections and stays while the record cannot be read. */
  const region = () => screen.getByRole('group', { name: `Cluster ${NAME}` });

  const readFailure = () =>
    new RequestError({ kind: 'engine-did-not-answer', operation: 'DescribeCluster' } satisfies RequestFailure);

  it.each([
    ['could not be read', 'Retry', readFailure, true],
    ['was missing, with the section gone', 'Refresh', missing, false],
  ] as const)(
    'opens the update of an association in the activity when the cluster %s before the answer',
    async (_what, again, failure, stays) => {
      cluster = PLAIN;
      const write = hold();
      const record = hold();
      open();
      await loaded();
      answering({ DescribeCluster: () => record.promise, AssociateEncryptionConfig: () => write.promise });
      press('Refresh');
      await associate();
      await record.refuse(failure());
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument());
      expect(association() !== null).toBe(stays);

      await write.answer({ update: { id: 'u-key', status: 'InProgress' } });
      await waitFor(() => expect(association()).toBeNull());
      expect(sent('AssociateEncryptionConfig')).toHaveLength(1);
      expect(flashText()).toBe(`Update u-key requested for ${NAME}.`);
      if (stays) await waitFor(() => expect(region()).toHaveFocus());
      respond.mockImplementation(held);
      press(again);
      await loaded();
      if (stays) expect(region()).toHaveFocus();
      tab('activity');
      expect(await selected('u-key')).toHaveTextContent('InProgress');
      expect(flashText()).toBe(`Update u-key requested for ${NAME}.`);
    },
  );

  it.each(['read', 'association'])(
    'keeps the key and the reason of a refused association when the %s fails first',
    async (first) => {
      cluster = PLAIN;
      const write = hold();
      const record = hold();
      open();
      await loaded();
      answering({ DescribeCluster: () => record.promise, AssociateEncryptionConfig: () => write.promise });
      press('Refresh');
      await associate();
      const refusal = new RequestError({
        kind: 'other',
        operation: 'AssociateEncryptionConfig',
        code: 'InvalidParameterException',
        message: 'The key cannot be used.',
      });
      const failRead = async () => {
        await record.refuse(readFailure());
        // What the record last said of encryption does not stand in for the failed read.
        await waitFor(() =>
          expect(screen.queryByRole('heading', { name: 'Secrets encryption' })).not.toBeInTheDocument(),
        );
      };
      const expectRefused = () =>
        waitFor(() => {
          const content = association()?.findContent();
          expect(content?.findAlert()?.findContent().getElement()).toHaveTextContent('The key cannot be used.');
          expect(content?.findSelect()?.findPlaceholder()).toBeNull();
          expect(content?.findSelect()?.findTrigger().getElement()).toHaveTextContent('k-1');
          expect(associationButton('Associate key').isDisabled()).toBe(false);
        });
      if (first === 'read') {
        await failRead();
        await write.refuse(refusal);
      } else {
        await write.refuse(refusal);
        await expectRefused();
        await failRead();
      }
      await expectRefused();

      fireEvent.click(associationButton('Cancel').getElement());
      await waitFor(() => expect(association()).toBeNull());
      // The button that opened the dialog is hidden with its section until the record is read again.
      await waitFor(() => expect(region()).toHaveFocus());
      respond.mockImplementation(held);
      press('Retry');
      await loaded();
      expect(region()).toHaveFocus();
      expect(screen.getByRole('heading', { name: 'Secrets encryption' })).toBeInTheDocument();
      expect(button('Associate encryption key')).toBeEnabled();

      // With the section shown again, its button takes focus as usual.
      await openAssociation();
      fireEvent.click(associationButton('Cancel').getElement());
      await waitFor(() => expect(association()).toBeNull());
      await waitFor(() => expect(button('Associate encryption key')).toHaveFocus());
      expect(sent('AssociateEncryptionConfig')).toHaveLength(1);
      expect(flashText()).toBe('');
    },
  );

  it('drops the answer of an association once its visit has ended', async () => {
    cluster = PLAIN;
    const write = hold();
    answering({ AssociateEncryptionConfig: () => write.promise });
    open();
    await loaded();
    await associate();
    go(CLUSTERS_PATH);
    go(clusterPath(NAME));
    await loaded();
    await write.answer({ update: { id: 'u-key', status: 'InProgress' } });
    expect(flashText()).toBe('');
    tab('activity');
    await screen.findByRole('radio', { name: /u-old/ });
    expect(screen.queryByRole('group', { name: 'Update u-key' })).not.toBeInTheDocument();
  });
});
