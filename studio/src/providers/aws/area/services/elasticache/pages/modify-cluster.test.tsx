import { DescribeAvailabilityZonesCommand, DescribeSecurityGroupsCommand, EC2Client } from '@aws-sdk/client-ec2';
import {
  DescribeCacheClustersCommand,
  DescribeCacheEngineVersionsCommand,
  DescribeCacheParameterGroupsCommand,
  DescribeCacheSubnetGroupsCommand,
  ElastiCacheClient,
  ListAllowedNodeTypeModificationsCommand,
  ListTagsForResourceCommand,
  ModifyCacheClusterCommand,
  type CacheCluster,
  type ModifyCacheClusterCommandInput,
} from '@aws-sdk/client-elasticache';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../../test/home-test-kit';
import { CLUSTERS_PATH, MODIFY_CLUSTER_TITLE, clusterPath, modifyClusterPath } from '../paths';

await preloadArea(() => import('../../../index'));

const ID = 'demo';
const DETAIL = clusterPath(ID);
const MODIFY = modifyClusterPath(ID);
const TARGET = { CacheClusterId: ID, ApplyImmediately: true };
const NODES = [
  { CacheNodeId: '0001', CustomerAvailabilityZone: 'east-a', CacheNodeStatus: 'available' },
  { CacheNodeId: '0002', CustomerAvailabilityZone: 'east-b', CacheNodeStatus: 'rebooting' },
] as const;
const VERSION = 'Engine version';
const PARAMETER = 'Parameter group';
const TYPE = 'Node type';
const COUNT = 'Node count';
const MULTI_NODE_ENGINE_HINT =
  'Engine changes need a one-node cluster. Save a node count of 1 first, then change the engine.';
const SECURITY = 'Security groups';
const REMOVE = 'Nodes to remove';
const TOKEN_ACTION = 'Auth token action';
const TOKEN = 'New auth token';
const IMMEDIATE_GUIDANCE = 'This requests immediate changes.';
const PENDING_GUIDANCE = 'Check pending changes before saving.';
const SAVE_REASON = 'Change a setting to save.';

type CacheCommand =
  | DescribeCacheClustersCommand
  | DescribeCacheEngineVersionsCommand
  | DescribeCacheParameterGroupsCommand
  | DescribeCacheSubnetGroupsCommand
  | ListAllowedNodeTypeModificationsCommand
  | ListTagsForResourceCommand
  | ModifyCacheClusterCommand;
type Ec2Command = DescribeAvailabilityZonesCommand | DescribeSecurityGroupsCommand;

const read = vi.fn<(input: DescribeCacheClustersCommand['input'], signal: AbortSignal) => Promise<unknown>>();
const write = vi.fn<(input: ModifyCacheClusterCommandInput, signal: AbortSignal) => Promise<unknown>>();
const cache = vi.fn<(command: CacheCommand, signal: AbortSignal) => Promise<unknown>>();
const ec2 = vi.fn<(command: Ec2Command, signal: AbortSignal) => Promise<unknown>>();

function deferred() {
  let resolve!: (answer: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function reply(overrides: CacheCluster = {}) {
  return {
    CacheClusters: [
      {
        CacheClusterId: ID,
        CacheClusterStatus: 'available',
        Engine: 'memcached',
        EngineVersion: '1.6.17',
        CacheNodeType: 'cache.obsolete',
        NumCacheNodes: 1,
        CacheParameterGroup: { CacheParameterGroupName: 'custom-memcached' },
        CacheNodes: [NODES[0]],
        ...overrides,
      },
    ],
  };
}

function version(Engine: string, EngineVersion: string, CacheParameterGroupFamily: string) {
  return { Engine, EngineVersion, CacheParameterGroupFamily, CacheEngineDescription: `${Engine} engine` };
}

const catalogue = [
  version('memcached', '1.6', 'memcached1.6'),
  version('memcached', '1.7', 'memcached1.7'),
  version('redis', '7.0', 'redis7'),
  version('redis', '7.1', 'redis7'),
  version('valkey', '8.0', 'valkey8'),
];

const parameters = [
  { CacheParameterGroupName: 'custom-memcached', CacheParameterGroupFamily: 'memcached1.6' },
  { CacheParameterGroupName: 'new-memcached', CacheParameterGroupFamily: 'memcached1.7' },
  { CacheParameterGroupName: 'default.redis7.cluster.on', CacheParameterGroupFamily: 'redis7' },
  { CacheParameterGroupName: 'valkey-parameters', CacheParameterGroupFamily: 'valkey8' },
];

const securityGroups = [
  { GroupId: 'sg-a', GroupName: 'web', VpcId: 'vpc-east' },
  { GroupId: 'sg-b', GroupName: 'work', VpcId: 'vpc-east' },
  { GroupId: 'sg-c', GroupName: 'extra', VpcId: 'vpc-east' },
  { GroupId: 'sg-west', GroupName: 'outside', VpcId: 'vpc-west' },
];

function refused(name: string, message: string, httpStatusCode = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode } };
}

async function replyCache(command: CacheCommand, signal: AbortSignal) {
  if (command instanceof DescribeCacheClustersCommand) return read(command.input, signal);
  if (command instanceof ModifyCacheClusterCommand) return write(command.input, signal);
  if (command instanceof DescribeCacheEngineVersionsCommand) {
    return {
      CacheEngineVersions: catalogue.filter(({ Engine }) => !command.input.Engine || Engine === command.input.Engine),
    };
  }
  if (command instanceof DescribeCacheParameterGroupsCommand) {
    if (!command.input.Marker) return { CacheParameterGroups: [], Marker: 'second' };
    return { CacheParameterGroups: parameters };
  }
  if (command instanceof ListAllowedNodeTypeModificationsCommand)
    return {
      ScaleUpModifications: ['cache.large', 'cache.shared'],
      ScaleDownModifications: ['cache.small', 'cache.shared'],
    };
  if (command instanceof DescribeCacheSubnetGroupsCommand) {
    if (!command.input.Marker) return { CacheSubnetGroups: [], Marker: 'second' };
    return {
      CacheSubnetGroups: [
        {
          CacheSubnetGroupName: 'east',
          VpcId: 'vpc-east',
          SupportedNetworkTypes: ['dual_stack'],
          Subnets: [{ SubnetAvailabilityZone: { Name: 'east-a' } }, { SubnetAvailabilityZone: { Name: 'east-b' } }],
        },
      ],
    };
  }
  return { TagList: [] };
}

async function replyEc2(command: Ec2Command) {
  if (command instanceof DescribeAvailabilityZonesCommand) {
    return {
      AvailabilityZones: [
        { ZoneName: 'east-a', ZoneId: 'az1', State: 'available' },
        { ZoneName: 'east-b', ZoneId: 'az2', State: 'available' },
        { ZoneName: 'outside', ZoneId: 'az3', State: 'available' },
      ],
    };
  }
  const vpc = command.input.Filters?.find(({ Name }) => Name === 'vpc-id')?.Values?.[0];
  if (!command.input.NextToken) return { SecurityGroups: [], NextToken: 'groups' };
  return { SecurityGroups: securityGroups.filter(({ VpcId }) => vpc === undefined || vpc === VpcId) };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  read.mockReset().mockResolvedValue(reply());
  write.mockReset().mockResolvedValue({ CacheCluster: { CacheClusterId: ID } });
  cache.mockReset().mockImplementation(replyCache);
  ec2.mockReset().mockImplementation(replyEc2);
  vi.spyOn(
    ElastiCacheClient.prototype as {
      send: (command: CacheCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => cache(command, abortSignal));
  vi.spyOn(
    EC2Client.prototype as { send: (command: Ec2Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => ec2(command, abortSignal));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const page = createWrapper(document.body);
const button = (name: string) => screen.getByRole('button', { name });
const save = () => button('Save changes');
const flash = () => screen.findByText(`Changes requested for ${ID}.`, { selector: '[data-flash-text]' });

function field(label: string) {
  const wrapper = page
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent?.trim() === label);
  if (wrapper === undefined) throw new Error(`No field labeled ${label}`);
  return createWrapper(wrapper.getElement());
}

function select(label: string) {
  const control = field(label).findSelect();
  if (control === null) throw new Error(`No select labeled ${label}`);
  return control;
}

function multi(label: string) {
  const control = field(label).findMultiselect();
  if (control === null) throw new Error(`No multiselect labeled ${label}`);
  return control;
}

function input(label: string) {
  const element = field(label).getElement().querySelector('input');
  if (element === null) throw new Error(`No input labeled ${label}`);
  return element;
}

function fill(label: string, value: string) {
  fireEvent.change(input(label), { target: { value } });
}

function chosen(label: string) {
  return select(label).findTrigger().getElement().textContent;
}

async function choose(label: string, value: string) {
  const control = select(label);
  if (control.findTrigger().getElement().getAttribute('aria-expanded') !== 'true') {
    await act(async () => control.openDropdown());
  }
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => control.selectOptionByValue(value));
}

async function pick(label: string, value: string) {
  const control = multi(label);
  if (control.findTrigger().getElement().getAttribute('aria-expanded') !== 'true') {
    await act(async () => control.openDropdown());
  }
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => control.selectOptionByValue(value));
}

function deselect(label: string, value: string) {
  const remove = within(field(label).getElement() as HTMLElement).getByRole('button', { name: `Remove ${value}` });
  fireEvent.click(remove);
}

async function open() {
  const app = renderApp(MODIFY);
  await screen.findByText(/^This requests immediate changes\./);
  return app;
}

function enterId(dialog: HTMLElement, value = ID) {
  fireEvent.change(within(dialog).getByRole('textbox', { name: `Type ${ID} to confirm.` }), { target: { value } });
}

function request() {
  return write.mock.calls.map(([body]) => body);
}

it('opens from fresh detail, registers notice, breadcrumbs and active list, and cancels to fresh detail', async () => {
  const { router } = renderApp(DETAIL);
  const modify = await screen.findByRole('link', { name: 'Modify' });
  fireEvent.click(modify);
  await screen.findByRole('heading', { name: MODIFY_CLUSTER_TITLE, level: 1 });
  await screen.findByText(IMMEDIATE_GUIDANCE);
  expect(screen.queryByText(PENDING_GUIDANCE, { exact: false })).not.toBeInTheDocument();
  expect(save()).toBeDisabled();
  expect(save()).toHaveAccessibleDescription(SAVE_REASON);
  expect(router.state.location.pathname).toBe(MODIFY);
  expect(
    page
      .findBreadcrumbGroup()
      ?.findBreadcrumbLinks()
      .map((entry) => entry.getElement().textContent),
  ).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters', ID, MODIFY_CLUSTER_TITLE]);
  expect(page.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.getByText('These cache clusters are in your local emulator')).toBeInTheDocument();
  expect(read.mock.calls.map(([body]) => body)).toEqual([
    { CacheClusterId: ID, ShowCacheNodeInfo: true },
    { CacheClusterId: ID, ShowCacheNodeInfo: true },
  ]);
  fireEvent.click(button('Cancel'));
  expect(router.state.location.pathname).toBe(DETAIL);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
});

it('keeps detail recovery during loading and failure, explains a transition, and hides actions on confirmed absence', async () => {
  const loading = deferred();
  read
    .mockReturnValueOnce(loading.promise)
    .mockRejectedValueOnce(refused('UnexpectedError', 'Read refused'))
    .mockResolvedValueOnce(reply({ CacheClusterStatus: 'modifying' }))
    .mockResolvedValueOnce({ CacheClusters: [] });
  renderApp(DETAIL);
  await screen.findByText('Loading cache cluster');
  expect(button('Delete')).toBeDisabled();
  fireEvent.click(button('Refresh'));
  const failure = await screen.findByRole('alert');
  expect(failure).toHaveTextContent('Read refused');
  expect(button('Reboot nodes')).toBeDisabled();
  expect(button('Refresh')).toBeEnabled();
  fireEvent.click(within(failure).getByRole('button', { name: 'Retry' }));
  await screen.findByText('Refresh to check the cluster status.');
  for (const control of [screen.getByRole('link', { name: 'Modify' }), button('Reboot nodes'), button('Delete')]) {
    expect(control).toHaveAttribute('aria-disabled', 'true');
    expect(control).toHaveAccessibleDescription('Cluster status: modifying.');
    fireEvent.click(control);
  }
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: ID, level: 1 })).toBeInTheDocument();
  fireEvent.click(button('Refresh'));
  expect(await screen.findByRole('link', { name: 'Back to cache clusters' })).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.queryByRole('link', { name: 'Modify' })).not.toBeInTheDocument();
  for (const name of ['Refresh', 'Modify', 'Reboot nodes', 'Delete']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  }
  expect(write).not.toHaveBeenCalled();
});

it('shows only immediate guidance when the emulator returns empty pending settings', async () => {
  read.mockResolvedValue(reply({ PendingModifiedValues: { CacheNodeIdsToRemove: [], ScaleConfig: {} } }));
  await open();
  expect(screen.getByText(IMMEDIATE_GUIDANCE)).toBeInTheDocument();
  expect(screen.queryByText(PENDING_GUIDANCE, { exact: false })).not.toBeInTheDocument();
});

it('distinguishes missing, failed and transitioning reads, and never saves against a stale starting cluster', async () => {
  read
    .mockResolvedValueOnce({ CacheClusters: [] })
    .mockRejectedValueOnce(refused('UnexpectedError', 'Read refused'))
    .mockResolvedValueOnce(reply({ CacheClusterStatus: 'modifying' }));
  renderApp(MODIFY);
  await screen.findByText(/was not found/);
  expect(screen.getByRole('link', { name: 'Back to cache clusters' })).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  fireEvent.click(button('Refresh'));
  await screen.findByText('Read refused', { exact: false });
  fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
  await screen.findByText('Refresh to check the cluster status.');
  expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  fireEvent.click(button('Refresh'));
  await screen.findByText('Change a setting to save.');
  await choose(TYPE, 'cache.large');
  expect(save()).toBeEnabled();
  const fresh = deferred();
  read.mockReturnValueOnce(fresh.promise);
  fireEvent.click(button('Refresh'));
  expect(save()).toBeDisabled();
  await act(async () => fresh.resolve(reply({ CacheNodeType: 'cache.changed-elsewhere' })));
  await screen.findByText('The current settings changed. Refresh to start editing the new settings.');
  expect(save()).toBeDisabled();
  expect(write).not.toHaveBeenCalled();
});

it('compares against current settings while showing pending values, and submits a differing pending value explicitly', async () => {
  read.mockResolvedValue(
    reply({
      PendingModifiedValues: {
        EngineVersion: '1.7',
        NumCacheNodes: 3,
        CacheNodeType: 'cache.large',
        AuthTokenStatus: 'SETTING',
      },
    }),
  );
  await open();
  expect(screen.getByText(`${IMMEDIATE_GUIDANCE} ${PENDING_GUIDANCE}`)).toBeInTheDocument();
  expect(save()).toBeDisabled();
  expect(save()).toHaveAccessibleDescription(SAVE_REASON);
  await waitFor(() => expect(chosen(VERSION)).toContain('1.6'));
  await choose(VERSION, '1.7');
  await screen.findByText('Choose a parameter group for memcached1.7.');
  await choose(VERSION, '1.6');
  await waitFor(() => expect(chosen(PARAMETER)).toContain('custom-memcached'));
  expect(save()).toBeDisabled();
  expect(screen.getByText('1.6.17')).toBeInTheDocument();
  expect(screen.getByText('1.7')).toBeInTheDocument();
  expect(screen.getByText('SETTING')).toBeInTheDocument();
  await choose(TYPE, 'cache.small');
  expect(save()).toBeEnabled();
  expect(screen.queryByText(SAVE_REASON)).not.toBeInTheDocument();
  const dropdown = select(TYPE);
  await act(async () => dropdown.openDropdown());
  await waitFor(() => expect(dropdown.findDropdown().findOptionByValue('cache.large')).not.toBeNull());
  read.mockResolvedValue(reply({ CacheNodeType: 'cache.large' }));
  await act(async () => dropdown.selectOptionByValue('cache.large'));
  fireEvent.click(save());
  await flash();
  expect(request()).toEqual([{ ...TARGET, CacheNodeType: 'cache.large' }]);
});

it('matches a full patch across pages, prefers exact matches, and keeps absent or unlisted starting selections', async () => {
  cache.mockImplementation((command, signal) => {
    if (command instanceof DescribeCacheEngineVersionsCommand && command.input.Engine === 'memcached') {
      return Promise.resolve(
        command.input.Marker === 'exact'
          ? { CacheEngineVersions: [version('memcached', '1.6.17', 'memcached1.6')] }
          : { CacheEngineVersions: catalogue.slice(0, 1), Marker: 'exact' },
      );
    }
    return replyCache(command, signal);
  });
  await open();
  await waitFor(() => expect(chosen(VERSION)).toBe('1.6.17'));
  expect(input(COUNT)).toHaveValue('1');
  expect(chosen('IP discovery')).toContain('Choose IP discovery');
  const dropdown = select(TYPE);
  await act(async () => dropdown.openDropdown());
  await waitFor(() => expect(chosen(TYPE)).toContain("Not in the emulator's list"));
  await act(async () => dropdown.closeDropdown());
  await act(async () => dropdown.openDropdown());
  await waitFor(() =>
    expect(
      cache.mock.calls.filter(([command]) => command instanceof ListAllowedNodeTypeModificationsCommand),
    ).toHaveLength(2),
  );
  expect(chosen(TYPE)).toContain('cache.obsolete');
  expect(save()).toBeDisabled();
});

it('reconciles versions and groups across engine changes, ignores late pages, restores starting values and fixes count', async () => {
  const obsolete = deferred();
  const lookup = vi.fn();
  cache.mockImplementation((command, signal) => {
    if (
      command instanceof DescribeCacheEngineVersionsCommand &&
      command.input.Engine === 'redis' &&
      lookup() === undefined
    ) {
      lookup.mockReturnValue(true);
      return obsolete.promise;
    }
    return replyCache(command, signal);
  });
  await open();
  await choose('Engine', 'redis');
  expect(save()).toBeDisabled();
  expect(input(COUNT)).toHaveAttribute('readonly');
  expect(input(COUNT)).toHaveAccessibleDescription('Changing the engine keeps the current node count.');
  await choose('Engine', 'valkey');
  await screen.findByText('Choose an engine version for valkey.');
  await act(async () => obsolete.resolve({ CacheEngineVersions: [version('redis', '1.6', 'redis7')] }));
  expect(screen.getByText('Choose an engine version for valkey.')).toBeInTheDocument();
  await choose('Engine', 'memcached');
  await waitFor(() => expect(chosen(VERSION)).toContain('1.6'));
  expect(chosen(PARAMETER)).toContain('custom-memcached');
  expect(save()).toBeDisabled();
  expect(input(COUNT)).not.toHaveAttribute('readonly');
  expect(input(COUNT)).toHaveAccessibleDescription('Enter a whole number of at least 1.');

  await choose('Engine', 'redis');
  await screen.findByText('Choose an engine version for redis.');
  await choose(VERSION, '7.0');
  await screen.findByText('Choose a parameter group for redis7.');
  await choose(PARAMETER, 'default.redis7.cluster.on');
  await choose(VERSION, '7.1');
  await waitFor(() => expect(save()).toBeEnabled());
  expect(chosen(PARAMETER)).toContain('default.redis7.cluster.on');
  fireEvent.click(save());
  await flash();
  expect(request()).toEqual([
    { ...TARGET, Engine: 'redis', EngineVersion: '7.1', CacheParameterGroupName: 'default.redis7.cluster.on' },
  ]);
});

it('describes allowed type directions and leaves unrelated edits usable when the type read fails', async () => {
  await open();
  const dropdown = select(TYPE);
  await act(async () => dropdown.openDropdown());
  await waitFor(() =>
    expect(dropdown.findDropdown().findOptionByValue('cache.shared')?.getElement()).toHaveTextContent(
      'Scale up · Scale down',
    ),
  );
  expect(dropdown.findDropdown().findOptionByValue('cache.small')?.getElement()).toHaveTextContent('Scale down');
  expect(dropdown.findDropdown().findOptionByValue('cache.large')?.getElement()).toHaveTextContent('Scale up');
  expect(
    cache.mock.calls.find(([command]) => command instanceof ListAllowedNodeTypeModificationsCommand)?.[0].input,
  ).toEqual({ CacheClusterId: ID });
  await act(async () => dropdown.closeDropdown());
  cache.mockImplementation((command, signal) =>
    command instanceof ListAllowedNodeTypeModificationsCommand
      ? Promise.reject(refused('TypeLookupFailed', 'Type catalogue is unavailable'))
      : replyCache(command, signal),
  );
  await act(async () => dropdown.openDropdown());
  await screen.findByText(/Type catalogue is unavailable/);
  await act(async () => dropdown.closeDropdown());
  expect(chosen(TYPE)).toContain('cache.obsolete');
  await choose(TOKEN_ACTION, 'SET');
  fill(TOKEN, 'synthetic-test-value');
  fireEvent.click(save());
  await flash();
  expect(request()).toEqual([{ ...TARGET, AuthTokenUpdateStrategy: 'SET', AuthToken: 'synthetic-test-value' }]);
});

it.each(['unset', 'automatic', 'explicit'])(
  'grows Memcached with %s placement and only the new node settings',
  async (placement) => {
    read.mockResolvedValue(reply({ NumCacheNodes: 2, CacheNodes: [...NODES], CacheSubnetGroupName: 'east' }));
    await open();
    expect(screen.getByText(MULTI_NODE_ENGINE_HINT)).toBeInTheDocument();
    fill(COUNT, placement === 'explicit' ? '5' : '4');
    expect(chosen('Placement for new nodes')).toContain('Choose placement (optional)');
    if (placement === 'automatic') await choose('Placement for new nodes', 'automatic');
    if (placement === 'explicit') {
      await choose('Placement for new nodes', 'per-node');
      await choose('Availability zone mode - optional', 'cross-az');
      expect(save()).toBeDisabled();
      await choose('Availability zone for new node 1', 'east-b');
      await choose('Availability zone for new node 2', 'east-a');
      await choose('Availability zone for new node 3', 'east-b');
      fill(COUNT, '4');
      expect(screen.queryByText('Availability zone for new node 3')).not.toBeInTheDocument();
      ec2.mockImplementation((command) =>
        command instanceof DescribeAvailabilityZonesCommand
          ? Promise.resolve({ AvailabilityZones: [{ ZoneName: 'east-a', ZoneId: 'az1', State: 'available' }] })
          : replyEc2(command),
      );
      const first = select('Availability zone for new node 1');
      await act(async () => first.openDropdown());
      await waitFor(() => expect(chosen('Availability zone for new node 1')).not.toContain('east-b'));
      expect(save()).toBeDisabled();
      expect(first.findDropdown().findOptionByValue('outside')).toBeNull();
      await choose('Availability zone for new node 1', 'east-a');
    }
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await flash();
    expect(request()).toEqual([
      {
        ...TARGET,
        NumCacheNodes: 4,
        ...(placement === 'explicit' ? { AZMode: 'cross-az', NewAvailabilityZones: ['east-a', 'east-a'] } : {}),
      },
    ]);
  },
);

it('points a one-node cluster back to its reported count after an unsaved resize', async () => {
  await open();
  const resizeHint = 'Set the node count back to 1 before changing the engine.';
  fill(COUNT, '2');
  expect(field('Engine').getElement()).toHaveTextContent(resizeHint);
  expect(screen.queryByText(MULTI_NODE_ENGINE_HINT)).not.toBeInTheDocument();

  fill(COUNT, '1');
  expect(screen.queryByText(resizeHint)).not.toBeInTheDocument();
  await choose('Engine', 'redis');
  await screen.findByText('Choose an engine version for redis.');
  expect(input(COUNT)).toHaveAccessibleDescription('Changing the engine keeps the current node count.');
  expect(write).not.toHaveBeenCalled();
});

it('explains when the current count is missing without asking the user to resize', async () => {
  read.mockResolvedValue(reply({ NumCacheNodes: undefined }));
  await open();
  const countHint = 'The emulator did not report the current node count. Refresh to check it.';
  expect(input(COUNT)).toHaveAttribute('readonly');
  expect(input(COUNT)).toHaveValue('');
  expect(input(COUNT)).toHaveAccessibleDescription(countHint);
  expect(field('Engine').getElement()).toHaveTextContent(countHint);
  expect(screen.queryByText(MULTI_NODE_ENGINE_HINT)).not.toBeInTheDocument();
});

it.each(['redis', 'valkey'])('keeps the node count fixed for %s', async (engine) => {
  read.mockResolvedValue(reply({ Engine: engine, EngineVersion: engine === 'redis' ? '7.0.7' : '8.0.1' }));
  await open();
  expect(input(COUNT)).toHaveAttribute('readonly');
  expect(input(COUNT)).toHaveAccessibleDescription('This screen changes the node count of Memcached clusters only.');
  expect(screen.queryByText('Placement for new nodes')).not.toBeInTheDocument();
  expect(save()).toBeDisabled();
});

it('shrinks only with actual fresh nodes and exact confirmation, dropping an obsolete selection', async () => {
  read.mockResolvedValue(reply({ NumCacheNodes: 2, CacheNodes: [...NODES] }));
  await open();
  fill(COUNT, '1');
  expect(field('Engine').getElement()).toHaveTextContent(MULTI_NODE_ENGINE_HINT);
  expect(save()).toBeDisabled();
  await pick(REMOVE, '0002');
  expect(multi(REMOVE).findDropdown().findOptionByValue('0002')?.getElement()).toHaveTextContent('east-b · rebooting');
  await act(async () => multi(REMOVE).closeDropdown());
  read.mockResolvedValue(reply({ NumCacheNodes: 2, CacheNodes: [NODES[0], { ...NODES[1], CacheNodeId: '0003' }] }));
  await act(async () => multi(REMOVE).openDropdown());
  await waitFor(() => expect(multi(REMOVE).findDropdown().findOptionByValue('0003')).not.toBeNull());
  expect(save()).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Remove 0002' })).not.toBeInTheDocument();
  await pick(REMOVE, '0003');
  await act(async () => multi(REMOVE).closeDropdown());
  fireEvent.click(save());
  const dialog = await screen.findByRole('dialog', { name: 'Remove nodes 0003 from demo in your local emulator?' });
  enterId(dialog, 'Demo');
  expect(within(dialog).getByRole('button', { name: 'Remove nodes' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(save());
  const confirmed = await screen.findByRole('dialog', { name: 'Remove nodes 0003 from demo in your local emulator?' });
  enterId(confirmed);
  fireEvent.click(within(confirmed).getByRole('button', { name: 'Remove nodes' }));
  await flash();
  expect(request()).toEqual([{ ...TARGET, NumCacheNodes: 1, CacheNodeIdsToRemove: ['0003'] }]);
  expect(read.mock.calls.every(([input]) => input.ShowCacheNodeInfo)).toBe(true);
});

it('uses the held subnet and its VPC, treats reordered security groups as unchanged and sends changed discovery separately', async () => {
  read.mockResolvedValue(
    reply({
      CacheSubnetGroupName: 'east',
      NetworkType: 'dual_stack',
      IpDiscovery: 'ipv4',
      SecurityGroups: [{ SecurityGroupId: 'sg-a' }, { SecurityGroupId: 'sg-b' }],
    }),
  );
  const subnetRead = deferred();
  cache.mockImplementation((command, signal) =>
    command instanceof DescribeCacheSubnetGroupsCommand && command.input.Marker === undefined
      ? subnetRead.promise
      : replyCache(command, signal),
  );
  await open();
  const held = field(SECURITY);
  const loading = within(held.getElement() as HTMLElement).getByRole('status');
  expect(loading).toHaveTextContent('Reading subnet group east. Security groups can be changed once it loads.');
  expect(held.findStatusIndicator()).not.toBeNull();
  expect(held.getElement()).toHaveTextContent('Current: sg-a, sg-b');
  expect(held.findMultiselect()).toBeNull();
  expect(ec2).not.toHaveBeenCalled();
  await act(async () => subnetRead.resolve({ CacheSubnetGroups: [], Marker: 'second' }));
  await waitFor(() => expect(multi(SECURITY).findTrigger().getElement()).toBeEnabled());
  expect(loading).not.toBeInTheDocument();
  deselect(SECURITY, 'sg-a');
  deselect(SECURITY, 'sg-b');
  expect(save()).toBeDisabled();
  expect(field(SECURITY).getElement()).toHaveTextContent(
    'Choose at least one security group to replace the current selection.',
  );
  await pick(SECURITY, 'sg-b');
  await pick(SECURITY, 'sg-a');
  expect(multi(SECURITY).findDropdown().findOptionByValue('sg-west')).toBeNull();
  expect(
    ec2.mock.calls.some(
      ([command]) =>
        command instanceof DescribeSecurityGroupsCommand &&
        command.input.Filters?.some(({ Name, Values }) => Name === 'vpc-id' && Values?.includes('vpc-east')),
    ),
  ).toBe(true);
  expect(save()).toBeDisabled();
  await act(async () => multi(SECURITY).closeDropdown());
  await choose('IP discovery', 'ipv6');
  fireEvent.click(save());
  await flash();
  expect(request()).toEqual([{ ...TARGET, IpDiscovery: 'ipv6' }]);
});

it.each([{ network: 'dual_stack' as const }, { network: undefined }])(
  'only needs the unresolved subnet for discovery when the current network is absent ($network)',
  async ({ network }) => {
    read.mockResolvedValue(
      reply({
        CacheSubnetGroupName: 'east',
        NetworkType: network,
        IpDiscovery: 'ipv4',
        SecurityGroups: [{ SecurityGroupId: 'sg-a' }],
      }),
    );
    cache.mockImplementation((command, signal) =>
      command instanceof DescribeCacheSubnetGroupsCommand
        ? Promise.reject(refused('SubnetLookupFailed', 'Subnet lookup failed.'))
        : replyCache(command, signal),
    );
    await open();
    const security = field(SECURITY);
    const alert = await within(security.getElement() as HTMLElement).findByRole('alert');
    expect(alert).toHaveTextContent('Could not read subnet group east.');
    expect(alert).toHaveTextContent('SubnetLookupFailed: Subnet lookup failed.');
    expect(security.getElement()).toHaveTextContent('Current: sg-a');
    expect(security.findMultiselect()).toBeNull();
    expect(screen.queryByText('Loading security groups')).not.toBeInTheDocument();

    const discovery = select('IP discovery').findTrigger().getElement();
    expect(chosen('IP discovery')).toContain('ipv4');
    if (network === undefined) {
      expect(discovery).toBeDisabled();
      expect(field('IP discovery').getElement()).toHaveTextContent(
        'Check the subnet status under Security groups to change IP discovery.',
      );
      await choose(TYPE, 'cache.small');
    } else {
      expect(discovery).toBeEnabled();
      expect(field('IP discovery').getElement()).not.toHaveTextContent('Check the subnet status');
      await choose('IP discovery', 'ipv6');
    }

    fireEvent.click(save());
    await flash();
    expect(request()).toEqual([
      { ...TARGET, ...(network === undefined ? { CacheNodeType: 'cache.small' } : { IpDiscovery: 'ipv6' }) },
    ]);
    expect(ec2).not.toHaveBeenCalled();
  },
);

it('points per-node placement to the subnet status under Security groups while it is blocked', async () => {
  read.mockResolvedValue(reply({ CacheSubnetGroupName: 'east' }));
  const subnetRead = deferred();
  cache.mockImplementation((command, signal) =>
    command instanceof DescribeCacheSubnetGroupsCommand ? subnetRead.promise : replyCache(command, signal),
  );
  await open();
  fill(COUNT, '2');
  await choose('Placement for new nodes', 'per-node');
  expect(
    screen.getByText('Check the subnet status under Security groups to choose availability zones.'),
  ).toBeInTheDocument();
  expect(screen.queryByText('Availability zone for new node 1')).not.toBeInTheDocument();
  expect(save()).toBeDisabled();
  expect(ec2).not.toHaveBeenCalled();
});

it('keeps focus on security groups across an in-flight retry, a repeat failure and recovery', async () => {
  read.mockResolvedValue(reply({ CacheSubnetGroupName: 'east', SecurityGroups: [{ SecurityGroupId: 'sg-a' }] }));
  const failedRetry = deferred();
  const retryRead = deferred();
  const subnetRead = vi
    .fn()
    .mockRejectedValueOnce(refused('AccessDenied', 'The subnet group policy refused the read.', 403))
    .mockImplementationOnce(async () => {
      await failedRetry.promise;
      throw refused('AccessDenied', 'The subnet group policy refused the read again.', 403);
    })
    .mockReturnValueOnce(retryRead.promise);
  cache.mockImplementation((command, signal) =>
    command instanceof DescribeCacheSubnetGroupsCommand && command.input.Marker === undefined
      ? subnetRead()
      : replyCache(command, signal),
  );
  await open();
  const group = screen.getByRole('group', { name: SECURITY });
  const held = within(group);
  const firstFailure = await held.findByRole('alert');
  expect(firstFailure).toHaveTextContent('Could not read subnet group east.');
  expect(firstFailure).toHaveTextContent('Access denied');
  expect(firstFailure).toHaveTextContent(
    'DescribeCacheSubnetGroups was refused: The subnet group policy refused the read.',
  );
  expect(group).toHaveTextContent('Current: sg-a');
  expect(field(SECURITY).findMultiselect()).toBeNull();

  const retry = held.getByRole('button', { name: 'Retry' });
  expect(retry).toHaveAccessibleDescription('Could not read subnet group east.');
  retry.focus();
  fireEvent.click(retry);
  expect(await held.findByRole('status')).toHaveTextContent('Reading subnet group east.');
  expect(group).toHaveFocus();
  expect(group).toHaveTextContent('Current: sg-a');

  await act(async () => failedRetry.resolve(undefined));
  expect(await held.findByRole('alert')).toHaveTextContent('The subnet group policy refused the read again.');
  expect(group).toHaveFocus();
  const retryAgain = held.getByRole('button', { name: 'Retry' });
  retryAgain.focus();
  fireEvent.click(retryAgain);
  expect(await held.findByRole('status')).toHaveTextContent('Reading subnet group east.');
  expect(group).toHaveFocus();
  expect(subnetRead).toHaveBeenCalledTimes(3);
  expect(write).not.toHaveBeenCalled();
  expect(ec2).not.toHaveBeenCalled();

  await act(async () => retryRead.resolve({ CacheSubnetGroups: [], Marker: 'second' }));
  await waitFor(() => expect(multi(SECURITY).findTrigger().getElement()).toBeEnabled());
  expect(held.getByRole('button', { name: 'Remove sg-a' })).toBeInTheDocument();
  expect(held.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(group).toHaveFocus();
  expect(ec2).not.toHaveBeenCalled();
});

it('announces an unavailable held subnet read inside Security groups without offering a retry', async () => {
  read.mockResolvedValue(reply({ CacheSubnetGroupName: 'east', SecurityGroups: [{ SecurityGroupId: 'sg-a' }] }));
  cache.mockImplementation((command, signal) =>
    command instanceof DescribeCacheSubnetGroupsCommand
      ? Promise.reject(refused('NotImplemented', 'The emulator cannot read subnet groups.', 501))
      : replyCache(command, signal),
  );
  await open();
  const security = field(SECURITY);
  const held = within(security.getElement() as HTMLElement);
  await held.findByText('Not implemented by the emulator');
  const status = held.getByRole('status');
  expect(status).toHaveTextContent('Could not read subnet group east.');
  expect(status).toHaveTextContent('501 Not Implemented for DescribeCacheSubnetGroups');
  expect(security.getElement()).toHaveTextContent('Current: sg-a');
  expect(held.queryByRole('alert')).not.toBeInTheDocument();
  expect(held.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(security.findMultiselect()).toBeNull();
  expect(ec2).not.toHaveBeenCalled();
});

it('reports an absent subnet group without treating it as loading or a read error', async () => {
  read.mockResolvedValue(reply({ CacheSubnetGroupName: 'east', SecurityGroups: [{ SecurityGroupId: 'sg-a' }] }));
  cache.mockImplementation((command, signal) =>
    command instanceof DescribeCacheSubnetGroupsCommand
      ? Promise.resolve({ CacheSubnetGroups: [] })
      : replyCache(command, signal),
  );
  await open();
  await screen.findByText("Subnet group east is absent from the emulator's list.");
  const security = field(SECURITY);
  const held = within(security.getElement() as HTMLElement);
  expect(security.getElement()).toHaveTextContent('Current: sg-a');
  expect(security.findMultiselect()).toBeNull();
  expect(held.queryByRole('status')).not.toBeInTheDocument();
  expect(held.queryByRole('alert')).not.toBeInTheDocument();
  expect(held.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(ec2).not.toHaveBeenCalled();
});

it('keeps a security replacement in a single VPC when no subnet group is set', async () => {
  await open();
  await pick(SECURITY, 'sg-a');
  await pick(SECURITY, 'sg-west');
  expect(screen.queryByRole('button', { name: 'Remove sg-west' })).not.toBeInTheDocument();
  await act(async () => multi(SECURITY).closeDropdown());
  fireEvent.click(save());
  await flash();
  expect(request()).toEqual([{ ...TARGET, SecurityGroupIds: ['sg-a'] }]);
});

it('combines node removal and enabled token replacement with the member group and one typed ID', async () => {
  read.mockResolvedValue(
    reply({ NumCacheNodes: 2, CacheNodes: [...NODES], AuthTokenEnabled: true, ReplicationGroupId: 'member-group' }),
  );
  await open();
  expect(chosen(TOKEN_ACTION)).toContain('Keep current');
  expect(screen.queryByLabelText(TOKEN)).not.toBeInTheDocument();
  fill(COUNT, '1');
  await pick(REMOVE, '0002');
  await act(async () => multi(REMOVE).closeDropdown());
  await choose(TOKEN_ACTION, 'SET');
  expect(input(TOKEN)).toHaveAttribute('type', 'password');
  expect(save()).toBeDisabled();
  fill(TOKEN, 'synthetic-new-value');
  fireEvent.click(button('Show token'));
  expect(input(TOKEN)).toHaveAttribute('type', 'text');
  fireEvent.click(button('Hide token'));
  expect(input(TOKEN)).toHaveAttribute('type', 'password');
  fireEvent.click(save());
  const dialog = await screen.findByRole('dialog', { name: 'Save changes to demo?' });
  expect(within(dialog).getByText(/Remove nodes 0002 from/)).toHaveTextContent(
    'Remove nodes 0002 from demo in your local emulator?',
  );
  expect(within(dialog).getByText(/Replace the token on/)).toHaveTextContent(
    'Replace the token on demo in your local emulator?',
  );
  expect(within(dialog).getByText('Replication group')).toHaveTextContent('Replication group member-group');
  enterId(dialog);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await flash();
  expect(request()).toEqual([
    {
      ...TARGET,
      NumCacheNodes: 1,
      CacheNodeIdsToRemove: ['0002'],
      AuthTokenUpdateStrategy: 'SET',
      AuthToken: 'synthetic-new-value',
    },
  ]);
});

it('abandons a masked ROTATE value when switching to DELETE and sends no token after confirmation', async () => {
  read.mockResolvedValue(reply({ AuthTokenEnabled: true }));
  await open();
  await choose(TOKEN_ACTION, 'ROTATE');
  expect(save()).toBeDisabled();
  fill(TOKEN, 'synthetic-abandoned-value');
  expect(save()).toBeEnabled();
  await choose(TOKEN_ACTION, 'DELETE');
  expect(screen.queryByLabelText(TOKEN)).not.toBeInTheDocument();
  fireEvent.click(save());
  const dialog = await screen.findByRole('dialog', { name: 'Remove the token from demo in your local emulator?' });
  expect(within(dialog).getByRole('button', { name: 'Remove token' })).toBeDisabled();
  enterId(dialog);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove token' }));
  await flash();
  expect(request()).toEqual([{ ...TARGET, AuthTokenUpdateStrategy: 'DELETE' }]);
});

it('redacts reflected tokens, clears them after a refusal or cancellation, retains ordinary edits and prevents duplicates', async () => {
  const pending = deferred();
  write.mockImplementationOnce(async () => {
    await pending.promise;
    throw refused('Refused', 'The provided value synthetic-reflected-value was refused.');
  });
  const { router } = await open();
  await choose(TYPE, 'cache.large');
  await choose(TOKEN_ACTION, 'ROTATE');
  fill(TOKEN, 'synthetic-reflected-value');
  const submit = save();
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(write).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(undefined));
  await screen.findByText('The provided value [redacted] was refused.', { exact: false });
  expect(screen.queryByText(/synthetic-reflected-value/)).not.toBeInTheDocument();
  expect(input(TOKEN)).toHaveValue('');
  expect(chosen(TYPE)).toContain('cache.large');
  expect(write).toHaveBeenCalledTimes(1);
  fill(TOKEN, 'synthetic-cancelled-value');
  fireEvent.click(button('Cancel'));
  expect(router.state.location.pathname).toBe(DETAIL);
  await act(async () => router.navigate(MODIFY));
  await screen.findByText('Change a setting to save.');
  await choose(TOKEN_ACTION, 'ROTATE');
  expect(input(TOKEN)).toHaveValue('');
});

it('shows denial and scopes an unavailable modification to its visit', async () => {
  write
    .mockRejectedValueOnce(refused('AccessDenied', 'Modification policy denied', 403))
    .mockRejectedValueOnce(refused('NotImplemented', 'Modify is unavailable', 501));
  const { router } = await open();
  await choose(TYPE, 'cache.small');
  fireEvent.click(save());
  await screen.findByText(/Modification policy denied/);
  expect(save()).toBeEnabled();
  fireEvent.click(save());
  await screen.findByText('Not implemented by the emulator');
  expect(save()).toBeDisabled();
  expect(request()).toHaveLength(2);
  fireEvent.click(button('Cancel'));
  await act(async () => router.navigate(MODIFY));
  await screen.findByText('Change a setting to save.');
  await choose(TYPE, 'cache.small');
  expect(save()).toBeEnabled();
});

it.each([
  { responseId: 'another-cluster', response: { CacheCluster: { CacheClusterId: 'another-cluster' } } },
  { responseId: 'absent', response: {} },
])(
  'returns to the stored target and retains acceptance through failed or superseded reads ($responseId)',
  async ({ response }) => {
    write.mockResolvedValueOnce(response);
    const { router } = await open();
    await choose(VERSION, '1.7');
    await choose(PARAMETER, 'new-memcached');
    const older = deferred();
    read
      .mockRejectedValueOnce(refused('FollowUpReadFailed', 'Follow-up read failed'))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(
        reply({
          EngineVersion: '1.7.4',
          CacheParameterGroup: {
            CacheParameterGroupName: 'new-memcached',
            ParameterApplyStatus: 'pending-reboot',
            CacheNodeIdsToReboot: ['0001'],
          },
          CacheNodes: [{ ...NODES[0], ParameterGroupStatus: 'pending-reboot' }],
          PendingModifiedValues: { CacheNodeType: 'cache.small' },
        }),
      );
    fireEvent.click(save());
    await flash();
    expect(router.state.location.pathname).toBe(DETAIL);
    await screen.findByText('Follow-up read failed', { exact: false });
    expect(screen.queryByText(`Could not modify cache cluster ${ID}.`)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    fireEvent.click(button('Refresh'));
    await screen.findByText('1.7.4');
    expect(screen.getByText('cache.small')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nodes needing reboot' })).toBeInTheDocument();
    await act(async () => older.resolve(reply({ EngineVersion: 'obsolete-late-version' })));
    expect(screen.queryByText('obsolete-late-version')).not.toBeInTheDocument();
    await flash();
    expect(read.mock.calls.every(([input]) => input.CacheClusterId === ID)).toBe(true);
    expect(request()).toEqual([{ ...TARGET, EngineVersion: '1.7', CacheParameterGroupName: 'new-memcached' }]);
  },
);
