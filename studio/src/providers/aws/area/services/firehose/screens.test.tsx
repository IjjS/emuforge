import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../test/area-preload';
import { advance, connectedTo, FakeEngine, present, renderApp } from '../../../../../test/home-test-kit';
import { entryFaults } from '../../entries';
import { collectScreens, registryFaults } from '../../screens';
import { ENTRIES, FIREHOSE_PATH, INTRODUCTION, STREAMS_PATH } from './entries';
import { CREATE_STREAM_PATH, editDestinationPath, streamPath } from './paths';
import { SCREENS } from './screens';
import service from './service.json';

await preloadArea(() => import('../../index'));

// The app at a route, with the engine and every AWS API played behind the page's `fetch`.

type Input = Record<string, unknown>;
type Answer = (input: Input, signal: AbortSignal) => Response | Promise<Response>;

const LIST = 'ListDeliveryStreams';
const DESCRIBE = 'DescribeDeliveryStream';
const CREATE = 'CreateDeliveryStream';
const UPDATE = 'UpdateDestination';
const DELETE = 'DeleteDeliveryStream';
const TAGS = 'ListTagsForDeliveryStream';

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const domainArn = (name: string) => `arn:aws:es:us-east-1:${ACCOUNT}:domain/${name}`;
const KINESIS = `arn:aws:kinesis:us-east-1:${ACCOUNT}:stream/events`;
const CLUSTER = `arn:aws:kafka:us-east-1:${ACCOUNT}:cluster/one/1-2`;
const SECRET = `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:login-AbCdEf`;
const VPC_SERVICE = 'com.amazonaws.vpce.us-east-1.vpce-svc-00000000000000001';
const COLLECTION = 'https://127.0.0.1:36083';
const JDBC = 'jdbc:redshift://0.0.0.0:5439/dev';
const ID = 'destinationId-000000000001';
const KEY = 'secret-test-key';

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const refused = (code: string, message: string, status = 400) => Response.json({ __type: code, message }, { status });
const missing = () => refused('ResourceNotFoundException', 'No such stream.');
const TRUST = encodeURIComponent(
  JSON.stringify({
    Statement: [{ Effect: 'Allow', Principal: { Service: 'firehose.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  }),
);

const domains = (EngineType: string) => () => Response.json({ DomainNames: [{ DomainName: 'orders', EngineType }] });
const RESOURCES: Record<string, Answer> = {
  ListRoles: () =>
    xml(
      `<ListRolesResponse><ListRolesResult><IsTruncated>false</IsTruncated><Roles><member><RoleName>delivery</RoleName><Arn>${roleArn('delivery')}</Arn><AssumeRolePolicyDocument>${TRUST}</AssumeRolePolicyDocument></member></Roles></ListRolesResult></ListRolesResponse>`,
    ),
  ListBuckets: () =>
    xml(
      `<ListAllMyBucketsResult><Buckets><Bucket><Name>raw</Name><BucketArn>${bucketArn('raw')}</BucketArn></Bucket></Buckets></ListAllMyBucketsResult>`,
    ),
  ListStreams: () =>
    Response.json({
      StreamNames: ['events'],
      StreamSummaries: [{ StreamName: 'events', StreamARN: KINESIS, StreamStatus: 'ACTIVE' }],
      HasMoreStreams: false,
    }),
  ListClustersV2: () =>
    Response.json({
      clusterInfoList: [{ clusterArn: CLUSTER, clusterName: 'one', state: 'ACTIVE', clusterType: 'PROVISIONED' }],
    }),
  ListTopics: () => Response.json({ topics: [{ topicName: 'clicks', partitionCount: 1 }] }),
  ListSecrets: () => Response.json({ SecretList: [{ Name: 'login', ARN: SECRET }] }),
  ListFunctions: () => Response.json({ Functions: [] }),
  DescribeLogGroups: () => Response.json({ logGroups: [] }),
  DescribeLogStreams: () => Response.json({ logStreams: [] }),
  DescribeVpcEndpointServiceConfigurations: () =>
    xml(
      `<DescribeVpcEndpointServiceConfigurationsResponse><serviceConfigurationSet><item><serviceId>vpce-svc-1</serviceId><serviceName>${VPC_SERVICE}</serviceName><serviceState>Available</serviceState></item></serviceConfigurationSet></DescribeVpcEndpointServiceConfigurationsResponse>`,
    ),
  DescribeClusters: () =>
    xml(
      '<DescribeClustersResponse><DescribeClustersResult><Clusters><Cluster><ClusterIdentifier>one</ClusterIdentifier><ClusterStatus>available</ClusterStatus><DBName>dev</DBName><Endpoint><Address>0.0.0.0</Address><Port>5439</Port></Endpoint></Cluster></Clusters></DescribeClustersResult></DescribeClustersResponse>',
    ),
  'es:ListDomainNames': domains('Elasticsearch'),
  'os:ListDomainNames': domains('OpenSearch'),
  DescribeDomain: () =>
    Response.json({ DomainStatus: { ARN: domainArn('orders'), Endpoint: '127.0.0.1:9302/_aws/orders' } }),
  ListCollections: () => Response.json({ collectionSummaries: [{ id: 'c1', name: 'logs', status: 'ACTIVE' }] }),
  BatchGetCollection: () => Response.json({ collectionDetails: [{ id: 'c1', collectionEndpoint: COLLECTION }] }),
  GetCatalogs: () => Response.json({ CatalogList: [] }),
  GetDatabases: () => Response.json({ DatabaseList: [{ Name: 'sales' }] }),
  GetTables: () =>
    Response.json({
      TableList: [{ Name: 'orders', StorageDescriptor: { Columns: [{ Name: 'id', Type: 'string' }] } }],
    }),
};

async function requestOf(request: Request): Promise<{ operation: string; input: Input }> {
  const path = decodeURIComponent(new URL(request.url).pathname);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Input };
  if (path === '/2015-01-01/domain') return { operation: 'es:ListDomainNames', input: {} };
  if (path === '/2021-01-01/domain') return { operation: 'os:ListDomainNames', input: {} };
  if (/^\/20\d\d-01-01\/(es|opensearch)\/domain\//.test(path)) return { operation: 'DescribeDomain', input: {} };
  if (path === '/api/v2/clusters') return { operation: 'ListClustersV2', input: {} };
  if (path.startsWith('/v1/clusters/')) return { operation: 'ListTopics', input: {} };
  if (path.startsWith('/2015-03-31/functions')) return { operation: 'ListFunctions', input: {} };
  return { operation: new URLSearchParams(body).get('Action') ?? 'ListBuckets', input: {} };
}

let engine: FakeEngine;
let port = 9960;
let handlers: Record<string, Answer>;
let sent: { operation: string; input: Input }[];
let streams: Record<string, Input>;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  engine = new FakeEngine();
  engine.configPort = ++port;
  engine.healthAnswers = [connectedTo('local')];
  sent = [];
  streams = {};
  handlers = {
    ...RESOURCES,
    [LIST]: () => Response.json({ DeliveryStreamNames: Object.keys(streams), HasMoreDeliveryStreams: false }),
    [DESCRIBE]: ({ DeliveryStreamName }) => {
      const stream = streams[String(DeliveryStreamName)];
      return stream === undefined ? missing() : Response.json({ DeliveryStreamDescription: stream });
    },
    [TAGS]: () => Response.json({ Tags: [{ Key: 'env', Value: 'test' }], HasMoreTags: false }),
    [CREATE]: ({ DeliveryStreamName }) => Response.json({ DeliveryStreamARN: `arn:${String(DeliveryStreamName)}` }),
    [UPDATE]: () => Response.json({}),
    [DELETE]: () => Response.json({}),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!(input instanceof Request)) return engine.fetch(input, init);
    const call = await requestOf(input);
    sent.push(call);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input, input.signal);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const asks = (operation: string) => sent.filter((call) => call.operation === operation).map(({ input }) => input);

/** Holds every answer of `operation` until the case gives it, the oldest first. A read that was given up needs none. */
function hold(operation: string) {
  interface Waiting {
    resolve: (response: Response) => void;
    reject: (error: Error) => void;
    signal: AbortSignal;
  }
  const waiting: Waiting[] = [];
  handlers[operation] = (_, signal) => new Promise((resolve, reject) => waiting.push({ resolve, reject, signal }));
  const take = () => {
    const index = waiting.findIndex(({ signal }) => operation !== DESCRIBE || !signal.aborted);
    return index < 0 ? undefined : waiting.splice(index, 1)[0];
  };
  const next = async () => take() ?? waitFor(() => present(take(), operation));
  return {
    answer: async (response: Response) => {
      const { resolve } = await next();
      await act(async () => resolve(response));
    },
    drop: async () => {
      const { reject } = await next();
      await act(async () => reject(new TypeError('Failed to fetch')));
    },
  };
}

function describeStream(name: string, destination: Input, members: Input = {}): Input {
  return {
    DeliveryStreamName: name,
    DeliveryStreamARN: `arn:aws:firehose:us-east-1:${ACCOUNT}:deliverystream/${name}`,
    DeliveryStreamStatus: 'ACTIVE',
    DeliveryStreamType: 'DirectPut',
    VersionId: '7',
    Destinations: [{ DestinationId: ID, ...destination }],
    HasMoreDestinations: false,
    ...members,
  };
}

const HELD_S3 = {
  RoleARN: roleArn('gone'),
  BucketARN: bucketArn('gone'),
  Prefix: 'data/',
  BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 300 },
  CompressionFormat: 'UNCOMPRESSED',
  EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
  CloudWatchLoggingOptions: { Enabled: false },
};
const S3_STREAM = (members?: Input) => describeStream('orders', { ExtendedS3DestinationDescription: HELD_S3 }, members);

// What a user sees and does.

const crumbs = () => present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs').findBreadcrumbLinks();
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const notifications = () => screen.queryByRole('list', { name: 'Notifications' })?.textContent ?? '';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const group = (name: string) => screen.getByRole('group', { name });
const pageText = () => document.body.textContent;

/** The container of that title. */
function section(title: string): HTMLElement {
  const found = createWrapper()
    .findAllContainers()
    .find((each) => each.findHeader()?.getElement().textContent === title);
  return present(found, title).getElement();
}

function field(label: string, scope: HTMLElement = document.body) {
  const found = createWrapper(scope)
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  return present(found, `Field ${label}`);
}

const select = (label: string, scope?: HTMLElement) =>
  present(createWrapper(field(label, scope).getElement()).findSelect(), `Select ${label}`);
const errorOf = (label: string, scope?: HTMLElement) => field(label, scope).findError()?.getElement().textContent;
const input = (label: string, scope?: HTMLElement) =>
  present(createWrapper(field(label, scope).getElement()).findInput(), `Input ${label}`)
    .findNativeInput()
    .getElement();
const type = (label: string, value: string, scope?: HTMLElement) =>
  fireEvent.change(input(label, scope), { target: { value } });

async function choose(label: string, value: string, scope?: HTMLElement) {
  act(() => select(label, scope).openDropdown());
  await waitFor(() => present(select(label, scope).findDropdown().findOptionByValue(value), value));
  act(() => select(label, scope).selectOptionByValue(value));
}

/** Picks the radio option of that value, which is the one a user reads as `name`. */
function chooseRadio(label: string, value: string, name: string | RegExp) {
  const options = present(createWrapper(field(label).getElement()).findRadioGroup(), `Radio group ${label}`);
  act(() => present(options.findInputByValue(value), value).click());
  expect(screen.getByRole('radio', { name })).toBe(options.findInputByValue(value)?.getElement());
  expect(options.findInputByValue(value)?.getElement()).toBeChecked();
}

const optionsOf = (label: string, scope?: HTMLElement) => {
  act(() => select(label, scope).openDropdown());
  const labels = select(label, scope)
    .findDropdown()
    .findOptions()
    .map((each) => each.findLabel().getElement().textContent);
  act(() => select(label, scope).closeDropdown());
  return labels;
};

const S3_LOCATION = { RoleARN: roleArn('delivery'), BucketARN: bucketArn('raw') };
async function chooseLocation(name: string) {
  await choose('Bucket', bucketArn('raw'), group(name));
  await choose('IAM role', roleArn('delivery'), group(name));
}

const CREATE_BUTTON = 'Create delivery stream';
const SAVE = 'Save changes';
const DISCARD = 'Discard what you entered?';

async function openCreate() {
  const app = renderApp(CREATE_STREAM_PATH);
  await heading('Create delivery stream');
  await waitFor(() => expect(button(CREATE_BUTTON)).not.toHaveAttribute('aria-disabled', 'true'));
  return app;
}

/** The least of an S3 stream. */
async function fillS3(name = 'orders.new') {
  type('Delivery stream name', name);
  await choose('Source', 'DirectPut');
  await choose('Destination', 'S3', section('Destination'));
  await chooseLocation('Destination');
}

async function openEdit(stream: Input = S3_STREAM()) {
  const name = String(stream.DeliveryStreamName);
  streams[name] ??= stream;
  const app = renderApp(editDestinationPath(name, ID));
  await screen.findByRole('button', { name: SAVE });
  return app;
}

describe('the routes', () => {
  it('are registered with one entry', () => {
    expect(service).toEqual({ label: 'Amazon Data Firehose', crumb: 'Data Firehose' });
    const folders = [{ folder: 'firehose', screens: SCREENS }];
    expect(registryFaults(folders, () => true)).toEqual([]);
    expect(
      entryFaults([{ folder: 'firehose', groups: ENTRIES, introduction: INTRODUCTION }], collectScreens(folders)),
    ).toEqual([]);
  });

  it('introduces the service on its landing page and asks AWS for nothing', async () => {
    renderApp(FIREHOSE_PATH);
    await heading('Amazon Data Firehose');
    expect(
      screen.getByText('Create delivery streams, inspect their destinations and send test records.'),
    ).toBeInTheDocument();
    expect(crumbs().map((crumb) => crumb.getElement().textContent)).toEqual(['EmuForge', 'AWS', 'Data Firehose']);
    expect(sent).toEqual([]);
  });

  const LISTED = ['Delivery streams', STREAMS_PATH] as const;
  it.each([
    [STREAMS_PATH, /^Delivery streams/, 'Delivery streams', []],
    [CREATE_STREAM_PATH, 'Create delivery stream', 'Create delivery stream', [LISTED]],
    ...['orders', 'create', '.', '..', 'a.b_c-1'].flatMap(
      (name) =>
        [
          [streamPath(name), name, name, [LISTED]],
          [
            editDestinationPath(name, ID),
            'Edit destination',
            `Edit destination ${name}`,
            [LISTED, [name, streamPath(name)]],
          ],
        ] as const,
    ),
  ] as const)('%s has its heading, linked crumbs, entry and notice', async (path, title, documentTitle, links) => {
    renderApp(path);
    await screen.findByRole('heading', { level: 1, name: title });
    const last = documentTitle.startsWith('Edit destination') ? 'Edit destination' : documentTitle;
    expect(crumbs().map((crumb) => crumb.getElement().textContent)).toEqual([
      ...['EmuForge', 'AWS', 'Data Firehose'],
      ...links.map(([text]) => text),
      last,
    ]);
    expect(
      crumbs()
        .slice(3, -1)
        .map((crumb) => crumb.getElement().getAttribute('href')),
    ).toEqual(links.map(([, href]) => href));
    const active = present(createWrapper().findSideNavigation(), 'navigation').findActiveLink()?.getElement();
    expect(active).toHaveAccessibleName('Delivery streams');
    expect(document.title).toBe(`${documentTitle} | EmuForge Studio`);
    await waitFor(() =>
      expect(createWrapper().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
        'These delivery streams are in your local emulator',
      ),
    );
  });
});

describe("a stream's page", () => {
  it('reads tags and description apart, and offers actions for a current description alone', async () => {
    const description = hold(DESCRIBE);
    renderApp(streamPath('orders'));
    expect(await screen.findByText('env')).toBeInTheDocument();
    expect(button('Delete')).toHaveAttribute('aria-disabled', 'true');
    await description.answer(Response.json({ DeliveryStreamDescription: S3_STREAM() }));
    expect(button('Delete')).not.toHaveAttribute('aria-disabled');
    press('Refresh');
    await description.answer(missing());
    expect(await screen.findByText(/was not found\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  async function requestDeletion() {
    streams.orders = S3_STREAM();
    const deletion = hold(DELETE);
    const app = renderApp(streamPath('orders'));
    await waitFor(() => expect(button('Delete')).not.toHaveAttribute('aria-disabled'));
    press('Delete');
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'orders' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(asks(DELETE)).toHaveLength(1));
    return { ...app, deletion };
  }

  it('hands an accepted deletion to the list once', async () => {
    const { router, deletion } = await requestDeletion();
    delete streams.orders;
    await deletion.answer(Response.json({}));
    await heading('Delivery streams');
    expect(router.state.location.pathname).toBe(STREAMS_PATH);
    expect(notifications().match(/Deletion requested for orders\./g)).toHaveLength(1);
  });

  it('ignores a deletion answered after the visit', async () => {
    const { router, deletion } = await requestDeletion();
    await act(() => router.navigate(streamPath('other')));
    await deletion.answer(Response.json({}));
    await heading('other');
    expect(router.state.location.pathname).toBe(streamPath('other'));
    expect(notifications()).not.toContain('Deletion requested');
  });
});

describe('creating a stream', () => {
  const SOURCES = {
    DirectPut: [() => Promise.resolve(), {}],
    KinesisStreamAsSource: [
      async () => {
        await choose('Kinesis data stream', KINESIS);
        await choose('Source access role', roleArn('delivery'));
      },
      { KinesisStreamSourceConfiguration: { KinesisStreamARN: KINESIS, RoleARN: roleArn('delivery') } },
    ],
    MSKAsSource: [
      async () => {
        await choose('MSK cluster', CLUSTER);
        await choose('Topic', 'clicks');
        await choose('Source access role', roleArn('delivery'));
        await choose('Connectivity', 'PRIVATE');
      },
      {
        MSKSourceConfiguration: {
          MSKClusterARN: CLUSTER,
          TopicName: 'clicks',
          AuthenticationConfiguration: { RoleARN: roleArn('delivery'), Connectivity: 'PRIVATE' },
        },
      },
    ],
    DatabaseAsSource: [
      async () => {
        await choose('Database type', 'MySQL');
        type('Database endpoint', 'db.invalid');
        type('Port', '3306');
        await choose('VPC endpoint service', VPC_SERVICE);
        await choose('Secrets Manager', 'true', section('Source'));
        await choose('Secret', SECRET, section('Source'));
        type('Snapshot watermark table', 'app.watermark');
      },
      {
        DatabaseSourceConfiguration: {
          Type: 'MySQL',
          Endpoint: 'db.invalid',
          Port: 3306,
          Databases: {},
          Tables: {},
          SnapshotWatermarkTable: 'app.watermark',
          DatabaseSourceAuthenticationConfiguration: {
            SecretsManagerConfiguration: { Enabled: true, SecretARN: SECRET },
          },
          DatabaseSourceVPCConfiguration: { VpcEndpointServiceName: VPC_SERVICE },
        },
      },
    ],
  } as const satisfies Record<string, readonly [() => Promise<void>, Input]>;

  const domain = (engineName: string) => async () => {
    await choose(`${engineName} domain`, domainArn('orders'));
    await choose('IAM role', roleArn('delivery'), section('Destination'));
    type('Index', 'orders');
    await chooseLocation('S3 location for documents');
  };
  const SEARCH = { RoleARN: roleArn('delivery'), IndexName: 'orders', S3Configuration: S3_LOCATION };

  const PAIRS: [keyof typeof SOURCES, string, () => Promise<void>, Input][] = [
    [
      'DirectPut',
      'S3',
      async () => {
        await chooseLocation('Destination');
        type('Prefix - optional', 'in/', group('Destination'));
      },
      { ExtendedS3DestinationConfiguration: { ...S3_LOCATION, Prefix: 'in/' } },
    ],
    [
      'KinesisStreamAsSource',
      'Redshift',
      async () => {
        await choose('Cluster', 'one');
        await choose('IAM role', roleArn('delivery'), section('Destination'));
        type('Table', 'orders');
        await chooseLocation('Staging S3 location');
      },
      {
        RedshiftDestinationConfiguration: {
          RoleARN: roleArn('delivery'),
          ClusterJDBCURL: JDBC,
          CopyCommand: { DataTableName: 'orders' },
          S3Configuration: S3_LOCATION,
        },
      },
    ],
    [
      'MSKAsSource',
      'Elasticsearch',
      domain('Elasticsearch'),
      { ElasticsearchDestinationConfiguration: { ...SEARCH, DomainARN: domainArn('orders') } },
    ],
    [
      'DirectPut',
      'OpenSearch',
      domain('OpenSearch'),
      { AmazonopensearchserviceDestinationConfiguration: { ...SEARCH, DomainARN: domainArn('orders') } },
    ],
    [
      'DirectPut',
      'OpenSearchServerless',
      async () => {
        await choose('Collection', COLLECTION);
        await choose('IAM role', roleArn('delivery'), section('Destination'));
        type('Index', 'orders');
        await chooseLocation('S3 location for documents');
      },
      { AmazonOpenSearchServerlessDestinationConfiguration: { ...SEARCH, CollectionEndpoint: COLLECTION } },
    ],
    [
      'KinesisStreamAsSource',
      'Splunk',
      async () => {
        type('HEC endpoint', 'https://splunk.invalid:8088');
        await choose('HEC endpoint type', 'Raw');
        await chooseLocation('S3 location');
      },
      {
        SplunkDestinationConfiguration: {
          HECEndpoint: 'https://splunk.invalid:8088',
          HECEndpointType: 'Raw',
          S3Configuration: S3_LOCATION,
        },
      },
    ],
    [
      'DirectPut',
      'HttpEndpoint',
      async () => {
        type('URL', 'https://one.invalid/in');
        type('Access key - optional', KEY);
        await chooseLocation('S3 location');
      },
      {
        HttpEndpointDestinationConfiguration: {
          EndpointConfiguration: { Url: 'https://one.invalid/in', AccessKey: KEY },
          S3Configuration: S3_LOCATION,
        },
      },
    ],
    [
      'MSKAsSource',
      'Snowflake',
      async () => {
        type('Account URL', 'https://one.snowflakecomputing.com');
        for (const label of ['Database', 'Schema', 'Table']) type(label, label.toLowerCase());
        await choose('Destination IAM role', roleArn('delivery'));
        await chooseLocation('S3 location');
      },
      {
        SnowflakeDestinationConfiguration: {
          AccountUrl: 'https://one.snowflakecomputing.com',
          Database: 'database',
          Schema: 'schema',
          Table: 'table',
          RoleARN: roleArn('delivery'),
          S3Configuration: S3_LOCATION,
        },
      },
    ],
    [
      'DatabaseAsSource',
      'Iceberg',
      async () => {
        await choose('Destination role', roleArn('delivery'));
        await choose('Database', 'sales');
        await choose('Table', 'orders');
        await chooseLocation('S3 location');
      },
      {
        IcebergDestinationConfiguration: {
          RoleARN: roleArn('delivery'),
          CatalogConfiguration: {},
          DestinationTableConfigurationList: [{ DestinationDatabaseName: 'sales', DestinationTableName: 'orders' }],
          S3Configuration: S3_LOCATION,
        },
      },
    ],
  ];

  it.each(PAIRS)(
    'from %s to %s sends exactly what was set, first without the optional groups and then with them',
    async (source, kind, fill, destination) => {
      const [fillSource, sourceMembers] = SOURCES[source];
      handlers[CREATE] = () => refused('InvalidArgumentException', 'Once more.');
      await openCreate();
      type('Delivery stream name', 'Orders.v1_a-b');
      await choose('Source', source);
      await fillSource();
      await choose('Destination', kind, section('Destination'));
      await fill();
      press(CREATE_BUTTON);
      const least = {
        DeliveryStreamName: 'Orders.v1_a-b',
        DeliveryStreamType: source,
        ...sourceMembers,
        ...destination,
      };
      await waitFor(() => expect(asks(CREATE)).toEqual([least]));
      await screen.findByText(/Once more\./);

      chooseRadio('Stream encryption - optional', 'AWS_OWNED_CMK', /^Service-owned key/);
      for (const [index, [key, value]] of [
        ['zone', 'b'],
        ['env', ''],
      ].entries()) {
        press('Add tag');
        fireEvent.change(present(screen.getAllByRole('textbox', { name: 'Key' })[index], 'key'), {
          target: { value: key },
        });
        fireEvent.change(present(screen.getAllByRole('textbox', { name: 'Value - optional' })[index], 'value'), {
          target: { value },
        });
      }
      press(CREATE_BUTTON);
      await waitFor(() => expect(asks(CREATE)).toHaveLength(2));
      expect(asks(CREATE)[1]).toEqual({
        ...least,
        DeliveryStreamEncryptionConfigurationInput: { KeyType: 'AWS_OWNED_CMK' },
        Tags: [
          { Key: 'zone', Value: 'b' },
          { Key: 'env', Value: '' },
        ],
      });
      expect(pageText()).not.toContain(KEY);
    },
  );

  it('sends nothing until every required field, the name and the tags are right', async () => {
    await openCreate();
    press(CREATE_BUTTON);
    expect(errorOf('Delivery stream name')).toBe('Enter a name.');
    expect(errorOf('Source')).toBe('Choose a source.');
    expect(errorOf('Destination', section('Destination'))).toBe('Choose a destination.');
    expect(input('Delivery stream name')).toHaveFocus();
    await fillS3();
    for (const [name, message] of [
      ['two words', 'Use letters A–Z or a–z, digits, periods, underscores or hyphens.'],
      ['a'.repeat(65), 'Use up to 64 characters.'],
    ] as const) {
      type('Delivery stream name', name);
      press(CREATE_BUTTON);
      expect(errorOf('Delivery stream name')).toBe(message);
    }
    type('Delivery stream name', 'a'.repeat(64));
    press('Add tag');
    press(CREATE_BUTTON);
    expect(screen.getByRole('textbox', { name: 'Key' })).toHaveFocus();
    fireEvent.change(screen.getByRole('textbox', { name: 'Key' }), { target: { value: 'env' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Value - optional' }), { target: { value: 'v'.repeat(257) } });
    press(CREATE_BUTTON);
    expect(screen.getByRole('textbox', { name: 'Value - optional' })).toHaveFocus();
    expect(screen.getByText('A value can have up to 256 characters.')).toBeInTheDocument();
    press('Remove tag 1');
    chooseRadio('Stream encryption - optional', 'CUSTOMER_MANAGED_CMK', /^Customer managed key/);
    press(CREATE_BUTTON);
    expect(errorOf('KMS key', section('Encryption'))).toBe('Choose a KMS key.');
    expect(asks(CREATE)).toEqual([]);
    chooseRadio('Stream encryption - optional', 'AWS_OWNED_CMK', /^Service-owned key/);
    press(CREATE_BUTTON);
    await waitFor(() => expect(asks(CREATE)).toHaveLength(1));
  });

  it('keeps the guidance in the tags card and adds the reason at fifty tags', async () => {
    await openCreate();
    const card = section('Tags - optional');
    expect(card).toHaveTextContent('Use up to 50 tags. Keys cannot start with aws:.');
    expect(card).not.toHaveTextContent('You can add up to 50 tags.');
    const add = button('Add tag');
    for (let count = 0; count < 50; count += 1) fireEvent.click(add);
    expect(button('Add tag')).toHaveAttribute('aria-disabled', 'true');
    expect(within(card).getByText('Use up to 50 tags. Keys cannot start with aws:.')).toBeInTheDocument();
    expect(within(card).getByText('You can add up to 50 tags.')).toBeInTheDocument();
  });

  it('keeps what is hidden out of the request and brings it back', async () => {
    await openCreate();
    await fillS3();
    await choose('Source', 'DatabaseAsSource');
    expect(optionsOf('Destination', section('Destination'))).toEqual(['Apache Iceberg']);
    expect(screen.queryByRole('group', { name: 'Destination' })).toBeNull();
    press(CREATE_BUTTON);
    expect(errorOf('Destination', section('Destination'))).toBe('A database source needs an Iceberg destination.');
    expect(asks(CREATE)).toEqual([]);
    await choose('Source', 'DirectPut');
    await choose('Destination', 'HttpEndpoint', section('Destination'));
    type('Access key - optional', KEY);
    await choose('Destination', 'S3', section('Destination'));
    press(CREATE_BUTTON);
    await waitFor(() =>
      expect(asks(CREATE)).toEqual([
        {
          DeliveryStreamName: 'orders.new',
          DeliveryStreamType: 'DirectPut',
          ExtendedS3DestinationConfiguration: S3_LOCATION,
        },
      ]),
    );
  });

  it('leaves at once when nothing differs, and asks before it drops a change', async () => {
    const { router } = await openCreate();
    type('Delivery stream name', 'orders');
    press('Cancel');
    for (const answer of ['Keep editing', 'Escape'] as const) {
      const dialog = await screen.findByRole('dialog', { name: DISCARD });
      if (answer === 'Escape') {
        await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
        fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
      } else fireEvent.click(within(dialog).getByRole('button', { name: answer }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(input('Delivery stream name')).toHaveValue('orders');
      press('Cancel');
    }
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await heading('Delivery streams');

    await act(() => router.navigate(CREATE_STREAM_PATH));
    await heading('Create delivery stream');
    type('Delivery stream name', 'orders');
    type('Delivery stream name', '');
    press('Cancel');
    await heading('Delivery streams');
    expect(asks(CREATE)).toEqual([]);
  });

  it.each([
    ['ResourceInUseException', 'Firehose orders.new already exists.', 400, 'CreateDeliveryStream was refused.'],
    ['AccessDeniedException', 'No policy allows it.', 403, 'CreateDeliveryStream was refused.'],
  ])('keeps the draft and the reason of %s', async (code, message, status, title) => {
    handlers[CREATE] = () => refused(code, message, status);
    const { router } = await openCreate();
    await fillS3();
    press(CREATE_BUTTON);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(pageText()).toContain(message);
    expect(input('Delivery stream name')).toHaveValue('orders.new');
    expect(select('Bucket').findTrigger().getElement()).toHaveTextContent('raw');
    expect(router.state.location.pathname).toBe(CREATE_STREAM_PATH);
    expect(button(CREATE_BUTTON)).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('sends one request while it is pending, tells a lost answer and ends at a 501', async () => {
    const creation = hold(CREATE);
    await openCreate();
    await fillS3();
    press(CREATE_BUTTON);
    await waitFor(() => expect(asks(CREATE)).toHaveLength(1));
    fireEvent.submit(present(document.querySelector('form'), 'form'));
    expect(input('Delivery stream name')).toHaveAttribute('readonly');
    await creation.drop();
    expect(await screen.findByText(/Check the list of delivery streams before you retry\./)).toBeInTheDocument();
    expect(asks(CREATE)).toHaveLength(1);
    press(CREATE_BUTTON);
    await creation.answer(refused('NotImplemented', 'Not here.', 501));
    expect(
      (await screen.findAllByText('CreateDeliveryStream — Not implemented by the emulator')).length,
    ).toBeGreaterThan(0);
    expect(button(CREATE_BUTTON)).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(present(document.querySelector('form'), 'form'));
    expect(asks(CREATE)).toHaveLength(2);
  });

  it.each(['listed', 'failed'])('hands the accepted name to a fresh list that is %s', async (outcome) => {
    const list = hold(LIST);
    const { router } = await openCreate();
    await fillS3('a.b');
    press(CREATE_BUTTON);
    await heading('Delivery streams');
    expect(notifications()).toContain('Creation requested for a.b.');
    streams['a.b'] = S3_STREAM({ DeliveryStreamName: 'a.b', DeliveryStreamStatus: 'CREATING' });
    await list.answer(
      outcome === 'listed'
        ? Response.json({ DeliveryStreamNames: ['a.b'], HasMoreDeliveryStreams: false })
        : refused('InternalFailure', 'The list failed.'),
    );
    if (outcome === 'failed') expect(await screen.findByText(/The list failed\./)).toBeInTheDocument();
    expect(notifications()).toContain('Creation requested for a.b.');
    fireEvent.click(present(screen.getAllByRole('link', { name: 'a.b' })[0], 'link'));
    await heading('a.b');
    expect(router.state.location.pathname).toBe(streamPath('a.b'));
  });

  it('starts anew on another target and ignores the answer for the first', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    engine.healthAnswers = [connectedTo('local'), connectedTo('second')];
    const creation = hold(CREATE);
    const { router } = renderApp(CREATE_STREAM_PATH);
    await advance();
    type('Delivery stream name', 'orders.new');
    for (const [label, value, scope] of [
      ['Source', 'DirectPut', 'Source'],
      ['Destination', 'S3', 'Destination'],
      ['Bucket', bucketArn('raw'), 'Destination'],
      ['IAM role', roleArn('delivery'), 'Destination'],
    ] as const) {
      act(() => select(label, section(scope)).openDropdown());
      await advance();
      act(() => select(label, section(scope)).selectOptionByValue(value));
    }
    press(CREATE_BUTTON);
    await advance();
    expect(asks(CREATE)).toHaveLength(1);
    await advance(5_000);
    expect(input('Delivery stream name')).toHaveValue('');
    await creation.answer(Response.json({ DeliveryStreamARN: 'arn' }));
    await advance();
    expect(router.state.location.pathname).toBe(CREATE_STREAM_PATH);
    expect(notifications()).not.toContain('Creation requested');
  });
});

describe('editing a destination', () => {
  const COMMON = { RoleARN: roleArn('gone'), S3DestinationDescription: HELD_S3 };
  const HTTP = {
    HttpEndpointDestinationDescription: {
      ...COMMON,
      EndpointConfiguration: { Url: 'https://one.invalid/in', Name: 'one' },
      RequestConfiguration: {
        ContentEncoding: 'GZIP',
        CommonAttributes: [{ AttributeName: 'env', AttributeValue: 'local' }],
      },
      S3BackupMode: 'FailedDataOnly',
    },
  };
  const DOMAIN = { ...COMMON, DomainARN: domainArn('orders'), IndexName: 'orders', S3BackupMode: 'AllDocuments' };
  const TABLE = { DestinationDatabaseName: 'sales', DestinationTableName: 'orders', UniqueKeys: ['id'] };
  const COPY = { DataTableName: 'orders', DataTableColumns: 'a,b' };

  it.each<[string, Input, () => unknown, () => unknown, Input]>([
    [
      'S3',
      { ExtendedS3DestinationDescription: HELD_S3 },
      () => type('Prefix - optional', 'in/', group('Destination')),
      () => type('Prefix - optional', 'data/', group('Destination')),
      { ExtendedS3DestinationUpdate: { Prefix: 'in/' } },
    ],
    [
      'Redshift',
      { RedshiftDestinationDescription: { ...COMMON, ClusterJDBCURL: JDBC, CopyCommand: COPY } },
      () => type('Table', 'events'),
      () => type('Table', 'orders'),
      { RedshiftDestinationUpdate: { CopyCommand: { ...COPY, DataTableName: 'events' } } },
    ],
    [
      'Elasticsearch',
      { ElasticsearchDestinationDescription: DOMAIN },
      () => type('Index', 'events'),
      () => type('Index', 'orders'),
      { ElasticsearchDestinationUpdate: { IndexName: 'events' } },
    ],
    [
      'OpenSearch',
      { AmazonopensearchserviceDestinationDescription: DOMAIN },
      () => type('Index', 'events'),
      () => type('Index', 'orders'),
      { AmazonopensearchserviceDestinationUpdate: { IndexName: 'events' } },
    ],
    [
      'OpenSearch Serverless',
      {
        AmazonOpenSearchServerlessDestinationDescription: {
          ...COMMON,
          CollectionEndpoint: COLLECTION,
          IndexName: 'orders',
        },
      },
      () => type('Index', 'events'),
      () => type('Index', 'orders'),
      { AmazonOpenSearchServerlessDestinationUpdate: { IndexName: 'events' } },
    ],
    [
      'Splunk',
      {
        SplunkDestinationDescription: {
          HECEndpoint: 'https://splunk.invalid:8088',
          HECEndpointType: 'Raw',
          HECToken: KEY,
          HECAcknowledgmentTimeoutInSeconds: 180,
          S3DestinationDescription: HELD_S3,
        },
      },
      () => type('HEC acknowledgment timeout in seconds', '200'),
      () => type('HEC acknowledgment timeout in seconds', '180'),
      { SplunkDestinationUpdate: { HECAcknowledgmentTimeoutInSeconds: 200 } },
    ],
    [
      'HTTP endpoint',
      HTTP,
      () => choose('Content encoding', 'NONE'),
      () => choose('Content encoding', 'GZIP'),
      {
        HttpEndpointDestinationUpdate: {
          RequestConfiguration: {
            ContentEncoding: 'NONE',
            CommonAttributes: [{ AttributeName: 'env', AttributeValue: 'local' }],
          },
        },
      },
    ],
    [
      'Snowflake',
      {
        SnowflakeDestinationDescription: {
          ...COMMON,
          AccountUrl: 'https://one.snowflakecomputing.com',
          Database: 'db',
          Schema: 'sc',
          Table: 'tb',
        },
      },
      () => type('Table', 'next'),
      () => type('Table', 'tb'),
      { SnowflakeDestinationUpdate: { Table: 'next' } },
    ],
    [
      'Iceberg',
      {
        IcebergDestinationDescription: {
          ...COMMON,
          CatalogConfiguration: {},
          DestinationTableConfigurationList: [TABLE],
        },
      },
      () => type('Error output prefix of this table - optional', 'bad/'),
      () => type('Error output prefix of this table - optional', ''),
      {
        IcebergDestinationUpdate: { DestinationTableConfigurationList: [{ ...TABLE, S3ErrorOutputPrefix: 'bad/' }] },
      },
    ],
  ])('of kind %s sends its change alone with the version read', async (label, destination, change, revert, update) => {
    streams['..'] = describeStream('..', destination, { VersionId: '42' });
    renderApp(editDestinationPath('..', ID));
    const summary = await screen.findByRole('group', { name: 'Destination being edited' });
    for (const text of [label, ID, '42']) expect(summary).toHaveTextContent(text);
    expect(button(SAVE)).toHaveAttribute('aria-disabled', 'true');
    fireEvent.submit(present(document.querySelector('form'), 'form'));
    await change();
    await waitFor(() => expect(button(SAVE)).not.toHaveAttribute('aria-disabled', 'true'));
    await revert();
    expect(button(SAVE)).toHaveAttribute('aria-disabled', 'true');
    expect(asks(UPDATE)).toEqual([]);
    await change();
    press(SAVE);
    await waitFor(() =>
      expect(asks(UPDATE)).toEqual([
        { DeliveryStreamName: '..', CurrentDeliveryStreamVersionId: '42', DestinationId: ID, ...update },
      ]),
    );
  });

  it('asks before an endpoint is saved without its key', async () => {
    await openEdit(describeStream('orders', HTTP));
    type('URL', 'https://two.invalid/in');
    chooseRadio('Endpoint key', 'omit', 'Continue without a key');
    press(SAVE);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(asks(UPDATE)).toEqual([]);
    expect(input('URL')).toHaveValue('https://two.invalid/in');
    press(SAVE);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Continue without a key' }));
    await waitFor(() => expect(asks(UPDATE)).toHaveLength(1));
    expect(asks(UPDATE)[0]).toMatchObject({
      HttpEndpointDestinationUpdate: { EndpointConfiguration: { Url: 'https://two.invalid/in', Name: 'one' } },
    });
  });

  it('tells a missing stream, a missing destination and a failed load, which Retry reads again', async () => {
    const { router } = renderApp(editDestinationPath('gone', ID));
    expect(await screen.findByText(/Delivery stream/, { selector: '[role=status]' })).toHaveTextContent(
      'Delivery stream gone was not found.',
    );
    streams.orders = S3_STREAM();
    await act(() => router.navigate(editDestinationPath('orders', 'destinationId-2')));
    expect(await screen.findByText(/^Destination/, { selector: '[role=status]' })).toHaveTextContent(
      'Destination destinationId-2 was not found.',
    );
    const description = hold(DESCRIBE);
    streams.other = S3_STREAM({ DeliveryStreamName: 'other' });
    await act(() => router.navigate(editDestinationPath('other', ID)));
    expect(await screen.findByText('Loading delivery stream…')).toBeInTheDocument();
    await description.answer(refused('InternalFailure', 'The read failed.'));
    expect(await screen.findByText(/The read failed\./)).toBeInTheDocument();
    press('Retry');
    await description.answer(Response.json({ DeliveryStreamDescription: streams.other }));
    expect(await screen.findByRole('button', { name: SAVE })).toBeInTheDocument();
    expect(asks(UPDATE)).toEqual([]);
  });

  const prefix = () => input('Prefix - optional', group('Destination'));
  const changePrefix = () => fireEvent.change(prefix(), { target: { value: 'in/' } });

  it('reloads a stale edit on demand, keeping the draft until a read succeeds', async () => {
    handlers[UPDATE] = () => refused('ConcurrentModificationException', 'The versions do not match.');
    await openEdit();
    changePrefix();
    press(SAVE);
    expect(await screen.findByText('The stream has changed. Reload to edit the current version.')).toBeInTheDocument();
    expect(pageText()).toContain('The versions do not match.');

    const description = hold(DESCRIBE);
    const reads = asks(DESCRIBE).length;
    press('Reload');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Reloading replaces your edits.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(prefix()).toHaveValue('in/');
    expect(asks(DESCRIBE)).toHaveLength(reads);

    press('Reload');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reload' }));
    await description.answer(refused('InternalFailure', 'The read failed.'));
    expect(await screen.findByText(/The read failed\./)).toBeInTheDocument();
    expect(prefix()).toHaveValue('in/');
    press('Retry');
    await description.answer(missing());
    expect(await screen.findByText(/was not found\./)).toBeInTheDocument();
    expect(prefix()).toHaveValue('in/');

    press('Reload');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reload' }));
    const current = describeStream(
      'orders',
      { ExtendedS3DestinationDescription: { ...HELD_S3, Prefix: 'now/' } },
      { VersionId: '9' },
    );
    await description.answer(Response.json({ DeliveryStreamDescription: current }));
    await waitFor(() => expect(prefix()).toHaveValue('now/'));
    const summary = group('Destination being edited');
    expect(summary).toHaveTextContent('9');
    expect(summary).toHaveFocus();
    expect(pageText()).not.toContain('The versions do not match.');
    expect(asks(UPDATE)).toHaveLength(1);
    changePrefix();
    press(SAVE);
    await waitFor(() => expect(asks(UPDATE)[1]).toMatchObject({ CurrentDeliveryStreamVersionId: '9' }));
  });

  it.each([
    ['InvalidArgumentException', 'Destination Id destinationId-000000000001 not found', 400],
    ['AccessDeniedException', 'No policy allows it.', 403],
  ])('keeps the draft and the reason of %s', async (code, message, status) => {
    handlers[UPDATE] = () => refused(code, message, status);
    await openEdit();
    changePrefix();
    press(SAVE);
    expect(await screen.findByText('UpdateDestination was refused.')).toBeInTheDocument();
    expect(pageText()).toContain(message);
    expect(prefix()).toHaveValue('in/');
    expect(button('Reload')).toBeInTheDocument();
  });

  it('sends one request while it is pending, and ends at a 501', async () => {
    const update = hold(UPDATE);
    await openEdit();
    changePrefix();
    press(SAVE);
    await waitFor(() => expect(asks(UPDATE)).toHaveLength(1));
    fireEvent.submit(present(document.querySelector('form'), 'form'));
    await update.drop();
    expect(await screen.findByText(/Reload to check before you retry\./)).toBeInTheDocument();
    press(SAVE);
    await update.answer(refused('NotImplemented', 'Not here.', 501));
    expect((await screen.findAllByText('UpdateDestination — Not implemented by the emulator')).length).toBeGreaterThan(
      0,
    );
    expect(button(SAVE)).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: 'Reload' })).toBeNull();
    expect(asks(UPDATE)).toHaveLength(2);
  });

  it("returns to the stream's page, and asks only while something differs", async () => {
    await openEdit();
    changePrefix();
    press('Cancel');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
    expect(prefix()).toHaveValue('in/');
    fireEvent.change(prefix(), { target: { value: 'data/' } });
    press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    await heading('orders');
  });

  it.each(['read', 'failed'])('hands the acceptance to the stream page, whose description is %s', async (outcome) => {
    await openEdit();
    changePrefix();
    const description = hold(DESCRIBE);
    press(SAVE);
    await heading('orders');
    expect(notifications()).toContain('Destination update accepted for orders.');
    if (outcome === 'read') {
      await description.answer(Response.json({ DeliveryStreamDescription: S3_STREAM({ VersionId: '8' }) }));
      expect(await screen.findByText('8')).toBeInTheDocument();
    } else {
      await description.answer(refused('InternalFailure', 'The read failed.'));
      expect(await screen.findByText(/The read failed\./)).toBeInTheDocument();
      expect(screen.getByText('The request was accepted. Refresh to see the latest state.')).toBeInTheDocument();
    }
    expect(notifications()).toContain('Destination update accepted for orders.');
  });

  it('ignores an acceptance after the page was left', async () => {
    const update = hold(UPDATE);
    const { router } = await openEdit();
    changePrefix();
    press(SAVE);
    await waitFor(() => expect(asks(UPDATE)).toHaveLength(1));
    await act(() => router.navigate(STREAMS_PATH));
    await update.answer(Response.json({}));
    await heading('Delivery streams');
    expect(router.state.location.pathname).toBe(STREAMS_PATH);
    expect(notifications()).not.toContain('Destination update accepted');
  });
});
