import type {
  AmazonopensearchserviceDestinationConfiguration,
  AmazonopensearchserviceDestinationDescription,
  AmazonopensearchserviceDestinationUpdate,
  S3DestinationDescription,
} from '@aws-sdk/client-firehose';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { getButton } from '../../cloudscape-lookups.test';
import type { FieldErrors, GroupProps } from '../common/contract';
import { FormFields } from '../common/form-fields';
import {
  redshiftConfiguration,
  redshiftDraft,
  redshiftErrors,
  redshiftUpdate,
  type HeldRedshift,
  type RedshiftDraft,
} from './redshift';
import { RedshiftFields } from './redshift-fields';
import {
  domainConfiguration,
  domainDraft,
  domainErrors,
  domainUpdate,
  serverlessConfiguration,
  serverlessDraft,
  serverlessErrors,
  serverlessUpdate,
  type DomainDraft,
  type DomainFamily,
  type HeldDomain,
  type HeldServerless,
  type ServerlessDraft,
} from './search';
import { DomainFields, ServerlessFields } from './search-fields';

// The test plays the engine behind the page's `fetch`, in each API's own protocol. Every family is driven through its
// fields and submitted as the create and edit pages submit it.

type Input = Record<string, unknown>;

let handlers: Record<string, (input: Input) => Response>;
let sent: string[];
let endpoint: string;
let port = 9950;

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const domainArn = (name: string) => `arn:aws:es:us-east-1:${ACCOUNT}:domain/${name}`;
const secretArn = (name: string) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${name}-AbCdEf`;
const functionArn = `arn:aws:lambda:us-east-1:${ACCOUNT}:function:transform`;
const jdbc = (database: string) => `jdbc:redshift://0.0.0.0:5439/${database}`;

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const TRUST = encodeURIComponent(
  JSON.stringify({
    Statement: [{ Effect: 'Allow', Principal: { Service: 'firehose.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  }),
);

/** A cluster by its identifier and database; one without a database has no whole address yet. */
const clusters = (rows: [id: string, database?: string][], marker?: string) =>
  xml(
    `<DescribeClustersResponse><DescribeClustersResult><Clusters>${rows
      .map(
        ([id, database]) =>
          `<Cluster><ClusterIdentifier>${id}</ClusterIdentifier><ClusterStatus>available</ClusterStatus>${
            database === undefined ? '' : `<DBName>${database}</DBName>`
          }<Endpoint><Address>0.0.0.0</Address><Port>5439</Port></Endpoint></Cluster>`,
      )
      .join('')}</Clusters>${
      marker === undefined ? '' : `<Marker>${marker}</Marker>`
    }</DescribeClustersResult></DescribeClustersResponse>`,
  );

const ES = '/2015-01-01/';
const OS = '/2021-01-01/';

async function requestOf(request: Request): Promise<{ operation: string; input: Input }> {
  const { pathname } = new URL(request.url);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Input };
  if (pathname === `${ES}domain`) return { operation: 'es:ListDomainNames', input: {} };
  if (pathname === `${OS}domain`) return { operation: 'os:ListDomainNames', input: {} };
  if (/^\/20\d\d-01-01\/(es|opensearch)\/domain\//.test(pathname)) {
    return { operation: 'DescribeDomain', input: { name: pathname.split('/').at(-1) } };
  }
  if (pathname.startsWith('/2015-03-31/functions')) return { operation: 'ListFunctions', input: {} };
  const form = Object.fromEntries(new URLSearchParams(body));
  return { operation: form.Action ?? 'ListBuckets', input: form };
}

/** The domains the emulator holds, by name; `bare` has no endpoint yet. */
const ADDRESSES: Record<string, string | undefined> = {
  orders: '127.0.0.1:9302/_aws/orders',
  events: '127.0.0.1:9302/_aws/events',
  bare: undefined,
};
const address = (name: string) => `https://127.0.0.1:9302/_aws/${name}`;
const domainNames = (engine: string) => () =>
  Response.json({ DomainNames: Object.keys(ADDRESSES).map((DomainName) => ({ DomainName, EngineType: engine })) });

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  sent = [];
  handlers = {
    ListRoles: () =>
      xml(
        `<ListRolesResponse><ListRolesResult><IsTruncated>false</IsTruncated><Roles>${['delivery', 'staging']
          .map(
            (name) =>
              `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${TRUST}</AssumeRolePolicyDocument></member>`,
          )
          .join('')}</Roles></ListRolesResult></ListRolesResponse>`,
      ),
    ListBuckets: () =>
      xml(
        `<ListAllMyBucketsResult><Buckets>${['stage', 'backup']
          .map((name) => `<Bucket><Name>${name}</Name><BucketArn>${bucketArn(name)}</BucketArn></Bucket>`)
          .join('')}</Buckets></ListAllMyBucketsResult>`,
      ),
    ListFunctions: () => Response.json({ Functions: [{ FunctionName: 'transform', FunctionArn: functionArn }] }),
    ListSecrets: () => Response.json({ SecretList: [{ Name: 'login', ARN: secretArn('login') }] }),
    DescribeLogGroups: () => Response.json({ logGroups: [{ logGroupName: '/firehose' }] }),
    DescribeLogStreams: () => Response.json({ logStreams: [{ logStreamName: 'delivery' }] }),
    DescribeClusters: () => clusters([['one', 'dev'], ['two', 'dev'], ['three', 'sales'], ['new']]),
    'es:ListDomainNames': domainNames('Elasticsearch'),
    'os:ListDomainNames': domainNames('OpenSearch'),
    DescribeDomain: ({ name }) =>
      Response.json({ DomainStatus: { ARN: domainArn(String(name)), Endpoint: ADDRESSES[String(name)] } }),
    ListCollections: () =>
      Response.json({
        collectionSummaries: [
          { id: 'c1', name: 'logs', status: 'ACTIVE' },
          { id: 'c2', name: 'gone', status: 'DELETING' },
        ],
      }),
    BatchGetCollection: () =>
      Response.json({
        collectionDetails: [{ id: 'c1', collectionEndpoint: 'https://127.0.0.1:36083' }],
        collectionErrorDetails: [{ id: 'c2', errorCode: 'NOT_FOUND', errorMessage: 'No such collection.' }],
      }),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token-176-s8' });
    const call = await requestOf(request);
    sent.push(call.operation);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input);
  });
});

afterEach(() => vi.unstubAllGlobals());

interface Family<Held, Draft> {
  Fields: ComponentType<GroupProps<Draft> & { creating: boolean }>;
  draft: (held: Held | undefined) => Draft;
  errors: (draft: Draft, start: Draft) => FieldErrors;
  create: (draft: Draft) => unknown;
  update: (draft: Draft, held: Held) => unknown;
}

const REDSHIFT: Family<HeldRedshift, RedshiftDraft> = {
  Fields: RedshiftFields,
  draft: redshiftDraft,
  errors: redshiftErrors,
  create: redshiftConfiguration,
  update: redshiftUpdate,
};
const domainFamily = (family: DomainFamily): Family<HeldDomain, DomainDraft> => ({
  Fields: (props) => <DomainFields {...props} family={family} />,
  draft: domainDraft,
  errors: domainErrors,
  create: domainConfiguration,
  update: domainUpdate,
});
const ELASTICSEARCH = domainFamily('Elasticsearch');
const OPENSEARCH = domainFamily('Amazonopensearchservice');
const SERVERLESS: Family<HeldServerless, ServerlessDraft> = {
  Fields: ServerlessFields,
  draft: serverlessDraft,
  errors: serverlessErrors,
  create: serverlessConfiguration,
  update: serverlessUpdate,
};

/** The family in a form of its own. `submit` gives what is sent, or `'blocked'` for a refused submit. */
function open<Held, Draft>(family: Family<Held, Draft>, held?: Held) {
  const saved = vi.fn<(value: unknown) => void>();
  const { Fields } = family;
  function Form() {
    const [start] = useState(() => family.draft(held));
    const [draft, setDraft] = useState(start);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [attempt, setAttempt] = useState(0);
    return (
      <FormFields connection={{ result: undefined, engineOrigin: endpoint }} errors={errors} attempt={attempt}>
        <Fields path="Family" start={start} draft={draft} onChange={setDraft} creating={held === undefined} />
        <button
          onClick={() => {
            const found = Object.entries(family.errors(draft, start));
            setErrors(Object.fromEntries(found.map(([key, message]) => [`Family.${key}`, message])));
            if (found.length > 0) setAttempt((count) => count + 1);
            else saved(held === undefined ? family.create(draft) : family.update(draft, held));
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
  return {
    submit: (): unknown => {
      saved.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
      return saved.mock.calls.length === 0 ? 'blocked' : saved.mock.calls[0]?.[0];
    },
  };
}

/** The first field of that label: a destination's own stand before those of its S3 locations. */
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

function toggle(label: string, scope?: HTMLElement) {
  act(() => select(label, scope).openDropdown());
}

/** The option `value` of an open list, once it is read. */
function option(label: string, value: string, scope?: HTMLElement) {
  return waitFor(() => {
    const found = select(label, scope).findDropdown().findOptionByValue(value);
    if (found === null) throw new Error(`Waiting for ${value}`);
    return found.getElement();
  });
}

/** Why the option `value` of an open list cannot be chosen, as the list tells it on the option. */
async function refusalOf(label: string, value: string) {
  fireEvent.mouseMove(await option(label, value));
  return waitFor(() => {
    const reason = select(label).findDropdown().findOptionByValue(value)?.findDisabledReason();
    if (reason === null || reason === undefined) throw new Error(`Waiting for the reason of ${value}`);
    return reason.getElement();
  });
}

async function choose(label: string, value: string, scope?: HTMLElement) {
  toggle(label, scope);
  // The field drops the list of an earlier opening once it is told of this one, after the click has returned.
  await act(async () => Promise.resolve());
  await option(label, value, scope);
  act(() => select(label, scope).selectOptionByValue(value));
}

function values(label: string) {
  return select(label)
    .findDropdown()
    .findOptions()
    .map((each) => each.findLabel().getElement().textContent);
}

function type(label: string, value: string, scope: HTMLElement = document.body) {
  const [input] = within(scope).getAllByRole('textbox', { name: label });
  if (input === undefined) throw new Error(`No text field ${label}`);
  fireEvent.change(input, { target: { value } });
}

async function chooseLocation(name: string, bucket: string) {
  await choose('Bucket', bucketArn(bucket), group(name));
  await choose('IAM role', roleArn('staging'), group(name));
  return { RoleARN: roleArn('staging'), BucketARN: bucketArn(bucket) };
}

const STAGING = 'Staging S3 location';
const BACKUP = 'S3 backup location';
const DOCUMENTS = 'S3 location for documents';
const NOT_SET = 'firehose:not-set';

const HELD_S3: S3DestinationDescription = {
  RoleARN: roleArn('gone'),
  BucketARN: bucketArn('gone'),
  Prefix: 'data/',
  ErrorOutputPrefix: '',
  BufferingHints: { SizeInMBs: 7, IntervalInSeconds: 0 },
  CompressionFormat: 'GZIP',
  EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
  CloudWatchLoggingOptions: { Enabled: false },
};
const HELD_COMMON = {
  RoleARN: roleArn('gone'),
  S3DestinationDescription: HELD_S3,
  ProcessingConfiguration: {
    Enabled: false,
    Processors: [
      { Type: 'Lambda' as const, Parameters: [{ ParameterName: 'LambdaArn' as const, ParameterValue: 'gone' }] },
      { Type: 'RecordDeAggregation' as const },
    ],
  },
  RetryOptions: { DurationInSeconds: 0 },
  CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/gone', LogStreamName: 'gone' },
};
const HELD_REDSHIFT: HeldRedshift = {
  ...HELD_COMMON,
  ClusterJDBCURL: jdbc('dev'),
  CopyCommand: { DataTableName: 'orders', DataTableColumns: 'a,b', CopyOptions: "json 'auto'" },
  Username: 'loader',
  SecretsManagerConfiguration: { Enabled: false, SecretARN: secretArn('gone'), RoleARN: roleArn('gone') },
  S3BackupMode: 'Enabled',
  S3BackupDescription: { ...HELD_S3, Prefix: 'copy/' },
};
const HELD_SEARCH = {
  ...HELD_COMMON,
  IndexName: 'orders',
  BufferingHints: { SizeInMBs: 9, IntervalInSeconds: 90 },
  S3BackupMode: 'AllDocuments' as const,
};
const HELD_DOMAIN = {
  ...HELD_SEARCH,
  DomainARN: domainArn('orders'),
  ClusterEndpoint: address('orders'),
  TypeName: '',
  IndexRotationPeriod: 'OneWeek',
  DocumentIdOptions: { DefaultDocumentIdFormat: 'NO_DOCUMENT_ID' },
  VpcConfigurationDescription: {
    SubnetIds: ['subnet-1'],
    RoleARN: roleArn('gone'),
    SecurityGroupIds: ['sg-1'],
    VpcId: 'vpc-1',
  },
} satisfies HeldDomain & AmazonopensearchserviceDestinationDescription;
const HELD_SERVERLESS: HeldServerless = { ...HELD_SEARCH, CollectionEndpoint: 'https://127.0.0.1:36083' };

describe('a Redshift destination on create', () => {
  it('sends the address, copy settings, login and staging location that were set, and no password', async () => {
    const { submit } = open(REDSHIFT);
    await choose('Cluster', 'three');
    await choose('IAM role', roleArn('delivery'));
    type('Table', 'orders');
    const S3Configuration = await chooseLocation(STAGING, 'stage');
    const least = {
      RoleARN: roleArn('delivery'),
      ClusterJDBCURL: jdbc('sales'),
      CopyCommand: { DataTableName: 'orders' },
      S3Configuration,
    };
    expect(submit()).toStrictEqual(least);

    type('Username - optional', 'loader');
    type('Columns - optional', 'id,day');
    type('COPY options - optional', "json 'auto'");
    await choose('Secrets Manager', 'true');
    await choose('Secret', secretArn('login'));
    await choose('Secret access role - optional', roleArn('delivery'));
    type('Retry duration in seconds - optional', '0');
    expect(submit()).toStrictEqual({
      ...least,
      Username: 'loader',
      CopyCommand: { DataTableName: 'orders', DataTableColumns: 'id,day', CopyOptions: "json 'auto'" },
      SecretsManagerConfiguration: { Enabled: true, SecretARN: secretArn('login'), RoleARN: roleArn('delivery') },
      RetryOptions: { DurationInSeconds: 0 },
    });
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  });

  it('needs a location for a backup that is on and sends none for one that is off', async () => {
    const { submit } = open(REDSHIFT);
    await choose('Cluster', 'one');
    await choose('IAM role', roleArn('delivery'));
    type('Table', 'orders');
    await chooseLocation(STAGING, 'stage');
    expect(screen.queryByRole('group', { name: BACKUP })).not.toBeInTheDocument();
    await choose('S3 backup', 'Enabled');
    expect(submit()).toBe('blocked');
    expect(errorOf('Bucket', group(BACKUP))).toBe('Choose a bucket.');
    expect(errorOf('IAM role', group(BACKUP))).toBe('Choose a role.');
    expect(shown('Bucket', group(BACKUP))).toHaveFocus();

    const S3BackupConfiguration = await chooseLocation(BACKUP, 'backup');
    expect(submit()).toMatchObject({ S3BackupMode: 'Enabled', S3BackupConfiguration });
    await choose('S3 backup', 'Disabled');
    const off = submit();
    expect(off).toMatchObject({ S3BackupMode: 'Disabled' });
    expect(off).not.toHaveProperty('S3BackupConfiguration');
  });

  it('asks for every required value and offers no cluster without a whole address', async () => {
    const { submit } = open(REDSHIFT);
    for (const text of ['1–512 characters.', 'Up to 10240 characters.']) {
      expect(screen.getAllByText(text)).not.toHaveLength(0);
    }
    expect(submit()).toBe('blocked');
    expect(errorOf('Cluster')).toBe('Choose a cluster.');
    expect(errorOf('IAM role')).toBe('Choose a role.');
    expect(errorOf('Table')).toBe('Enter a table name.');
    expect(errorOf('Bucket', group(STAGING))).toBe('Choose a bucket.');
    expect(shown('Cluster')).toHaveFocus();
    toggle('Cluster');
    expect(await option('Cluster', 'one')).toHaveTextContent(`one${jdbc('dev')} · available · dev`);
    expect(await refusalOf('Cluster', 'new')).toHaveTextContent('The emulator has not returned the address');
    act(() => select('Cluster').selectOptionByValue('new'));
    expect(submit()).toBe('blocked');
  });
});

describe('a Redshift destination on edit', () => {
  it('sends the whole copy command when one of its members changes', () => {
    const { submit } = open(REDSHIFT, HELD_REDSHIFT);
    type('Table', 'events');
    expect(submit()).toStrictEqual({ CopyCommand: { ...HELD_REDSHIFT.CopyCommand, DataTableName: 'events' } });
    type('Table', 'orders');
    type('COPY options - optional', '');
    expect(submit()).toStrictEqual({ CopyCommand: { ...HELD_REDSHIFT.CopyCommand, CopyOptions: '' } });
    type('COPY options - optional', "json 'auto'");
    expect(submit()).toBeUndefined();
  });

  it('merges the staging and the backup location by member', () => {
    const { submit } = open(REDSHIFT, HELD_REDSHIFT);
    type('Prefix - optional', 'in/', group(STAGING));
    type('Buffer size in MB - optional', '8', group(BACKUP));
    expect(submit()).toStrictEqual({
      S3Update: { Prefix: 'in/' },
      S3BackupUpdate: { BufferingHints: { SizeInMBs: 8, IntervalInSeconds: 0 } },
    });
  });

  it('does not offer to turn an enabled backup off', () => {
    open(REDSHIFT, HELD_REDSHIFT);
    expect(field('S3 backup').getElement()).toHaveTextContent('Once enabled, S3 backup cannot be turned off here.');
    toggle('S3 backup');
    expect(values('S3 backup')).toEqual(['Enabled']);
  });

  it('turns a backup on together with its location', async () => {
    const held = { ...HELD_REDSHIFT, S3BackupMode: 'Disabled' as const, S3BackupDescription: undefined };
    const { submit } = open(REDSHIFT, held);
    await choose('S3 backup', 'Enabled');
    expect(submit()).toBe('blocked');
    const S3BackupUpdate = await chooseLocation(BACKUP, 'backup');
    expect(submit()).toStrictEqual({ S3BackupMode: 'Enabled', S3BackupUpdate });
    await choose('S3 backup', 'Disabled');
    expect(submit()).toBeUndefined();
  });

  it('sends a location that a disabled backup already holds in full, a cleared prefix too', async () => {
    const { submit } = open(REDSHIFT, { ...HELD_REDSHIFT, S3BackupMode: 'Disabled' });
    await choose('S3 backup', 'Enabled');
    type('Prefix - optional', '', group(BACKUP));
    expect(submit()).toStrictEqual({ S3BackupMode: 'Enabled', S3BackupUpdate: { ...HELD_S3, Prefix: '' } });
  });

  it('does not clear a held username, which an update cannot take away', () => {
    const { submit } = open(REDSHIFT, HELD_REDSHIFT);
    type('Username - optional', '');
    expect(submit()).toBe('blocked');
    expect(errorOf('Username - optional')).toBe('Enter a username.');
    type('Username - optional', 'other');
    expect(submit()).toStrictEqual({ Username: 'other' });
  });

  it('shows the held address without naming one of the clusters that share it', async () => {
    const { submit } = open(REDSHIFT, HELD_REDSHIFT);
    toggle('Cluster');
    await option('Cluster', 'one');
    expect(values('Cluster')).toEqual([jdbc('dev'), 'one', 'two', 'three', 'new']);
    expect(shown('Cluster')).toHaveTextContent('What the stream holds now. A cluster in the list has this address.');
    act(() => select('Cluster').selectOptionByValue('two'));
    expect(submit()).toBeUndefined();
    await choose('Cluster', 'three');
    expect(submit()).toStrictEqual({ ClusterJDBCURL: jdbc('sales') });
    await choose('Cluster', jdbc('dev'));
    expect(submit()).toBeUndefined();
  });

  it('finds the held address on a later page', async () => {
    handlers.DescribeClusters = ({ Marker }) =>
      Marker === undefined ? clusters([['three', 'sales']], 'page-2') : clusters([['one', 'dev']]);
    open(REDSHIFT, HELD_REDSHIFT);
    toggle('Cluster');
    await option('Cluster', 'three');
    expect(shown('Cluster')).not.toHaveTextContent("Not in the emulator's list");
    fireEvent.click(getButton('Load more'));
    await option('Cluster', 'one');
    expect(values('Cluster')).toEqual(['three', jdbc('dev'), 'one']);
    expect(shown('Cluster')).toHaveTextContent('A cluster in the list has this address.');
  });
});

describe.each([
  ['Elasticsearch', ELASTICSEARCH, 'es:ListDomainNames'],
  ['OpenSearch', OPENSEARCH, 'os:ListDomainNames'],
])('an %s destination', (engine, family, listing) => {
  const domainLabel = `${engine} domain`;

  it('sends the ARN, the endpoint or both of one domain, and needs one of them', async () => {
    const { submit } = open(family);
    await choose('IAM role', roleArn('delivery'));
    type('Index', 'orders');
    const S3Configuration = await chooseLocation(DOCUMENTS, 'stage');
    const least = { RoleARN: roleArn('delivery'), IndexName: 'orders', S3Configuration };
    expect(submit()).toBe('blocked');
    expect(errorOf(domainLabel)).toBe('Choose a domain or specify a cluster endpoint.');

    await choose(domainLabel, domainArn('orders'));
    expect(sent.filter((operation) => operation.endsWith('ListDomainNames'))).toEqual([listing]);
    expect(submit()).toStrictEqual({ ...least, DomainARN: domainArn('orders') });
    await choose('Cluster endpoint', address('events'));
    const both = { ...least, DomainARN: domainArn('events'), ClusterEndpoint: address('events') };
    expect(submit()).toStrictEqual(both);
    await choose(domainLabel, domainArn('orders'));
    expect(submit()).toStrictEqual({ ...least, DomainARN: domainArn('orders'), ClusterEndpoint: address('orders') });
    await choose(domainLabel, NOT_SET);
    expect(submit()).toStrictEqual({ ...least, ClusterEndpoint: address('orders') });
  });

  it('sends every option in its own type', async () => {
    const { submit } = open(family);
    await choose(domainLabel, domainArn('orders'));
    await choose('IAM role', roleArn('delivery'));
    type('Index', 'orders');
    type('Type - optional', 'doc');
    await choose('Index rotation', 'NoRotation');
    await choose('Document ID', 'FIREHOSE_DEFAULT');
    await choose('Documents to keep', 'AllDocuments');
    const S3Configuration = await chooseLocation(DOCUMENTS, 'stage');
    await choose('Record processing - optional', 'true');
    fireEvent.click(getButton('Add processor'));
    await choose('Processor type', 'Lambda');
    await choose('Lambda function', functionArn);
    const delivery = group('Delivery to the destination');
    type('Buffer size in MB - optional', '100', delivery);
    type('Buffer interval in seconds - optional', '0', delivery);
    type('Retry duration in seconds - optional', '7200', delivery);
    await choose('CloudWatch error logging - optional', 'true', delivery);
    await choose('Log group - optional', '/firehose', delivery);
    await choose('Log stream - optional', 'delivery', delivery);
    expect(submit()).toStrictEqual({
      RoleARN: roleArn('delivery'),
      DomainARN: domainArn('orders'),
      IndexName: 'orders',
      TypeName: 'doc',
      IndexRotationPeriod: 'NoRotation',
      DocumentIdOptions: { DefaultDocumentIdFormat: 'FIREHOSE_DEFAULT' },
      S3BackupMode: 'AllDocuments',
      S3Configuration,
      ProcessingConfiguration: {
        Enabled: true,
        Processors: [{ Type: 'Lambda', Parameters: [{ ParameterName: 'LambdaArn', ParameterValue: functionArn }] }],
      },
      BufferingHints: { SizeInMBs: 100, IntervalInSeconds: 0 },
      RetryOptions: { DurationInSeconds: 7200 },
      CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/firehose', LogStreamName: 'delivery' },
    });
  });

  it('describes every fixed choice and refuses values outside the limits', () => {
    const { submit } = open(family);
    for (const [label, count] of [
      ['Index rotation', 6],
      ['Document ID', 3],
      ['Documents to keep', 3],
    ] as const) {
      toggle(label);
      const options = select(label).findDropdown().findOptions();
      expect(options).toHaveLength(count);
      for (const each of options) expect(each.findDescription()?.getElement().textContent).toMatch(/\.$/);
      toggle(label);
    }
    type('Index', 'i'.repeat(81));
    type('Type - optional', 't'.repeat(101));
    type('Buffer size in MB - optional', '101', group('Delivery to the destination'));
    expect(submit()).toBe('blocked');
    expect(errorOf('Index')).toBe('Use up to 80 characters.');
    expect(errorOf('Type - optional')).toBe('Use up to 100 characters.');
    expect(errorOf('Buffer size in MB - optional', group('Delivery to the destination'))).toBe(
      'Enter a whole number from 1 to 100.',
    );
  });

  it('keeps both values of a held domain together and gives them back', async () => {
    const { submit } = open(family, { ...HELD_DOMAIN, ClusterEndpoint: 'https://elsewhere.invalid' });
    await choose(domainLabel, domainArn('events'));
    expect(submit()).toStrictEqual({ DomainARN: domainArn('events'), ClusterEndpoint: address('events') });
    await choose(domainLabel, domainArn('orders'));
    expect(shown('Cluster endpoint')).toHaveTextContent('https://elsewhere.invalid');
    expect(submit()).toBeUndefined();
  });

  it('asks for another domain when the one picked lacks an endpoint the stream has to keep', async () => {
    const { submit } = open(family, HELD_DOMAIN);
    await choose(domainLabel, domainArn('bare'));
    expect(submit()).toBe('blocked');
    expect(errorOf('Cluster endpoint')).toBe(
      'The emulator has not returned an endpoint for this domain. Choose another domain.',
    );
    toggle('Cluster endpoint');
    await option('Cluster endpoint', address('events'));
    expect(values('Cluster endpoint')).not.toContain('Not set');
    act(() => select('Cluster endpoint').selectOptionByValue(address('events')));
    expect(submit()).toStrictEqual({ DomainARN: domainArn('events'), ClusterEndpoint: address('events') });
  });

  it('sends only what an edit changed', async () => {
    const { submit } = open(family, HELD_DOMAIN);
    type('Type - optional', 'doc');
    await choose('Index rotation', 'OneHour');
    await choose('Document ID', 'FIREHOSE_DEFAULT');
    type('Buffer size in MB - optional', '11', group('Delivery to the destination'));
    type('Prefix - optional', '', group(DOCUMENTS));
    expect(submit()).toStrictEqual({
      TypeName: 'doc',
      IndexRotationPeriod: 'OneHour',
      DocumentIdOptions: { DefaultDocumentIdFormat: 'FIREHOSE_DEFAULT' },
      BufferingHints: { SizeInMBs: 11, IntervalInSeconds: 90 },
      S3Update: { Prefix: '' },
    });
  });
});

it('gives OpenSearch the members of its own types', () => {
  const start = domainDraft(HELD_DOMAIN);
  const configuration: AmazonopensearchserviceDestinationConfiguration = domainConfiguration(start);
  const update: AmazonopensearchserviceDestinationUpdate | undefined = domainUpdate(
    { ...start, IndexName: 'events' },
    HELD_DOMAIN,
  );
  expect(configuration).not.toHaveProperty('VpcConfiguration');
  expect(update).toStrictEqual({ IndexName: 'events' });
});

describe('an OpenSearch Serverless destination', () => {
  it('sends the endpoint of a collection and tells the ones that could not be read apart', async () => {
    const { submit } = open(SERVERLESS);
    toggle('Collection');
    expect(await refusalOf('Collection', 'c2')).toHaveTextContent('NOT_FOUND: No such collection.');
    act(() => select('Collection').selectOptionByValue('https://127.0.0.1:36083'));
    await choose('IAM role', roleArn('delivery'));
    type('Index', 'orders');
    await choose('Documents to keep', 'FailedDocumentsOnly');
    const S3Configuration = await chooseLocation(DOCUMENTS, 'stage');
    expect(submit()).toStrictEqual({
      RoleARN: roleArn('delivery'),
      CollectionEndpoint: 'https://127.0.0.1:36083',
      IndexName: 'orders',
      S3BackupMode: 'FailedDocumentsOnly',
      S3Configuration,
    });
    for (const label of ['Type - optional', 'Index rotation', 'Document ID', 'Cluster endpoint']) {
      expect(() => field(label)).toThrow();
    }
  });

  it('sends only what an edit changed', () => {
    const { submit } = open(SERVERLESS, HELD_SERVERLESS);
    type('Index', 'events');
    type('Retry duration in seconds - optional', '33');
    type('Prefix - optional', 'in/', group(DOCUMENTS));
    expect(submit()).toStrictEqual({
      IndexName: 'events',
      RetryOptions: { DurationInSeconds: 33 },
      S3Update: { Prefix: 'in/' },
    });
  });
});

describe.each([
  ['Redshift', REDSHIFT, HELD_REDSHIFT],
  ['Elasticsearch', ELASTICSEARCH, HELD_DOMAIN],
  ['OpenSearch', OPENSEARCH, HELD_DOMAIN],
  ['OpenSearch Serverless', SERVERLESS, HELD_SERVERLESS],
] as [string, Family<unknown, unknown>, object][])('a held %s destination', (_, family, held) => {
  it('sends nothing until a value differs', () => {
    const { submit } = open(family, held);
    expect(submit()).toBeUndefined();
    type('Retry duration in seconds - optional', '1');
    expect(submit()).toStrictEqual({ RetryOptions: { DurationInSeconds: 1 } });
    type('Retry duration in seconds - optional', '0');
    expect(submit()).toBeUndefined();
  });

  it('keeps a role the emulator does not list, and changes it alone', async () => {
    const { submit } = open(family, held);
    toggle('IAM role');
    await option('IAM role', roleArn('delivery'));
    expect(shown('IAM role')).toHaveTextContent(roleArn('gone'));
    expect(shown('IAM role')).toHaveTextContent("Not in the emulator's list");
    expect(submit()).toBeUndefined();
    act(() => select('IAM role').selectOptionByValue(roleArn('delivery')));
    expect(submit()).toStrictEqual({ RoleARN: roleArn('delivery') });
  });

  it('offers no VPC, and no choice of documents to keep', () => {
    open(family, held);
    expect(screen.queryByText(/VPC|Subnet|Security group/i)).not.toBeInTheDocument();
    expect(() => field('Documents to keep')).toThrow();
  });
});

it.each([
  ['Cluster', REDSHIFT, { ...HELD_REDSHIFT, ClusterJDBCURL: jdbc('old') }, jdbc('old'), 'three'],
  [
    'Elasticsearch domain',
    ELASTICSEARCH,
    { ...HELD_DOMAIN, DomainARN: domainArn('old') },
    domainArn('old'),
    domainArn('events'),
  ],
  [
    'Cluster endpoint',
    OPENSEARCH,
    { ...HELD_DOMAIN, ClusterEndpoint: 'https://old.invalid' },
    'https://old.invalid',
    address('events'),
  ],
  [
    'Collection',
    SERVERLESS,
    { ...HELD_SERVERLESS, CollectionEndpoint: 'https://old.invalid' },
    'https://old.invalid',
    'https://127.0.0.1:36083',
  ],
] as [string, Family<unknown, unknown>, object, string, string][])(
  'keeps a held %s that the emulator does not list',
  async (label, family, held, value, listed) => {
    const { submit } = open(family, held);
    toggle(label);
    await option(label, listed);
    expect(shown(label)).toHaveTextContent(value);
    expect(shown(label)).toHaveTextContent("Not in the emulator's list");
    expect(values(label)).not.toContain(value);
    expect(submit()).toBeUndefined();
  },
);
