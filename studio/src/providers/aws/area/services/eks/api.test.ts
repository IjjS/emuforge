import type { Update } from '@aws-sdk/client-eks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import type { ChoiceSource } from '../../components/use-paged-choices';
import * as api from './api';
import { literalOption, switchOptions, tierOptions } from './choices/fixed';
import * as sources from './choices/sources';

// The test plays the engine behind the page's `fetch`, so each case covers what the SDK sends and decodes.

interface Sent {
  method: string;
  path: string;
  query: Record<string, string[]>;
  body: string;
}

interface Answer {
  status?: number;
  json?: unknown;
  xml?: string;
}

let endpoint: string;
let port = 9880;
let sent: Sent[];
const answer = vi.fn<(request: Sent) => Answer>();

beforeEach(() => {
  port += 1;
  endpoint = `http://127.0.0.1:${String(port)}`;
  sent = [];
  answer.mockReset().mockImplementation(({ method, path }) => {
    throw new Error(`Unexpected ${method} ${path}`);
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname === '/__emuforge/session') return Response.json({ token: 'emuforge-test-token-166' });

    const query: Record<string, string[]> = {};
    for (const [key, value] of url.searchParams) (query[key] ??= []).push(value);
    const seen = { method: request.method, path: decodeURIComponent(url.pathname), query, body: await request.text() };
    sent.push(seen);
    const { status = 200, json, xml } = answer(seen);
    return new Response(status === 204 ? null : (xml ?? JSON.stringify(json)), {
      status,
      headers: { 'content-type': xml === undefined ? 'application/json' : 'text/xml' },
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const signal = () => new AbortController().signal;
const refused = (status: number, code: string, fields: object = {}): Answer => ({
  status,
  json: { __type: code, message: `${code} from the emulator`, ...fields },
});

async function failureOf(pending: Promise<unknown>) {
  const error: unknown = await pending.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(RequestError);
  return (error as RequestError).failure;
}

/** The JSON a request sent, without the token the SDK adds to make a write safe to repeat. */
function bodyOf(request: Sent | undefined): unknown {
  const body = JSON.parse(request?.body || '{}') as Record<string, unknown>;
  delete body.clientRequestToken;
  return body;
}

const CERTIFICATE = 'certificate-payload-for-this-test';
const ACTIVATION_CODE = 'activation-code-for-this-test';

describe('cluster records', () => {
  const settings = {
    arn: 'arn:aws:eks:us-east-1:000000000000:cluster/orders',
    version: '1.36',
    platformVersion: 'eks.4',
    status: 'ACTIVE',
    roleArn: 'arn:aws:iam::000000000000:role/eks',
    endpoint: 'https://127.0.0.1:29024',
    identity: { oidc: { issuer: 'https://127.0.0.1/id/1' } },
    resourcesVpcConfig: {
      subnetIds: ['subnet-1', 'subnet-2'],
      securityGroupIds: [],
      clusterSecurityGroupId: 'sg-own',
      vpcId: 'vpc-1',
      endpointPublicAccess: false,
      endpointPrivateAccess: true,
      publicAccessCidrs: [],
      controlPlaneEgressMode: 'AWS_MANAGED',
    },
    kubernetesNetworkConfig: {
      serviceIpv4Cidr: '172.20.0.0/16',
      ipFamily: 'ipv4',
      elasticLoadBalancing: { enabled: false, gatewayApi: { crds: { managed: false } } },
    },
    logging: { clusterLogging: [{ types: ['api'], enabled: false }] },
    remoteNetworkConfig: { remoteNodeNetworks: [], remotePodNetworks: [{ cidrs: ['10.1.0.0/16'] }] },
    computeConfig: { enabled: false, nodePools: [] },
    kubeApiServerConfig: { eventTtl: '1h', serviceNodePortRange: { minPort: 21000, maxPort: 0 } },
    deletionProtection: false,
    tags: { empty: '' },
  };

  it('keeps every returned setting of a managed cluster and leaves out only its certificate data', async () => {
    answer.mockReturnValue({
      json: {
        cluster: {
          name: 'orders',
          createdAt: 1798282525,
          ...settings,
          certificateAuthority: { data: CERTIFICATE, active: { id: 'ca-1', activatedBy: 'EKS' } },
        },
      },
    });

    const read = await api.describeCluster(endpoint, 'orders', signal());

    expect(read).toEqual({
      found: true,
      value: {
        name: 'orders',
        createdAt: new Date(1798282525_000),
        ...settings,
        certificateAuthority: { active: { id: 'ca-1', activatedBy: 'EKS' } },
      },
    });
    expect(JSON.stringify(read)).not.toContain(CERTIFICATE);
    expect(read.found && api.isRegisteredCluster(read.value)).toBe(false);
    expect(read.found && read.value).not.toHaveProperty('encryptionConfig');
    expect(sent).toMatchObject([{ method: 'GET', path: '/clusters/orders' }]);
  });

  it('gives the activation code to the receipt alone', async () => {
    const connectorConfig = {
      activationId: 'activation-1',
      activationCode: ACTIVATION_CODE,
      activationExpiry: 1798542230,
      provider: 'OTHER',
      roleArn: 'arn:aws:iam::000000000000:role/connector',
    };
    answer.mockReturnValue({ json: { cluster: { name: 'edge', status: 'PENDING', connectorConfig } } });
    const input = {
      name: 'edge',
      connectorConfig: { provider: 'OTHER', roleArn: connectorConfig.roleArn },
      tags: { team: '' },
    } as const;

    expect(await api.registerCluster(endpoint, input, signal())).toEqual({
      name: 'edge',
      activationId: 'activation-1',
      activationCode: ACTIVATION_CODE,
      activationExpiry: new Date(1798542230_000),
    });
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/cluster-registrations' });
    expect(bodyOf(sent[0])).toEqual(input);

    const read = await api.describeCluster(endpoint, 'edge', signal());
    expect(read.found && api.isRegisteredCluster(read.value)).toBe(true);
    expect(read).toMatchObject({ value: { connectorConfig: { activationId: 'activation-1', provider: 'OTHER' } } });
    expect(JSON.stringify(read)).not.toContain(ACTIVATION_CODE);
  });

  it('refuses an answer about another cluster', async () => {
    answer.mockReturnValue({ json: { cluster: { name: 'other' } } });
    expect(await failureOf(api.describeCluster(endpoint, 'orders', signal()))).toMatchObject({
      kind: 'other',
      operation: 'DescribeCluster',
    });
  });
});

describe('a record that is missing', () => {
  const reads = [
    { missing: 'cluster', operation: 'DescribeCluster', read: () => api.describeCluster(endpoint, 'orders', signal()) },
    {
      missing: 'update',
      operation: 'DescribeUpdate',
      read: () => api.describeUpdate(endpoint, 'orders', 'u-1', signal()),
    },
    {
      missing: 'insight',
      operation: 'DescribeInsight',
      read: () => api.describeInsight(endpoint, 'orders', 'i-1', signal()),
    },
    {
      missing: 'refresh',
      operation: 'DescribeInsightsRefresh',
      read: () => api.describeInsightsRefresh(endpoint, 'orders', signal()),
    },
  ];

  it.each(reads)('$operation tells its own missing $missing from a missing cluster and a refusal', async (each) => {
    answer.mockReturnValue(refused(404, 'ResourceNotFoundException'));
    expect(await each.read()).toEqual({ found: false, missing: each.missing });

    answer.mockReturnValue(refused(404, 'ResourceNotFoundException', { clusterName: 'orders' }));
    expect(await each.read()).toEqual({ found: false, missing: 'cluster' });

    answer.mockReturnValue(refused(403, 'AccessDeniedException'));
    expect(await failureOf(each.read())).toEqual({
      kind: 'access-denied',
      operation: each.operation,
      message: 'AccessDeniedException from the emulator',
    });
  });
});

describe('the pages of a list', () => {
  it('asks for registrations and the chosen number of names on every page of clusters', async () => {
    answer
      .mockReturnValueOnce({ json: { clusters: ['a', 'b'], nextToken: 'n+/=' } })
      .mockReturnValueOnce({ json: { clusters: ['c'] } });
    expect(await api.listClusters(endpoint, undefined, signal(), 4)).toEqual({ items: ['a', 'b'], next: 'n+/=' });
    expect(await api.listClusters(endpoint, 'n+/=', signal(), 4)).toEqual({ items: ['c'] });
    expect(sent.map(({ query }) => query)).toEqual([
      { include: ['all'], maxResults: ['4'] },
      { include: ['all'], maxResults: ['4'], nextToken: ['n+/='] },
    ]);
  });

  it('asks for 25 items on every page of each list when no size is chosen', async () => {
    answer.mockReturnValue({ json: {} });
    for (const token of [undefined, 'next']) {
      await api.listClusters(endpoint, token, signal());
      await api.listUpdates(endpoint, 'orders', token, signal());
      await api.listInsights(endpoint, 'orders', token, signal());
    }
    const queries = sent.map(({ query }) => query);
    expect([queries[0], queries[3]]).toEqual([
      { include: ['all'], maxResults: ['25'] },
      { include: ['all'], maxResults: ['25'], nextToken: ['next'] },
    ]);
    expect([queries[1], queries[4]]).toEqual([{ maxResults: ['25'] }, { maxResults: ['25'], nextToken: ['next'] }]);
    expect([sent[2], sent[5]].map((request) => request && bodyOf(request))).toEqual([
      { maxResults: 25 },
      { maxResults: 25, nextToken: 'next' },
    ]);
  });

  it('keeps the cluster and the chosen two items on every page of updates and insights', async () => {
    answer.mockImplementation(({ path }) => ({
      json: path.endsWith('/updates') ? { updateIds: ['u-1'] } : { insights: [{ id: 'i-1', name: 'Skew' }, {}] },
    }));
    expect(await api.listUpdates(endpoint, 'orders', undefined, signal(), 2)).toEqual({ items: ['u-1'] });
    await api.listUpdates(endpoint, 'orders', 'next', signal(), 2);
    expect(await api.listInsights(endpoint, 'orders', undefined, signal(), 2)).toEqual({
      items: [{ id: 'i-1', name: 'Skew' }],
    });
    await api.listInsights(endpoint, 'orders', 'next', signal(), 2);

    expect(sent.map(({ path }) => path)).toEqual([
      '/clusters/orders/updates',
      '/clusters/orders/updates',
      '/clusters/orders/insights',
      '/clusters/orders/insights',
    ]);
    expect(sent.slice(0, 2).map(({ query }) => query)).toEqual([
      { maxResults: ['2'] },
      { maxResults: ['2'], nextToken: ['next'] },
    ]);
    expect(sent.slice(2).map(bodyOf)).toEqual([{ maxResults: 2 }, { maxResults: 2, nextToken: 'next' }]);
  });
});

describe('writes', () => {
  const ARN = 'arn:aws:eks:us-east-1:000000000000:cluster/orders';
  const update = { id: 'u-1', status: 'InProgress' };
  const create = {
    name: 'orders',
    roleArn: 'role',
    resourcesVpcConfig: { subnetIds: ['subnet-1', 'subnet-2'], securityGroupIds: [] },
    deletionProtection: false,
  };
  const writes: {
    operation: string;
    send: () => Promise<unknown>;
    json: unknown;
    request: { method: string; path: string; query?: Record<string, string[]>; body?: unknown };
    result?: unknown;
  }[] = [
    {
      operation: 'CreateCluster',
      send: () => api.createCluster(endpoint, create, signal()),
      json: { cluster: { name: 'orders', status: 'CREATING', certificateAuthority: { data: CERTIFICATE } } },
      request: { method: 'POST', path: '/clusters', body: create },
      result: { name: 'orders', status: 'CREATING', certificateAuthority: {} },
    },
    {
      operation: 'UpdateClusterConfig',
      send: () => api.updateClusterConfig(endpoint, { name: 'orders', logging: { clusterLogging: [] } }, signal()),
      json: { update },
      request: { method: 'POST', path: '/clusters/orders/update-config', body: { logging: { clusterLogging: [] } } },
      result: update,
    },
    {
      operation: 'UpdateClusterVersion',
      send: () => api.updateClusterVersion(endpoint, { name: 'orders', version: '1.35', force: false }, signal()),
      json: { update },
      request: { method: 'POST', path: '/clusters/orders/updates', body: { version: '1.35', force: false } },
      result: update,
    },
    {
      operation: 'AssociateEncryptionConfig',
      send: () => api.associateEncryptionConfig(endpoint, 'orders', 'key-arn', signal()),
      json: { update },
      request: {
        method: 'POST',
        path: '/clusters/orders/encryption-config/associate',
        body: { encryptionConfig: [{ resources: ['secrets'], provider: { keyArn: 'key-arn' } }] },
      },
      result: update,
    },
    {
      operation: 'CancelUpdate',
      send: () => api.cancelUpdate(endpoint, 'orders', 'u-1', signal()),
      json: { update: { ...update, status: 'Cancelled', cancellation: { status: 'Successful', reason: 'Asked' } } },
      request: { method: 'POST', path: '/clusters/orders/updates/u-1/cancel-update' },
      result: { id: 'u-1', status: 'Cancelled', cancellation: { status: 'Successful', reason: 'Asked' } },
    },
    {
      operation: 'StartInsightsRefresh',
      send: () => api.startInsightsRefresh(endpoint, 'orders', signal()),
      json: { message: 'Started', status: 'IN_PROGRESS' },
      request: { method: 'POST', path: '/clusters/orders/insights-refresh' },
      result: { message: 'Started', status: 'IN_PROGRESS' },
    },
    {
      operation: 'TagResource',
      send: () => api.tagResource(endpoint, ARN, { 'aws:x': '', team: 'a' }, signal()),
      json: {},
      request: { method: 'POST', path: `/tags/${ARN}`, body: { tags: { 'aws:x': '', team: 'a' } } },
    },
    {
      operation: 'UntagResource',
      send: () => api.untagResource(endpoint, ARN, ['aws:x', 'team'], signal()),
      json: {},
      request: { method: 'DELETE', path: `/tags/${ARN}`, query: { tagKeys: ['aws:x', 'team'] } },
    },
    {
      operation: 'DeleteCluster',
      send: () => api.deleteCluster(endpoint, 'orders', signal()),
      json: { cluster: { name: 'orders' } },
      request: { method: 'DELETE', path: '/clusters/orders' },
    },
    {
      operation: 'DeregisterCluster',
      send: () => api.deregisterCluster(endpoint, 'orders', signal()),
      json: { cluster: { name: 'orders' } },
      request: { method: 'DELETE', path: '/cluster-registrations/orders' },
    },
  ];

  it.each(writes)('$operation sends its target and input and returns what was accepted', async (each) => {
    answer.mockReturnValue({ json: each.json });
    expect(await each.send()).toEqual(each.result);
    const { body = {}, query = {}, ...request } = each.request;
    expect(sent).toMatchObject([{ ...request, query }]);
    expect(bodyOf(sent[0])).toEqual(body);
  });

  it.each(writes)('$operation is sent once when the emulator fails', async ({ operation, send }) => {
    answer.mockReturnValue(refused(500, 'ServerException'));
    expect(await failureOf(send())).toMatchObject({ kind: 'other', operation, code: 'ServerException' });
    expect(sent).toHaveLength(1);
  });

  it('reads tags with empty values, and an answer without tags as none', async () => {
    answer.mockReturnValueOnce({ json: { tags: { 'aws:x': '' } } }).mockReturnValueOnce({ json: {} });
    expect(await api.listTagsForResource(endpoint, ARN, signal())).toEqual({ 'aws:x': '' });
    expect(await api.listTagsForResource(endpoint, ARN, signal())).toEqual({});
  });
});

describe('versions', () => {
  it.each([
    ['1.9', '1.10', 'upgrade'],
    ['1.10', '1.9', 'rollback'],
    ['1.99', '1.100', 'upgrade'],
    ['1.9', '1.11', undefined],
    ['1.10', '1.1', undefined],
    ['1.10', '1.10', undefined],
    ['1.10', '2.11', undefined],
    [undefined, '1.10', undefined],
    ['latest', '1.10', undefined],
  ])('from %s, %s is %s', (current, target, direction) => {
    expect(api.versionDirection(current, target)).toBe(direction);
    expect(api.isVersionTarget(current, { clusterVersion: target, versionStatus: 'EXTENDED_SUPPORT' })).toBe(
      direction !== undefined,
    );
  });

  it('never offers an adjacent version that is no longer supported', () => {
    expect(api.isVersionTarget('1.32', { clusterVersion: '1.31', versionStatus: 'UNSUPPORTED' })).toBe(false);
  });

  it('withholds standard support from a new cluster on a version in extended support only', () => {
    const extended = { versionStatus: 'EXTENDED_SUPPORT' } as const;
    const standard = { versionStatus: 'STANDARD_SUPPORT' } as const;
    expect(api.allowedSupportTypes('create', extended)).toEqual(['EXTENDED']);
    expect(api.allowedSupportTypes('edit', extended)).toEqual(['STANDARD', 'EXTENDED']);
    expect(api.allowedSupportTypes('create', standard)).toEqual(['STANDARD', 'EXTENDED']);
  });

  it.each([
    [{ kind: 'supported' }, undefined, {}],
    [{ kind: 'supported' }, 'more', { nextToken: ['more'] }],
    [{ kind: 'default' }, undefined, { defaultOnly: ['true'] }],
    [{ kind: 'selected', version: '1.35' }, undefined, { clusterVersions: ['1.35'] }],
  ] as const)('reads %o after token %s', async (selector, token, query) => {
    const info = {
      clusterVersion: '1.35',
      defaultVersion: false,
      controlPlaneScalingTiers: [{ tierName: 'tier-xl', apiRequestConcurrency: 2000 }, {}],
    };
    answer.mockReturnValue({ json: { clusterVersions: [info, {}] } });
    const { items } = await api.describeClusterVersions(endpoint, selector, token, signal());
    expect(items).toEqual([info]);
    expect(api.provisionedTiers(items[0])).toEqual([{ tierName: 'tier-xl', apiRequestConcurrency: 2000 }]);
    expect(sent[0]?.query).toEqual(query);
  });
});

describe('what a cluster can change to', () => {
  it.each([
    ['CONFIG_MAP', ['API_AND_CONFIG_MAP', 'API']],
    ['API_AND_CONFIG_MAP', ['API']],
    ['API', []],
    [undefined, []],
  ] as const)('authentication moves from %s only to %o', (current, next) => {
    expect(api.nextAuthenticationModes(current)).toEqual(next);
  });

  it.each([
    ['AWS_MANAGED', ['CUSTOMER_ROUTED', 'CUSTOMER_ISOLATED']],
    ['CUSTOMER_ISOLATED', ['AWS_MANAGED', 'CUSTOMER_ROUTED']],
    ['CUSTOMER_ROUTED', ['CUSTOMER_ISOLATED']],
  ] as const)('egress moves from %s to %o', (current, next) => {
    expect(api.nextEgressModes(current)).toEqual(next);
  });

  const triple = (compute?: boolean, loadBalancing?: boolean, storage?: boolean): api.ClusterRecord => ({
    name: 'orders',
    ...(compute !== undefined && { computeConfig: { enabled: compute } }),
    ...(loadBalancing !== undefined && {
      kubernetesNetworkConfig: { elasticLoadBalancing: { enabled: loadBalancing } },
    }),
    ...(storage !== undefined && { storageConfig: { blockStorage: { enabled: storage } } }),
  });
  const running: Update = { type: 'VersionRollback', status: 'InProgress' };

  it.each([
    ['a running rollback on Auto Mode', triple(true, true, true), running, true],
    ['a finished rollback', triple(true, true, true), { ...running, status: 'Successful' }, false],
    ['another running change', triple(true, true, true), { ...running, type: 'VersionUpdate' }, false],
    ['a rollback without Auto Mode', triple(false, false, false), running, false],
    ['a rollback with a missing switch', triple(true, true), running, false],
    ['a rollback with no switches', triple(), running, false],
    ['an update without its type', triple(true, true, true), { status: 'InProgress' }, false],
  ] as const)('%s → cancellation offered: %s', (_case, cluster, update, offered) => {
    expect(api.canCancelRollback(cluster, update)).toBe(offered);
  });

  it('names Auto Mode on or off only when its three switches agree', () => {
    expect(api.autoModeState(triple(true, true, true))).toBe('on');
    expect(api.autoModeState(triple(false, false, false))).toBe('off');
    expect(api.autoModeState(triple(undefined, false))).toBeUndefined();
  });
});

describe('choices', () => {
  async function pageOf<T>(source: ChoiceSource<T>, text = '', token?: string) {
    const page = await source.read(endpoint, text, token, signal());
    return { options: page.items.map(source.optionOf), next: page.next };
  }

  const ec2 = (action: string, content: string): Answer => ({
    xml: `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${content}</${action}Response>`,
  });
  const paramsOf = (request: Sent | undefined) => Object.fromEntries(new URLSearchParams(request?.body));

  it('offers Outposts in any state by ARN, following the token', async () => {
    answer
      .mockReturnValueOnce({
        json: {
          Outposts: [
            { OutpostArn: 'arn:op-1', Name: 'rack', AvailabilityZone: 'us-east-1a', LifeCycleStatus: 'PENDING' },
            { OutpostArn: 'arn:op-2' },
            { Name: 'no ARN' },
          ],
          NextToken: 'more',
        },
      })
      .mockReturnValueOnce({ json: { Outposts: [] } });
    const source = sources.outpostChoices(endpoint);
    expect(await pageOf(source)).toEqual({
      options: [
        { value: 'arn:op-1', label: 'rack', description: 'arn:op-1 · us-east-1a · PENDING' },
        { value: 'arn:op-2', label: 'arn:op-2' },
      ],
      next: 'more',
    });
    expect(await pageOf(source, '', 'more')).toEqual({ options: [], next: undefined });
    expect(sent.map(({ path, query }) => [path, query.NextToken])).toEqual([
      ['/outposts', undefined],
      ['/outposts', ['more']],
    ]);
  });

  it('offers placement groups by name', async () => {
    answer.mockReturnValue(
      ec2(
        'DescribePlacementGroups',
        `<placementGroupSet>
          <item><groupName>spread</groupName><groupId>pg-1</groupId><state>available</state><strategy>spread</strategy></item>
          <item><groupName>bare</groupName></item>
        </placementGroupSet>`,
      ),
    );
    expect(await pageOf(sources.placementGroupChoices(endpoint))).toEqual({
      options: [
        { value: 'spread', label: 'spread', description: 'pg-1 · available · spread' },
        { value: 'bare', label: 'bare' },
      ],
      next: undefined,
    });
    expect(paramsOf(sent[0])).toMatchObject({ Action: 'DescribePlacementGroups' });
  });

  it('offers instance types, sending the typed text with the token', async () => {
    answer.mockReturnValue(
      ec2(
        'DescribeInstanceTypes',
        `<instanceTypeSet><item><instanceType>m5.large</instanceType><vCpuInfo><defaultVCpus>2</defaultVCpus></vCpuInfo>
          <memoryInfo><sizeInMiB>8192</sizeInMiB></memoryInfo><processorInfo><supportedArchitectures><item>x86_64</item>
          </supportedArchitectures></processorInfo></item><item><instanceType>m5.bare</instanceType></item></instanceTypeSet>
          <nextToken>again</nextToken>`,
      ),
    );
    expect(await pageOf(sources.instanceTypeChoices(endpoint), 'm5', 'more')).toEqual({
      options: [
        { value: 'm5.large', label: 'm5.large', description: '2 vCPU · 8 GiB · x86_64' },
        { value: 'm5.bare', label: 'm5.bare' },
      ],
      next: 'again',
    });
    expect(paramsOf(sent[0])).toMatchObject({
      Action: 'DescribeInstanceTypes',
      NextToken: 'more',
      'Filter.1.Name': 'instance-type',
      'Filter.1.Value.1': '*m5*',
    });
  });

  it('offers VPCs, then the subnets and groups of the chosen one', async () => {
    answer.mockImplementation(({ body }) => {
      const action = new URLSearchParams(body).get('Action') ?? '';
      const contents: Record<string, string> = {
        DescribeVpcs: `<vpcSet><item><vpcId>vpc-1</vpcId><cidrBlock>10.0.0.0/16</cidrBlock><isDefault>true</isDefault>
          <tagSet><item><key>Name</key><value>main</value></item></tagSet></item></vpcSet><nextToken>v</nextToken>`,
        DescribeSubnets: `<subnetSet><item><subnetId>subnet-1</subnetId><availabilityZone>us-east-1a</availabilityZone>
          <cidrBlock>10.0.1.0/24</cidrBlock></item><item><subnetId>subnet-2</subnetId></item></subnetSet>`,
        DescribeSecurityGroups: `<securityGroupInfo><item><groupId>sg-1</groupId><groupName>web</groupName>
          <groupDescription>Web tier</groupDescription></item></securityGroupInfo>`,
      };
      return ec2(action, contents[action] ?? '');
    });

    expect(await pageOf(sources.vpcChoices(endpoint))).toEqual({
      options: [{ value: 'vpc-1', label: 'vpc-1', description: 'main · 10.0.0.0/16', tags: ['Default VPC'] }],
      next: 'v',
    });
    expect(await pageOf(sources.subnetChoices(endpoint, 'vpc-1'), '', 's')).toEqual({
      options: [
        { value: 'subnet-1', label: 'subnet-1', description: 'us-east-1a · 10.0.1.0/24' },
        { value: 'subnet-2', label: 'subnet-2' },
      ],
      next: undefined,
    });
    expect((await pageOf(sources.groupChoices(endpoint, 'vpc-1'), 'web')).options).toMatchObject([
      { value: 'sg-1', label: 'web', description: 'sg-1 · Web tier' },
    ]);
    const vpcFilter = { 'Filter.1.Name': 'vpc-id', 'Filter.1.Value.1': 'vpc-1' };
    expect(paramsOf(sent[1])).toMatchObject({ ...vpcFilter, NextToken: 's' });
    expect(paramsOf(sent[2])).toMatchObject({ ...vpcFilter, 'Filter.2.Value.1': '*web*' });

    expect(sources.subnetChoices(endpoint, undefined).ready).toBe(false);
    expect(sources.groupChoices(endpoint, undefined).ready).toBe(false);
  });

  it('offers every role to a cluster, and to a registration only those that trust its principal', async () => {
    const role = (name: string, service: string, description = '') => {
      const statement = { Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service } };
      const policy = encodeURIComponent(JSON.stringify({ Statement: [statement] }));
      return `<member><RoleName>${name}</RoleName><Arn>arn:${name}</Arn><Path>/team/</Path>${description}
        <AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument></member>`;
    };
    answer.mockReturnValue({
      xml: `<ListRolesResponse xmlns="https://iam.amazonaws.com/doc/2010-05-08/"><ListRolesResult><Roles>
        ${role('node', 'ec2.amazonaws.com', '<Description>Nodes</Description>')}${role('connector', 'ssm.amazonaws.com')}
        </Roles><IsTruncated>false</IsTruncated></ListRolesResult></ListRolesResponse>`,
    });
    const node = { value: 'arn:node', label: 'node', description: 'arn:node · /team/ · Nodes' };
    const connector = { value: 'arn:connector', label: 'connector', description: 'arn:connector · /team/' };
    expect((await pageOf(sources.clusterRoleChoices(endpoint))).options).toEqual([node, connector]);
    expect((await pageOf(sources.connectorRoleChoices(endpoint))).options).toEqual([connector]);
  });

  const catalogue = [
    { clusterVersion: '1.37', versionStatus: 'STANDARD_SUPPORT', kubernetesPatchVersion: '1.37.0' },
    {
      clusterVersion: '1.36',
      versionStatus: 'STANDARD_SUPPORT',
      kubernetesPatchVersion: '1.36.2',
      defaultVersion: true,
    },
    { clusterVersion: '1.35' },
    { clusterVersion: '1.34', versionStatus: 'EXTENDED_SUPPORT' },
  ];

  it('describes supported versions by patch, status and the default mark', async () => {
    answer.mockReturnValue({ json: { clusterVersions: catalogue.slice(0, 3), nextToken: 'older' } });
    expect(await pageOf(sources.versionChoices(endpoint))).toEqual({
      options: [
        { value: '1.37', label: '1.37', description: 'Patch 1.37.0 · STANDARD_SUPPORT' },
        { value: '1.36', label: '1.36', description: 'Patch 1.36.2 · STANDARD_SUPPORT', tags: ['Default version'] },
        { value: '1.35', label: '1.35' },
      ],
      next: 'older',
    });
  });

  it('finds the versions beside the current one on a later page, and none for an unknown version', async () => {
    answer.mockImplementation(({ query }) => ({
      json: query.nextToken
        ? { clusterVersions: catalogue.slice(1) }
        : { clusterVersions: catalogue.slice(0, 1), nextToken: 'older' },
    }));
    const { options, next } = await pageOf(sources.versionTargetChoices(endpoint, '1.35'));
    expect(options.map(({ value, tags }) => [value, tags])).toEqual([
      ['1.36', ['Upgrade', 'Default version']],
      ['1.34', ['Rollback']],
    ]);
    expect(next).toBeUndefined();
    expect(sent.map(({ query }) => query)).toEqual([{}, { nextToken: ['older'] }]);

    expect((await pageOf(sources.versionTargetChoices(endpoint, undefined))).options).toEqual([]);
  });

  it('offers the standard tier always, and the listed ones with the limits returned', () => {
    const standard = { value: 'standard', label: 'standard', description: 'Uses the standard control plane tier.' };
    expect(tierOptions(undefined)).toEqual([standard]);
    const controlPlaneScalingTiers = [
      { tierName: 'tier-xl', apiRequestConcurrency: 2000, podSchedulingRatePerSecond: 167, clusterDatabaseSizeGb: 16 },
      { tierName: 'tier-new' },
    ];
    expect(tierOptions({ controlPlaneScalingTiers })).toEqual([
      standard,
      {
        value: 'tier-xl',
        label: 'tier-xl',
        description: 'API request concurrency 2000 · 167 pods scheduled per second · 16 GB cluster database',
      },
      { value: 'tier-new', label: 'tier-new' },
    ]);
  });

  it('says what a fixed choice sends', () => {
    expect(literalOption('CUSTOMER_ISOLATED', 'egress mode').description).toBe(
      'Sends CUSTOMER_ISOLATED for egress mode.',
    );
    expect(switchOptions('zonal shift')).toEqual([
      { value: 'true', label: 'On', description: 'Sends true for zonal shift.' },
      { value: 'false', label: 'Off', description: 'Sends false for zonal shift.' },
    ]);
  });
});
