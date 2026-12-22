import { DescribeAvailabilityZonesCommand, DescribeSecurityGroupsCommand, EC2Client } from '@aws-sdk/client-ec2';
import {
  CreateCacheClusterCommand,
  DescribeCacheClustersCommand,
  DescribeCacheEngineVersionsCommand,
  DescribeCacheParameterGroupsCommand,
  DescribeCacheParametersCommand,
  DescribeCacheSubnetGroupsCommand,
  DescribeReplicationGroupsCommand,
  ElastiCacheClient,
  ListTagsForResourceCommand,
  type CacheCluster,
  type CreateCacheClusterCommandInput,
} from '@aws-sdk/client-elasticache';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { connected, FakeEngine, renderApp } from '../../../../../../test/home-test-kit';
import { CLUSTERS_PATH, CREATE_CLUSTER_PATH, CREATE_CLUSTER_TITLE, clusterPath } from '../paths';

await preloadArea(() => import('../../../index'));

type CacheCommand =
  | CreateCacheClusterCommand
  | DescribeCacheClustersCommand
  | DescribeCacheEngineVersionsCommand
  | DescribeCacheParameterGroupsCommand
  | DescribeCacheParametersCommand
  | DescribeCacheSubnetGroupsCommand
  | DescribeReplicationGroupsCommand
  | ListTagsForResourceCommand;

type Ec2Command = DescribeAvailabilityZonesCommand | DescribeSecurityGroupsCommand;
const cache = vi.fn<(command: CacheCommand, signal: AbortSignal) => Promise<unknown>>();
const ec2 = vi.fn<(command: Ec2Command, signal: AbortSignal) => Promise<unknown>>();
const create = vi.fn<(input: CreateCacheClusterCommandInput) => Promise<unknown>>();
const arn = 'arn:aws:elasticache:us-east-1:000000000000:cluster:demo';

const catalog = [
  engineVersion('memcached', '1.6', 'memcached1.6', 'Memcached'),
  engineVersion('memcached', '1.7', 'memcached1.6', 'Memcached'),
  engineVersion('redis', '7.0', 'redis7', 'Redis OSS'),
  engineVersion('redis', '7.2', 'redis7', 'Redis OSS'),
  engineVersion('valkey', '8.0', 'valkey8', 'Valkey'),
];

const customRedisGroup = 'custom  redis';

const parameters = [
  { CacheParameterGroupName: 'extra-redis', CacheParameterGroupFamily: 'redis7', Description: 'Custom Redis group' },
  { CacheParameterGroupName: customRedisGroup, CacheParameterGroupFamily: 'redis7' },
  { CacheParameterGroupName: 'default.redis7.cluster.on', CacheParameterGroupFamily: 'redis7' },
  { CacheParameterGroupName: 'memcached-settings', CacheParameterGroupFamily: 'memcached1.6' },
  { CacheParameterGroupName: 'valkey-settings', CacheParameterGroupFamily: 'valkey8' },
];

const east = {
  CacheSubnetGroupName: 'east-subnets',
  CacheSubnetGroupDescription: 'Two eastern zones',
  VpcId: 'vpc-east',
  SupportedNetworkTypes: ['ipv4', 'dual_stack'],
  Subnets: [{ SubnetAvailabilityZone: { Name: 'east-a' } }, { SubnetAvailabilityZone: { Name: 'east-b' } }],
};
const west = {
  CacheSubnetGroupName: 'west-subnets',
  VpcId: 'vpc-west',
  SupportedNetworkTypes: ['ipv6'],
  Subnets: [{ SubnetAvailabilityZone: { Name: 'east-b' } }],
};
const groups = [
  { GroupId: 'sg-east', GroupName: 'web', VpcId: 'vpc-east' },
  { GroupId: 'sg-more', GroupName: 'more', VpcId: 'vpc-east' },
  { GroupId: 'sg-west', GroupName: 'work', VpcId: 'vpc-west' },
];

function engineVersion(
  Engine: string,
  EngineVersion: string,
  CacheParameterGroupFamily: string,
  CacheEngineDescription: string,
) {
  return {
    Engine,
    EngineVersion,
    CacheParameterGroupFamily,
    CacheEngineDescription,
    CacheEngineVersionDescription: `${Engine} version ${EngineVersion}`,
  };
}

function held() {
  let resolve!: (value: unknown) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<unknown>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function clusterReply(CacheClusterId: string, fields: CacheCluster = {}) {
  return { $metadata: {}, CacheClusters: [{ CacheClusterId, ...fields }] };
}

function refusal(name: string, message: string, httpStatusCode = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode } };
}

async function cacheReply(command: CacheCommand) {
  if (command instanceof CreateCacheClusterCommand) return create(command.input);
  if (command instanceof DescribeCacheClustersCommand) {
    return command.input.CacheClusterId
      ? clusterReply(command.input.CacheClusterId, { ARN: arn, CacheClusterStatus: 'creating' })
      : { CacheClusters: [] };
  }
  if (command instanceof DescribeCacheEngineVersionsCommand) {
    return {
      CacheEngineVersions: catalog.filter(
        ({ Engine }) => command.input.Engine === undefined || Engine === command.input.Engine,
      ),
    };
  }
  if (command instanceof DescribeCacheParameterGroupsCommand) return { CacheParameterGroups: parameters };
  if (command instanceof DescribeCacheParametersCommand)
    return { Parameters: [{ ParameterName: 'cluster-enabled', ParameterValue: 'no' }] };
  if (command instanceof DescribeCacheSubnetGroupsCommand) return { CacheSubnetGroups: [east, west] };
  if (command instanceof DescribeReplicationGroupsCommand) {
    return {
      ReplicationGroups: [{ ReplicationGroupId: 'group', Status: 'available', MemberClusters: ['primary', 'replica'] }],
    };
  }
  return { TagList: [] };
}

async function ec2Reply(command: Ec2Command) {
  if (command instanceof DescribeAvailabilityZonesCommand) {
    return {
      AvailabilityZones: [
        { ZoneName: 'east-a', ZoneId: 'use1-az1', State: 'available' },
        { ZoneName: 'east-b', ZoneId: 'use1-az2', State: 'available' },
        { ZoneName: 'west-c', ZoneId: 'use1-az3', State: 'unavailable' },
      ],
    };
  }
  const vpc = command.input.Filters?.find(({ Name }) => Name === 'vpc-id')?.Values?.[0];
  return { SecurityGroups: groups.filter(({ VpcId }) => vpc === undefined || vpc === VpcId) };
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
  cache.mockReset().mockImplementation(cacheReply);
  ec2.mockReset().mockImplementation(ec2Reply);
  create.mockReset().mockImplementation((input) =>
    Promise.resolve({
      CacheCluster: { CacheClusterId: input.CacheClusterId?.toLowerCase() },
    }),
  );
  vi.spyOn(
    ElastiCacheClient.prototype as {
      send: (command: CacheCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => cache(command, abortSignal));
  vi.spyOn(
    EC2Client.prototype as {
      send: (command: Ec2Command, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => ec2(command, abortSignal));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const page = createWrapper(document.body);
const LABELS = {
  id: 'Cluster ID',
  type: 'Node type',
  count: 'Node count',
  version: 'Engine version',
  param: 'Parameter group - optional',
  subnet: 'Subnet group - optional',
  groups: 'Security groups - optional',
  network: 'Network type - optional',
  discovery: 'IP discovery - optional',
  mode: 'Availability zone mode - optional',
  encryption: 'Transit encryption - optional',
  token: 'Auth token - optional',
  port: 'Port - optional',
} as const;

function field(label: string) {
  const wrapper = page
    .findAllFormFields()
    .find((control) => control.findLabel()?.getElement().textContent?.trim() === label);
  if (wrapper === undefined) throw new Error(`No field labeled ${label}`);
  return wrapper;
}

function select(label: string) {
  const wrapper = createWrapper(field(label).getElement()).findSelect();
  if (wrapper === null) throw new Error(`No select labeled ${label}`);
  return wrapper;
}

function multi() {
  const wrapper = createWrapper(field(LABELS.groups).getElement()).findMultiselect();
  if (wrapper === null) throw new Error('No security groups multiselect');
  return wrapper;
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

async function chooseSecurity(value: string) {
  const control = multi();
  await act(async () => control.openDropdown());
  await waitFor(() => expect(control.findDropdown().findOptionByValue(value)).not.toBeNull());
  await act(async () => control.selectOptionByValue(value));
  await act(async () => control.closeDropdown());
}

function press(name = CREATE_CLUSTER_TITLE) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function open() {
  const app = renderApp(CREATE_CLUSTER_PATH);
  return screen.findByRole('heading', { level: 1, name: CREATE_CLUSTER_TITLE }).then(() => app);
}

async function required(engine = 'memcached', version = '1.6') {
  fill(LABELS.id, 'Demo');
  await choose('Engine', engine);
  await choose(LABELS.version, version);
  fill(LABELS.type, 'cache.t3.micro');
}

const nodeZone = (node: number) => `Availability zone for node ${String(node)}`;

it.each([false, true])('opens creation from the cache cluster list (populated: %s)', async (populated) => {
  if (populated) {
    cache.mockImplementation((command) =>
      command instanceof DescribeCacheClustersCommand ? Promise.resolve(clusterReply('existing')) : cacheReply(command),
    );
  }
  const { router } = renderApp(CLUSTERS_PATH);
  if (populated) await screen.findByRole('link', { name: 'existing' });
  else await screen.findByText('No cache clusters');
  const link = screen.getByRole('link', { name: CREATE_CLUSTER_TITLE });
  expect(link).toHaveAttribute('href', CREATE_CLUSTER_PATH);
  fireEvent.click(link);
  await screen.findByRole('heading', { level: 1, name: CREATE_CLUSTER_TITLE });
  expect(router.state.location.pathname).toBe(CREATE_CLUSTER_PATH);
});

it('opens directly with the applicable notice, navigation and defaults and cancels clean or reverted input', async () => {
  const { router } = await open();
  expect(
    page
      .findBreadcrumbGroup()
      ?.findBreadcrumbLinks()
      .map((entry) => entry.getElement().textContent),
  ).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters', CREATE_CLUSTER_TITLE]);
  expect(page.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  const notice = 'These cache clusters are in your local emulator';
  expect(await screen.findByText(notice)).toBeInTheDocument();
  press('Close the local emulator notice');
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  press('About the local emulator');
  expect(screen.getByText(notice)).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Standalone' })).toBeChecked();
  expect(chosen('Placement')).toContain('Automatic');
  expect(chosen(LABELS.network)).toContain('Use default');
  expect(chosen(LABELS.subnet)).toContain('None');
  expect(chosen(LABELS.version)).toContain('Choose engine first');
  expect(chosen(LABELS.param)).toContain('Choose engine version first');
  press('Cancel');
  expect(router.state.location.pathname).toBe(CLUSTERS_PATH);

  await act(() => router.navigate(CREATE_CLUSTER_PATH));
  fill(LABELS.id, 'reverted');
  fill(LABELS.id, '');
  press('Add tag');
  press('Remove');
  press('Cancel');
  expect(router.state.location.pathname).toBe(CLUSTERS_PATH);
  expect(create).not.toHaveBeenCalled();
});

it('asks before discarding an edited row or field and preserves it on Keep editing and Esc', async () => {
  const { router } = await open();
  press('Add tag');
  press('Cancel');
  let dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  fill(LABELS.id, 'keep-this');
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  act(() => cancel.focus());
  fireEvent.click(cancel);
  dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  const keep = within(dialog).getByRole('button', { name: 'Keep editing' });
  act(() => keep.focus());
  fireEvent.keyDown(keep, { key: 'Escape', code: 'Escape', keyCode: 27 });
  await waitFor(() => expect(cancel).toHaveFocus());
  expect(screen.queryByRole('dialog', { name: 'Discard what you entered?' })).not.toBeInTheDocument();
  expect(input(LABELS.id)).toHaveValue('keep-this');
  press('Cancel');
  dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  expect(router.state.location.pathname).toBe(CLUSTERS_PATH);
  expect(create).not.toHaveBeenCalled();
});

it('shows field constraints before submitting and refuses malformed or missing values without sending', async () => {
  await open();
  expect(field(LABELS.id).findConstraint()?.getElement()).toHaveTextContent('Use 1–50 letters, digits or hyphens.');
  press();
  expect(field(LABELS.id).findError()?.getElement()).toHaveTextContent('Enter cluster ID.');
  expect(field('Engine').findError()?.getElement()).toHaveTextContent('Choose engine.');
  expect(field(LABELS.version).findError()?.getElement()).toHaveTextContent('Choose engine version.');
  expect(field(LABELS.type).findError()?.getElement()).toHaveTextContent('Enter node type.');
  await required();
  const invalidIds = ['a-b_c', '3cluster', 'end-', 'double--hyphen', `a${'9'.repeat(50)}`, 'café'];
  for (const id of invalidIds) {
    fill(LABELS.id, id);
    press();
    expect(field(LABELS.id).findError()?.getElement()).toHaveTextContent('Start with a letter.');
  }
  fill(LABELS.id, `a${'9'.repeat(49)}`);
  expect(field(LABELS.count).findConstraint()?.getElement()).toHaveTextContent('Enter a whole number of at least 1.');
  expect(field(LABELS.port).findConstraint()?.getElement()).toHaveTextContent('Enter a whole number from 1 to 65535.');
  for (const [count, port] of [
    ['0', '0'],
    ['1.5', '65536'],
    ['-2', '1.25'],
  ] as const) {
    fill(LABELS.count, count);
    fill(LABELS.port, port);
    press();
    expect(field(LABELS.count).findError()?.getElement()).toHaveTextContent('Enter a whole number of at least 1.');
    expect(field(LABELS.port).findError()?.getElement()).toHaveTextContent('Enter a whole number from 1 to 65535.');
  }
  expect(create).not.toHaveBeenCalled();
  fill(LABELS.count, '1');
  fill(LABELS.port, '65535');
  press();
  await screen.findByText(`Creation requested for a${'9'.repeat(49)}.`);
  expect(create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ CacheClusterId: `a${'9'.repeat(49)}`, NumCacheNodes: 1, Port: 65535 }),
  );
});

it.each([
  { engine: 'memcached', version: '1.6', id: 'A' },
  { engine: 'redis', version: '7.0', id: 'Demo' },
  { engine: 'valkey', version: '8.0', id: 'Demo' },
])('sends only the minimum members for $engine with the listed version', async ({ engine, version, id }) => {
  const { router } = await open();
  await required(engine, version);
  fill(LABELS.id, id);
  expect(screen.getAllByText('Leave this setting out of the request.', { exact: false })).toHaveLength(1);
  expect(screen.getAllByText('Do not send a value.', { exact: false })).toHaveLength(1);
  expect(chosen(LABELS.param)).toBe('Use default');
  expect(chosen(LABELS.subnet)).toBe('None');
  press();
  await screen.findByText(`Creation requested for ${id.toLowerCase()}.`);
  expect(router.state.location.pathname).toBe(clusterPath(id.toLowerCase()));
  expect(create.mock.calls).toEqual([
    [
      {
        CacheClusterId: id,
        Engine: engine,
        EngineVersion: version,
        CacheNodeType: 'cache.t3.micro',
        NumCacheNodes: 1,
      },
    ],
  ]);
});

it('sends a singular preference in Redis and accepts port 1', async () => {
  await open();
  await required('redis', '7.0');
  await choose('Placement', 'single');
  await choose('Availability zone', 'east-b');
  fill(LABELS.port, '1');
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls[0]?.[0]).toEqual({
    CacheClusterId: 'Demo',
    Engine: 'redis',
    EngineVersion: '7.0',
    CacheNodeType: 'cache.t3.micro',
    NumCacheNodes: 1,
    PreferredAvailabilityZone: 'east-b',
    Port: 1,
  });
});

it('reads held choices on reopening and offers loading, empty, retry, and identifier details', async () => {
  const first = held();
  let visits = 0;
  cache.mockImplementation((command) => {
    if (!(command instanceof DescribeCacheSubnetGroupsCommand)) return cacheReply(command);
    visits += 1;
    if (visits === 1) return first.promise;
    if (visits === 2) return Promise.resolve({ CacheSubnetGroups: [] });
    if (visits === 3) return Promise.reject(refusal('ReadFailed', 'Subnet read refused'));
    return Promise.resolve({ CacheSubnetGroups: [east] });
  });
  await open();
  const control = select(LABELS.subnet);
  await act(async () => control.openDropdown());
  expect(await screen.findByText('Loading subnet groups')).toBeInTheDocument();
  await act(() => first.resolve({ CacheSubnetGroups: [west] }));
  await waitFor(() =>
    expect(control.findDropdown().findOptionByValue('west-subnets')?.getElement()).toHaveTextContent('vpc-west'),
  );
  await act(async () => control.closeDropdown());
  await act(async () => control.openDropdown());
  expect(await screen.findByText('No subnet groups available')).toBeInTheDocument();
  expect(control.findDropdown().findOptionByValue('west-subnets')).toBeNull();
  await act(async () => control.closeDropdown());
  await act(async () => control.openDropdown());
  expect(await screen.findByText(/ReadFailed: Subnet read refused/)).toBeInTheDocument();
  press('Retry');
  await waitFor(() =>
    expect(control.findDropdown().findOptionByValue('east-subnets')?.getElement()).toHaveTextContent(
      'Two eastern zones',
    ),
  );
  expect(control.findDropdown().findOptionByValue('east-subnets')?.getElement()).toHaveTextContent('vpc-east');
  expect(visits).toBe(4);
});

it('deduplicates the paged engine catalogue, follows version and family pages, and preserves compatible choices', async () => {
  cache.mockImplementation((command) => {
    if (command instanceof DescribeCacheEngineVersionsCommand && command.input.Engine === undefined) {
      return Promise.resolve(
        command.input.Marker === undefined
          ? { CacheEngineVersions: [catalog[0], catalog[1]], Marker: 'engines-more' }
          : { CacheEngineVersions: catalog.slice(2) },
      );
    }
    if (command instanceof DescribeCacheParameterGroupsCommand) {
      if (command.input.Marker === undefined)
        return Promise.resolve({ CacheParameterGroups: [parameters[3]], Marker: 'filtered-page' });
      if (command.input.Marker === 'filtered-page')
        return Promise.resolve({ CacheParameterGroups: [parameters[2]], Marker: 'matching-page' });
      return Promise.resolve({ CacheParameterGroups: parameters.slice(0, 2) });
    }
    return cacheReply(command);
  });
  await open();
  const engines = select('Engine');
  await act(async () => engines.openDropdown());
  await waitFor(() => expect(engines.findDropdown().findOptions()).toHaveLength(3));
  expect(engines.findDropdown().findOptionByValue('redis')?.getElement()).toHaveTextContent('Redis OSS');
  expect(engines.findDropdown().findOptionByValue('valkey')).not.toBeNull();
  await choose('Engine', 'redis');
  await choose(LABELS.version, '7.0');
  const versionCalls = cache.mock.calls.flatMap(([command]) =>
    command instanceof DescribeCacheEngineVersionsCommand ? [command.input] : [],
  );
  expect(versionCalls).toEqual([{}, { Marker: 'engines-more' }, { Engine: 'redis' }]);
  const groups = select(LABELS.param);
  await act(async () => groups.openDropdown());
  await waitFor(() =>
    expect(groups.findDropdown().findOptionByValue('extra-redis')?.getElement()).toHaveTextContent(
      'Custom Redis group',
    ),
  );
  expect(groups.findDropdown().findOptionByValue('extra-redis')?.getElement()).toHaveTextContent('redis7');
  expect(groups.findDropdown().findOptionByValue('memcached-settings')).toBeNull();
  expect(groups.findDropdown().findOptionByValue('default.redis7.cluster.on')).toBeNull();
  await choose(LABELS.param, 'extra-redis');
  await waitFor(() => expect(screen.getByRole('button', { name: CREATE_CLUSTER_TITLE })).toBeEnabled());
  await choose(LABELS.version, '7.2');
  expect(chosen(LABELS.param)).toContain('extra-redis');
  await choose('Engine', 'valkey');
  await waitFor(() => expect(chosen(LABELS.version)).toContain('Choose engine version'));
  await choose(LABELS.version, '8.0');
  expect(chosen(LABELS.param)).toContain('Use default');
});

it('validates a retained version against the current parent and ignores delayed old-parent results', async () => {
  const obsolete = held();
  const secondPage = held();
  cache.mockImplementation((command) => {
    if (!(command instanceof DescribeCacheEngineVersionsCommand)) return cacheReply(command);
    if (command.input.Engine === 'redis') return obsolete.promise;
    if (command.input.Engine === 'valkey') {
      return command.input.Marker === undefined
        ? Promise.resolve({ CacheEngineVersions: [], Marker: 'valkey-next' })
        : secondPage.promise;
    }
    return cacheReply(command);
  });
  await open();
  await required();
  await choose('Engine', 'redis');
  expect(await screen.findByText('Checking engine version')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: CREATE_CLUSTER_TITLE })).toBeDisabled();
  await choose('Engine', 'valkey');
  await waitFor(() =>
    expect(
      cache.mock.calls.some(
        ([command]) => command instanceof DescribeCacheEngineVersionsCommand && command.input.Marker === 'valkey-next',
      ),
    ).toBe(true),
  );
  await act(() => secondPage.resolve({ CacheEngineVersions: [engineVersion('valkey', '1.6', 'valkey8', 'Valkey')] }));
  await waitFor(() => expect(screen.getByRole('button', { name: CREATE_CLUSTER_TITLE })).toBeEnabled());
  await act(() => obsolete.resolve({ CacheEngineVersions: [] }));
  expect(
    cache.mock.calls.find(
      ([command]) => command instanceof DescribeCacheEngineVersionsCommand && command.input.Engine === 'redis',
    )?.[1].aborted,
  ).toBe(true);
  expect(chosen(LABELS.version)).toContain('1.6');
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ Engine: 'valkey', EngineVersion: '1.6', NumCacheNodes: 1 }),
  );
});

it('checks each selected Redis parameter group by name across pages and blocks failed, obsolete, and cluster-on decisions', async () => {
  const outdated = held();
  let retries = 0;
  cache.mockImplementation((command) => {
    if (!(command instanceof DescribeCacheParametersCommand)) return cacheReply(command);
    if (command.input.CacheParameterGroupName === 'extra-redis') return outdated.promise;
    if (command.input.Marker === undefined) return Promise.resolve({ Parameters: [], Marker: 'params-next' });
    retries += 1;
    if (retries === 1) return Promise.reject(refusal('ReadFailed', 'Temporary failure'));
    return Promise.resolve({ Parameters: [{ ParameterName: 'cluster-enabled', ParameterValue: 'yes' }] });
  });
  await open();
  await required('redis', '7.0');
  await choose(LABELS.param, 'extra-redis');
  expect(await screen.findByText('Checking parameter group')).toBeInTheDocument();
  press();
  expect(create).not.toHaveBeenCalled();
  await choose(LABELS.param, customRedisGroup);
  expect(
    await screen.findByText(String.raw`Could not check parameter group custom\u0020\u0020redis.`),
  ).toBeInTheDocument();
  await act(() => outdated.resolve({ Parameters: [{ ParameterName: 'cluster-enabled', ParameterValue: 'no' }] }));
  expect(screen.getByRole('button', { name: CREATE_CLUSTER_TITLE })).toBeDisabled();
  press('Retry');
  expect(await screen.findByText('Choose a parameter group with cluster mode off.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: CREATE_CLUSTER_TITLE })).toBeDisabled();
  expect(create).not.toHaveBeenCalled();
  expect(
    cache.mock.calls.flatMap(([command]) => (command instanceof DescribeCacheParametersCommand ? [command.input] : [])),
  ).toEqual([
    { CacheParameterGroupName: 'extra-redis' },
    { CacheParameterGroupName: customRedisGroup },
    { CacheParameterGroupName: customRedisGroup, Marker: 'params-next' },
    { CacheParameterGroupName: customRedisGroup },
    { CacheParameterGroupName: customRedisGroup, Marker: 'params-next' },
  ]);
  await choose(LABELS.param, '');
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty('CacheParameterGroupName');
});

it('constrains zones, network, discovery and same-VPC groups without losing compatible selections', async () => {
  await open();
  await required();
  await chooseSecurity('sg-east');
  const security = multi();
  await act(async () => security.openDropdown());
  await waitFor(() => expect(security.findDropdown().findOptionByValue('sg-west')?.isDisabled()).toBe(true));
  await act(async () => security.closeDropdown());
  await choose(LABELS.network, 'dual_stack');
  await choose(LABELS.discovery, 'ipv4');
  await choose('Placement', 'single');
  await choose('Availability zone', 'east-b');
  await choose(LABELS.subnet, 'east-subnets');
  expect(screen.getByRole('button', { name: 'Remove sg-east' })).toBeInTheDocument();
  expect(chosen('Availability zone')).toContain('east-b');
  const zone = select('Availability zone');
  await act(async () => zone.openDropdown());
  await waitFor(() =>
    expect(zone.findDropdown().findOptionByValue('east-a')?.getElement()).toHaveTextContent('use1-az1'),
  );
  expect(zone.findDropdown().findOptionByValue('east-a')?.getElement()).toHaveTextContent('available');
  expect(zone.findDropdown().findOptionByValue('west-c')).toBeNull();
  await act(async () => zone.closeDropdown());
  await chooseSecurity('sg-more');
  expect(
    ec2.mock.calls.some(
      ([command]) =>
        command instanceof DescribeSecurityGroupsCommand && command.input.Filters?.[0]?.Values?.[0] === 'vpc-east',
    ),
  ).toBe(true);

  await choose(LABELS.subnet, 'west-subnets');
  expect(screen.queryByRole('button', { name: 'Remove sg-east' })).not.toBeInTheDocument();
  expect(chosen('Availability zone')).toContain('east-b');
  expect(chosen(LABELS.network)).toContain('Use default');
  expect(chosen(LABELS.discovery)).toContain('Use default');
  await choose(LABELS.network, 'ipv6');
  const discovery = select(LABELS.discovery);
  await act(async () => discovery.openDropdown());
  expect(discovery.findDropdown().findOptionByValue('ipv4')).toBeNull();
  await act(async () => discovery.closeDropdown());
  await chooseSecurity('sg-west');
  await choose(LABELS.subnet, '');
  expect(screen.getByRole('button', { name: 'Remove sg-west' })).toBeInTheDocument();
  await choose('Availability zone', 'west-c');
  await choose(LABELS.subnet, 'east-subnets');
  expect(chosen('Availability zone')).toContain('Choose availability zone');
});

it('ignores late security groups for a previous subnet and permits unrelated input after an optional read fails', async () => {
  const stale = held();
  ec2.mockImplementation((command) => {
    if (!(command instanceof DescribeSecurityGroupsCommand)) return ec2Reply(command);
    const vpc = command.input.Filters?.[0]?.Values?.[0];
    if (vpc === 'vpc-east') return stale.promise;
    if (vpc === 'vpc-west') return Promise.reject(refusal('ReadFailed', 'Groups unavailable'));
    return ec2Reply(command);
  });
  await open();
  await required();
  await choose(LABELS.subnet, 'east-subnets');
  await act(async () => multi().openDropdown());
  expect(await screen.findByText('Loading security groups')).toBeInTheDocument();
  await act(async () => multi().closeDropdown());
  await choose(LABELS.subnet, 'west-subnets');
  await act(async () => multi().openDropdown());
  expect(await screen.findByText(/ReadFailed: Groups unavailable/)).toBeInTheDocument();
  await act(() => stale.resolve({ SecurityGroups: [groups[0]] }));
  expect(multi().findDropdown().findOptionByValue('sg-east')).toBeNull();
  await act(async () => multi().closeDropdown());
  fill(LABELS.port, '1234');
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls[0]?.[0]).toEqual(
    expect.objectContaining({ CacheSubnetGroupName: 'west-subnets', Port: 1234 }),
  );
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty('SecurityGroupIds');
});

it('requires each explicit node zone, prunes obsolete slots and drops Memcached-only placement when switching engines', async () => {
  await open();
  await required();
  fill(LABELS.count, '3');
  await choose('Placement', 'per-node');
  await choose(LABELS.mode, 'cross-az');
  await choose(nodeZone(1), 'east-a');
  await choose(nodeZone(2), 'east-a');
  press();
  expect(field(nodeZone(3)).findError()?.getElement()).toHaveTextContent('Choose one zone for each node.');
  expect(create).not.toHaveBeenCalled();
  await choose(nodeZone(3), 'east-b');
  fill(LABELS.count, '2');
  expect(screen.queryByText(nodeZone(3))).not.toBeInTheDocument();
  fill(LABELS.count, '3');
  expect(chosen(nodeZone(3))).toContain('Choose availability zone');
  fill(LABELS.count, '2');
  await choose('Engine', 'valkey');
  await choose(LABELS.version, '8.0');
  expect(screen.queryByText(LABELS.mode)).not.toBeInTheDocument();
  expect(screen.queryByText(nodeZone(1))).not.toBeInTheDocument();
  expect(chosen('Placement')).toContain('Automatic');
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls[0]?.[0]).toEqual({
    CacheClusterId: 'Demo',
    CacheNodeType: 'cache.t3.micro',
    Engine: 'valkey',
    EngineVersion: '8.0',
    NumCacheNodes: 1,
  });
});

it('sends Single zone mode and distinct ordered Per node zones together and keeps them after refusal', async () => {
  create.mockRejectedValueOnce(refusal('InvalidParameterCombination', 'The supplied placement was refused.'));
  await open();
  await required();
  fill(LABELS.count, '2');
  await choose('Placement', 'per-node');
  await choose(LABELS.mode, 'single-az');
  await choose(nodeZone(1), 'east-b');
  await choose(nodeZone(2), 'east-a');
  press();
  expect(await screen.findByText('Could not create cache cluster Demo.')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'InvalidParameterCombination: The supplied placement was refused.',
  );
  expect(create.mock.calls[0]?.[0]).toEqual({
    CacheClusterId: 'Demo',
    CacheNodeType: 'cache.t3.micro',
    Engine: 'memcached',
    EngineVersion: '1.6',
    NumCacheNodes: 2,
    AZMode: 'single-az',
    PreferredAvailabilityZones: ['east-b', 'east-a'],
  });
  expect(chosen(nodeZone(1))).toContain('east-b');
  expect(chosen(nodeZone(2))).toContain('east-a');
  expect(chosen(LABELS.mode)).toContain('Single zone');
});

it('submits full Memcached choices, explicit false, repeated zones, and ordered tags after correcting invalid rows', async () => {
  await open();
  await required();
  await choose(LABELS.param, 'memcached-settings');
  await choose(LABELS.subnet, 'east-subnets');
  await chooseSecurity('sg-east');
  await chooseSecurity('sg-more');
  await choose(LABELS.network, 'dual_stack');
  await choose(LABELS.discovery, 'ipv6');
  fill(LABELS.count, '2');
  await choose('Placement', 'per-node');
  await choose(LABELS.mode, 'cross-az');
  await choose(nodeZone(1), 'east-a');
  await choose(nodeZone(2), 'east-a');
  fill(LABELS.port, '11211');
  await choose(LABELS.encryption, 'disabled');
  const token = 'synthetic-token-value';
  fill(LABELS.token, token);
  press('Add tag');
  press('Add tag');
  press();
  expect(screen.getAllByText('Enter a key.')).toHaveLength(2);
  expect(create).not.toHaveBeenCalled();

  const keys = page.findAllFormFields().filter((item) => item.findLabel()?.getElement().textContent === 'Key');
  const values = page
    .findAllFormFields()
    .filter((item) => item.findLabel()?.getElement().textContent === 'Value - optional');
  const [firstKey, secondKey] = keys.flatMap((item) => [...item.getElement().querySelectorAll('input')]);
  const [firstValue] = values.flatMap((item) => [...item.getElement().querySelectorAll('input')]);
  if (firstKey === undefined || secondKey === undefined || firstValue === undefined)
    throw new Error('Tag fields missing');
  fireEvent.change(firstKey, { target: { value: 'owner' } });
  fireEvent.change(secondKey, { target: { value: 'owner' } });
  fireEvent.change(firstValue, { target: { value: 'local' } });
  press();
  expect(screen.getByText('This key is already used.')).toBeInTheDocument();
  expect(create).not.toHaveBeenCalled();
  fireEvent.change(secondKey, { target: { value: 'empty' } });
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls).toEqual([
    [
      {
        CacheClusterId: 'Demo',
        Engine: 'memcached',
        EngineVersion: '1.6',
        CacheNodeType: 'cache.t3.micro',
        NumCacheNodes: 2,
        AZMode: 'cross-az',
        PreferredAvailabilityZones: ['east-a', 'east-a'],
        CacheParameterGroupName: 'memcached-settings',
        CacheSubnetGroupName: 'east-subnets',
        SecurityGroupIds: ['sg-east', 'sg-more'],
        NetworkType: 'dual_stack',
        IpDiscovery: 'ipv6',
        Port: 11211,
        TransitEncryptionEnabled: false,
        AuthToken: token,
        Tags: [
          { Key: 'owner', Value: 'local' },
          { Key: 'empty', Value: '' },
        ],
      },
    ],
  ]);
  expect(cache.mock.calls.some(([command]) => command instanceof DescribeCacheParametersCommand)).toBe(false);
});

it('reads fresh paged membership choices and disables only the unavailable membership action', async () => {
  let current = 'group-original';
  cache.mockImplementation((command) => {
    if (!(command instanceof DescribeReplicationGroupsCommand)) return cacheReply(command);
    return Promise.resolve(
      command.input.Marker === undefined
        ? { ReplicationGroups: [{ ReplicationGroupId: current }], Marker: 'group-next' }
        : {
            ReplicationGroups: [
              { ReplicationGroupId: 'group-more', Status: 'available', MemberClusters: ['primary', 'replica'] },
            ],
          },
    );
  });
  create.mockRejectedValueOnce(refusal('NotImplemented', 'Membership unavailable', 501));
  await open();
  await required();
  fill(LABELS.token, 'abandoned-synthetic-token');
  press('Show token');
  fireEvent.click(screen.getByRole('radio', { name: 'Add to replication group' }));
  expect(screen.getByText('This asks CreateCacheCluster to add a member to the selected group.')).toBeInTheDocument();
  expect(screen.queryByText('Engine and nodes')).not.toBeInTheDocument();
  const group = select('Replication group');
  await act(async () => group.openDropdown());
  await waitFor(() => expect(group.findDropdown().findOptionByValue('group-original')).not.toBeNull());
  await act(async () => group.closeDropdown());
  current = 'group-external';
  await act(async () => group.openDropdown());
  await waitFor(() => expect(group.findDropdown().findOptionByValue('group-external')).not.toBeNull());
  expect(group.findDropdown().findOptionByValue('group-original')).toBeNull();
  press('Load more');
  await waitFor(() =>
    expect(group.findDropdown().findOptionByValue('group-more')?.getElement()).toHaveTextContent('available'),
  );
  expect(group.findDropdown().findOptionByValue('group-more')?.getElement()).toHaveTextContent('primary, replica');
  await choose('Replication group', 'group-more');
  press('Add to replication group');
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for CreateCacheCluster/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add to replication group' })).toBeDisabled();
  expect(create.mock.calls).toEqual([[{ CacheClusterId: 'Demo', ReplicationGroupId: 'group-more' }]]);

  fireEvent.click(screen.getByRole('radio', { name: 'Standalone' }));
  expect(input(LABELS.token)).toHaveAttribute('type', 'password');
  expect(input(LABELS.token)).toHaveValue('');
  expect(screen.queryByText('Not implemented by the emulator')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Add to replication group' }));
  expect(screen.getByRole('button', { name: 'Add to replication group' })).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', { name: 'Standalone' }));
  press();
  await screen.findByText('Creation requested for demo.');
  expect(create.mock.calls[1]?.[0]).toEqual({
    CacheClusterId: 'Demo',
    CacheNodeType: 'cache.t3.micro',
    Engine: 'memcached',
    EngineVersion: '1.6',
    NumCacheNodes: 1,
  });
});

it('clears a masked token on submission, redacts reflected refusals, and keeps normal input for correction', async () => {
  const response = held();
  const token = 'sYnThEtIc-NoT-a-Key';
  create
    .mockReturnValueOnce(response.promise)
    .mockRejectedValueOnce(refusal('InvalidParameterValue', 'Node type invalid.'));
  const { router } = await open();
  await required();
  fill(LABELS.token, token);
  expect(input(LABELS.token)).toHaveAttribute('type', 'password');
  press('Show token');
  expect(input(LABELS.token)).toHaveAttribute('type', 'text');
  press('Hide token');
  expect(input(LABELS.token)).toHaveAttribute('type', 'password');
  press();
  press();
  expect(input(LABELS.token)).toHaveValue('');
  expect(create).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe(CREATE_CLUSTER_PATH);
  expect(router.state.location.search).toBe('');
  expect(router.state.location.state).toBeNull();
  await act(() => response.reject(refusal('CacheClusterAlreadyExists', `Reflected attempt with ${token}.`)));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'CacheClusterAlreadyExists: Reflected attempt with [redacted].',
  );
  expect(document.body).not.toHaveTextContent(token);
  expect(input(LABELS.id)).toHaveValue('Demo');
  expect(input(LABELS.type)).toHaveValue('cache.t3.micro');
  fill(LABELS.id, 'Corrected');
  press();
  expect(await screen.findByRole('alert')).toHaveTextContent('InvalidParameterValue: Node type invalid.');
  expect(input(LABELS.id)).toHaveValue('Corrected');
  fill(LABELS.type, 'cache.m5.large');
  press();
  await screen.findByText('Creation requested for corrected.');
  expect(create.mock.calls).toHaveLength(3);
  expect(create.mock.calls[0]?.[0]).toHaveProperty('AuthToken', token);
  expect(create.mock.calls[1]?.[0]).not.toHaveProperty('AuthToken');
});

it('announces acceptance at the returned ID through late list, detail, and reversed tag refreshes', async () => {
  const listing = held();
  const oldTags = held();
  const newDetail = held();
  let detailReads = 0;
  let tagReads = 0;
  cache.mockImplementation((command) => {
    if (command instanceof DescribeCacheClustersCommand) {
      if (command.input.CacheClusterId === undefined) return listing.promise;
      detailReads += 1;
      return detailReads === 1
        ? Promise.resolve(clusterReply('demo', { ARN: arn, CacheClusterStatus: 'creating' }))
        : newDetail.promise;
    }
    if (command instanceof ListTagsForResourceCommand) {
      tagReads += 1;
      return tagReads === 1 ? oldTags.promise : Promise.resolve({ TagList: [{ Key: 'fresh', Value: 'current' }] });
    }
    return cacheReply(command);
  });
  const { router } = renderApp(CLUSTERS_PATH);
  await screen.findByText('Loading cache clusters');
  fireEvent.click(screen.getByRole('link', { name: CREATE_CLUSTER_TITLE }));
  await screen.findByRole('heading', { level: 1, name: CREATE_CLUSTER_TITLE });
  await required();
  press();
  expect(await screen.findByText('Creation requested for demo.')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(clusterPath('demo'));
  expect(await screen.findByText('Refresh to check the cluster status.')).toBeInTheDocument();
  expect(screen.getByText('creating')).toBeInTheDocument();
  await waitFor(() => expect(tagReads).toBe(1));
  press('Refresh');
  await waitFor(() => {
    expect(detailReads).toBe(2);
    expect(tagReads).toBe(2);
  });
  await act(() => {
    listing.resolve(clusterReply('stale-list'));
    newDetail.resolve(clusterReply('demo', { ARN: arn, CacheClusterStatus: 'available' }));
  });
  await screen.findByText('current');
  await act(() => oldTags.resolve({ TagList: [{ Key: 'obsolete-tag', Value: 'old' }] }));
  expect(screen.queryByText('obsolete-tag')).not.toBeInTheDocument();
  expect(screen.queryByText('stale-list')).not.toBeInTheDocument();
  expect(screen.getByText('Creation requested for demo.')).toBeInTheDocument();
  expect(
    cache.mock.calls.flatMap(([command]) => (command instanceof DescribeCacheClustersCommand ? [command.input] : [])),
  ).toEqual([
    { MaxRecords: 20 },
    { CacheClusterId: 'demo', ShowCacheNodeInfo: true },
    { CacheClusterId: 'demo', ShowCacheNodeInfo: true },
  ]);
});

it.each([
  { response: { CacheCluster: { CacheClusterId: 'demo' } }, target: 'demo' },
  { response: { CacheCluster: { CacheClusterId: 'service-assigned' } }, target: 'service-assigned' },
  { response: { CacheCluster: { CacheClusterId: '' } }, target: 'Demo' },
  { response: { CacheCluster: {} }, target: 'Demo' },
  { response: {}, target: 'Demo' },
])('keeps the accepted write for $target visible when its detail cannot be read', async ({ response, target }) => {
  create.mockResolvedValueOnce(response);
  cache.mockImplementation((command) =>
    command instanceof DescribeCacheClustersCommand
      ? Promise.reject(refusal('ReadFailed', 'Could not read the stored result.'))
      : cacheReply(command),
  );
  const { router } = await open();
  await required();
  press();

  expect(await screen.findByRole('alert')).toHaveTextContent(`Could not load cache cluster ${target}.`);
  expect(screen.getByText(`Creation requested for ${target}.`)).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(clusterPath(target));
  expect(screen.queryByRole('button', { name: CREATE_CLUSTER_TITLE })).not.toBeInTheDocument();
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ CacheClusterId: 'Demo' }));
  expect(
    cache.mock.calls.flatMap(([command]) => (command instanceof DescribeCacheClustersCommand ? [command.input] : [])),
  ).toEqual([{ CacheClusterId: target, ShowCacheNodeInfo: true }]);
});
