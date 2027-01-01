import type { IcebergDestinationDescription } from '@aws-sdk/client-firehose';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { getButton, getHeading, headerDescription, headings } from '../../cloudscape-lookups.test';
import { under, type FieldErrors, type GroupProps } from '../common/contract';
import { FormFields } from '../common/form-fields';
import {
  icebergConfiguration,
  icebergDraft,
  icebergErrors,
  icebergUpdate,
  type IcebergDraft,
} from '../iceberg/iceberg';
import { IcebergFields } from '../iceberg/iceberg-fields';
import { SourceFields } from './source-fields';
import { sourceDraft, sourceErrors, sourceInput, takesDestination } from './sources';

// The test plays the engine behind the page's `fetch`, in each API's own protocol. The source and the Iceberg
// destination are driven through their fields and submitted as the create and the edit page submit them.

type Input = Record<string, unknown>;
type Answer = (input: Input) => Response | Promise<Response>;

let handlers: Record<string, Answer>;
let sent: { operation: string; input: Input }[];
let endpoint: string;
let port = 9890;

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const streamArn = (name: string) => `arn:aws:kinesis:us-east-1:${ACCOUNT}:stream/${name}`;
const clusterArn = (name: string) => `arn:aws:kafka:us-east-1:${ACCOUNT}:cluster/${name}/1-2`;
const secretArn = (name: string) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${name}-AbCdEf`;
const functionArn = (name: string) => `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${name}`;
const SERVICE = 'com.amazonaws.vpce.us-east-1.vpce-svc-00000000000000001';
const CATALOG = `arn:aws:glue:us-east-1:${ACCOUNT}:catalog`;
const LAKE = `${CATALOG}/lake`;

/** Glue's tables with their columns, by catalog and database. */
const GLUE: Record<string, Record<string, Record<string, string[]>>> = {
  [ACCOUNT]: {
    sales: { orders: ['id', 'day'], refunds: ['id', 'reason'] },
    audit: { orders: ['id', 'actor'] },
    empty: {},
  },
  [`${ACCOUNT}:lake`]: { sales: { orders: ['id', 'day'] }, raw: { events: ['id'] } },
};

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const refused = (code: string, message: string) => Response.json({ __type: code, message }, { status: 400 });
const TRUST = encodeURIComponent(
  JSON.stringify({
    Statement: [{ Effect: 'Allow', Principal: { Service: 'firehose.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  }),
);

async function requestOf(request: Request) {
  const url = new URL(request.url);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Input };
  const path = decodeURIComponent(url.pathname);
  if (path === '/api/v2/clusters') return { operation: 'ListClustersV2', input: {} };
  const cluster = /^\/v1\/clusters\/(.+)\/topics$/.exec(path)?.[1];
  if (cluster !== undefined) return { operation: 'ListTopics', input: { cluster } };
  if (path.startsWith('/2015-03-31/functions')) return { operation: 'ListFunctions', input: {} };
  return { operation: new URLSearchParams(body).get('Action') ?? 'ListBuckets', input: {} };
}

const databasesOf = ({ CatalogId = ACCOUNT }: Input) => GLUE[String(CatalogId)] ?? {};

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  sent = [];
  const topics: Record<string, string[]> = { one: ['clicks', 'views'], two: ['views'] };
  handlers = {
    ListRoles: () =>
      xml(
        `<ListRolesResponse><ListRolesResult><IsTruncated>false</IsTruncated><Roles>${['delivery', 'source']
          .map(
            (name) =>
              `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${TRUST}</AssumeRolePolicyDocument></member>`,
          )
          .join('')}</Roles></ListRolesResult></ListRolesResponse>`,
      ),
    ListBuckets: () =>
      xml(
        `<ListAllMyBucketsResult><Buckets>${['lake', 'errors']
          .map((name) => `<Bucket><Name>${name}</Name><BucketArn>${bucketArn(name)}</BucketArn></Bucket>`)
          .join('')}</Buckets></ListAllMyBucketsResult>`,
      ),
    ListStreams: () =>
      Response.json({
        StreamNames: ['events'],
        StreamSummaries: [{ StreamName: 'events', StreamARN: streamArn('events'), StreamStatus: 'ACTIVE' }],
        HasMoreStreams: false,
      }),
    ListClustersV2: () =>
      Response.json({
        clusterInfoList: ['one', 'two', 'three'].map((name) => ({
          clusterArn: clusterArn(name),
          clusterName: name,
          state: 'ACTIVE',
          clusterType: name === 'three' ? 'SERVERLESS' : 'PROVISIONED',
        })),
      }),
    ListTopics: ({ cluster }) => {
      const names = topics[String(cluster).split('/')[1] ?? ''];
      return names === undefined
        ? refused('ServerlessUnsupportedException', 'Topic APIs are not supported on serverless clusters.')
        : Response.json({ topics: names.map((topicName) => ({ topicName, partitionCount: 1 })) });
    },
    ListSecrets: () => Response.json({ SecretList: [{ Name: 'login', ARN: secretArn('login') }] }),
    ListFunctions: () => Response.json({ Functions: [{ FunctionName: 'route', FunctionArn: functionArn('route') }] }),
    DescribeVpcEndpointServiceConfigurations: () =>
      xml(
        `<DescribeVpcEndpointServiceConfigurationsResponse><serviceConfigurationSet><item><serviceId>vpce-svc-1</serviceId><serviceName>${SERVICE}</serviceName><serviceState>Available</serviceState></item></serviceConfigurationSet></DescribeVpcEndpointServiceConfigurationsResponse>`,
      ),
    DescribeLogGroups: () => Response.json({ logGroups: [{ logGroupName: '/a' }] }),
    DescribeLogStreams: () => Response.json({ logStreams: [{ logStreamName: 'delivery' }] }),
    GetCatalogs: () =>
      Response.json({
        CatalogList: [
          { CatalogId: ACCOUNT, Name: ACCOUNT, ResourceArn: CATALOG, Description: 'The default catalog' },
          { CatalogId: `${ACCOUNT}:lake`, Name: 'lake', ResourceArn: LAKE },
        ],
      }),
    GetDatabases: (input) => Response.json({ DatabaseList: Object.keys(databasesOf(input)).map((Name) => ({ Name })) }),
    GetTables: (input) => {
      const tables = databasesOf(input)[String(input.DatabaseName)];
      return tables === undefined
        ? refused('EntityNotFoundException', `Database ${String(input.DatabaseName)} not found.`)
        : Response.json({
            TableList: Object.entries(tables).map(([Name, columns]) => ({
              Name,
              TableType: 'EXTERNAL_TABLE',
              StorageDescriptor: { Columns: columns.map((column) => ({ Name: column, Type: 'string' })) },
            })),
          });
    },
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token-176-s10' });
    const call = await requestOf(request);
    sent.push(call);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input);
  });
});

afterEach(() => vi.unstubAllGlobals());

const asks = (operation: string) => sent.filter((call) => call.operation === operation).map(({ input }) => input);

/** A group in a form of its own. `submit` gives what is sent, or `'blocked'` for a refused submit. */
function open<Draft>(
  Fields: ComponentType<GroupProps<Draft>>,
  path: string,
  first: () => Draft,
  errorsOf: (draft: Draft, start: Draft) => FieldErrors,
  send: (draft: Draft) => unknown,
) {
  const saved = vi.fn<(value: unknown) => void>();
  function Form() {
    const [start] = useState(first);
    const [draft, setDraft] = useState(start);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [attempt, setAttempt] = useState(0);
    return (
      <FormFields connection={{ result: undefined, engineOrigin: endpoint }} errors={errors} attempt={attempt}>
        <Fields path={path} start={start} draft={draft} onChange={setDraft} />
        <button
          onClick={() => {
            const found = errorsOf(draft, start);
            setErrors(path === '' ? found : under(path, found));
            if (Object.keys(found).length > 0) setAttempt((count) => count + 1);
            else saved(send(draft));
          }}
        >
          Submit
        </button>
      </FormFields>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Form />
    </QueryClientProvider>,
  );
  return (): unknown => {
    saved.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    return saved.mock.calls.length === 0 ? 'blocked' : saved.mock.calls[0]?.[0];
  };
}

const openSource = () => open(SourceFields, '', sourceDraft, (draft) => sourceErrors(draft), sourceInput);
const openIceberg = (held?: IcebergDestinationDescription) =>
  open(
    (props: GroupProps<IcebergDraft>) => <IcebergFields {...props} creating={held === undefined} />,
    'IcebergDestination',
    () => icebergDraft(held),
    icebergErrors,
    (draft) => (held === undefined ? icebergConfiguration(draft) : icebergUpdate(draft, held)),
  );

function field(label: string, scope: HTMLElement = document.body) {
  const found = createWrapper(scope)
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  if (found === undefined) throw new Error(`No field ${label}`);
  return found;
}

function select(label: string, scope?: HTMLElement) {
  const found = createWrapper(field(label, scope).getElement()).findSelect();
  if (found === null) throw new Error(`No select ${label}`);
  return found;
}

const shown = (label: string, scope?: HTMLElement) => select(label, scope).findTrigger().getElement();
const errorOf = (label: string, scope?: HTMLElement) => field(label, scope).findError()?.getElement().textContent;
const group = (name: string) => screen.getByRole('group', { name });
const press = (name: string) => fireEvent.click(getButton(name));

/** What opens and closes the section under the header `title`. */
function expander(title: string): HTMLElement {
  const found = createWrapper()
    .findAllExpandableSections()
    .filter((each) => each.findHeaderText()?.getElement().textContent === title);
  if (found.length !== 1) throw new Error(`${String(found.length)} sections are named ${title}.`);
  return (found[0] as (typeof found)[number]).findExpandButton().getElement();
}
const expand = (title: string) => fireEvent.click(expander(title));

/** Opens the list, waits for `value` in it and gives the text of every option. */
async function offered(label: string, value: string, scope?: HTMLElement) {
  const control = select(label, scope);
  act(() => control.openDropdown());
  await waitFor(() => {
    if (control.findDropdown().findOptionByValue(value) === null) throw new Error(`Waiting for ${value}`);
  });
  return control
    .findDropdown()
    .findOptions()
    .map((option) => option.getElement().textContent);
}

async function choose(label: string, value: string, scope?: HTMLElement) {
  await offered(label, value, scope);
  act(() => select(label, scope).selectOptionByValue(value));
}

function type(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByRole('textbox', { name: label }), { target: { value } });
}

/** Waits until every choice below a changed parent was checked: a chain checks its next level at once. */
const checked = () => waitFor(() => expect(screen.queryByText(/^Checking whether/)).toBeNull());

const NOT_SET = 'firehose:not-set';

describe('a source', () => {
  it('is asked for, each type described by what it reads', async () => {
    const submit = openSource();
    expect(submit()).toBe('blocked');
    expect(errorOf('Source')).toBe('Choose a source.');
    expect(await offered('Source', 'DirectPut')).toEqual([
      expect.stringMatching(/^Direct PUTSends DirectPut\..+\.$/),
      expect.stringMatching(/^Kinesis data streamSends KinesisStreamAsSource\..+\.$/),
      expect.stringMatching(/^MSK topicSends MSKAsSource\..+\.$/),
      expect.stringMatching(/^DatabaseSends DatabaseAsSource\..+Needs an Iceberg destination\.$/),
    ]);
  });

  it('takes direct records with an optional hint from 1 to 100', async () => {
    const submit = openSource();
    await choose('Source', 'DirectPut');
    const hint = 'Throughput hint in MB per second - optional';
    expect(screen.getByText('1–100 MB per second.')).toBeInTheDocument();
    expect(submit()).toStrictEqual({ DeliveryStreamType: 'DirectPut' });
    for (const value of [1, 100]) {
      type(hint, String(value));
      expect(submit()).toStrictEqual({
        DeliveryStreamType: 'DirectPut',
        DirectPutSourceConfiguration: { ThroughputHintInMBs: value },
      });
    }
    for (const value of ['0', '101', '1.5', 'fast']) {
      type(hint, value);
      expect(submit()).toBe('blocked');
      expect(errorOf(hint)).toMatch(/^Enter a whole number/);
    }
  });

  it('takes a Kinesis stream with its role, and sends neither under another type', async () => {
    const submit = openSource();
    await choose('Source', 'KinesisStreamAsSource');
    expect(submit()).toBe('blocked');
    expect(errorOf('Kinesis data stream')).toBe('Choose a Kinesis data stream.');
    expect(errorOf('Source access role')).toBe('Choose a role.');
    await choose('Kinesis data stream', streamArn('events'));
    await choose('Source access role', roleArn('source'));
    const kinesis = {
      DeliveryStreamType: 'KinesisStreamAsSource',
      KinesisStreamSourceConfiguration: { KinesisStreamARN: streamArn('events'), RoleARN: roleArn('source') },
    };
    expect(submit()).toStrictEqual(kinesis);
    await choose('Source', 'DirectPut');
    expect(submit()).toStrictEqual({ DeliveryStreamType: 'DirectPut' });
    await choose('Source', 'KinesisStreamAsSource');
    expect(submit()).toStrictEqual(kinesis);
  });
});

describe('an MSK source', () => {
  async function openMsk() {
    const submit = openSource();
    await choose('Source', 'MSKAsSource');
    return submit;
  }

  it.each(['PRIVATE', 'PUBLIC'])('takes a cluster, a topic of it, a role and %s connectivity', async (connectivity) => {
    const submit = await openMsk();
    expect(shown('Topic')).toHaveTextContent('Choose an MSK cluster first');
    expect(shown('Topic')).toBeDisabled();
    expect(submit()).toBe('blocked');
    expect(errorOf('MSK cluster')).toBe('Choose an MSK cluster.');
    expect(errorOf('Connectivity')).toBe('Choose a connectivity.');
    await choose('MSK cluster', clusterArn('one'));
    expect(submit()).toBe('blocked');
    expect(errorOf('Topic')).toBe('Choose a topic.');
    await choose('Topic', 'clicks');
    await choose('Source access role', roleArn('source'));
    await choose('Connectivity', connectivity);
    const msk = {
      MSKClusterARN: clusterArn('one'),
      TopicName: 'clicks',
      AuthenticationConfiguration: { RoleARN: roleArn('source'), Connectivity: connectivity },
    };
    expect(submit()).toStrictEqual({ DeliveryStreamType: 'MSKAsSource', MSKSourceConfiguration: msk });

    type('Start date in UTC - optional', '1970-01-01');
    expect(submit()).toBe('blocked');
    expect(errorOf('Start date in UTC - optional')).toBe('Enter a valid date and time, or leave both empty.');
    type('Start time in UTC - optional', '00:00:00');
    expect(submit()).toStrictEqual({
      DeliveryStreamType: 'MSKAsSource',
      MSKSourceConfiguration: { ...msk, ReadFromTimestamp: new Date(0) },
    });
  });

  it('keeps a topic the new cluster holds and clears one it lacks', async () => {
    const submit = await openMsk();
    await choose('MSK cluster', clusterArn('one'));
    await choose('Topic', 'views');
    await choose('Source access role', roleArn('source'));
    await choose('Connectivity', 'PRIVATE');
    await choose('MSK cluster', clusterArn('two'));
    await checked();
    expect(submit()).toMatchObject({
      MSKSourceConfiguration: { MSKClusterARN: clusterArn('two'), TopicName: 'views' },
    });
    await choose('MSK cluster', clusterArn('one'));
    await choose('Topic', 'clicks');
    await choose('MSK cluster', clusterArn('two'));
    expect(await screen.findByText('Choose a topic for two.')).toBeInTheDocument();
    expect(shown('Topic')).not.toHaveTextContent('clicks');
    expect(submit()).toBe('blocked');
  });

  it('gives the reason of a refused topic list and never sends the old topic for it', async () => {
    const submit = await openMsk();
    await choose('MSK cluster', clusterArn('one'));
    await choose('Topic', 'clicks');
    await choose('Source access role', roleArn('source'));
    await choose('Connectivity', 'PRIVATE');
    expect(submit()).not.toBe('blocked');
    await choose('MSK cluster', clusterArn('three'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Topic APIs are not supported on serverless clusters.');
    expect(submit()).toBe('blocked');
    expect(errorOf('Topic')).toBe('Studio has not confirmed that three holds clicks.');
    expect(asks('ListTopics').at(-1)).toEqual({ cluster: clusterArn('three') });
  });
});

describe('a database source', () => {
  async function fill(databaseType: string) {
    await choose('Source', 'DatabaseAsSource');
    await choose('Database type', databaseType);
    type('Database endpoint', 'db.invalid');
    type('Port', '3306');
    await choose('VPC endpoint service', SERVICE);
    await choose('Secrets Manager', 'true');
    await choose('Secret', secretArn('login'));
    type('Snapshot watermark table', 'app.watermark');
  }

  function add(noun: string, ...values: string[]) {
    values.forEach((value, index) => {
      press(`Add ${noun}`);
      type(`${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${String(index + 1)}`, value);
    });
  }

  it.each(['MySQL', 'PostgreSQL'])('sends %s with its connection, filters and keys in order', async (databaseType) => {
    const submit = openSource();
    await fill(databaseType);
    const least = {
      Type: databaseType,
      Endpoint: 'db.invalid',
      Port: 3306,
      Databases: {},
      Tables: {},
      SnapshotWatermarkTable: 'app.watermark',
      DatabaseSourceAuthenticationConfiguration: {
        SecretsManagerConfiguration: { Enabled: true, SecretARN: secretArn('login') },
      },
      DatabaseSourceVPCConfiguration: { VpcEndpointServiceName: SERVICE },
    };
    expect(submit()).toStrictEqual({ DeliveryStreamType: 'DatabaseAsSource', DatabaseSourceConfiguration: least });

    await choose('SSL mode - optional', 'Disabled');
    await choose('Secret access role - optional', roleArn('source'));
    expand('Filters and surrogate keys - optional');
    add('database to include', 'app', 'shop');
    add('database to exclude', 'sys');
    add('table to include', 'app.orders');
    add('table to exclude', 'app.tmp');
    add('column to include', 'app.orders.id');
    add('column to exclude', 'app.orders.note');
    add('surrogate key', 'id', 'day', 'hour');
    press('Remove surrogate key 2');
    expect(submit()).toStrictEqual({
      DeliveryStreamType: 'DatabaseAsSource',
      DatabaseSourceConfiguration: {
        ...least,
        SSLMode: 'Disabled',
        Databases: { Include: ['app', 'shop'], Exclude: ['sys'] },
        Tables: { Include: ['app.orders'], Exclude: ['app.tmp'] },
        Columns: { Include: ['app.orders.id'], Exclude: ['app.orders.note'] },
        SurrogateKeys: ['id', 'hour'],
        DatabaseSourceAuthenticationConfiguration: {
          SecretsManagerConfiguration: { Enabled: true, SecretARN: secretArn('login'), RoleARN: roleArn('source') },
        },
      },
    });
  });

  it('names what is missing or out of its limits', async () => {
    const submit = openSource();
    await choose('Source', 'DatabaseAsSource');
    expect(submit()).toBe('blocked');
    expect(shown('Database type')).toHaveFocus();
    for (const [label, message] of [
      ['Database type', 'Choose a database type.'],
      ['Database endpoint', 'Enter the endpoint of the database.'],
      ['Port', 'Enter a whole number from 0 to 65535.'],
      ['VPC endpoint service', 'Choose an endpoint service.'],
      ['Secrets Manager', 'Choose whether to use a secret.'],
      ['Snapshot watermark table', 'Enter the name of the watermark table.'],
    ] as const) {
      expect(errorOf(label)).toBe(message);
    }
    await fill('MySQL');
    type('Port', '65536');
    expand('Filters and surrogate keys - optional');
    press('Add database to include');
    add('surrogate key', 'two words');
    expect(submit()).toBe('blocked');
    expect(errorOf('Port')).toBe('Enter a whole number from 0 to 65535.');
    expect(errorOf('Database to include 1')).toBe('Enter a value or remove this row.');
    expect(errorOf('Surrogate key 1')).toBe('Enter a value without spaces.');
  });

  it('goes with an Iceberg destination alone', () => {
    const draft = { ...sourceDraft(), DeliveryStreamType: 'DatabaseAsSource' } as const;
    expect(sourceErrors(draft, 'ExtendedS3DestinationConfiguration').DeliveryStreamType).toBe(
      'A database source needs an Iceberg destination.',
    );
    expect(sourceErrors(draft, 'IcebergDestinationConfiguration').DeliveryStreamType).toBeUndefined();
    expect(takesDestination('DirectPut', 'SnowflakeDestinationConfiguration')).toBe(true);
    expect(takesDestination('MSKAsSource', 'IcebergDestinationConfiguration')).toBe(true);
  });
});

const HELD: IcebergDestinationDescription = {
  RoleARN: roleArn('gone'),
  CatalogConfiguration: { CatalogARN: CATALOG, WarehouseLocation: 's3://lake/' },
  AppendOnly: false,
  SchemaEvolutionConfiguration: { Enabled: false },
  TableCreationConfiguration: { Enabled: false },
  DestinationTableConfigurationList: [
    {
      DestinationDatabaseName: 'sales',
      DestinationTableName: 'orders',
      UniqueKeys: ['id', 'day'],
      PartitionSpec: { Identity: [{ SourceName: 'day' }] },
      S3ErrorOutputPrefix: '',
    },
  ],
  ProcessingConfiguration: { Enabled: false, Processors: [] },
  S3BackupMode: 'FailedDataOnly',
  S3DestinationDescription: {
    RoleARN: roleArn('gone'),
    BucketARN: bucketArn('gone'),
    Prefix: 'in/',
    BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 0 },
    CompressionFormat: 'GZIP',
    EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
    CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/a', LogStreamName: 's3' },
  },
  BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 300 },
  RetryOptions: { DurationInSeconds: 0 },
  CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/a', LogStreamName: 'top' },
};
const [HELD_TABLE] = HELD.DestinationTableConfigurationList ?? [];

describe('an Iceberg destination on create', () => {
  /** What every create needs, for the first table of `database`. */
  async function fillLeast(database = 'sales', table = 'orders') {
    await choose('Destination role', roleArn('delivery'));
    await choose('Database', database);
    await choose('Table', table);
    await choose('Bucket', bucketArn('errors'));
    await choose('IAM role', roleArn('delivery'), group('S3 location'));
  }
  const LEAST = {
    RoleARN: roleArn('delivery'),
    CatalogConfiguration: {},
    DestinationTableConfigurationList: [{ DestinationDatabaseName: 'sales', DestinationTableName: 'orders' }],
    S3Configuration: { RoleARN: roleArn('delivery'), BucketARN: bucketArn('errors') },
  };

  it('needs its roles, a table and a bucket, and reads the default catalog without one', async () => {
    const submit = openIceberg();
    expect(submit()).toBe('blocked');
    expect(errorOf('Destination role')).toBe('Choose a role.');
    expect(errorOf('Database')).toBe('Choose a database.');
    expect(shown('Table')).toHaveTextContent('Choose a database first');
    expect(errorOf('Bucket')).toBe('Choose a bucket.');
    await fillLeast();
    expect(submit()).toStrictEqual(LEAST);
    expect(asks('GetDatabases').every(({ CatalogId }) => CatalogId === undefined)).toBe(true);
  });

  it('tells its own delivery settings and role from those of the S3 location', () => {
    openIceberg();
    expect(headings(3).map((each) => each.textContent)).toEqual([
      'Catalog',
      'Tables',
      'Table 1',
      'S3 location',
      'Delivery to Iceberg',
    ]);
    const delivery = expander('Delivery buffering, retry and logging - optional');
    const heading = getHeading('Delivery to Iceberg', 3);
    expect(heading.compareDocumentPosition(delivery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field('Destination role').getElement()).toHaveTextContent('writing to the Iceberg tables');
    expect(headerDescription('S3 location')).toMatch(/Its IAM role is for writing to this bucket\.$/);
  });

  it('writes the bucket and the path into the exact warehouse URI', async () => {
    const submit = openIceberg();
    await fillLeast();
    const location = () => (submit() as typeof LEAST).CatalogConfiguration;
    type('Warehouse path - optional', 'wh/ team=a');
    expect(submit()).toBe('blocked');
    expect(errorOf('Warehouse bucket - optional')).toBe('Choose a bucket for the path.');
    await choose('Warehouse bucket - optional', 'lake');
    expect(location()).toStrictEqual({ WarehouseLocation: 's3://lake/wh/ team=a' });
    type('Warehouse path - optional', '');
    expect(location()).toStrictEqual({ WarehouseLocation: 's3://lake' });
  });

  it('scopes databases, tables and typed columns to what is chosen above them', async () => {
    const submit = openIceberg();
    await choose('Glue catalog - optional', LAKE);
    expect(await offered('Database', 'raw')).toEqual(['sales', 'raw']);
    act(() => select('Database').selectOptionByValue('raw'));
    expect(await offered('Table', 'events')).toEqual(['eventsEXTERNAL_TABLE']);
    act(() => select('Table').selectOptionByValue('events'));
    press('Add unique key to table 1');
    expect(await offered('Unique key 1', 'id')).toEqual(['idstring']);
    act(() => select('Unique key 1').selectOptionByValue('id'));
    press('Add partition column to table 1');
    await choose('Partition column 1', 'id');
    await choose('Destination role', roleArn('delivery'));
    await choose('Bucket', bucketArn('errors'));
    await choose('IAM role', roleArn('delivery'), group('S3 location'));
    expect(submit()).toStrictEqual({
      ...LEAST,
      CatalogConfiguration: { CatalogARN: LAKE },
      DestinationTableConfigurationList: [
        {
          DestinationDatabaseName: 'raw',
          DestinationTableName: 'events',
          UniqueKeys: ['id'],
          PartitionSpec: { Identity: [{ SourceName: 'id' }] },
        },
      ],
    });
    expect(asks('GetTables').every(({ CatalogId }) => CatalogId === `${ACCOUNT}:lake`)).toBe(true);
  });

  it('takes a typed table and typed columns only while table creation is on', async () => {
    const submit = openIceberg();
    await fillLeast();
    expect(
      createWrapper()
        .findAllFormFields()
        .map((each) => each.findLabel()?.getElement().textContent),
    ).not.toContain('Table to use');
    press('Add unique key to table 1');
    await choose('Unique key 1', 'day');
    await choose('Table creation - optional', 'true');
    await choose('Table to use', 'new');
    expect(submit()).toBe('blocked');
    expect(errorOf('New table name')).toBe('Enter a table name.');
    type('New table name', 'not a name');
    expect(submit()).toBe('blocked');
    type('New table name', 'fresh_1.v2');
    type('Unique key 1', 'customer id');
    expect(submit()).toBe('blocked');
    expect(errorOf('Unique key 1')).toBe('Enter a value without spaces.');
    type('Unique key 1', 'customer');
    expect(submit()).toStrictEqual({
      ...LEAST,
      TableCreationConfiguration: { Enabled: true },
      DestinationTableConfigurationList: [
        { DestinationDatabaseName: 'sales', DestinationTableName: 'fresh_1.v2', UniqueKeys: ['customer'] },
      ],
    });

    await choose('Table creation - optional', 'false');
    expect(shown('Table')).toHaveTextContent('orders');
    expect(await screen.findByText('Choose a column for orders.')).toBeInTheDocument();
    expect(submit()).toBe('blocked');
    await choose('Unique key 1', 'id');
    expect(submit()).toStrictEqual({
      ...LEAST,
      TableCreationConfiguration: { Enabled: false },
      DestinationTableConfigurationList: [
        { DestinationDatabaseName: 'sales', DestinationTableName: 'orders', UniqueKeys: ['id'] },
      ],
    });
  });

  it('takes one table unless a processor selects tables', async () => {
    const submit = openIceberg();
    await fillLeast();
    press('Add table');
    const second = group('Table 2');
    await choose('Database', 'audit', second);
    await choose('Table', 'orders', second);
    const guidance = 'Choose one table unless a Lambda or metadata extraction processor selects tables.';
    expect(submit()).toBe('blocked');
    expect(screen.getAllByText(guidance)).toHaveLength(2);
    expand('Record processing - optional');
    press('Add processor');
    await choose('Processor type', 'Lambda');
    await choose('Lambda function', functionArn('route'));
    press('Move table 2 up');
    expect(submit()).toMatchObject({
      DestinationTableConfigurationList: [
        { DestinationDatabaseName: 'audit', DestinationTableName: 'orders' },
        { DestinationDatabaseName: 'sales', DestinationTableName: 'orders' },
      ],
    });
    press('Remove table 1');
    press('Remove table 1');
    expect(submit()).not.toHaveProperty('DestinationTableConfigurationList');
    await choose('Processor type', 'MetadataExtraction');
    expect(submit()).not.toBe('blocked');
    await choose('Processor type', 'Decompression');
    expect(submit()).toBe('blocked');
  });

  it('offers append only, left out until it is chosen', async () => {
    const submit = openIceberg();
    await fillLeast();
    expect(submit()).toStrictEqual(LEAST);
    await choose('Append only - optional', 'true');
    expect(submit()).toStrictEqual({ ...LEAST, AppendOnly: true });
    await choose('Append only - optional', 'false');
    expect(submit()).toStrictEqual({ ...LEAST, AppendOnly: false });
  });

  it('sends every field, and no backup mode', async () => {
    const submit = openIceberg();
    await fillLeast();
    await choose('Glue catalog - optional', CATALOG);
    await choose('Warehouse bucket - optional', 'lake');
    type('Warehouse path - optional', 'wh');
    await choose('Append only - optional', 'true');
    await choose('Schema evolution - optional', 'true');
    await choose('Table creation - optional', 'true');
    type('Error output prefix of this table - optional', 'orders/');
    expand('Delivery buffering, retry and logging - optional');
    const delivery = group('Delivery');
    type('Buffer size in MB - optional', '9', delivery);
    type('Buffer interval in seconds - optional', '0', delivery);
    type('Retry duration in seconds - optional', '400', delivery);
    await choose('CloudWatch error logging - optional', 'true', delivery);
    await choose('Log group - optional', '/a', delivery);
    await choose('Log stream - optional', 'delivery', delivery);
    type('Prefix - optional', 'failed/', group('S3 location'));
    await checked();
    expect(submit()).toStrictEqual({
      RoleARN: roleArn('delivery'),
      CatalogConfiguration: { CatalogARN: CATALOG, WarehouseLocation: 's3://lake/wh' },
      AppendOnly: true,
      SchemaEvolutionConfiguration: { Enabled: true },
      TableCreationConfiguration: { Enabled: true },
      DestinationTableConfigurationList: [
        { DestinationDatabaseName: 'sales', DestinationTableName: 'orders', S3ErrorOutputPrefix: 'orders/' },
      ],
      S3Configuration: { ...LEAST.S3Configuration, Prefix: 'failed/' },
      BufferingHints: { SizeInMBs: 9, IntervalInSeconds: 0 },
      RetryOptions: { DurationInSeconds: 400 },
      CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/a', LogStreamName: 'delivery' },
    });
  });
});

describe('an Iceberg destination on edit', () => {
  it.each([
    ['full', HELD],
    [
      'sparse',
      { RoleARN: roleArn('gone'), CatalogConfiguration: {}, S3DestinationDescription: HELD.S3DestinationDescription },
    ],
  ] as [string, IcebergDestinationDescription][])('sends nothing for an untouched %s one', (name, held) => {
    const table =
      name === 'full'
        ? {}
        : { DestinationTableConfigurationList: [{ ...HELD_TABLE, PartitionSpec: {}, UniqueKeys: [] }] };
    expect(openIceberg({ ...held, ...table } as IcebergDestinationDescription)()).toBeUndefined();
  });

  const WITHOUT_APPEND_ONLY = { ...HELD };
  delete WITHOUT_APPEND_ONLY.AppendOnly;
  const APPEND_ONLY = { ...HELD, AppendOnly: true };
  const RETRY = 'Retry duration in seconds - optional';

  it.each([
    ['On', APPEND_ONLY],
    ['Off', HELD],
    ['Not specified', WITHOUT_APPEND_ONLY],
  ])('shows append only as %s, with nothing to change it, and sends nothing by itself', (state, held) => {
    const submit = openIceberg(held);
    const pairs = createWrapper()
      .findAllKeyValuePairs()
      .flatMap((each) => each.findItems())
      .filter((item) => item.findLabel()?.getElement().textContent === 'Append only');
    expect(pairs.map((item) => item.findValue()?.getElement().textContent)).toEqual([state]);
    const controls = pairs.flatMap((pair) => {
      const item = createWrapper(pair.getElement());
      return [
        ...item.findAllSelects(),
        ...item.findAllToggles(),
        ...item.findAllCheckboxes(),
        ...item.findAllRadioGroups(),
        ...item.findAllTiles(),
        ...item.findAllSegmentedControls(),
        ...item.findAllInputs(),
        ...item.findAllButtons(),
        ...item.findAllButtonDropdowns(),
        ...item.findAllToggleButtons(),
        ...item.findAllLinks(),
      ];
    });
    expect(controls).toEqual([]);
    expect(
      createWrapper()
        .findAllFormFields()
        .map((each) => each.findLabel()?.getElement().textContent)
        .filter((label) => label?.startsWith('Append only')),
    ).toEqual([]);
    expect(submit()).toBeUndefined();
    type(RETRY, '60', group('Delivery'));
    expect(submit()).toStrictEqual({
      RetryOptions: { DurationInSeconds: 60 },
      ...(state === 'On' && { AppendOnly: true }),
    });
    type(RETRY, '0', group('Delivery'));
    expect(submit()).toBeUndefined();
  });

  it('keeps append only beside another changed member', async () => {
    const submit = openIceberg(APPEND_ONLY);
    await choose('CloudWatch error logging - optional', 'false', group('Delivery'));
    expect(submit()).toStrictEqual({
      AppendOnly: true,
      CloudWatchLoggingOptions: { Enabled: false, LogGroupName: '/a', LogStreamName: 'top' },
    });
  });

  it('sends each changed member alone and whole', async () => {
    const submit = openIceberg(HELD);
    await choose('Schema evolution - optional', 'true');
    expect(submit()).toStrictEqual({ SchemaEvolutionConfiguration: { Enabled: true } });
    await choose('Schema evolution - optional', 'false');
    type('Warehouse path - optional', 'wh');
    expect(submit()).toStrictEqual({
      CatalogConfiguration: { CatalogARN: CATALOG, WarehouseLocation: 's3://lake/wh' },
    });
    type('Warehouse path - optional', '');
    type('Prefix - optional', 'other/', group('S3 location'));
    expect(submit()).toStrictEqual({ S3Configuration: { ...HELD.S3DestinationDescription, Prefix: 'other/' } });
    type('Prefix - optional', 'in/', group('S3 location'));
    type('Buffer size in MB - optional', '6', group('Delivery'));
    expect(submit()).toStrictEqual({ BufferingHints: { SizeInMBs: 6, IntervalInSeconds: 300 } });
    type('Buffer size in MB - optional', '5', group('Delivery'));
    expect(submit()).toBeUndefined();
  });

  it('keeps both names of the top logging when it is switched off, apart from the logging of S3', async () => {
    const submit = openIceberg(HELD);
    await choose('CloudWatch error logging - optional', 'false', group('Delivery'));
    expect(submit()).toStrictEqual({
      CloudWatchLoggingOptions: { Enabled: false, LogGroupName: '/a', LogStreamName: 'top' },
    });
    await choose('CloudWatch error logging - optional', 'true', group('Delivery'));
    await choose('CloudWatch error logging - optional', 'false', group('S3 location'));
    expect(submit()).toStrictEqual({
      S3Configuration: {
        ...HELD.S3DestinationDescription,
        CloudWatchLoggingOptions: { Enabled: false, LogGroupName: '/a', LogStreamName: 's3' },
      },
    });
  });

  it('sends the whole table list for one changed prefix or column', async () => {
    const submit = openIceberg(HELD);
    type('Error output prefix of this table - optional', 'orders/');
    expect(submit()).toStrictEqual({
      DestinationTableConfigurationList: [{ ...HELD_TABLE, S3ErrorOutputPrefix: 'orders/' }],
    });
    type('Error output prefix of this table - optional', '');
    press('Remove partition column 1 of table 1');
    press('Remove unique key 1 of table 1');
    expect(submit()).toStrictEqual({
      DestinationTableConfigurationList: [
        {
          DestinationDatabaseName: 'sales',
          DestinationTableName: 'orders',
          UniqueKeys: ['day'],
          S3ErrorOutputPrefix: '',
        },
      ],
    });
  });

  it('keeps what the new catalog holds, with the warehouse beside it', async () => {
    const submit = openIceberg(HELD);
    await choose('Glue catalog - optional', LAKE);
    expect(submit()).toBe('blocked');
    await checked();
    expect(submit()).toStrictEqual({ CatalogConfiguration: { CatalogARN: LAKE, WarehouseLocation: 's3://lake/' } });
    expect(asks('GetTables').every(({ CatalogId }) => CatalogId === `${ACCOUNT}:lake`)).toBe(true);
    await choose('Glue catalog - optional', NOT_SET);
    await checked();
    expect(submit()).toStrictEqual({ CatalogConfiguration: { WarehouseLocation: 's3://lake/' } });
  });

  it('clears what the new parent lacks and restores the start with it', async () => {
    const submit = openIceberg(HELD);
    await choose('Database', 'audit');
    expect(await screen.findAllByText('Choose a column for orders.')).toHaveLength(2);
    expect(shown('Table')).toHaveTextContent('orders');
    expect(shown('Unique key 1')).toHaveTextContent('id');
    expect(shown('Unique key 2')).not.toHaveTextContent('day');
    expect(submit()).toBe('blocked');
    await choose('Unique key 2', 'actor');
    await choose('Partition column 1', 'actor');
    expect(submit()).toStrictEqual({
      DestinationTableConfigurationList: [
        {
          ...HELD_TABLE,
          DestinationDatabaseName: 'audit',
          UniqueKeys: ['id', 'actor'],
          PartitionSpec: { Identity: [{ SourceName: 'actor' }] },
        },
      ],
    });

    await choose('Database', 'sales');
    await checked();
    expect(shown('Unique key 2')).toHaveTextContent('day');
    expect(submit()).toBeUndefined();
  });

  it('restores a cleared table and its columns when the database returns', async () => {
    const submit = openIceberg(HELD);
    await choose('Database', 'empty');
    expect(await screen.findByText('Choose a table for empty.')).toBeInTheDocument();
    expect(shown('Unique key 1')).toHaveTextContent('Choose a table first');
    expect(submit()).toBe('blocked');
    await choose('Database', 'sales');
    expect(shown('Table')).toHaveTextContent('orders');
    expect(shown('Unique key 2')).toHaveTextContent('day');
    expect(submit()).toBeUndefined();
  });
});
