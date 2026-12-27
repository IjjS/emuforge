import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { usePagedChoices, type ChoiceSource } from '../../../../components/use-paged-choices';
import {
  describeClusters,
  listClustersV2,
  listTopics,
  mskClusterChoices,
  redshiftClusterChoices,
  redshiftJdbcUrl,
  topicChoices,
} from './clusters';
import {
  catalogArnChoices,
  catalogIdChoices,
  catalogIdOfArn,
  columnChoices,
  databaseChoices,
  getCatalogs,
  getDatabases,
  getTables,
  getTableVersions,
  tableChoices,
  tableVersionChoices,
} from './glue';
import {
  batchGetCollection,
  collectionChoices,
  describeDomain,
  describeElasticsearchDomain,
  domainChoices,
  httpsEndpoint,
  listCollections,
} from './search';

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
let port = 9800;

const json = (body: object, status = 200) => Response.json(body, { status });
const refused = (code: string, message: string, status = 400) =>
  Response.json({ __type: code, message }, { status, headers: { 'x-amzn-errortype': code } });
const notImplemented = () => new Response(null, { status: 501 });
const never = new AbortController().signal;

/** The two engines' paths differ by the API's date; each operation is named apart here by its engine. */
const ES = '/2015-01-01/';
const OS = '/2021-01-01/';

async function sentBy(request: Request): Promise<Sent> {
  const { pathname, searchParams } = new URL(request.url);
  const query = Object.fromEntries(searchParams);
  const path = decodeURIComponent(pathname);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Fields };
  if (path === '/api/v2/clusters') return { operation: 'ListClustersV2', input: query };
  const cluster = /^\/v1\/clusters\/(.+)\/topics$/.exec(path)?.[1];
  if (cluster !== undefined) return { operation: 'ListTopics', input: { cluster, ...query } };
  if (path === `${ES}domain`) return { operation: 'es:ListDomainNames', input: query };
  if (path === `${OS}domain`) return { operation: 'os:ListDomainNames', input: query };
  if (path.startsWith(`${ES}es/domain/`)) return { operation: 'es:Describe', input: { name: path.split('/').at(-1) } };
  if (path.startsWith(`${OS}opensearch/domain/`)) {
    return { operation: 'os:Describe', input: { name: path.split('/').at(-1) } };
  }
  const form = new URLSearchParams(body);
  const operation = form.get('Action') ?? path;
  form.delete('Action');
  form.delete('Version');
  return { operation, input: Object.fromEntries(form) };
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

/** The source as a field reads it, its choices as the field's options. */
function openField<T>(sourceOf: () => ChoiceSource<T>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  return renderHook(
    () => {
      const source = sourceOf();
      const choices = usePagedChoices(source, true, '');
      return { ...choices, options: choices.choices?.map(source.optionOf) };
    },
    { wrapper },
  );
}

const ACCOUNT = '000000000000';
const CATALOG_ARN = `arn:aws:glue:us-east-1:${ACCOUNT}:catalog`;
const mskArn = (name: string) => `arn:aws:kafka:us-east-1:${ACCOUNT}:cluster/${name}/0001-2`;
const topicArn = (name: string) => `arn:aws:kafka:us-east-1:${ACCOUNT}:topic/orders/0001-2/${name}`;
const domainArn = (name: string) => `arn:aws:es:us-east-1:${ACCOUNT}:domain/${name}`;

const table = (name: string) => ({
  Name: name,
  TableType: 'EXTERNAL_TABLE',
  StorageDescriptor: {
    Location: `s3://lake/${name}`,
    Columns: [
      { Name: 'id', Type: 'bigint' },
      { Name: 'day', Type: 'string' },
    ],
  },
});

const redshift = (clusters: { id: string; address?: string; port?: number; db?: string }[], marker?: string) =>
  new Response(
    `<DescribeClustersResponse><DescribeClustersResult><Clusters>${clusters
      .map(
        ({ id, address, port: at, db }) =>
          `<Cluster><ClusterIdentifier>${id}</ClusterIdentifier><ClusterStatus>available</ClusterStatus>${
            db === undefined ? '' : `<DBName>${db}</DBName>`
          }<Endpoint>${address === undefined ? '' : `<Address>${address}</Address>`}${
            at === undefined ? '' : `<Port>${String(at)}</Port>`
          }</Endpoint></Cluster>`,
      )
      .join('')}</Clusters>${
      marker === undefined ? '' : `<Marker>${marker}</Marker>`
    }</DescribeClustersResult></DescribeClustersResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

const domains = (engine: string, names: string[]) =>
  json({ DomainNames: names.map((DomainName) => ({ DomainName, EngineType: engine })) });
const domain = (name: string, address: string | undefined) =>
  json({ DomainStatus: { DomainName: name, ARN: domainArn(name), Endpoint: address } });

interface Case {
  source: () => ChoiceSource<never>;
  /** The request a page is read with, as the engine receives it, and the operation a failure of it names. */
  operation: string;
  named?: string;
  page: (names: string[], next?: string) => Response;
  names: [first: string, second: string, third: string];
  optionOf: (name: string) => Fields;
  input: Fields;
  /** The member the continuation goes in; a list in one answer has none. */
  token?: string;
}

const asCase = <T>(source: () => ChoiceSource<T>) => source as unknown as Case['source'];

const cases: [string, Case][] = [
  [
    'catalogs by ID',
    {
      source: asCase(() => catalogIdChoices(endpoint)),
      operation: 'GetCatalogs',
      page: (ids, NextToken) =>
        json({
          CatalogList: ids.map((id) => ({ CatalogId: id, Name: id, ResourceArn: CATALOG_ARN, Description: 'Held.' })),
          NextToken,
        }),
      names: [ACCOUNT, '111111111111', '222222222222'],
      optionOf: (id) => ({ value: id, label: id, description: `${CATALOG_ARN} · Held.` }),
      input: { IncludeRoot: true, MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'catalogs by ARN',
    {
      source: asCase(() => catalogArnChoices(endpoint)),
      operation: 'GetCatalogs',
      page: (arns, NextToken) =>
        json({ CatalogList: arns.map((arn) => ({ CatalogId: ACCOUNT, Name: ACCOUNT, ResourceArn: arn })), NextToken }),
      names: [CATALOG_ARN, `${CATALOG_ARN}/a`, `${CATALOG_ARN}/b`],
      optionOf: (arn) => ({ value: arn, label: arn, description: ACCOUNT }),
      input: { IncludeRoot: true, MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'databases of the default catalog',
    {
      source: asCase(() => databaseChoices(endpoint, { catalogId: '' })),
      operation: 'GetDatabases',
      page: (names, NextToken) =>
        json({ DatabaseList: names.map((Name) => ({ Name, Description: `About ${Name}` })), NextToken }),
      names: ['default', 'sales', 'late'],
      optionOf: (name) => ({ value: name, label: name, description: `About ${name}` }),
      input: { MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'databases of a chosen catalog',
    {
      source: asCase(() => databaseChoices(endpoint, { catalogId: ACCOUNT })),
      operation: 'GetDatabases',
      page: (names, NextToken) => json({ DatabaseList: names.map((Name) => ({ Name })), NextToken }),
      names: ['default', 'sales', 'late'],
      optionOf: (name) => ({ value: name, label: name }),
      input: { CatalogId: ACCOUNT, MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'tables of a database',
    {
      source: asCase(() => tableChoices(endpoint, { database: 'sales' })),
      operation: 'GetTables',
      page: (names, NextToken) => json({ TableList: names.map(table), NextToken }),
      names: ['orders', 'refunds', 'late'],
      optionOf: (name) => ({ value: name, label: name, description: `EXTERNAL_TABLE · s3://lake/${name}` }),
      input: { DatabaseName: 'sales', MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'tables of a database in a chosen catalog',
    {
      source: asCase(() => tableChoices(endpoint, { catalogId: ACCOUNT, database: 'sales' })),
      operation: 'GetTables',
      page: (names, NextToken) => json({ TableList: names.map((Name) => ({ Name })), NextToken }),
      names: ['orders', 'refunds', 'late'],
      optionOf: (name) => ({ value: name, label: name }),
      input: { CatalogId: ACCOUNT, DatabaseName: 'sales', MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'versions of a table',
    {
      source: asCase(() => tableVersionChoices(endpoint, { database: 'sales', table: 'orders' })),
      operation: 'GetTableVersions',
      page: (ids, NextToken) =>
        json({ TableVersions: ids.map((VersionId) => ({ VersionId, Table: { Name: 'orders' } })), NextToken }),
      names: ['0', '1', '2'],
      optionOf: (id) => ({ value: id, label: id, description: 'orders' }),
      input: { DatabaseName: 'sales', TableName: 'orders', MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'versions of a table in a chosen catalog',
    {
      source: asCase(() => tableVersionChoices(endpoint, { catalogId: ACCOUNT, database: 'sales', table: 'orders' })),
      operation: 'GetTableVersions',
      page: (ids, NextToken) => json({ TableVersions: ids.map((VersionId) => ({ VersionId })), NextToken }),
      names: ['0', '1', '2'],
      optionOf: (id) => ({ value: id, label: id }),
      input: { CatalogId: ACCOUNT, DatabaseName: 'sales', TableName: 'orders', MaxResults: 50 },
      token: 'NextToken',
    },
  ],
  [
    'MSK clusters',
    {
      source: asCase(() => mskClusterChoices(endpoint)),
      operation: 'ListClustersV2',
      page: (names, nextToken) =>
        json({
          clusterInfoList: names.map((name) => ({
            clusterArn: mskArn(name),
            clusterName: name,
            state: 'ACTIVE',
            clusterType: name === 'burst' ? 'SERVERLESS' : 'PROVISIONED',
          })),
          nextToken,
        }),
      names: ['orders', 'burst', 'late'],
      optionOf: (name) => ({
        value: mskArn(name),
        label: name,
        description: `${mskArn(name)} · ACTIVE · ${name === 'burst' ? 'SERVERLESS' : 'PROVISIONED'}`,
      }),
      input: { maxResults: '50' },
      token: 'nextToken',
    },
  ],
  [
    'topics of a cluster',
    {
      source: asCase(() => topicChoices(endpoint, mskArn('orders'))),
      operation: 'ListTopics',
      page: (names, nextToken) =>
        json({
          topics: names.map((name) => ({
            topicName: name,
            topicArn: topicArn(name),
            partitionCount: name === 'placed' ? 1 : 3,
          })),
          nextToken,
        }),
      names: ['placed', 'shipped', 'late'],
      optionOf: (name) => ({
        value: name,
        label: name,
        description: `${topicArn(name)} · ${name === 'placed' ? '1 partition' : '3 partitions'}`,
      }),
      input: { cluster: mskArn('orders'), maxResults: '50' },
      token: 'nextToken',
    },
  ],
  [
    'Redshift clusters',
    {
      source: asCase(() => redshiftClusterChoices(endpoint)),
      operation: 'DescribeClusters',
      // The emulator gives every cluster the same address, so the options differ by identifier alone.
      page: (names, marker) =>
        redshift(
          names.map((id) => ({ id, address: '0.0.0.0', port: 5439, db: 'dev' })),
          marker,
        ),
      names: ['warehouse', 'reports', 'late'],
      optionOf: (id) => ({
        value: id,
        label: id,
        description: 'jdbc:redshift://0.0.0.0:5439/dev · available · dev',
      }),
      input: { MaxRecords: '50' },
      token: 'Marker',
    },
  ],
  [
    'Elasticsearch domains',
    {
      source: asCase(() => domainChoices(endpoint, 'Elasticsearch', 'arn')),
      operation: 'es:ListDomainNames',
      named: 'ListDomainNames',
      page: (names) => domains('Elasticsearch', names),
      names: ['logs', 'metrics', 'late'],
      optionOf: (name) => ({
        value: domainArn(name),
        label: name,
        description: `${domainArn(name)} · https://127.0.0.1:9/es/${name}`,
      }),
      input: {},
    },
  ],
  [
    'OpenSearch domains',
    {
      source: asCase(() => domainChoices(endpoint, 'OpenSearch', 'endpoint')),
      operation: 'os:ListDomainNames',
      named: 'ListDomainNames',
      page: (names) => domains('OpenSearch', names),
      names: ['search', 'audit', 'late'],
      optionOf: (name) => ({
        value: `https://127.0.0.1:9/os/${name}`,
        label: name,
        description: `https://127.0.0.1:9/os/${name} · ${domainArn(name)}`,
      }),
      input: { engineType: 'OpenSearch' },
    },
  ],
  [
    'collections',
    {
      source: asCase(() => collectionChoices(endpoint)),
      operation: 'ListCollections',
      page: (ids, nextToken) =>
        json({ collectionSummaries: ids.map((id) => ({ id, name: `${id}-name`, status: 'ACTIVE' })), nextToken }),
      names: ['c1', 'c2', 'c3'],
      optionOf: (id) => ({
        value: `https://127.0.0.1:9/${id}`,
        label: `${id}-name`,
        description: `https://127.0.0.1:9/${id} · ${id} · ACTIVE`,
      }),
      input: { maxResults: 50 },
      token: 'nextToken',
    },
  ],
];

const collectionDetails = ({ ids }: Fields) =>
  json({
    collectionDetails: (ids as string[]).map((id) => ({ id, collectionEndpoint: `https://127.0.0.1:9/${id}` })),
    collectionErrorDetails: [],
  });

describe.each(cases)(
  'the choices of %s',
  (_name, { source, operation, named, page, names, optionOf, input, token }) => {
    const [first, second, third] = names;

    beforeEach(() => {
      handlers['es:Describe'] = ({ name }) => domain(String(name), `127.0.0.1:9/es/${String(name)}`);
      handlers['os:Describe'] = ({ name }) => domain(String(name), `127.0.0.1:9/os/${String(name)}`);
      handlers.BatchGetCollection = collectionDetails;
    });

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

      const failed = { operation: named ?? operation };
      handlers[operation] = notImplemented;
      act(() => result.current.restart(''));
      await waitFor(() => expect(result.current.failure).toMatchObject({ kind: 'not-implemented', ...failed }));
      expect(result.current.options).toBeUndefined();

      handlers[operation] = () => new Response(null, { status: 403 });
      act(() => result.current.restart(''));
      await waitFor(() => expect(result.current.failure).toMatchObject(failed));
      expect(result.current.failure?.kind).not.toBe('not-implemented');
      expect(result.current.options).toBeUndefined();
    });
  },
);

describe('a choice that depends on a parent', () => {
  const sources: [string, Case['source']][] = [
    ['tables without a database', asCase(() => tableChoices(endpoint, { catalogId: ACCOUNT }))],
    ['columns without a table', asCase(() => columnChoices(endpoint, { database: 'sales', table: '' }))],
    ['versions without a table', asCase(() => tableVersionChoices(endpoint, { database: 'sales' }))],
    ['topics without a cluster', asCase(() => topicChoices(endpoint, undefined))],
    ['topics of a cleared cluster', asCase(() => topicChoices(endpoint, ''))],
  ];

  it.each(sources)('asks nothing for %s', async (_name, sourceOf) => {
    const source = sourceOf();
    expect(source.ready).toBe(false);
    expect(await source.read(endpoint, '', undefined, never)).toEqual({ items: [] });
    expect(sent).toEqual([]);
  });

  /** Each child under two parents: its request, the member naming the parent, and an answer of one item. */
  const children: [string, string, (parent: string) => ChoiceSource<never>, (input: Fields) => unknown, Answer][] = [
    [
      'databases of another catalog',
      'GetDatabases',
      (parent) => asCase(() => databaseChoices(endpoint, { catalogId: parent }))(),
      ({ CatalogId }) => CatalogId,
      ({ CatalogId }) => json({ DatabaseList: [{ Name: `of-${String(CatalogId)}` }] }),
    ],
    [
      'tables of another catalog',
      'GetTables',
      (parent) => asCase(() => tableChoices(endpoint, { catalogId: parent, database: 'sales' }))(),
      ({ CatalogId }) => CatalogId,
      ({ CatalogId }) => json({ TableList: [{ Name: `of-${String(CatalogId)}` }] }),
    ],
    [
      'tables of another database',
      'GetTables',
      (parent) => asCase(() => tableChoices(endpoint, { database: parent }))(),
      ({ DatabaseName }) => DatabaseName,
      ({ DatabaseName }) => json({ TableList: [{ Name: `of-${String(DatabaseName)}` }] }),
    ],
    [
      'columns of another database',
      'GetTables',
      (parent) => asCase(() => columnChoices(endpoint, { database: parent, table: 'orders' }))(),
      ({ DatabaseName }) => DatabaseName,
      ({ DatabaseName }) =>
        json({
          TableList: [{ Name: 'orders', StorageDescriptor: { Columns: [{ Name: `of-${String(DatabaseName)}` }] } }],
        }),
    ],
    [
      'versions of another table',
      'GetTableVersions',
      (parent) => asCase(() => tableVersionChoices(endpoint, { database: 'sales', table: parent }))(),
      ({ TableName }) => TableName,
      ({ TableName }) => json({ TableVersions: [{ VersionId: `of-${String(TableName)}` }] }),
    ],
    [
      'topics of another cluster',
      'ListTopics',
      (parent) => asCase(() => topicChoices(endpoint, parent))(),
      ({ cluster }) => cluster,
      ({ cluster }) => json({ topics: [{ topicName: `of-${String(cluster)}` }] }),
    ],
  ];

  it.each(children)('leaves out a late answer for the %s', async (_name, operation, sourceOf, parentOf, answer) => {
    let answerLate: () => void = () => undefined;
    handlers[operation] = (input) =>
      parentOf(input) === 'first'
        ? new Promise<Response>((resolve) => {
            answerLate = () => {
              void Promise.resolve(answer(input)).then(resolve);
            };
          })
        : answer(input);
    let parent = 'first';
    const { result, rerender } = openField(() => sourceOf(parent));
    await waitFor(() => expect(inputs(operation)).toHaveLength(1));
    parent = 'second';
    rerender();
    await waitFor(() => expect(result.current.options?.map(({ value }) => value)).toEqual(['of-second']));
    await act(async () => {
      answerLate();
      await Promise.resolve();
    });
    expect(result.current.options?.map(({ value }) => value)).toEqual(['of-second']);
  });
});

describe('Glue', () => {
  it('gives each table its typed columns, and a column field those of its own table', async () => {
    handlers.GetTables = ({ NextToken }) =>
      NextToken === 'more'
        ? json({ TableList: [table('refunds')] })
        : json({ TableList: [{ Name: 'orders' }], NextToken: 'more' });
    const scope = { catalogId: ACCOUNT, database: 'sales' };
    expect((await getTables(endpoint, scope, undefined, never)).items).toEqual([{ name: 'orders', columns: [] }]);
    expect((await getTables(endpoint, scope, 'more', never)).items[0]?.columns).toEqual([
      { name: 'id', type: 'bigint' },
      { name: 'day', type: 'string' },
    ]);

    sent = [];
    const { result } = openField(() => columnChoices(endpoint, { ...scope, table: 'refunds' }));
    await waitFor(() =>
      expect(result.current.options).toEqual([
        { value: 'id', label: 'id', description: 'bigint' },
        { value: 'day', label: 'day', description: 'string' },
      ]),
    );
    const asked = { CatalogId: ACCOUNT, DatabaseName: 'sales', MaxResults: 50 };
    expect(inputs('GetTables')).toEqual([asked, { ...asked, NextToken: 'more' }]);
  });

  it('tells a table that is gone from one without columns', async () => {
    handlers.GetTables = () => json({ TableList: [{ Name: 'orders' }] });
    const held = openField(() => columnChoices(endpoint, { database: 'sales', table: 'orders' }));
    await waitFor(() => expect(held.result.current.options).toEqual([]));
    expect(held.result.current.failure).toBeUndefined();

    const gone = openField(() => columnChoices(endpoint, { database: 'sales', table: 'refunds' }));
    await waitFor(() =>
      expect(gone.result.current.failure).toEqual({
        kind: 'other',
        operation: 'GetTables',
        code: 'Table refunds was not found',
      }),
    );
  });

  it('keeps the reason of a database or a table deleted after it was chosen', async () => {
    handlers.GetTables = () => refused('EntityNotFoundException', 'Database sales not found.');
    handlers.GetTableVersions = () => refused('EntityNotFoundException', 'Table orders not found.');
    const scope = { database: 'sales', table: 'orders' };
    await expect(getTables(endpoint, scope, undefined, never)).rejects.toMatchObject({
      failure: { operation: 'GetTables', code: 'EntityNotFoundException', message: 'Database sales not found.' },
    });
    await expect(getTableVersions(endpoint, scope, undefined, never)).rejects.toMatchObject({
      failure: { operation: 'GetTableVersions', code: 'EntityNotFoundException', message: 'Table orders not found.' },
    });
  });

  it.each([
    [CATALOG_ARN, ACCOUNT],
    [`${CATALOG_ARN}/s3tablescatalog/lake`, `${ACCOUNT}:s3tablescatalog/lake`],
    ['arn:aws:glue:us-east-1:000000000000:database/sales', undefined],
    [undefined, undefined],
  ])('reads the catalog of %s by its ID', (arn, id) => {
    expect(catalogIdOfArn(arn)).toBe(id);
  });
});

it('asks for as many entries as the caller names', async () => {
  handlers.GetCatalogs = () => json({ CatalogList: [] });
  handlers.GetDatabases = () => json({ DatabaseList: [] });
  handlers.GetTables = () => json({ TableList: [] });
  handlers.GetTableVersions = () => json({ TableVersions: [] });
  handlers.ListClustersV2 = () => json({ clusterInfoList: [] });
  handlers.ListTopics = () => json({ topics: [] });
  handlers.DescribeClusters = () => redshift([]);
  handlers.ListCollections = () => json({ collectionSummaries: [] });
  const scope = { database: 'sales', table: 'orders' };
  await Promise.all([
    getCatalogs(endpoint, undefined, never, 1),
    getDatabases(endpoint, {}, undefined, never, 1),
    getTables(endpoint, scope, undefined, never, 1),
    getTableVersions(endpoint, scope, undefined, never, 1),
    listClustersV2(endpoint, undefined, never, 1),
    listTopics(endpoint, mskArn('orders'), undefined, never, 1),
    describeClusters(endpoint, undefined, never, 20),
    listCollections(endpoint, undefined, never, 1),
  ]);
  const sizes = sent.map(({ operation, input }) => [
    operation,
    String(input.MaxResults ?? input.maxResults ?? input.MaxRecords),
  ]);
  expect(Object.fromEntries(sizes)).toEqual({
    GetCatalogs: '1',
    GetDatabases: '1',
    GetTables: '1',
    GetTableVersions: '1',
    ListClustersV2: '1',
    ListTopics: '1',
    DescribeClusters: '20',
    ListCollections: '1',
  });
});

it('shows why the topics of a serverless cluster cannot be listed, and no topic', async () => {
  const message = 'Topic APIs are not supported on serverless clusters.';
  handlers.ListTopics = () => refused('ServerlessUnsupportedException', message);
  const { result } = openField(() => topicChoices(endpoint, mskArn('burst')));
  await waitFor(() =>
    expect(result.current.failure).toMatchObject({
      kind: 'other',
      operation: 'ListTopics',
      code: 'ServerlessUnsupportedException',
      message,
    }),
  );
  expect(result.current.options).toBeUndefined();
  expect(inputs('ListTopics')).toEqual([{ cluster: mskArn('burst'), maxResults: '50' }]);
});

describe('a Redshift cluster', () => {
  it('has a JDBC address only from its whole address, port and database', async () => {
    handlers.DescribeClusters = () =>
      redshift([
        { id: 'whole', address: 'localhost', port: 5439, db: 'dev' },
        { id: 'no-address', port: 5439, db: 'dev' },
        { id: 'no-port', address: 'localhost', db: 'dev' },
        { id: 'no-database', address: 'localhost', port: 5439 },
      ]);
    const { result } = openField(() => redshiftClusterChoices(endpoint));
    await waitFor(() => expect(result.current.options).toHaveLength(4));
    expect(result.current.choices?.map(({ identifier, jdbcUrl }) => [identifier, jdbcUrl])).toEqual([
      ['whole', 'jdbc:redshift://localhost:5439/dev'],
      ['no-address', undefined],
      ['no-port', undefined],
      ['no-database', undefined],
    ]);
    expect(result.current.options?.map(({ disabled }) => disabled)).toEqual([undefined, true, true, true]);
    expect(result.current.options?.[1]).toEqual({
      value: 'no-address',
      label: 'no-address',
      description: 'available · dev',
      disabled: true,
      disabledReason: 'The emulator has not returned the address, port and database of this cluster.',
    });
  });

  it('without an endpoint yet has none', () => {
    expect(redshiftJdbcUrl(undefined, 'dev')).toBeUndefined();
  });
});

describe('the domains', () => {
  it('are those of the engine asked for, described by its own API', async () => {
    handlers['es:ListDomainNames'] = () =>
      json({
        DomainNames: [
          { DomainName: 'logs', EngineType: 'Elasticsearch' },
          { DomainName: 'search', EngineType: 'OpenSearch' },
        ],
      });
    handlers['os:ListDomainNames'] = () => domains('OpenSearch', ['search']);
    handlers['es:Describe'] = () => domain('logs', '127.0.0.1:9/es/logs');
    handlers['os:Describe'] = () => domain('search', 'https://127.0.0.1:9');

    const elasticsearch = openField(() => domainChoices(endpoint, 'Elasticsearch', 'arn'));
    await waitFor(() =>
      expect(elasticsearch.result.current.choices).toEqual([
        { name: 'logs', arn: domainArn('logs'), endpoint: 'https://127.0.0.1:9/es/logs' },
      ]),
    );
    expect(inputs('es:Describe')).toEqual([{ name: 'logs' }]);
    expect(inputs('os:Describe')).toEqual([]);

    // The row chosen by address holds the ARN of the same domain.
    const openSearch = openField(() => domainChoices(endpoint, 'OpenSearch', 'endpoint'));
    await waitFor(() =>
      expect(openSearch.result.current.choices).toEqual([
        { name: 'search', arn: domainArn('search'), endpoint: 'https://127.0.0.1:9' },
      ]),
    );
    expect(openSearch.result.current.options?.[0]?.value).toBe('https://127.0.0.1:9');
    expect(inputs('os:Describe')).toEqual([{ name: 'search' }]);
  });

  it.each([
    ['127.0.0.1:9', 'https://127.0.0.1:9'],
    ['https://127.0.0.1:9', 'https://127.0.0.1:9'],
    ['http://127.0.0.1:9', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('have the address %s as %s', (given, address) => {
    expect(httpsEndpoint(given)).toBe(address);
  });

  it.each([
    ['Elasticsearch', 'es', describeElasticsearchDomain, 'DescribeElasticsearchDomain'],
    ['OpenSearch', 'os', describeDomain, 'DescribeDomain'],
  ] as const)('of %s keep one without an address and one that is gone apart', async (engine, at, read, operation) => {
    handlers[`${at}:ListDomainNames`] = () => domains(engine, ['held', 'new', 'gone']);
    handlers[`${at}:Describe`] = ({ name }) =>
      name === 'gone'
        ? refused('ResourceNotFoundException', 'Domain not found: gone', 404)
        : domain(String(name), name === 'held' ? '127.0.0.1:9' : undefined);
    const { result } = openField(() => domainChoices(endpoint, engine, 'endpoint'));
    await waitFor(() => expect(result.current.options).toHaveLength(3));
    expect(result.current.options?.[0]?.disabled).toBeUndefined();
    expect(result.current.options?.slice(1)).toEqual([
      {
        value: 'new',
        label: 'new',
        description: domainArn('new'),
        disabled: true,
        disabledReason: 'The emulator has not returned an endpoint for this domain.',
      },
      {
        value: 'gone',
        label: 'gone',
        disabled: true,
        disabledReason: 'ResourceNotFoundException: Domain not found: gone',
      },
    ]);

    await expect(read(endpoint, 'gone', never)).rejects.toMatchObject({
      failure: { kind: 'other', operation, code: 'ResourceNotFoundException', message: 'Domain not found: gone' },
    });

    // The emulator lacks the operation: no domain's own fault, so the whole read fails with its name.
    handlers[`${at}:Describe`] = notImplemented;
    act(() => result.current.restart(''));
    await waitFor(() => expect(result.current.failure).toEqual({ kind: 'not-implemented', operation }));
    expect(result.current.options).toBeUndefined();
  });
});

describe('the collections', () => {
  beforeEach(() => {
    handlers.ListCollections = () =>
      json({ collectionSummaries: ['c1', 'c2', 'c3'].map((id) => ({ id, name: `${id}-name`, status: 'ACTIVE' })) });
  });

  it('have an address only where one was returned, each other with its own reason', async () => {
    handlers.BatchGetCollection = () =>
      json({
        collectionDetails: [{ id: 'c1', collectionEndpoint: 'https://127.0.0.1:9' }, { id: 'c3' }],
        collectionErrorDetails: [
          { id: 'c2', errorCode: 'NOT_FOUND', errorMessage: 'The specified Collection is not found.' },
        ],
      });
    const { result } = openField(() => collectionChoices(endpoint));
    await waitFor(() => expect(result.current.options).toHaveLength(3));
    expect(inputs('BatchGetCollection')).toEqual([{ ids: ['c1', 'c2', 'c3'] }]);
    expect(result.current.options).toEqual([
      { value: 'https://127.0.0.1:9', label: 'c1-name', description: 'https://127.0.0.1:9 · c1 · ACTIVE' },
      {
        value: 'c2',
        label: 'c2-name',
        description: 'c2 · ACTIVE',
        disabled: true,
        disabledReason: 'NOT_FOUND: The specified Collection is not found.',
      },
      {
        value: 'c3',
        label: 'c3-name',
        description: 'c3 · ACTIVE',
        disabled: true,
        disabledReason: 'The emulator has not returned an endpoint for this collection.',
      },
    ]);
    const { endpoints, refusals } = await batchGetCollection(endpoint, ['c1', 'c2', 'c3'], never);
    expect([...endpoints]).toEqual([['c1', 'https://127.0.0.1:9']]);
    expect([...refusals]).toEqual([['c2', 'NOT_FOUND: The specified Collection is not found.']]);
  });

  it('fail as a whole when their addresses cannot be read', async () => {
    handlers.BatchGetCollection = notImplemented;
    const { result } = openField(() => collectionChoices(endpoint));
    await waitFor(() =>
      expect(result.current.failure).toEqual({ kind: 'not-implemented', operation: 'BatchGetCollection' }),
    );
    expect(result.current.options).toBeUndefined();
  });

  it('are not asked for by ID when none is held', async () => {
    handlers.ListCollections = () => json({ collectionSummaries: [] });
    const { result } = openField(() => collectionChoices(endpoint));
    await waitFor(() => expect(result.current.options).toEqual([]));
    expect(inputs('BatchGetCollection')).toEqual([]);
  });
});
