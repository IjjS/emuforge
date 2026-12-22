import {
  DescribeCacheClustersCommand,
  ElastiCacheClient,
  ListTagsForResourceCommand,
  type CacheCluster,
  type DescribeCacheClustersCommandOutput,
  type ListTagsForResourceCommandOutput,
} from '@aws-sdk/client-elasticache';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { preloadArea } from '../../../../../test/area-preload';
import { connected, emulatorDown, FakeEngine, renderApp } from '../../../../../test/home-test-kit';
import { ELASTICACHE_PATH, CLUSTERS_PATH } from './paths';

await preloadArea(() => import('../../index'));

const list =
  vi.fn<
    (input: DescribeCacheClustersCommand['input'], signal: AbortSignal) => Promise<DescribeCacheClustersCommandOutput>
  >();
const tags =
  vi.fn<
    (input: ListTagsForResourceCommand['input'], signal: AbortSignal) => Promise<ListTagsForResourceCommandOutput>
  >();
const operation = 'DescribeCacheClusters';
const arn = 'arn:aws:elasticache:us-east-1:000000000000:cluster:demo';

const entryRows = [
  ['Cache clusters', 'cache-clusters', 'DescribeCacheClusters'],
  ['Cache parameter groups', 'cache-parameter-groups', 'DescribeCacheParameterGroups'],
  ['Cache subnet groups', 'cache-subnet-groups', 'DescribeCacheSubnetGroups'],
  ['Global replication groups', 'global-replication-groups', 'DescribeGlobalReplicationGroups'],
  ['Replication groups', 'replication-groups', 'DescribeReplicationGroups'],
  ['Reserved cache nodes', 'reserved-cache-nodes', 'DescribeReservedCacheNodes'],
  ['Serverless cache snapshots', 'serverless-cache-snapshots', 'DescribeServerlessCacheSnapshots'],
  ['Serverless caches', 'serverless-caches', 'DescribeServerlessCaches'],
  ['Snapshots', 'snapshots', 'DescribeSnapshots'],
  ['User groups', 'user-groups', 'DescribeUserGroups'],
  ['Users', 'users', 'DescribeUsers'],
] as const;

let engine: FakeEngine;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  engine = new FakeEngine();
  engine.healthAnswers = [connected()];
  vi.stubGlobal('fetch', engine.fetch);
  list.mockReset();
  tags.mockReset().mockResolvedValue({ $metadata: {} });
  type ReadCommand = DescribeCacheClustersCommand | ListTagsForResourceCommand;
  vi.spyOn(
    ElastiCacheClient.prototype as {
      send: (command: ReadCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) =>
    command instanceof DescribeCacheClustersCommand
      ? list(command.input, abortSignal)
      : tags(command.input, abortSignal),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function page(CacheClusters: CacheCluster[] = [], Marker?: string): DescribeCacheClustersCommandOutput {
  return { $metadata: {}, CacheClusters, Marker };
}

function cluster(CacheClusterId: string, fields: CacheCluster = {}) {
  return page([{ CacheClusterId, ...fields }]);
}

function detail(id: string) {
  return `${CLUSTERS_PATH}/cluster/${encodeURIComponent(id)}`;
}

function hold<T>() {
  let resolve!: (value: T) => void;
  const pending = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function listInputs() {
  return list.mock.calls.map(([input]) => input);
}

function tagInputs() {
  return tags.mock.calls.map(([input]) => input);
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function fieldValue(label: string) {
  return screen.getByText(label, { selector: 'dt > div' }).closest('dt')?.nextElementSibling;
}

function crumbs() {
  return createWrapper()
    .findBreadcrumbGroup()
    ?.findBreadcrumbLinks()
    .map((link) => link.getElement().textContent);
}

function lineOnly() {
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'About the local emulator' })).not.toBeInTheDocument();
  expect(list).not.toHaveBeenCalled();
  expect(tags).not.toHaveBeenCalled();
}

it('opens the ElastiCache landing with the introduction and the ordered resource kinds', async () => {
  renderApp(ELASTICACHE_PATH);
  const content = within(await screen.findByRole('region', { name: 'Amazon ElastiCache' }));
  expect(content.getByRole('heading', { level: 1, name: 'Amazon ElastiCache' })).toBeInTheDocument();
  expect(content.getByText('Inspect cache clusters, configure their nodes and manage their tags.')).toBeInTheDocument();
  expect(content.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual(
    entryRows.map(([label, segment]) => [label, `${ELASTICACHE_PATH}/${segment}`]),
  );
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache']);
  expect(createWrapper().findSideNavigation()?.findHeaderLink()?.getElement()).toHaveAttribute('aria-current', 'page');
  lineOnly();
});

it.each(entryRows.slice(1))('opens the unbuilt %s entry with its list operation', async (label, segment, listedBy) => {
  const path = `${ELASTICACHE_PATH}/${segment}`;
  renderApp(path);
  const content = within(await screen.findByRole('region', { name: label }));
  expect(content.getByRole('heading', { level: 1, name: label })).toBeInTheDocument();
  expect(content.getByText(listedBy)).toBeInTheDocument();
  expect(content.getByRole('link', { name: 'Go to ElastiCache' })).toHaveAttribute('href', ELASTICACHE_PATH);
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache', label]);
  const current = createWrapper().findSideNavigation()?.findActiveLink()?.getElement();
  expect(current).toHaveAccessibleDescription('No screen yet');
  expect(current).toHaveAttribute('href', path);
  lineOnly();
});

it('navigates from the list to an encoded cluster ID and restores the dismissed resource notice', async () => {
  const id = 'west/blue%2F';
  list.mockResolvedValue(cluster(id));
  renderApp(CLUSTERS_PATH);
  await screen.findByRole('heading', { level: 1, name: 'Cache clusters' });
  const notice = 'These cache clusters are in your local emulator';
  expect(await screen.findByText(notice)).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters']);
  press('Close the local emulator notice');
  const link = await screen.findByRole('link', { name: id });
  expect(createWrapper().findPagination()).toBeNull();
  expect(link).toHaveAttribute('href', `${CLUSTERS_PATH}/cluster/west%2Fblue%252F`);
  fireEvent.click(link);
  await screen.findByRole('heading', { level: 1, name: id });
  await waitFor(() =>
    expect(listInputs()).toEqual([{ MaxRecords: 20 }, { CacheClusterId: id, ShowCacheNodeInfo: true }]),
  );
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters', id]);
  expect(createWrapper().findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.getByText('Local emulator, not AWS')).toBeInTheDocument();
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'About the local emulator' })).toHaveAttribute('aria-expanded', 'false');
  press('About the local emulator');
  expect(screen.getByText(notice)).toBeInTheDocument();
});

it('opens a cluster named create at its detail route', async () => {
  list.mockResolvedValue(cluster('create'));
  renderApp(detail('create'));
  await screen.findByRole('heading', { name: 'Configuration' });
  expect(screen.getByRole('heading', { level: 1, name: 'create' })).toBeInTheDocument();
  expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters', 'create']);
  expect(listInputs()).toEqual([{ CacheClusterId: 'create', ShowCacheNodeInfo: true }]);
  expect(tags).not.toHaveBeenCalled();
});

it('uses the stored ID in the heading, location and breadcrumb of a case-insensitive direct lookup', async () => {
  list.mockResolvedValue(cluster('demo'));
  const { router } = renderApp(detail('DEMO'));
  await waitFor(() => expect(router.state.location.pathname).toBe(detail('demo')));
  await screen.findByRole('heading', { name: 'Configuration' });
  expect(screen.getByRole('heading', { level: 1, name: 'demo' })).toBeInTheDocument();
  await waitFor(() => expect(crumbs()).toEqual(['EmuForge', 'AWS', 'ElastiCache', 'Cache clusters', 'demo']));
});

it('shows all list columns on unfiltered marker pages and reads the previous page again', async () => {
  const first = hold<DescribeCacheClustersCommandOutput>();
  const marker = ' opaque+/1= ';
  list
    .mockReturnValueOnce(first.pending)
    .mockResolvedValueOnce(cluster('standalone'))
    .mockResolvedValueOnce(cluster('first-again'));
  renderApp(CLUSTERS_PATH);
  expect(await screen.findByText('Loading cache clusters')).toBeInTheDocument();
  await act(() =>
    first.resolve(
      page(
        [
          {
            CacheClusterId: 'member-001',
            CacheClusterStatus: 'available',
            Engine: 'redis',
            EngineVersion: '7.0.7',
            CacheNodeType: 'cache.t3.micro',
            NumCacheNodes: 1,
            ReplicationGroupId: 'member-group',
          },
        ],
        marker,
      ),
    ),
  );
  const row = await screen.findByRole('row', { name: /member-001/ });
  expect(
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['available', 'redis', '7.0.7', 'cache.t3.micro', '1', 'member-group']);
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent?.trim())).toEqual([
    'Cluster ID',
    'Status',
    'Engine',
    'Engine version',
    'Node type',
    'Nodes',
    'Replication group',
  ]);
  press('Next page');
  await screen.findByRole('link', { name: 'standalone' });
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
  press('Previous page');
  await screen.findByRole('link', { name: 'first-again' });
  expect(listInputs()).toEqual([{ MaxRecords: 20 }, { MaxRecords: 20, Marker: marker }, { MaxRecords: 20 }]);
});

it('refreshes from the first page and ignores an outstanding later page', async () => {
  const later = hold<DescribeCacheClustersCommandOutput>();
  list
    .mockResolvedValueOnce(page([{ CacheClusterId: 'first' }], 'next'))
    .mockReturnValueOnce(later.pending)
    .mockResolvedValueOnce(page());
  renderApp(CLUSTERS_PATH);
  await screen.findByRole('link', { name: 'first' });
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  press('Refresh');
  expect(await screen.findByText('No cache clusters')).toBeInTheDocument();
  expect(screen.getByText('Create a cache cluster to see its nodes and settings here.')).toBeInTheDocument();
  await act(() => later.resolve(page([{ CacheClusterId: 'obsolete' }], 'stale-marker')));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(screen.queryByRole('link', { name: 'obsolete' })).not.toBeInTheDocument();
  expect(createWrapper().findPagination()).toBeNull();
  expect(listInputs()).toEqual([{ MaxRecords: 20 }, { MaxRecords: 20, Marker: 'next' }, { MaxRecords: 20 }]);
});

it('renders the current cluster, nested pending values and actual nodes with copyable identifiers and addresses', async () => {
  list.mockResolvedValue(
    cluster('demo', {
      ARN: arn,
      CacheClusterStatus: 'available',
      CacheClusterCreateTime: new Date('2026-12-11T14:00:00Z'),
      Engine: 'memcached',
      EngineVersion: '1.6.22',
      CacheNodeType: 'cache.t3.micro',
      NumCacheNodes: 2,
      ReplicationGroupId: 'group-1',
      ConfigurationEndpoint: { Address: 'cache.demo.test', Port: 11211 },
      PreferredAvailabilityZone: 'us-east-1a',
      CacheSubnetGroupName: 'demo-subnet',
      SecurityGroups: [{ SecurityGroupId: 'sg-123', Status: 'active' }],
      NetworkType: 'dual_stack',
      IpDiscovery: 'ipv6',
      TransitEncryptionEnabled: false,
      TransitEncryptionMode: 'preferred',
      AtRestEncryptionEnabled: true,
      AuthTokenEnabled: false,
      AuthTokenLastModifiedDate: new Date('2026-12-13T14:00:00Z'),
      CacheParameterGroup: {
        CacheParameterGroupName: 'custom-params',
        ParameterApplyStatus: 'pending-reboot',
        CacheNodeIdsToReboot: ['0001', '0002'],
      },
      PendingModifiedValues: {
        NumCacheNodes: 1,
        CacheNodeIdsToRemove: ['0001', '0002'],
        EngineVersion: '1.6.25',
        CacheNodeType: 'cache.m5.large',
        AuthTokenStatus: 'ROTATING',
        TransitEncryptionEnabled: false,
        TransitEncryptionMode: 'required',
        ScaleConfig: { ScalePercentage: 50, ScaleIntervalMinutes: 5 },
        LogDeliveryConfigurations: [
          {
            LogType: 'slow-log',
            LogFormat: 'json',
            DestinationType: 'cloudwatch-logs',
            DestinationDetails: { CloudWatchLogsDetails: { LogGroup: 'cache-logs' } },
          },
          {
            LogType: 'engine-log',
            LogFormat: 'text',
            DestinationType: 'kinesis-firehose',
            DestinationDetails: { KinesisFirehoseDetails: { DeliveryStream: 'cache-stream' } },
          },
        ],
      },
      CacheNodes: [
        {
          CacheNodeId: '0001',
          CacheNodeStatus: 'available',
          CustomerAvailabilityZone: 'us-east-1b',
          Endpoint: { Address: 'node.demo.test', Port: 11212 },
          ParameterGroupStatus: 'in-sync',
        },
      ],
    }),
  );
  renderApp(detail('demo'));
  const content = within(await screen.findByRole('region', { name: 'demo' }));
  expect(await content.findByRole('heading', { name: 'Configuration' })).toBeInTheDocument();
  expect(listInputs()).toEqual([{ CacheClusterId: 'demo', ShowCacheNodeInfo: true }]);
  for (const copy of [
    'Cluster ID',
    'ARN',
    'Replication group',
    'Configuration endpoint',
    'Subnet group',
    'Security group ID',
    'Parameter group',
    'Node endpoint',
  ]) {
    expect(content.getByRole('button', { name: `Copy ${copy}` })).toBeInTheDocument();
  }
  expect(content.getAllByRole('button', { name: 'Copy Node needing reboot' })).toHaveLength(2);
  const clusterTable = content.getByRole('table', { name: 'Security groups' });
  expect(within(clusterTable).getByRole('row', { name: /sg-123.*active/ })).toBeInTheDocument();
  for (const value of [
    '1.6.22',
    'memcached',
    'cache.t3.micro',
    'group-1',
    'cache.demo.test',
    '11211',
    'us-east-1a',
    'demo-subnet',
    'dual_stack',
    'ipv6',
    'preferred',
    'custom-params',
    'pending-reboot',
    '0001, 0002',
    '1.6.25',
    'cache.m5.large',
    'ROTATING',
    'required',
    '50',
    '5',
  ])
    expect(content.getByText(value)).toBeInTheDocument();
  expect(fieldValue('Created')).toHaveTextContent(/December 11, 2026/);
  expect(fieldValue('Auth token last changed')).toHaveTextContent(/December 13, 2026/);
  expect(content.getAllByText('Disabled')).toHaveLength(3);
  expect(fieldValue('At-rest encryption')).toHaveTextContent(/^Enabled$/);
  expect(content.getByRole('table', { name: 'Pending log delivery' })).toHaveTextContent(
    /slow-log.*json.*cloudwatch-logs.*cache-logs.*engine-log.*text.*kinesis-firehose.*cache-stream/,
  );
  expect(content.getByRole('table', { name: 'Cache nodes' })).toHaveTextContent(
    /0001.*available.*us-east-1b.*node.demo.test.*11212.*in-sync/,
  );
  expect(content.queryByRole('link', { name: /cache\.demo\.test|node\.demo\.test/ })).not.toBeInTheDocument();
  await waitFor(() => expect(tagInputs()).toEqual([{ ResourceName: arn }]));
});

it.each(['creating', 'deleting'])('shows %s without inventing nodes, a type, or a port', async (status) => {
  list.mockResolvedValue(
    cluster('demo', {
      CacheClusterStatus: status,
      NumCacheNodes: 2,
      ConfigurationEndpoint: { Address: 'cache.demo.test' },
      CacheParameterGroup: status === 'creating' ? { CacheNodeIdsToReboot: [] } : undefined,
    }),
  );
  renderApp(detail('demo'));
  expect(await screen.findByText('Refresh to check the cluster status.')).toBeInTheDocument();
  expect(screen.getByText(status)).toBeInTheDocument();
  expect(screen.getByText('No nodes reported')).toBeInTheDocument();
  expect(within(screen.getByRole('table', { name: 'Cache nodes' })).queryAllByRole('rowheader')).toHaveLength(0);
  for (const label of ['Node type', 'Configuration port', 'Auth token enabled']) {
    expect(fieldValue(label)).toHaveTextContent(/^-$/);
  }
  const rebootList = screen.getByRole('heading', { name: 'Nodes needing reboot' }).parentElement?.nextElementSibling;
  expect(rebootList).toHaveTextContent(status === 'creating' ? /^None$/ : /^-$/);
  expect(screen.getByText('Tags are unavailable because the cluster has no ARN.')).toBeInTheDocument();
  expect(tags).not.toHaveBeenCalled();
});

it('loads tags separately, preserves duplicate and literal values, and rereads both on Refresh', async () => {
  const reply = hold<ListTagsForResourceCommandOutput>();
  list.mockResolvedValue(cluster('demo', { ARN: arn }));
  tags.mockReturnValueOnce(reply.pending).mockResolvedValueOnce({ $metadata: {}, TagList: [] });
  renderApp(detail('demo'));
  expect(await screen.findByText('Loading tags')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Configuration' })).toBeInTheDocument();
  await act(() =>
    reply.resolve({
      $metadata: {},
      TagList: [
        { Key: 'note', Value: '<img src=x onerror=alert(1)>' },
        { Key: 'note', Value: '' },
      ],
    }),
  );
  const firstValue = await screen.findByText('<img src=x onerror=alert(1)>');
  const tagTable = within(screen.getByRole('table', { name: 'Tags' }));
  expect(tagTable.getAllByText('note')).toHaveLength(2);
  expect(tagTable.getAllByRole('row', { name: /note/ }).map((row) => row.textContent)).toEqual([
    'note<img src=x onerror=alert(1)>',
    'note',
  ]);
  expect(firstValue.querySelector('img')).toBeNull();
  press('Refresh');
  expect(await screen.findByText('No tags')).toBeInTheDocument();
  expect(listInputs()).toEqual([
    { CacheClusterId: 'demo', ShowCacheNodeInfo: true },
    { CacheClusterId: 'demo', ShowCacheNodeInfo: true },
  ]);
  expect(tagInputs()).toEqual([{ ResourceName: arn }, { ResourceName: arn }]);
});

it('keeps the cluster visible after a tag failure and retries only tags for the same ARN', async () => {
  list.mockResolvedValue(cluster('demo', { ARN: arn, EngineVersion: '7.0.7' }));
  tags
    .mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'ListTagsForResource',
        code: 'TagError',
        message: 'Tag read failed',
      }),
    )
    .mockResolvedValueOnce({ $metadata: {}, TagList: [{ Key: 'owner', Value: 'local' }] });
  renderApp(detail('demo'));
  expect(await screen.findByText('Could not load tags.')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('TagError: Tag read failed');
  expect(screen.getByText('7.0.7')).toBeInTheDocument();
  press('Retry');
  expect(await screen.findByText('owner')).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(1);
  expect(tagInputs()).toEqual([{ ResourceName: arn }, { ResourceName: arn }]);
});

it('ignores superseded detail and tag responses, including when the latest cluster has no ARN', async () => {
  const oldDetail = hold<DescribeCacheClustersCommandOutput>();
  const oldTags = hold<ListTagsForResourceCommandOutput>();
  const secondArn = 'arn:aws:elasticache:us-east-1:000000000000:cluster:second';
  const thirdArn = 'arn:aws:elasticache:us-east-1:000000000000:cluster:third';
  list
    .mockReturnValueOnce(oldDetail.pending)
    .mockResolvedValueOnce(cluster('second', { ARN: secondArn, EngineVersion: '7.2.4' }))
    .mockResolvedValueOnce(cluster('third', { ARN: thirdArn, EngineVersion: '8.0.1' }))
    .mockResolvedValueOnce(cluster('fourth', { EngineVersion: '6.0.5' }));
  tags
    .mockReturnValueOnce(oldTags.pending)
    .mockResolvedValueOnce({ $metadata: {}, TagList: [{ Key: 'current', Value: 'third tag' }] });
  const { router } = renderApp(detail('first'));
  await screen.findByText('Loading cache cluster');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await act(() => router.navigate(detail('second')));
  await screen.findByText('Loading tags');
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(1));
  await act(() => router.navigate(detail('third')));
  expect(await screen.findByText('third tag')).toBeInTheDocument();
  await act(() => {
    oldDetail.resolve(cluster('first', { ARN: arn, EngineVersion: 'old detail' }));
    oldTags.resolve({ $metadata: {}, TagList: [{ Key: 'obsolete', Value: 'old tag' }] });
  });
  expect(list.mock.calls[0]?.[1].aborted).toBe(true);
  expect(tags.mock.calls[0]?.[1].aborted).toBe(true);
  expect(screen.queryByText('old detail')).not.toBeInTheDocument();
  expect(screen.queryByText('old tag')).not.toBeInTheDocument();
  expect(screen.queryByText('7.2.4')).not.toBeInTheDocument();
  expect(screen.getByText('8.0.1')).toBeInTheDocument();
  await act(() => router.navigate(detail('fourth')));
  expect(await screen.findByText('6.0.5')).toBeInTheDocument();
  expect(screen.queryByText('third tag')).not.toBeInTheDocument();
  expect(tagInputs()).toEqual([{ ResourceName: secondArn }, { ResourceName: thirdArn }]);
});

it('reports a missing cluster with a return to the list', async () => {
  list.mockRejectedValueOnce({ name: 'CacheClusterNotFound', $fault: 'client', $metadata: { httpStatusCode: 404 } });
  renderApp(detail('absent'));
  expect(await screen.findByRole('link', { name: 'Back to cache clusters' })).toHaveAttribute('href', CLUSTERS_PATH);
  expect(screen.getByRole('region', { name: 'absent' })).toHaveTextContent('Cache cluster absent was not found.');
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  expect(tags).not.toHaveBeenCalled();
});

describe.each([
  { label: 'list', path: CLUSTERS_PATH },
  { label: 'detail', path: detail('demo') },
])('$label read errors', ({ path }) => {
  const onList = path === CLUSTERS_PATH;
  const recoveryAnswer = onList ? cluster('restored') : cluster('demo', { EngineVersion: 'restored' });
  const restored = () => (onList ? screen.findByRole('link', { name: 'restored' }) : screen.findByText('restored'));

  const failures: { failure: RequestFailure; text: string }[] = [
    {
      failure: { kind: 'access-denied', operation, message: 'The policy refused this read.' },
      text: 'DescribeCacheClusters was refused: The policy refused this read.',
    },
    {
      failure: { kind: 'engine-did-not-answer', operation },
      text: 'The EmuForge engine at',
    },
    {
      failure: { kind: 'emulator-did-not-answer', operation, message: 'The emulator connection timed out.' },
      text: 'The emulator did not answer',
    },
    {
      failure: { kind: 'other', operation, code: 'HTTP 503', message: 'Temporarily unavailable.' },
      text: 'HTTP 503: Temporarily unavailable.',
    },
  ];

  it.each(failures)('shows $failure.kind and retries without treating it as absence', async ({ failure, text }) => {
    list.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(recoveryAnswer);
    renderApp(path);
    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent(text);
    if (failure.kind === 'other') {
      expect(error).toHaveTextContent(onList ? 'Could not load cache clusters.' : 'Could not load cache cluster demo.');
    }
    expect(screen.queryByRole('link', { name: 'Back to cache clusters' })).not.toBeInTheDocument();
    expect(screen.queryByText('No cache clusters')).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
    fireEvent.click(within(error).getByRole('button', { name: 'Retry' }));
    expect(await restored()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows when the emulator is disconnected and links to connection status', async () => {
    engine.healthAnswers = [emulatorDown('not_started')];
    list.mockRejectedValueOnce(
      new RequestError({ kind: 'emulator-did-not-answer', operation, message: 'Not started' }),
    );
    renderApp(path);
    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent(/Not started on port/);
    expect(within(error).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('shows when the engine is disconnected and links to connection status', async () => {
    engine.healthAnswers = [{ network: true }];
    list.mockRejectedValueOnce(new RequestError({ kind: 'engine-did-not-answer', operation }));
    renderApp(path);
    const error = await screen.findByRole('alert');
    expect(error).toHaveTextContent(/The EmuForge engine at .* is not answering/);
    expect(within(error).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('names the unavailable operation after a 501', async () => {
    list.mockRejectedValueOnce({ name: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
    renderApp(path);
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/501 Not Implemented for DescribeCacheClusters/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.queryByRole('link', { name: 'Back to cache clusters' })).not.toBeInTheDocument();
  });

  it('drops previous success when Refresh fails', async () => {
    list
      .mockResolvedValueOnce(recoveryAnswer)
      .mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'Error' }));
    renderApp(path);
    const previous = await restored();
    press('Refresh');
    await screen.findByRole('alert');
    expect(previous).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to cache clusters' })).not.toBeInTheDocument();
  });
});
