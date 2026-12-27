import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { getButton } from '../../cloudscape-lookups.test';
import { under, type FieldErrors } from '../common/contract';
import { FormFields } from '../common/form-fields';
import {
  extendedS3Configuration,
  extendedS3Draft,
  extendedS3Errors,
  extendedS3Update,
  type HeldExtendedS3,
} from './extended-s3';
import { ExtendedS3Fields } from './extended-s3-fields';

// The test plays the engine behind the page's `fetch`, in each API's own protocol. The destination is driven through
// its fields and submitted as the create and edit pages submit it.

type Input = Record<string, unknown>;
type Answer = (input: Input) => Response | Promise<Response>;

let handlers: Record<string, Answer>;
let sent: { operation: string; input: Input }[];
let endpoint: string;
let port = 9950;

const ACCOUNT = '000000000000';
const OTHER_CATALOG = `${ACCOUNT}:s3tablescatalog`;
const NOT_SET = 'firehose:not-set';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const functionArn = `arn:aws:lambda:us-east-1:${ACCOUNT}:function:transform`;

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const TRUST = encodeURIComponent(
  JSON.stringify({
    Statement: [{ Effect: 'Allow', Principal: { Service: 'firehose.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  }),
);
const roles = (...names: string[]) =>
  xml(
    `<ListRolesResponse><ListRolesResult><IsTruncated>false</IsTruncated><Roles>${names
      .map(
        (name) =>
          `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${TRUST}</AssumeRolePolicyDocument></member>`,
      )
      .join('')}</Roles></ListRolesResult></ListRolesResponse>`,
  );
const buckets = (...names: string[]) =>
  xml(
    `<ListAllMyBucketsResult><Buckets>${names
      .map((name) => `<Bucket><Name>${name}</Name><BucketArn>${bucketArn(name)}</BucketArn></Bucket>`)
      .join('')}</Buckets></ListAllMyBucketsResult>`,
  );
const regions = (...names: string[]) =>
  xml(
    `<DescribeRegionsResponse><regionInfo>${names
      .map((name) => `<item><regionName>${name}</regionName><optInStatus>opt-in-not-required</optInStatus></item>`)
      .join('')}</regionInfo></DescribeRegionsResponse>`,
  );

/** What each catalog holds: databases, their tables and how many versions a table has. */
const GLUE: Record<string, Record<string, Record<string, number>>> = {
  '': { sales: { orders: 2, returns: 1 }, stock: { items: 1 } },
  [ACCOUNT]: { sales: { orders: 2, returns: 1 }, stock: { items: 1 } },
  [OTHER_CATALOG]: { sales: { refunds: 1 } },
};
const databasesOf = ({ CatalogId = '' }: Input) => GLUE[CatalogId as string] ?? {};
const tablesOf = (input: Input) => databasesOf(input)[input.DatabaseName as string] ?? {};

async function requestOf(request: Request) {
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Input };
  if (new URL(request.url).pathname.startsWith('/2015-03-31/functions'))
    return { operation: 'ListFunctions', input: {} };
  const form = new URLSearchParams(body);
  return { operation: form.get('Action') ?? 'ListBuckets', input: Object.fromEntries(form) };
}

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  sent = [];
  handlers = {
    ListRoles: () => roles('delivery', 'glue'),
    ListBuckets: () => buckets('raw', 'copies'),
    ListFunctions: () => Response.json({ Functions: [{ FunctionName: 'transform', FunctionArn: functionArn }] }),
    DescribeRegions: () => regions('us-east-1', 'eu-west-1'),
    GetCatalogs: () =>
      Response.json({ CatalogList: [ACCOUNT, OTHER_CATALOG].map((CatalogId) => ({ CatalogId, Name: CatalogId })) }),
    GetDatabases: (input) => Response.json({ DatabaseList: Object.keys(databasesOf(input)).map((Name) => ({ Name })) }),
    GetTables: (input) => Response.json({ TableList: Object.keys(tablesOf(input)).map((Name) => ({ Name })) }),
    GetTableVersions: (input) =>
      Response.json({
        TableVersions: Array.from({ length: tablesOf(input)[input.TableName as string] ?? 0 }, (_, index) => ({
          VersionId: String(index),
          Table: { Name: input.TableName },
        })),
      }),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token-176-s7' });
    const call = await requestOf(request);
    sent.push(call);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input);
  });
});

afterEach(() => vi.unstubAllGlobals());

/** The destination in a form of its own: a create without `held`. `submit` gives what is sent, or `'blocked'`. */
function open(held?: HeldExtendedS3) {
  const saved = vi.fn<(value: unknown) => void>();
  function Form() {
    const [start] = useState(() => extendedS3Draft(held));
    const [draft, setDraft] = useState(start);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [attempt, setAttempt] = useState(0);
    return (
      <FormFields connection={{ result: undefined, engineOrigin: endpoint }} errors={errors} attempt={attempt}>
        <ExtendedS3Fields path="S3" start={start} draft={draft} onChange={setDraft} />
        <button
          onClick={() => {
            const found = under('S3', extendedS3Errors(draft, start));
            setErrors(found);
            if (Object.keys(found).length > 0) setAttempt((count) => count + 1);
            else saved(held === undefined ? extendedS3Configuration(draft) : extendedS3Update(draft, held));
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

const group = (name: string) => screen.getByRole('group', { name });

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

async function choose(label: string, value: string, scope?: HTMLElement) {
  const control = select(label, scope);
  act(() => control.openDropdown());
  await waitFor(() => {
    if (control.findDropdown().findOptionByValue(value) === null) throw new Error(`Waiting for ${value}`);
  });
  act(() => control.selectOptionByValue(value));
}

function type(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByRole('textbox', { name: label }), { target: { value } });
}

const press = (name: string) => fireEvent.click(getButton(name));

/** Types into the row `at` (from 0) of a list whose inputs carry `label`. */
function typeRow(list: string, label: string, at: number, value: string) {
  const input = within(group(list)).getAllByRole('textbox', { name: label })[at];
  if (input === undefined) throw new Error(`No row ${String(at)} in ${list}`);
  fireEvent.change(input, { target: { value } });
}

const asks = (operation: string) => sent.filter((call) => call.operation === operation).map(({ input }) => input);

async function chooseLocation() {
  await choose('Bucket', bucketArn('raw'), group('Destination'));
  await choose('IAM role', roleArn('delivery'), group('Destination'));
}

async function chooseSchema() {
  await choose('Format conversion', 'true');
  await choose('Glue database', 'sales');
  await choose('Glue table', 'orders');
  await choose('Schema access role', roleArn('glue'));
}

const LOCATION = { RoleARN: roleArn('delivery'), BucketARN: bucketArn('raw') };
const HELD: HeldExtendedS3 = {
  ...LOCATION,
  Prefix: 'in/',
  BufferingHints: { SizeInMBs: 64, IntervalInSeconds: 0 },
  CompressionFormat: 'UNCOMPRESSED',
  EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
  CloudWatchLoggingOptions: { Enabled: false },
  S3BackupMode: 'Disabled',
};
const SCHEMA = {
  RoleARN: roleArn('gone'),
  CatalogId: ACCOUNT,
  DatabaseName: 'sales',
  TableName: 'orders',
  Region: 'mars-north-1',
  VersionId: 'LATEST',
};
const OPEN_X = { ConvertDotsInJsonKeysToUnderscores: false, ColumnToJsonKeyMappings: { ts: 'timestamp' } };
const PARQUET = { BlockSizeBytes: 134217728, Compression: 'GZIP', EnableDictionaryCompression: false } as const;
const CONVERSION = {
  Enabled: true,
  SchemaConfiguration: SCHEMA,
  InputFormatConfiguration: { Deserializer: { OpenXJsonSerDe: OPEN_X } },
  OutputFormatConfiguration: { Serializer: { ParquetSerDe: PARQUET } },
};
const CONVERTING: HeldExtendedS3 = { ...HELD, DataFormatConversionConfiguration: CONVERSION };
const schemaChange = (change: Partial<typeof SCHEMA>) => ({
  DataFormatConversionConfiguration: { ...CONVERSION, SchemaConfiguration: { ...SCHEMA, ...change } },
});

describe('a primary S3 destination on create', () => {
  it('sends the bucket and the role alone when nothing else is set', async () => {
    const { submit } = open();
    await chooseLocation();
    expect(submit()).toStrictEqual(LOCATION);
  });

  it('sends every member that was set', async () => {
    const { submit } = open();
    await chooseLocation();
    type('Prefix - optional', 'in/', group('Destination'));
    type('File extension - optional', '.json.gz');
    type('Time zone - optional', 'Asia/Seoul');
    await choose('Record processing - optional', 'true');
    press('Add processor');
    await choose('Processor type', 'Lambda');
    await choose('Lambda function', functionArn);
    await choose('S3 backup', 'Enabled');
    await choose('Bucket', bucketArn('copies'), group('Backup'));
    await choose('IAM role', roleArn('delivery'), group('Backup'));
    type('Prefix - optional', 'copy/', group('Backup'));
    await choose('Compression format - optional', 'GZIP', group('Backup'));
    expect(submit()).toStrictEqual({
      ...LOCATION,
      Prefix: 'in/',
      FileExtension: '.json.gz',
      CustomTimeZone: 'Asia/Seoul',
      ProcessingConfiguration: {
        Enabled: true,
        Processors: [{ Type: 'Lambda', Parameters: [{ ParameterName: 'LambdaArn', ParameterValue: functionArn }] }],
      },
      S3BackupMode: 'Enabled',
      S3BackupConfiguration: {
        RoleARN: roleArn('delivery'),
        BucketARN: bucketArn('copies'),
        Prefix: 'copy/',
        CompressionFormat: 'GZIP',
      },
    });

    await choose('S3 backup', 'Disabled');
    const disabled = submit();
    expect(disabled).toMatchObject({ S3BackupMode: 'Disabled' });
    expect(disabled).not.toHaveProperty('S3BackupConfiguration');
  });

  it.each([
    ['json', 'Start a file extension with a period.'],
    ['.JSON', "Use lowercase letters, digits and ! - _ . * ' ( ) after the period."],
    ['.', "Use lowercase letters, digits and ! - _ . * ' ( ) after the period."],
    [`.${'a'.repeat(128)}`, 'Use up to 128 characters.'],
  ])('refuses the file extension %s', (extension, message) => {
    const { submit } = open(HELD);
    type('File extension - optional', extension);
    expect(submit()).toBe('blocked');
    expect(errorOf('File extension - optional')).toBe(message);
  });

  it('refuses a time zone of other characters', () => {
    const { submit } = open(HELD);
    type('Time zone - optional', 'UTC+9');
    expect(submit()).toBe('blocked');
    expect(errorOf('Time zone - optional')).toBe('Use letters, slashes and underscores, as in Asia/Seoul.');
  });

  it('asks for the location of an enabled backup', async () => {
    const { submit } = open();
    await chooseLocation();
    await choose('S3 backup', 'Enabled');
    expect(submit()).toBe('blocked');
    expect(errorOf('Bucket', group('Backup'))).toBe('Choose a bucket.');
    expect(errorOf('IAM role', group('Backup'))).toBe('Choose a role.');
    expect(shown('Bucket', group('Backup'))).toHaveFocus();
  });
});

describe('a primary S3 destination on edit', () => {
  it.each([
    ['a basic one', HELD],
    ['one with blank and unlisted values', { ...HELD, Prefix: '', FileExtension: '', CustomTimeZone: 'Mars Base' }],
    ['a partitioned one', { ...HELD, DynamicPartitioningConfiguration: { Enabled: true } }],
    ['a converting one', CONVERTING],
    ['one that stopped converting', { ...HELD, DataFormatConversionConfiguration: { ...CONVERSION, Enabled: false } }],
    ['one with a backup', { ...HELD, S3BackupMode: 'Enabled', S3BackupDescription: HELD as never }],
  ] as [string, HeldExtendedS3][])('sends nothing for %s left as it was', (_, held) => {
    expect(open(held).submit()).toBeUndefined();
  });

  it('clears a prefix and an extension with an explicit empty text', () => {
    const { submit } = open({ ...HELD, FileExtension: '.json' });
    type('Prefix - optional', '');
    type('File extension - optional', '');
    expect(submit()).toStrictEqual({ Prefix: '', FileExtension: '' });
  });

  it('enables a backup with its whole location, the one a stream already holds included', async () => {
    const fresh = open(HELD);
    await choose('S3 backup', 'Enabled');
    expect(fresh.submit()).toBe('blocked');
    await choose('Bucket', bucketArn('copies'), group('Backup'));
    await choose('IAM role', roleArn('delivery'), group('Backup'));
    const location = { RoleARN: roleArn('delivery'), BucketARN: bucketArn('copies') };
    expect(fresh.submit()).toStrictEqual({ S3BackupMode: 'Enabled', S3BackupUpdate: location });

    const held = { ...HELD, S3BackupDescription: { ...location, Prefix: '' } as never };
    const draft = { ...extendedS3Draft(held), S3BackupMode: 'Enabled' as const };
    expect(extendedS3Update(draft, held)).toStrictEqual({
      S3BackupMode: 'Enabled',
      S3BackupUpdate: { ...location, Prefix: '' },
    });
  });

  it('does not offer to turn an enabled backup off and merges its changes by member', () => {
    const { submit } = open({ ...HELD, S3BackupMode: 'Enabled', S3BackupDescription: HELD as never });
    expect(screen.getByText('Once enabled, S3 backup cannot be turned off here.')).toBeInTheDocument();
    expect(() => field('S3 backup')).toThrow('No field S3 backup');
    type('Prefix - optional', 'copy/', group('Backup'));
    expect(submit()).toStrictEqual({ S3BackupUpdate: { Prefix: 'copy/' } });
  });
});

describe('dynamic partitioning', () => {
  it('takes a buffer from 64 MB and a retry duration on create', async () => {
    const { submit } = open();
    await chooseLocation();
    await choose('Dynamic partitioning', 'true');
    type('Retry duration in seconds - optional', '300');
    expect(submit()).toBe('blocked');
    expect(errorOf('Buffer size in MB')).toBe('Enter a whole number from 64 to 128.');
    type('Buffer size in MB', '63');
    expect(submit()).toBe('blocked');
    type('Buffer size in MB', '64');
    expect(submit()).toStrictEqual({
      ...LOCATION,
      BufferingHints: { SizeInMBs: 64 },
      DynamicPartitioningConfiguration: { Enabled: true, RetryOptions: { DurationInSeconds: 300 } },
    });

    await choose('Dynamic partitioning', 'false');
    type('Buffer size in MB - optional', '5');
    expect(submit()).toMatchObject({ DynamicPartitioningConfiguration: { Enabled: false } });
    expect(submit()).not.toHaveProperty('DynamicPartitioningConfiguration.RetryOptions');
  });

  it('cannot be switched on edit and sends a changed retry with the switch', () => {
    const { submit } = open({
      ...HELD,
      DynamicPartitioningConfiguration: { Enabled: true, RetryOptions: { DurationInSeconds: 300 } },
    });
    expect(() => field('Dynamic partitioning')).toThrow('No field Dynamic partitioning');
    type('Prefix - optional', 'out/');
    expect(submit()).toStrictEqual({ Prefix: 'out/' });
    type('Retry duration in seconds - optional', '0');
    expect(submit()).toStrictEqual({
      Prefix: 'out/',
      DynamicPartitioningConfiguration: { Enabled: true, RetryOptions: { DurationInSeconds: 0 } },
    });
    type('Buffer size in MB', '63');
    expect(submit()).toBe('blocked');
  });

  it('is neither switched nor given a retry where the stream has none', () => {
    open(HELD);
    expect(() => field('Dynamic partitioning')).toThrow('No field Dynamic partitioning');
    expect(screen.queryByRole('textbox', { name: 'Retry duration in seconds - optional' })).toBeNull();
  });
});

describe('format conversion', () => {
  it('sends OpenX mappings and every Parquet setting in its own type', async () => {
    const { submit } = open();
    await chooseLocation();
    await chooseSchema();
    await choose('Input format', 'OpenXJsonSerDe');
    await choose('Convert dots in JSON keys', 'true');
    await choose('Ignore case of JSON keys', 'false');
    press('Add mapping');
    expect(within(group('Column mappings - optional')).getByRole('textbox', { name: 'Column' })).toHaveFocus();
    typeRow('Column mappings - optional', 'Column', 0, 'ts');
    typeRow('Column mappings - optional', 'JSON key', 0, 'time stamp');
    await choose('Output format', 'ParquetSerDe');
    type('Block size in bytes - optional', '67108864');
    type('Page size in bytes - optional', '65536');
    type('Maximum padding in bytes - optional', '0');
    await choose('Parquet compression', 'GZIP');
    await choose('Dictionary compression', 'false');
    await choose('Writer version', 'V2');
    expect(submit()).toStrictEqual({
      ...LOCATION,
      DataFormatConversionConfiguration: {
        Enabled: true,
        SchemaConfiguration: { DatabaseName: 'sales', TableName: 'orders', RoleARN: roleArn('glue') },
        InputFormatConfiguration: {
          Deserializer: {
            OpenXJsonSerDe: {
              ConvertDotsInJsonKeysToUnderscores: true,
              CaseInsensitive: false,
              ColumnToJsonKeyMappings: { ts: 'time stamp' },
            },
          },
        },
        OutputFormatConfiguration: {
          Serializer: {
            ParquetSerDe: {
              BlockSizeBytes: 67108864,
              PageSizeBytes: 65536,
              MaxPaddingBytes: 0,
              Compression: 'GZIP',
              EnableDictionaryCompression: false,
              WriterVersion: 'V2',
            },
          },
        },
      },
    });
  });

  it('sends Hive timestamps in order and every ORC setting in its own type', async () => {
    const { submit } = open();
    await chooseLocation();
    await chooseSchema();
    await choose('Input format', 'HiveJsonSerDe');
    for (const [at, format] of ['yyyy-MM-dd', 'dropped', 'millis'].entries()) {
      press('Add timestamp format');
      typeRow('Timestamp formats - optional', 'Format', at, format);
    }
    press('Remove timestamp format 2');
    expect(getButton('Add timestamp format')).toHaveFocus();
    await choose('Output format', 'OrcSerDe');
    type('Stripe size in bytes - optional', '8388608');
    type('Block size in bytes - optional', '67108864');
    type('Rows between index entries - optional', '1000');
    await choose('Stripe padding', 'true');
    type('Padding tolerance - optional', '0.05');
    await choose('ORC compression', 'ZLIB');
    press('Add column');
    typeRow('Bloom filter columns - optional', 'Column', 0, 'id');
    type('Bloom filter false positive probability - optional', '0');
    type('Dictionary key threshold - optional', '1');
    await choose('ORC file version', 'V0_11');
    expect(submit()).toMatchObject({
      DataFormatConversionConfiguration: {
        InputFormatConfiguration: {
          Deserializer: { HiveJsonSerDe: { TimestampFormats: ['yyyy-MM-dd', 'millis'] } },
        },
        OutputFormatConfiguration: {
          Serializer: {
            OrcSerDe: {
              StripeSizeBytes: 8388608,
              BlockSizeBytes: 67108864,
              RowIndexStride: 1000,
              EnablePadding: true,
              PaddingTolerance: 0.05,
              Compression: 'ZLIB',
              BloomFilterColumns: ['id'],
              BloomFilterFalsePositiveProbability: 0,
              DictionaryKeyThreshold: 1,
              FormatVersion: 'V0_11',
            },
          },
        },
      },
    });
  });

  it('asks for the schema and both formats, and sends a format without settings as an empty one', async () => {
    const { submit } = open(HELD);
    await choose('Format conversion', 'true');
    expect(submit()).toBe('blocked');
    expect(errorOf('Glue database')).toBe('Choose a database.');
    expect(errorOf('Glue table')).toBe('Choose a table.');
    expect(errorOf('Schema access role')).toBe('Choose a role.');
    expect(errorOf('Input format')).toBe('Choose an input format.');
    expect(errorOf('Output format')).toBe('Choose an output format.');
    await chooseSchema();
    await choose('Input format', 'HiveJsonSerDe');
    await choose('Output format', 'OrcSerDe');
    expect(submit()).toMatchObject({
      DataFormatConversionConfiguration: {
        InputFormatConfiguration: { Deserializer: { HiveJsonSerDe: {} } },
        OutputFormatConfiguration: { Serializer: { OrcSerDe: {} } },
      },
    });
  });

  it('is refused with a compressed S3 output, whichever of the two changed', async () => {
    const { submit } = open(CONVERTING);
    await choose('Compression format - optional', 'GZIP');
    expect(submit()).toBe('blocked');
    expect(errorOf('Compression format - optional')).toBe(
      'Choose a schema and uncompressed S3 output for format conversion.',
    );
    await choose('Format conversion', 'false');
    expect(submit()).toStrictEqual({
      CompressionFormat: 'GZIP',
      DataFormatConversionConfiguration: { ...CONVERSION, Enabled: false },
    });

    const held = {
      ...CONVERTING,
      CompressionFormat: 'GZIP' as const,
      DataFormatConversionConfiguration: { ...CONVERSION, Enabled: false },
    };
    const start = extendedS3Draft(held);
    const enabled = { ...start.DataFormatConversionConfiguration, Enabled: true };
    expect(extendedS3Errors({ ...start, DataFormatConversionConfiguration: enabled }, start)).toStrictEqual({
      CompressionFormat: 'Choose a schema and uncompressed S3 output for format conversion.',
    });
  });

  it.each([
    ['Padding tolerance - optional', '1.1', 'Enter a number from 0 to 1.'],
    ['Padding tolerance - optional', '-0.1', 'Enter a number from 0 to 1.'],
    ['Dictionary key threshold - optional', '', 'Enter a number from 0 to 1.'],
    ['Stripe size in bytes - optional', '8388607', 'Enter a whole number from 8388608 to 2147483647.'],
    ['Rows between index entries - optional', '1000.5', 'Enter a whole number.'],
  ])('refuses %s of "%s"', (label, value, message) => {
    const { submit } = open({
      ...CONVERTING,
      DataFormatConversionConfiguration: {
        ...CONVERSION,
        OutputFormatConfiguration: { Serializer: { OrcSerDe: { DictionaryKeyThreshold: 0.8 } } },
      },
    });
    type(label, value);
    expect(submit()).toBe('blocked');
    expect(errorOf(label)).toBe(message);
  });

  it('refuses a blank, spaced or repeated column mapping', () => {
    const { submit } = open(CONVERTING);
    const list = 'Column mappings - optional';
    press('Add mapping');
    expect(submit()).toBe('blocked');
    expect(within(group(list)).getByText('Enter a column name.')).toBeInTheDocument();
    expect(within(group(list)).getByText('Enter a JSON key.')).toBeInTheDocument();
    typeRow(list, 'JSON key', 1, 'when');
    typeRow(list, 'Column', 1, 'a b');
    expect(submit()).toBe('blocked');
    expect(within(group(list)).getByText('Remove the spaces.')).toBeInTheDocument();
    typeRow(list, 'Column', 1, 'ts');
    expect(submit()).toBe('blocked');
    expect(within(group(list)).getByText('Map each column once.')).toBeInTheDocument();
  });

  it('keeps both formats a stream holds side by side while one of them changes', async () => {
    const both = {
      ...CONVERSION,
      InputFormatConfiguration: {
        Deserializer: { OpenXJsonSerDe: OPEN_X, HiveJsonSerDe: { TimestampFormats: ['millis'] } },
      },
      OutputFormatConfiguration: { Serializer: { ParquetSerDe: PARQUET, OrcSerDe: {} } },
    };
    const { submit } = open({ ...HELD, DataFormatConversionConfiguration: both });
    expect(shown('Input format')).toHaveTextContent('OpenX JSON and Hive JSON');
    expect(shown('Output format')).toHaveTextContent('Apache Parquet and Apache ORC');
    await choose('Parquet compression', 'SNAPPY');
    expect(submit()).toStrictEqual({
      DataFormatConversionConfiguration: {
        ...both,
        OutputFormatConfiguration: {
          Serializer: { ParquetSerDe: { ...PARQUET, Compression: 'SNAPPY' }, OrcSerDe: {} },
        },
      },
    });
  });

  it('says what choosing another format removes and gives the held one back', async () => {
    const { submit } = open(CONVERTING);
    await choose('Output format', 'OrcSerDe');
    expect(screen.getByText('Saving removes the Apache Parquet settings the stream holds.')).toBeInTheDocument();
    expect(submit()).toStrictEqual({
      DataFormatConversionConfiguration: {
        ...CONVERSION,
        OutputFormatConfiguration: { Serializer: { OrcSerDe: {} } },
      },
    });
    await choose('Output format', 'ParquetSerDe');
    expect(submit()).toBeUndefined();
  });

  it('retains the stored schema and formats when it is turned off, without unsaved changes to them', async () => {
    const { submit } = open(CONVERTING);
    type('Block size in bytes - optional', '1');
    await choose('Format conversion', 'false');
    expect(submit()).toStrictEqual({ DataFormatConversionConfiguration: { ...CONVERSION, Enabled: false } });
  });
});

describe('the schema of a conversion', () => {
  it('reads each level within the ones above it and locks it until they are chosen', async () => {
    const { submit } = open(HELD);
    await choose('Format conversion', 'true');
    expect(shown('Glue table')).toHaveTextContent('Choose a database first');
    expect(shown('Glue table')).toBeDisabled();
    expect(shown('Table version')).toHaveTextContent('Choose a table first');
    await choose('Glue catalog', OTHER_CATALOG);
    await choose('Glue database', 'sales');
    await choose('Glue table', 'refunds');
    await choose('Table version', '0');
    await choose('Schema Region', 'eu-west-1');
    await choose('Schema access role', roleArn('glue'));
    await choose('Input format', 'OpenXJsonSerDe');
    await choose('Output format', 'ParquetSerDe');
    const scope = { CatalogId: OTHER_CATALOG, DatabaseName: 'sales' };
    expect(asks('GetDatabases').at(-1)).toMatchObject({ CatalogId: OTHER_CATALOG });
    expect(asks('GetTables').at(-1)).toMatchObject(scope);
    expect(asks('GetTableVersions').at(-1)).toMatchObject({ ...scope, TableName: 'refunds' });
    expect(asks('DescribeRegions').at(-1)).toMatchObject({ AllRegions: 'true' });
    expect(submit()).toMatchObject({
      DataFormatConversionConfiguration: {
        SchemaConfiguration: {
          ...scope,
          TableName: 'refunds',
          VersionId: '0',
          Region: 'eu-west-1',
          RoleARN: roleArn('glue'),
        },
      },
    });
  });

  it('reads the default catalog while none is chosen', async () => {
    open(HELD);
    await choose('Format conversion', 'true');
    await choose('Glue database', 'stock');
    expect(asks('GetDatabases').at(-1)).not.toHaveProperty('CatalogId');
  });

  it('keeps what the new parent holds, clears what it lacks and restores the start with its parent', async () => {
    const { submit } = open(CONVERTING);
    await choose('Glue catalog', OTHER_CATALOG);
    expect(await screen.findByText('Choose a table for sales.')).toBeInTheDocument();
    expect(shown('Glue database')).toHaveTextContent('sales');
    expect(shown('Glue table')).not.toHaveTextContent('orders');
    expect(shown('Table version')).toHaveTextContent('Choose a table first');
    expect(submit()).toBe('blocked');

    await choose('Glue catalog', ACCOUNT);
    await waitFor(() => expect(submit()).toBeUndefined());
    expect(shown('Glue table')).toHaveTextContent('orders');
    expect(shown('Table version')).toHaveTextContent('LATEST');
  });

  it('asks for a version the new table holds, or none', async () => {
    const { submit } = open(CONVERTING);
    await choose('Glue table', 'returns');
    expect(await screen.findByText('Choose a table version for returns.')).toBeInTheDocument();
    expect(submit()).toBe('blocked');
    await choose('Table version', '0');
    expect(submit()).toStrictEqual(schemaChange({ TableName: 'returns', VersionId: '0' }));
    await choose('Table version', NOT_SET);
    expect(submit()).not.toHaveProperty('DataFormatConversionConfiguration.SchemaConfiguration.VersionId');
  });

  it('carries unlisted values through an unrelated change', async () => {
    const { submit } = open(CONVERTING);
    expect(shown('Schema Region')).toHaveTextContent('mars-north-1');
    expect(shown('Table version')).toHaveTextContent('LATEST');
    expect(shown('Schema access role')).toHaveTextContent(roleArn('gone'));
    await choose('Writer version', 'V1');
    expect(submit()).toStrictEqual({
      DataFormatConversionConfiguration: {
        ...CONVERSION,
        OutputFormatConfiguration: { Serializer: { ParquetSerDe: { ...PARQUET, WriterVersion: 'V1' } } },
      },
    });
  });
});
