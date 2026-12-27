import type {
  BufferingHints,
  CloudWatchLoggingOptions,
  ProcessingConfiguration,
  RetryOptions,
  SecretsManagerConfiguration,
} from '@aws-sdk/client-firehose';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { changed, type FieldErrors, type GroupProps } from './contract';
import { dependent, follow, scopeOf, settle } from './dependent';
import { FormFields } from './form-fields';
import { BufferingFields, LoggingFields, RetryFields, SecretsFields } from './group-fields';
import {
  BUFFERING_LIMITS,
  bufferingDraft,
  bufferingErrors,
  bufferingInput,
  loggingDraft,
  loggingErrors,
  loggingInput,
  retryDraft,
  retryErrors,
  retryInput,
  secretsDraft,
  secretsErrors,
  secretsInput,
} from './groups';
import { choosePlaceholder } from './options';
import { processingDraft, processingErrors, processingInput } from './processing';
import { ProcessingFields } from './processing-fields';
import { s3Configuration, s3Draft, s3Errors, s3Update, type HeldS3 } from './s3';
import { S3Fields } from './s3-fields';

// The test plays the engine behind the page's `fetch`, in each API's own protocol. Every group is driven through its
// fields and submitted as a form of this service submits it.

type Input = Record<string, unknown>;
type Answer = (input: Input) => Response | Promise<Response>;

let handlers: Record<string, Answer>;
let sent: { operation: string; input: Input }[];
let endpoint: string;
let port = 9850;

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const functionArn = (name: string) => `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${name}`;
const secretArn = (name: string) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${name}-AbCdEf`;
const keyArn = (id: string) => `arn:aws:kms:us-east-1:${ACCOUNT}:key/${id}`;
const aliasArn = (name: string) => `arn:aws:kms:us-east-1:${ACCOUNT}:alias/${name}`;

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
const logStreams = (names: string[], nextToken?: string) =>
  Response.json({ logStreams: names.map((logStreamName) => ({ logStreamName })), nextToken });
const refused = () => Response.json({ __type: 'ServiceUnavailableException', message: 'Not now.' }, { status: 400 });

async function requestOf(request: Request) {
  const url = new URL(request.url);
  const body = await request.text();
  const target = request.headers.get('x-amz-target')?.split('.').at(-1);
  if (target !== undefined) return { operation: target, input: JSON.parse(body) as Input };
  if (url.pathname.startsWith('/2015-03-31/functions')) return { operation: 'ListFunctions', input: {} };
  const action = new URLSearchParams(body).get('Action');
  return { operation: action ?? 'ListBuckets', input: {} };
}

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  sent = [];
  handlers = {
    ListRoles: () => roles('delivery', 'backup'),
    ListBuckets: () => buckets('raw', 'errors'),
    ListFunctions: () =>
      Response.json({ Functions: [{ FunctionName: 'transform', FunctionArn: functionArn('transform') }] }),
    ListSecrets: () => Response.json({ SecretList: [{ Name: 'token', ARN: secretArn('token') }] }),
    ListAliases: () =>
      Response.json({ Aliases: [{ AliasName: 'alias/data', AliasArn: aliasArn('data'), TargetKeyId: 'k1' }] }),
    ListKeys: () => Response.json({ Keys: [{ KeyId: 'k1', KeyArn: keyArn('k1') }] }),
    DescribeKey: () => Response.json({ KeyMetadata: { KeyId: 'k1', Arn: keyArn('k1'), KeyState: 'Enabled' } }),
    DescribeLogGroups: () => Response.json({ logGroups: ['/a', '/b', '/c'].map((logGroupName) => ({ logGroupName })) }),
    DescribeLogStreams: () => logStreams(['shared', 'other']),
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token-176-s6' });
    const call = await requestOf(request);
    sent.push(call);
    const answer = handlers[call.operation];
    if (answer === undefined) throw new Error(`No answer for ${call.operation}`);
    return answer(call.input);
  });
});

afterEach(() => vi.unstubAllGlobals());

interface Group<Held, Draft> {
  Fields: ComponentType<GroupProps<Draft>>;
  draft: (held: Held | undefined) => Draft;
  errors: (draft: Draft, start: Draft) => FieldErrors;
  send: (draft: Draft, held: Held | undefined) => unknown;
}

const onEdit =
  <Held, Draft>(input: (draft: Draft, held: Held | undefined) => Held | undefined) =>
  (draft: Draft, held: Held | undefined) =>
    changed(input(draft, held), held);

const S3 = {
  Fields: (props) => <S3Fields {...props} title="Destination" />,
  draft: s3Draft,
  errors: s3Errors,
  send: (draft, held) => (held === undefined ? s3Configuration(draft) : s3Update(draft, held)),
} satisfies Group<HeldS3, ReturnType<typeof s3Draft>>;
const BUFFERING = {
  Fields: BufferingFields,
  draft: bufferingDraft,
  errors: (draft, start) => bufferingErrors(draft, start, BUFFERING_LIMITS.s3),
  send: onEdit(bufferingInput),
} satisfies Group<BufferingHints, ReturnType<typeof bufferingDraft>>;
const PARTITIONED = {
  ...BUFFERING,
  Fields: (props) => <BufferingFields {...props} limits={BUFFERING_LIMITS.partitionedS3} />,
  errors: (draft, start) => bufferingErrors(draft, start, BUFFERING_LIMITS.partitionedS3),
} satisfies Group<BufferingHints, ReturnType<typeof bufferingDraft>>;
const RETRY = {
  Fields: RetryFields,
  draft: retryDraft,
  errors: retryErrors,
  send: onEdit(retryInput),
} satisfies Group<RetryOptions, ReturnType<typeof retryDraft>>;
const LOGGING = {
  Fields: LoggingFields,
  draft: loggingDraft,
  errors: loggingErrors,
  send: onEdit(loggingInput),
} satisfies Group<CloudWatchLoggingOptions, ReturnType<typeof loggingDraft>>;
const SECRETS = {
  Fields: SecretsFields,
  draft: secretsDraft,
  errors: (draft) => secretsErrors(draft),
  send: onEdit(secretsInput),
} satisfies Group<SecretsManagerConfiguration, ReturnType<typeof secretsDraft>>;
const PROCESSING = {
  Fields: ProcessingFields,
  draft: processingDraft,
  errors: processingErrors,
  send: onEdit(processingInput),
} satisfies Group<ProcessingConfiguration, ReturnType<typeof processingDraft>>;

/** The group in a form of its own. `submit` gives what is sent, or `'blocked'` for a refused submit. */
function open<Held, Draft>({ Fields, draft: draftOf, errors: errorsOf, send }: Group<Held, Draft>, held?: Held) {
  const saved = vi.fn<(value: unknown) => void>();
  function Form() {
    const [start] = useState(() => draftOf(held));
    const [draft, setDraft] = useState(start);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [attempt, setAttempt] = useState(0);
    return (
      <FormFields connection={{ result: undefined, engineOrigin: endpoint }} errors={errors} attempt={attempt}>
        <Fields path="Group" start={start} draft={draft} onChange={setDraft} />
        <button
          onClick={() => {
            const found = Object.fromEntries(
              Object.entries(errorsOf(draft, start)).map(([key, message]) => [`Group.${key}`, message]),
            );
            setErrors(found);
            if (Object.keys(found).length > 0) setAttempt((count) => count + 1);
            else saved(send(draft, held));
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

function toggle(label: string, scope?: HTMLElement) {
  act(() => select(label, scope).openDropdown());
}

/** Opens the list and gives the text of the option `value` once the list is read. */
async function offered(label: string, value: string) {
  const control = select(label);
  toggle(label);
  return waitFor(() => {
    const option = control.findDropdown().findOptionByValue(value);
    if (option === null) throw new Error(`Waiting for ${value}`);
    return option.getElement().textContent;
  });
}

async function choose(label: string, value: string, scope?: HTMLElement) {
  const control = select(label, scope);
  toggle(label, scope);
  await waitFor(() => {
    if (control.findDropdown().findOptionByValue(value) === null) throw new Error(`Waiting for ${value}`);
  });
  act(() => control.selectOptionByValue(value));
}

function type(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByRole('textbox', { name: label }), { target: { value } });
}

const asks = (operation: string) => sent.filter((call) => call.operation === operation).map(({ input }) => input);

const HELD_S3: HeldS3 = {
  RoleARN: roleArn('gone'),
  BucketARN: bucketArn('gone'),
  Prefix: '',
  ErrorOutputPrefix: 'errors/',
  BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 0 },
  CompressionFormat: 'GZIP',
  EncryptionConfiguration: { KMSEncryptionConfig: { AWSKMSKeyARN: aliasArn('data') } },
  CloudWatchLoggingOptions: { Enabled: false, LogGroupName: '/a', LogStreamName: 'first' },
};

const HELD_PROCESSING: ProcessingConfiguration = {
  Enabled: false,
  Processors: [
    {
      Type: 'Lambda',
      Parameters: [
        { ParameterName: 'LambdaArn', ParameterValue: functionArn('gone:$LATEST') },
        { ParameterName: 'NumberOfRetries', ParameterValue: '0' },
        { ParameterName: 'RoleArn', ParameterValue: roleArn('gone') },
      ],
    },
    { Type: 'AppendDelimiterToRecord', Parameters: [{ ParameterName: 'Delimiter', ParameterValue: '\\n' }] },
    { Type: 'Decompression' },
  ],
};

describe('groups on create', () => {
  it('sends only what was set for an S3 location, each member in its own type', async () => {
    const { submit } = open(S3);
    await choose('Bucket', bucketArn('raw'));
    await choose('IAM role', roleArn('delivery'));
    expect(submit()).toStrictEqual({ RoleARN: roleArn('delivery'), BucketARN: bucketArn('raw') });

    type('Prefix - optional', 'in/');
    type('Buffer size in MB - optional', '128');
    type('Buffer interval in seconds - optional', '0');
    await choose('Compression format - optional', 'Snappy');
    await choose('Object encryption - optional', 'kms');
    await choose('KMS key', aliasArn('data'));
    await choose('CloudWatch error logging - optional', 'true');
    await choose('Log group - optional', '/a');
    await choose('Log stream - optional', 'other');
    expect(submit()).toStrictEqual({
      RoleARN: roleArn('delivery'),
      BucketARN: bucketArn('raw'),
      Prefix: 'in/',
      BufferingHints: { SizeInMBs: 128, IntervalInSeconds: 0 },
      CompressionFormat: 'Snappy',
      EncryptionConfiguration: { KMSEncryptionConfig: { AWSKMSKeyARN: aliasArn('data') } },
      CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/a', LogStreamName: 'other' },
    });

    await choose('Object encryption - optional', 'none');
    expect(submit()).toMatchObject({ EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' } });
  });

  it.each([
    ['buffering', BUFFERING],
    ['retry', RETRY],
    ['logging', LOGGING],
    ['secrets', SECRETS],
    ['processing', PROCESSING],
  ] as [string, Group<unknown, unknown>][])('leaves out an untouched %s group', (_, group) => {
    expect(open(group).submit()).toBeUndefined();
  });

  it('states the constraints before a submit and describes every fixed choice', async () => {
    open(S3);
    for (const text of ['1–128 MB.', '0–900 seconds.', 'Choose a role that trusts firehose.amazonaws.com.']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText(/Add an error output prefix when the prefix contains an expression\./)).toBeInTheDocument();
    expect(shown('Log stream - optional')).toHaveTextContent('Choose a log group first');
    expect(shown('Log stream - optional')).toBeDisabled();
    toggle('Compression format - optional');
    const options = select('Compression format - optional').findDropdown().findOptions();
    expect(options.map((option) => option.findLabel().getElement().textContent)).toEqual([
      'Not set',
      'UNCOMPRESSED',
      'GZIP',
      'ZIP',
      'Snappy',
      'HADOOP_SNAPPY',
    ]);
    for (const option of options) expect(option.findDescription()?.getElement().textContent).toMatch(/\.$/);
  });

  it('describes a held resource by what the emulator returned', async () => {
    open(SECRETS);
    expect(await offered('Secret', secretArn('token'))).toBe(`token${secretArn('token')}`);
  });
});

describe('what a closed field shows', () => {
  // The area's own way of breaking a value (value-text.test.tsx) is what keeps it whole on a narrow page.
  const whole = (label: string, scope?: HTMLElement) =>
    [...shown(label, scope).querySelectorAll('.aws-area-value')].map((value) => value.textContent);

  it('shows a held and a chosen value whole, with all that describes it, and names the field by it', async () => {
    open(SECRETS, { Enabled: true, SecretARN: secretArn('gone') });
    expect(whole('Secret')).toEqual([secretArn('gone')]);
    expect(whole('Secrets Manager')).toEqual(['On', 'Sends the secret and role chosen here as in use.']);
    await choose('Secret', secretArn('token'));
    expect(whole('Secret')).toEqual(['token', secretArn('token')]);
    expect(shown('Secret')).toHaveAccessibleName(`Secret token ${secretArn('token')}`);
  });

  it('says beside the value how a line break is written as a delimiter', () => {
    open(PROCESSING, HELD_PROCESSING);
    const row = screen.getByRole('group', { name: 'Parameter 1 of processor 2' });
    expect(whole('Parameter', row)[1]).toMatch(/Write a line break as the two characters \\n\.$/);
    expect(field('Value', row).findConstraint()?.getElement()).toHaveTextContent(
      'Write a line break as the two characters \\n. 1–5120 characters, not spaces alone.',
    );
    const retries = screen.getByRole('group', { name: 'Parameter 2 of processor 1' });
    expect(field('Value', retries).findConstraint()?.getElement()).toHaveTextContent(
      /^1–5120 characters, not spaces alone\.$/,
    );
  });

  it('keeps acronyms and product names in what an empty field asks for', () => {
    open(S3);
    expect(shown('IAM role')).toHaveTextContent('Choose IAM role');
    expect(shown('Bucket')).toHaveTextContent('Choose bucket');
    expect(
      ['MSK cluster', 'KMS key', 'Glue catalog - optional', 'Secret access role - optional', 'Schema Region'].map(
        choosePlaceholder,
      ),
    ).toEqual([
      'Choose MSK cluster',
      'Choose KMS key',
      'Choose Glue catalog',
      'Choose secret access role',
      'Choose schema Region',
    ]);
  });
});

describe('groups on edit', () => {
  it.each([
    ['S3', S3, HELD_S3],
    ['buffering', BUFFERING, { SizeInMBs: 1, IntervalInSeconds: 0 }],
    ['retry', RETRY, { DurationInSeconds: 0 }],
    ['logging', LOGGING, { Enabled: false, LogGroupName: '', LogStreamName: '' }],
    ['logging of a stream without a group', LOGGING, { Enabled: true, LogStreamName: 'first' }],
    ['secrets', SECRETS, { Enabled: false, SecretARN: secretArn('gone') }],
    ['processing', PROCESSING, HELD_PROCESSING],
    ['empty processing', PROCESSING, { Enabled: false, Processors: [] }],
  ] as [string, Group<unknown, unknown>, unknown][])('sends nothing for an untouched %s group', (_, group, held) => {
    expect(open(group, held).submit()).toBeUndefined();
  });

  it('merges an S3 location by member and sends nothing once every value is back', async () => {
    const { submit } = open(S3, HELD_S3);
    type('Prefix - optional', 'in/');
    expect(submit()).toStrictEqual({ Prefix: 'in/' });
    type('Error output prefix - optional', '');
    type('Buffer size in MB - optional', '64');
    expect(submit()).toStrictEqual({
      Prefix: 'in/',
      ErrorOutputPrefix: '',
      BufferingHints: { SizeInMBs: 64, IntervalInSeconds: 0 },
    });
    type('Prefix - optional', '');
    type('Error output prefix - optional', 'errors/');
    type('Buffer size in MB - optional', '5');
    await choose('Compression format - optional', 'ZIP');
    await choose('Compression format - optional', 'GZIP');
    await choose('Object encryption - optional', 'none');
    expect(submit()).toStrictEqual({ EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' } });
    await choose('Object encryption - optional', 'kms');
    expect(submit()).toBeUndefined();
  });

  it('gives a whole S3 configuration with the unchanged members where the API replaces it', () => {
    const start = s3Draft(HELD_S3);
    expect(s3Configuration({ ...start, Prefix: 'in/' }, HELD_S3)).toStrictEqual({ ...HELD_S3, Prefix: 'in/' });
  });

  it('keeps both encryption settings and an unlisted compression until each is changed', async () => {
    const { submit } = open(S3, {
      ...HELD_S3,
      CompressionFormat: 'ZSTD' as never,
      EncryptionConfiguration: {
        NoEncryptionConfig: 'NoEncryption',
        KMSEncryptionConfig: { AWSKMSKeyARN: keyArn('k1') },
      },
    });
    expect(shown('Compression format - optional')).toHaveTextContent('ZSTD');
    expect(shown('Object encryption - optional')).toHaveTextContent('No encryption and a KMS key');
    type('Prefix - optional', 'in/');
    expect(submit()).toStrictEqual({ Prefix: 'in/' });

    toggle('Compression format - optional');
    expect(select('Compression format - optional').findDropdown().findOptionByValue('ZSTD')).toBeNull();
    expect(select('Compression format - optional').findDropdown().findOptions()).toHaveLength(5);
    toggle('Compression format - optional');
    await choose('Compression format - optional', 'UNCOMPRESSED');
    await choose('Object encryption - optional', 'kms');
    expect(select('Object encryption - optional').findDropdown().findOptionByValue('both')).toBeNull();
    expect(submit()).toStrictEqual({
      Prefix: 'in/',
      CompressionFormat: 'UNCOMPRESSED',
      EncryptionConfiguration: { KMSEncryptionConfig: { AWSKMSKeyARN: keyArn('k1') } },
    });
  });

  it('carries the siblings of a changed member in every group that is replaced', async () => {
    const logging = open(LOGGING, { Enabled: true, LogGroupName: '/a', LogStreamName: 'gone' });
    await choose('CloudWatch error logging - optional', 'false');
    expect(logging.submit()).toStrictEqual({ Enabled: false, LogGroupName: '/a', LogStreamName: 'gone' });
    await choose('CloudWatch error logging - optional', 'true');
    expect(logging.submit()).toBeUndefined();
  });

  it('carries the secret and its role when only the switch changes', async () => {
    const held = { Enabled: false, SecretARN: secretArn('gone'), RoleARN: roleArn('gone') };
    const { submit } = open(SECRETS, held);
    await choose('Secrets Manager', 'true');
    expect(submit()).toStrictEqual({ ...held, Enabled: true });
    await choose('Secret', secretArn('token'));
    expect(submit()).toStrictEqual({ ...held, Enabled: true, SecretARN: secretArn('token') });
  });

  it('says that a starting value is unlisted only after a full read, and reads again on every opening', async () => {
    open(SECRETS, { Enabled: true, SecretARN: secretArn('gone') });
    expect(shown('Secret')).toHaveTextContent(secretArn('gone'));
    handlers.ListSecrets = refused;
    toggle('Secret');
    expect(
      await screen.findByText(/The secrets could not be loaded: ServiceUnavailableException: Not now\./),
    ).toBeInTheDocument();
    expect(shown('Secret')).toHaveTextContent(secretArn('gone'));
    expect(shown('Secret')).not.toHaveTextContent("Not in the emulator's list");
    act(() => select('Secret').closeDropdown());

    handlers.ListSecrets = () => Response.json({ SecretList: [{ Name: 'made elsewhere', ARN: secretArn('new') }] });
    expect(await offered('Secret', secretArn('new'))).toBe(`made elsewhere${secretArn('new')}`);
    expect(shown('Secret')).toHaveTextContent("Not in the emulator's list");
    expect(asks('ListSecrets')).toHaveLength(2);
  });
});

describe('a choice that follows its parent', () => {
  const HELD = { Enabled: true, LogGroupName: '/a', LogStreamName: 'first' };

  it('is kept when a later page of the new parent holds it', async () => {
    handlers.DescribeLogStreams = ({ nextToken }) =>
      nextToken === undefined ? logStreams(['other'], 'page-2') : logStreams(['first']);
    const { submit } = open(LOGGING, HELD);
    await choose('Log group - optional', '/b');
    await waitFor(() => expect(submit()).toStrictEqual({ ...HELD, LogGroupName: '/b' }));
    expect(asks('DescribeLogStreams')).toMatchObject([
      { logGroupName: '/b' },
      { logGroupName: '/b', nextToken: 'page-2' },
    ]);
    expect(errorOf('Log stream - optional')).toBeUndefined();
  });

  it('is cleared with a prompt when the new parent lacks it, and restored with the parent', async () => {
    const { submit } = open(LOGGING, HELD);
    await choose('Log group - optional', '/b');
    expect(await screen.findByText('Choose a log stream for /b.')).toBeInTheDocument();
    expect(shown('Log stream - optional')).not.toHaveTextContent('first');
    expect(submit()).toBe('blocked');

    await choose('Log group - optional', '/a');
    expect(shown('Log stream - optional')).toHaveTextContent('first');
    expect(submit()).toBeUndefined();

    await choose('Log group - optional', '/b');
    await screen.findByText('Choose a log stream for /b.');
    await choose('Log stream - optional', 'shared');
    expect(submit()).toStrictEqual({ ...HELD, LogGroupName: '/b', LogStreamName: 'shared' });
  });

  it('is judged by the parent chosen last, whichever read answers last', async () => {
    const answers = new Map<unknown, (response: Response) => void>();
    handlers.DescribeLogStreams = ({ logGroupName }) =>
      new Promise<Response>((resolve) => answers.set(logGroupName, resolve));
    const { submit } = open(LOGGING, HELD);
    await choose('Log group - optional', '/b');
    await waitFor(() => expect(answers.has('/b')).toBe(true));
    expect(screen.getByText('Checking whether /b holds first…')).toBeInTheDocument();
    expect(submit()).toBe('blocked');
    await choose('Log group - optional', '/c');
    await waitFor(() => expect(answers.has('/c')).toBe(true));
    await act(async () => answers.get('/c')?.(logStreams(['first'])));
    await act(async () => answers.get('/b')?.(logStreams([])));
    await waitFor(() => expect(submit()).toStrictEqual({ ...HELD, LogGroupName: '/c' }));
  });

  it('keeps the value over a failed read and settles on Retry', async () => {
    handlers.DescribeLogStreams = refused;
    const { submit } = open(LOGGING, HELD);
    await choose('Log group - optional', '/b');
    expect(await screen.findByRole('alert')).toHaveTextContent('Not now.');
    expect(shown('Log stream - optional')).toHaveTextContent('first');
    expect(submit()).toBe('blocked');
    handlers.DescribeLogStreams = () => logStreams(['first']);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(submit()).toStrictEqual({ ...HELD, LogGroupName: '/b' }));
  });

  it('is locked without a parent and left out with it', async () => {
    const { submit } = open(LOGGING, HELD);
    await choose('Log group - optional', 'firehose:not-set');
    expect(shown('Log stream - optional')).toHaveTextContent('Choose a log group first');
    expect(submit()).toStrictEqual({ Enabled: true });
  });

  it('follows level by level in a chain', () => {
    const database = dependent('sales', scopeOf('main'));
    const table = dependent('orders', scopeOf('main', 'sales'));
    const moved = follow(database, scopeOf('other'), database);
    expect(moved).toStrictEqual({ value: 'sales', scope: scopeOf('other'), checking: true });
    const waiting = follow(table, scopeOf('other', moved), table);
    expect(waiting).toStrictEqual({ lost: 'orders' });
    const kept = settle(moved, moved, true, database);
    const asked = follow(waiting, scopeOf('other', kept), table);
    expect(asked).toStrictEqual({ value: 'orders', scope: scopeOf('other', 'sales'), checking: true });
    expect(settle(asked, asked, false, table)).toStrictEqual({ scope: scopeOf('other', 'sales'), lost: 'orders' });
    expect(settle(asked, moved, false, table)).toBe(asked);
    expect(follow(waiting, scopeOf('main', 'sales'), table)).toBe(table);
  });
});

describe('processors', () => {
  const group = (name: string) => screen.getByRole('group', { name });
  const parameter = (at: number, processor: number) =>
    group(`Parameter ${String(at)} of processor ${String(processor)}`);

  it.each([
    ['RecordDeAggregation', 'SubRecordType', 'JSON'],
    ['Decompression', 'CompressionFormat', 'GZIP'],
    ['CloudWatchLogProcessing', 'DataMessageExtraction', 'true'],
    ['MetadataExtraction', 'MetadataExtractionQuery', '{customer:.customer}'],
    ['MetadataExtraction', 'JsonParsingEngine', 'JQ-1.6'],
    ['AppendDelimiterToRecord', 'Delimiter', '\\n'],
  ])('sends %s with the text of %s', async (processorType, name, value) => {
    const { submit } = open(PROCESSING);
    await choose('Record processing - optional', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Add processor' }));
    await choose('Processor type', processorType);
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter to processor 1' }));
    await choose('Parameter', name);
    type('Value', value);
    expect(submit()).toStrictEqual({
      Enabled: true,
      Processors: [{ Type: processorType, Parameters: [{ ParameterName: name, ParameterValue: value }] }],
    });
  });

  it('offers all six types and eleven parameters, and only two of them as resources', async () => {
    const { submit } = open(PROCESSING);
    fireEvent.click(screen.getByRole('button', { name: 'Add processor' }));
    toggle('Processor type');
    expect(select('Processor type').findDropdown().findOptions()).toHaveLength(6);
    toggle('Processor type');
    await choose('Processor type', 'Lambda');
    expect(shown('Parameter')).toHaveTextContent('LambdaArn');
    expect(submit()).toBe('blocked');
    expect(errorOf('Lambda function')).toBe('Choose a Lambda function.');
    await choose('Lambda function', functionArn('transform'));
    for (const [at, name, value] of [
      [2, 'NumberOfRetries', '2'],
      [3, 'BufferSizeInMBs', '1'],
      [4, 'BufferIntervalInSeconds', '60'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: 'Add a parameter to processor 1' }));
      await choose('Parameter', name, parameter(at, 1));
      type('Value', value, parameter(at, 1));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Add a parameter to processor 1' }));
    toggle('Parameter', parameter(5, 1));
    expect(select('Parameter', parameter(5, 1)).findDropdown().findOptions()).toHaveLength(11);
    toggle('Parameter', parameter(5, 1));
    await choose('Parameter', 'RoleArn', parameter(5, 1));
    await choose('IAM role', roleArn('delivery'));
    expect(submit()).toStrictEqual({
      Processors: [
        {
          Type: 'Lambda',
          Parameters: [
            { ParameterName: 'LambdaArn', ParameterValue: functionArn('transform') },
            { ParameterName: 'NumberOfRetries', ParameterValue: '2' },
            { ParameterName: 'BufferSizeInMBs', ParameterValue: '1' },
            { ParameterName: 'BufferIntervalInSeconds', ParameterValue: '60' },
            { ParameterName: 'RoleArn', ParameterValue: roleArn('delivery') },
          ],
        },
      ],
    });
  });

  it('blocks a Lambda processor without its function', () => {
    const { submit } = open(PROCESSING, HELD_PROCESSING);
    fireEvent.click(screen.getByRole('button', { name: 'Remove parameter 1 of processor 1' }));
    expect(submit()).toBe('blocked');
    expect(screen.getByText('Add the LambdaArn parameter and choose a function.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a parameter to processor 1' })).toHaveFocus();
  });

  it('keeps the other rows and their order when one row changes', async () => {
    const [lambda, delimiter, decompression] = HELD_PROCESSING.Processors ?? [];
    const { submit } = open(PROCESSING, HELD_PROCESSING);
    type('Value', '|', parameter(1, 2));
    expect(submit()).toStrictEqual({
      Enabled: false,
      Processors: [
        lambda,
        { Type: 'AppendDelimiterToRecord', Parameters: [{ ParameterName: 'Delimiter', ParameterValue: '|' }] },
        decompression,
      ],
    });
    type('Value', '\\n', parameter(1, 2));
    expect(submit()).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Move processor 2 up' }));
    expect(submit()).toStrictEqual({ Enabled: false, Processors: [delimiter, lambda, decompression] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove processor 1' }));
    expect(submit()).toStrictEqual({ Enabled: false, Processors: [lambda, decompression] });
  });

  it('gives a row its own resource back when its parameter returns', async () => {
    const { submit } = open(PROCESSING, HELD_PROCESSING);
    const row = parameter(3, 1);
    await choose('Parameter', 'SubRecordType', row);
    expect(within(row).getByRole('textbox', { name: 'Value' })).toHaveValue('');
    await choose('Parameter', 'RoleArn', row);
    expect(shown('IAM role', row)).toHaveTextContent(roleArn('gone'));
    expect(submit()).toBeUndefined();
  });
});

describe('what cannot be submitted', () => {
  it('asks for the bucket and the role and moves the focus to the first', () => {
    const { submit } = open(S3);
    expect(submit()).toBe('blocked');
    expect(errorOf('Bucket')).toBe('Choose a bucket.');
    expect(errorOf('IAM role')).toBe('Choose a role.');
    expect(shown('Bucket')).toHaveFocus();
  });

  it('asks for an error output prefix beside a prefix with an expression', () => {
    const { submit } = open(S3, { ...HELD_S3, ErrorOutputPrefix: '' });
    type('Prefix - optional', 'year=!{timestamp:yyyy}/');
    expect(submit()).toBe('blocked');
    expect(errorOf('Error output prefix - optional')).toBe(
      'Add an error output prefix when the prefix contains an expression.',
    );
    type('Error output prefix - optional', 'errors/');
    expect(submit()).toStrictEqual({ Prefix: 'year=!{timestamp:yyyy}/', ErrorOutputPrefix: 'errors/' });
  });

  it('asks for the key of KMS encryption', async () => {
    const { submit } = open(S3, { ...HELD_S3, EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' } });
    await choose('Object encryption - optional', 'kms');
    expect(submit()).toBe('blocked');
    expect(errorOf('KMS key')).toBe('Choose a KMS key.');
  });

  it('asks for the secret that is in use', async () => {
    const { submit } = open(SECRETS);
    await choose('Secrets Manager', 'true');
    expect(submit()).toBe('blocked');
    expect(errorOf('Secret')).toBe('Choose a secret.');
  });

  const outside = (min: number, max: number) => `Enter a whole number from ${String(min)} to ${String(max)}.`;
  it.each([
    ['0', '901', outside(1, 128), outside(0, 900)],
    ['129', '-1', outside(1, 128), 'Enter a whole number.'],
    ['1.5', 'soon', 'Enter a whole number.', 'Enter a whole number.'],
  ])('refuses %s MB and %s seconds', (size, interval, sizeError, intervalError) => {
    const { submit } = open(BUFFERING);
    type('Buffer size in MB - optional', size);
    type('Buffer interval in seconds - optional', interval);
    expect(submit()).toBe('blocked');
    expect(errorOf('Buffer size in MB - optional')).toBe(sizeError);
    expect(errorOf('Buffer interval in seconds - optional')).toBe(intervalError);
  });

  it.each([
    [BUFFERING, '1', '0', { SizeInMBs: 1, IntervalInSeconds: 0 }],
    [BUFFERING, '128', '900', { SizeInMBs: 128, IntervalInSeconds: 900 }],
    [PARTITIONED, '64', '', { SizeInMBs: 64 }],
  ])('sends the bounds of a buffer as numbers', (group, size, interval, input) => {
    const { submit } = open(group);
    // A partitioned destination needs its size.
    type(group === PARTITIONED ? 'Buffer size in MB' : 'Buffer size in MB - optional', size);
    type('Buffer interval in seconds - optional', interval);
    expect(submit()).toStrictEqual(input);
  });

  it('needs at least 64 MB for a partitioned destination', () => {
    const { submit } = open(PARTITIONED);
    expect(submit()).toBe('blocked');
    type('Buffer size in MB', '63');
    expect(submit()).toBe('blocked');
    expect(errorOf('Buffer size in MB')).toBe(outside(64, 128));
  });

  it('takes 0 to 7200 seconds of retry and does not empty a held duration', () => {
    const { submit } = open(RETRY, { DurationInSeconds: 300 });
    type('Retry duration in seconds - optional', '0');
    expect(submit()).toStrictEqual({ DurationInSeconds: 0 });
    type('Retry duration in seconds - optional', '7200');
    expect(submit()).toStrictEqual({ DurationInSeconds: 7200 });
    for (const text of ['7201', '']) {
      type('Retry duration in seconds - optional', text);
      expect(submit()).toBe('blocked');
      expect(errorOf('Retry duration in seconds - optional')).toBe(outside(0, 7200));
    }
  });
});
