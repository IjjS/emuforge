import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { usePagedChoices, type ChoiceSource } from '../../../../components/use-paged-choices';
import { describeVpcEndpointServiceConfigurations } from './endpoint-services';
import {
  bucketArnChoices,
  deliveryLogGroupChoices,
  deliveryLogStreamChoices,
  endpointServiceChoices,
  firehoseRoleChoices,
  processorFunctionChoices,
  s3KeyChoices,
  schemaRegionChoices,
  secretChoices,
  sourceStreamChoices,
  streamKeyChoices,
  warehouseBucketChoices,
} from './sources';

// The test plays the engine behind the page's `fetch`, in each API's own protocol, and reads the sources through the
// hook the choice fields use.

type Fields = Record<string, unknown>;

interface Sent {
  operation: string;
  input: Fields;
}

type Answer = (input: Fields) => Response | Promise<Response>;

let sent: Sent[];
let handlers: Record<string, Answer>;
let endpoint: string;
let port = 9700;

const xml = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/xml' } });
const json = (body: object, status = 200) => Response.json(body, { status });

async function sentBy(request: Request): Promise<Sent> {
  const url = new URL(request.url);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Fields };
  if (url.pathname.startsWith('/2015-03-31/functions')) {
    return { operation: 'ListFunctions', input: Object.fromEntries(url.searchParams) };
  }
  const form = new URLSearchParams(body);
  const action = form.get('Action');
  if (action !== null) {
    form.delete('Action');
    form.delete('Version');
    return { operation: action, input: Object.fromEntries(form) };
  }
  url.searchParams.delete('x-id');
  return { operation: 'ListBuckets', input: Object.fromEntries(url.searchParams) };
}

beforeEach(() => {
  sent = [];
  handlers = {};
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return json({ token: 'emuforge-test-token-176' });
    const call = await sentBy(request);
    sent.push(call);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input);
  });
});

afterEach(() => vi.unstubAllGlobals());

const inputs = (operation: string) => sent.filter((call) => call.operation === operation).map(({ input }) => input);

/** The source as a field reads it: what is typed, and the choices as the field's options. */
function openField<T>(sourceOf: () => ChoiceSource<T>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(
    ({ text }: { text: string }) => {
      const source = sourceOf();
      const choices = usePagedChoices(source, true, text);
      return { ...choices, options: choices.choices?.map(source.optionOf) };
    },
    { wrapper, initialProps: { text: '' } },
  );
}

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const streamArn = (name: string) => `arn:aws:kinesis:us-east-1:${ACCOUNT}:stream/${name}`;
const functionArn = (name: string) => `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${name}`;
const secretArn = (name: string) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${name}-AbCdEf`;
const groupArn = (name: string) => `arn:aws:logs:us-east-1:${ACCOUNT}:log-group:${name}`;
const logStreamArn = (group: string, name: string) => `${groupArn(group)}:log-stream:${name}`;
const keyArn = (id: string) => `arn:aws:kms:us-east-1:${ACCOUNT}:key/${id}`;
const aliasArn = (name: string) => `arn:aws:kms:us-east-1:${ACCOUNT}:alias/${name}`;
const serviceName = (id: string) => `com.amazonaws.vpce.us-east-1.${id}`;

const trust = (service: string) =>
  encodeURIComponent(
    JSON.stringify({ Statement: [{ Effect: 'Allow', Principal: { Service: service }, Action: 'sts:AssumeRole' }] }),
  );

const answers = {
  roles: (names: string[], next?: string) =>
    xml(
      `<ListRolesResponse><ListRolesResult><IsTruncated>${String(next !== undefined)}</IsTruncated>${
        next === undefined ? '' : `<Marker>${next}</Marker>`
      }<Roles>${names
        .map(
          (name) =>
            `<member><Path>/</Path><RoleName>${name}</RoleName><RoleId>${name}</RoleId><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${trust(
              name.startsWith('lambda') ? 'lambda.amazonaws.com' : 'firehose.amazonaws.com',
            )}</AssumeRolePolicyDocument></member>`,
        )
        .join('')}</Roles></ListRolesResult></ListRolesResponse>`,
    ),
  buckets: (names: string[], next?: string) =>
    xml(
      `<ListAllMyBucketsResult><Buckets>${names
        .map(
          (name) =>
            `<Bucket><Name>${name}</Name><BucketRegion>us-east-1</BucketRegion><BucketArn>arn:aws:s3:::${name}</BucketArn></Bucket>`,
        )
        .join(
          '',
        )}</Buckets>${next === undefined ? '' : `<ContinuationToken>${next}</ContinuationToken>`}</ListAllMyBucketsResult>`,
    ),
  streams: (names: string[], next?: string) =>
    json({
      StreamSummaries: names.map((name) => ({
        StreamName: name,
        StreamARN: streamArn(name),
        StreamStatus: name === 'updating' ? 'UPDATING' : 'ACTIVE',
      })),
      NextToken: next,
    }),
  functions: (names: string[], next?: string) =>
    json({
      Functions: names.map((name) => ({ FunctionName: name, FunctionArn: functionArn(name), Runtime: 'nodejs22.x' })),
      NextMarker: next,
    }),
  groups: (names: string[], next?: string) =>
    json({
      logGroups: names.map((name) => ({
        logGroupName: name,
        arn: `${groupArn(name)}:*`,
        logGroupArn: groupArn(name),
      })),
      nextToken: next,
    }),
  logStreams: (group: string, names: string[], next?: string) =>
    json({
      logStreams: names.map((name) => ({ logStreamName: name, arn: logStreamArn(group, name) })),
      nextToken: next,
    }),
  secrets: (names: string[], next?: string) =>
    json({ SecretList: names.map((name) => ({ Name: name, ARN: secretArn(name) })), NextToken: next }),
  regions: (statuses: Record<string, string>) =>
    xml(
      `<DescribeRegionsResponse><regionInfo>${Object.entries(statuses)
        .map(
          ([name, status]) =>
            `<item><regionName>${name}</regionName><optInStatus>${status}</optInStatus><regionEndpoint>ec2.${name}.localhost</regionEndpoint></item>`,
        )
        .join('')}</regionInfo></DescribeRegionsResponse>`,
    ),
  services: (ids: string[], next?: string) =>
    xml(
      `<DescribeVpcEndpointServiceConfigurationsResponse><serviceConfigurationSet>${ids
        .map(
          (id) =>
            `<item><serviceId>${id}</serviceId><serviceName>${serviceName(id)}</serviceName><serviceState>Available</serviceState></item>`,
        )
        .join(
          '',
        )}</serviceConfigurationSet>${next === undefined ? '' : `<nextToken>${next}</nextToken>`}</DescribeVpcEndpointServiceConfigurationsResponse>`,
    ),
};

interface Case {
  source: () => ChoiceSource<never>;
  operation: string;
  /** The page of `names`, `next` its continuation. */
  page: (names: string[], next?: string) => Response;
  names: [first: string, second: string, third: string];
  optionOf: (name: string) => { value: string; label: string; description: string };
  /** What a page is asked with, and the member its continuation goes in; a list in one answer has none. */
  input: Fields;
  token?: string;
}

const asCase = <T>(source: () => ChoiceSource<T>) => source as unknown as Case['source'];

const cases: [string, Case][] = [
  [
    'roles',
    {
      source: asCase(() => firehoseRoleChoices(endpoint)),
      operation: 'ListRoles',
      page: answers.roles,
      names: ['delivery', 'backup', 'late'],
      optionOf: (name) => ({ value: roleArn(name), label: name, description: roleArn(name) }),
      input: { MaxItems: '50' },
      token: 'Marker',
    },
  ],
  [
    'bucket ARNs',
    {
      source: asCase(() => bucketArnChoices(endpoint)),
      operation: 'ListBuckets',
      page: answers.buckets,
      names: ['raw', 'errors', 'late'],
      optionOf: (name) => ({
        value: `arn:aws:s3:::${name}`,
        label: name,
        description: `arn:aws:s3:::${name} · us-east-1`,
      }),
      input: { 'max-buckets': '100' },
      token: 'continuation-token',
    },
  ],
  [
    'warehouse buckets',
    {
      source: asCase(() => warehouseBucketChoices(endpoint)),
      operation: 'ListBuckets',
      page: answers.buckets,
      names: ['raw', 'errors', 'late'],
      optionOf: (name) => ({ value: name, label: name, description: `arn:aws:s3:::${name} · us-east-1` }),
      input: { 'max-buckets': '100' },
      token: 'continuation-token',
    },
  ],
  [
    'Kinesis streams',
    {
      source: asCase(() => sourceStreamChoices(endpoint)),
      operation: 'ListStreams',
      page: answers.streams,
      names: ['events', 'updating', 'late'],
      optionOf: (name) => ({
        value: streamArn(name),
        label: name,
        description: `${streamArn(name)} · ${name === 'updating' ? 'UPDATING' : 'ACTIVE'}`,
      }),
      input: {},
      token: 'NextToken',
    },
  ],
  [
    'functions',
    {
      source: asCase(() => processorFunctionChoices(endpoint)),
      operation: 'ListFunctions',
      page: answers.functions,
      names: ['transform', 'enrich', 'late'],
      optionOf: (name) => ({
        value: functionArn(name),
        label: name,
        description: `${functionArn(name)} · nodejs22.x`,
      }),
      input: {},
      token: 'Marker',
    },
  ],
  [
    'log groups',
    {
      source: asCase(() => deliveryLogGroupChoices(endpoint)),
      operation: 'DescribeLogGroups',
      page: answers.groups,
      names: ['/aws/kinesisfirehose/a', '/aws/kinesisfirehose/b', '/late'],
      optionOf: (name) => ({ value: name, label: name, description: groupArn(name) }),
      input: { limit: 25 },
      token: 'nextToken',
    },
  ],
  [
    'log streams',
    {
      source: asCase(() => deliveryLogStreamChoices(endpoint, '/app')),
      operation: 'DescribeLogStreams',
      page: (names, next) => answers.logStreams('/app', names, next),
      names: ['DestinationDelivery', 'BackupDelivery', 'Late'],
      optionOf: (name) => ({ value: name, label: name, description: logStreamArn('/app', name) }),
      input: { logGroupName: '/app', limit: 25, orderBy: 'LastEventTime', descending: true },
      token: 'nextToken',
    },
  ],
  [
    'secrets',
    {
      source: asCase(() => secretChoices(endpoint)),
      operation: 'ListSecrets',
      page: answers.secrets,
      names: ['splunk/token', 'ecr-pullthroughcache/hub', 'late'],
      optionOf: (name) => ({ value: secretArn(name), label: name, description: secretArn(name) }),
      input: { MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'Regions',
    {
      source: asCase(() => schemaRegionChoices(endpoint)),
      operation: 'DescribeRegions',
      page: (names) =>
        answers.regions(
          Object.fromEntries(
            names.map((name) => [name, name === 'us-east-1' ? 'opt-in-not-required' : 'not-opted-in']),
          ),
        ),
      names: ['us-east-1', 'af-south-1', 'ap-east-2'],
      optionOf: (name) => ({
        value: name,
        label: name,
        description: name === 'us-east-1' ? 'opt-in-not-required' : 'not-opted-in',
      }),
      input: { AllRegions: 'true' },
    },
  ],
  [
    'endpoint services',
    {
      source: asCase(() => endpointServiceChoices(endpoint)),
      operation: 'DescribeVpcEndpointServiceConfigurations',
      page: answers.services,
      names: ['vpce-svc-1', 'vpce-svc-2', 'vpce-svc-3'],
      optionOf: (id) => ({ value: serviceName(id), label: serviceName(id), description: `${id} · Available` }),
      input: { MaxResults: '50' },
      token: 'NextToken',
    },
  ],
];

describe.each(cases)('the choices of %s', (_name, { source, operation, page, names, optionOf, input, token }) => {
  const [first, second, third] = names;

  it('are read a page at a time and afresh on another opening', async () => {
    handlers[operation] = (asked) =>
      token === undefined ? page([first, second]) : asked[token] === 'more' ? page([second]) : page([first], 'more');
    const { result } = openField(source);
    expect(result.current).toMatchObject({ loading: true, options: undefined });

    if (token === undefined) {
      await waitFor(() => expect(result.current.options).toEqual([first, second].map(optionOf)));
      expect(inputs(operation)).toEqual([input]);
    } else {
      await waitFor(() => expect(result.current.options).toEqual([optionOf(first)]));
      expect(result.current.more).toBe(true);
      act(() => result.current.loadMore());
      await waitFor(() => expect(result.current.options).toEqual([first, second].map(optionOf)));
      expect(inputs(operation)).toEqual([input, { ...input, [token]: 'more' }]);
    }
    expect(result.current.more).toBe(false);

    // Made in another tool while the form was open.
    expect(source().readAgainOnOpen).toBe(true);
    handlers[operation] = () => page([third]);
    act(() => result.current.restart(''));
    await waitFor(() => expect(result.current.options).toEqual([optionOf(third)]));
    expect(inputs(operation).at(-1)).toEqual(input);
  });

  it('tell an empty list, a refusal and an operation the emulator lacks apart', async () => {
    handlers[operation] = () => page([]);
    const { result } = openField(source);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ options: [], failure: undefined, more: false });

    handlers[operation] = () => new Response(null, { status: 501 });
    act(() => result.current.restart(''));
    await waitFor(() => expect(result.current.failure).toMatchObject({ kind: 'not-implemented', operation }));
    expect(result.current.options).toBeUndefined();

    handlers[operation] = () => new Response(null, { status: 403 });
    act(() => result.current.restart(''));
    await waitFor(() => expect(result.current.failure).toMatchObject({ operation }));
    expect(result.current.failure?.kind).not.toBe('not-implemented');
    expect(result.current.options).toBeUndefined();
  });
});

it('sends typed text as the bucket prefix, the log group pattern and the log stream prefix', async () => {
  handlers.ListBuckets = ({ prefix }) => answers.buckets(prefix === 'er' ? ['errors'] : ['raw', 'errors']);
  handlers.DescribeLogGroups = () => answers.groups(['/app']);
  handlers.DescribeLogStreams = () => answers.logStreams('/app', ['web/1']);

  const buckets = openField(() => bucketArnChoices(endpoint));
  await waitFor(() => expect(buckets.result.current.options).toHaveLength(2));
  buckets.rerender({ text: 'er' });
  await waitFor(() => expect(buckets.result.current.options?.map(({ label }) => label)).toEqual(['errors']));
  expect(inputs('ListBuckets').at(-1)).toEqual({ 'max-buckets': '100', prefix: 'er' });

  const signal = new AbortController().signal;
  await deliveryLogGroupChoices(endpoint).read(endpoint, 'app', 'more', signal);
  await deliveryLogStreamChoices(endpoint, '/app').read(endpoint, 'web/', 'more', signal);
  expect(inputs('DescribeLogGroups')).toEqual([{ limit: 25, logGroupNamePattern: 'app', nextToken: 'more' }]);
  expect(inputs('DescribeLogStreams')).toEqual([
    { logGroupName: '/app', limit: 25, logStreamNamePrefix: 'web/', nextToken: 'more' },
  ]);
});

it('offers only the roles that trust Firehose, passing over a page that holds none', async () => {
  handlers.ListRoles = ({ Marker }) =>
    Marker === 'more' ? answers.roles(['lambda-only', 'delivery']) : answers.roles(['lambda-first'], 'more');
  const { result } = openField(() => firehoseRoleChoices(endpoint));
  await waitFor(() => expect(result.current.options?.map(({ value }) => value)).toEqual([roleArn('delivery')]));
  expect(inputs('ListRoles')).toHaveLength(2);
});

it('asks for as many endpoint services as the caller names', async () => {
  handlers.DescribeVpcEndpointServiceConfigurations = () => answers.services(['vpce-svc-1'], 'more');
  const page = await describeVpcEndpointServiceConfigurations(endpoint, 'before', new AbortController().signal, 5);
  expect(page).toEqual({
    items: [{ name: serviceName('vpce-svc-1'), id: 'vpce-svc-1', state: 'Available' }],
    next: 'more',
  });
  expect(inputs('DescribeVpcEndpointServiceConfigurations')).toEqual([{ MaxResults: '5', NextToken: 'before' }]);
});

describe('the keys', () => {
  beforeEach(() => {
    handlers.ListKeys = () => json({ Keys: [{ KeyId: 'k-1' }, { KeyId: 'k-2' }] });
    handlers.ListAliases = () =>
      json({
        Aliases: [
          { AliasName: 'alias/orders', AliasArn: aliasArn('orders'), TargetKeyId: 'k-1' },
          { AliasName: 'alias/unrelated', AliasArn: aliasArn('unrelated'), TargetKeyId: 'k-9' },
          { AliasName: 'alias/aws/unused', AliasArn: aliasArn('aws/unused') },
        ],
      });
    handlers.DescribeKey = ({ KeyId }) =>
      json({
        KeyMetadata: { KeyId, Arn: keyArn(String(KeyId)), KeyState: KeyId === 'k-1' ? 'Enabled' : 'PendingDeletion' },
      });
  });

  it('of stream encryption are key ARNs alone, with their state and own aliases', async () => {
    const { result } = openField(() => streamKeyChoices(endpoint));
    await waitFor(() =>
      expect(result.current.options).toEqual([
        {
          value: keyArn('k-1'),
          label: 'alias/orders',
          description: `${keyArn('k-1')} · alias/orders · Enabled`,
          tags: ['k-1'],
        },
        { value: keyArn('k-2'), label: 'k-2', description: `${keyArn('k-2')} · PendingDeletion`, tags: ['k-2'] },
      ]),
    );
  });

  it('of S3 encryption are key ARNs and the ARNs of their aliases', async () => {
    const { result } = openField(() => s3KeyChoices(endpoint));
    await waitFor(() =>
      expect(result.current.options).toEqual([
        {
          value: keyArn('k-1'),
          label: 'k-1',
          description: `${keyArn('k-1')} · alias/orders · Enabled`,
          tags: ['k-1'],
        },
        {
          value: aliasArn('orders'),
          label: 'alias/orders',
          description: `${aliasArn('orders')} · Enabled`,
          tags: ['k-1'],
        },
        { value: keyArn('k-2'), label: 'k-2', description: `${keyArn('k-2')} · PendingDeletion`, tags: ['k-2'] },
      ]),
    );
  });
});

describe('the log streams of a group', () => {
  it('are not asked for before a group is chosen', async () => {
    for (const group of [undefined, '']) {
      const source = deliveryLogStreamChoices(endpoint, group);
      expect(source.ready).toBe(false);
      expect(await source.read(endpoint, '', undefined, new AbortController().signal)).toEqual({ items: [] });
    }
    expect(sent).toEqual([]);
  });

  it('leave out a late answer for the group chosen before', async () => {
    let answerFirst: (response: Response) => void = () => undefined;
    handlers.DescribeLogStreams = ({ logGroupName }) =>
      logGroupName === '/first'
        ? new Promise<Response>((resolve) => {
            answerFirst = resolve;
          })
        : answers.logStreams('/second', ['two']);
    let group = '/first';
    const { result, rerender } = openField(() => deliveryLogStreamChoices(endpoint, group));
    await waitFor(() => expect(inputs('DescribeLogStreams')).toHaveLength(1));
    group = '/second';
    rerender({ text: '' });
    await waitFor(() => expect(result.current.options?.map(({ value }) => value)).toEqual(['two']));
    await act(async () => {
      answerFirst(answers.logStreams('/first', ['one']));
      await Promise.resolve();
    });
    expect(result.current.options?.map(({ value }) => value)).toEqual(['two']);
  });
});
