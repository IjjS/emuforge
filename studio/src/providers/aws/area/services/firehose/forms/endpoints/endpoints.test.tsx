import type {
  HttpEndpointDestinationDescription,
  S3DestinationDescription,
  SnowflakeDestinationDescription,
  SplunkDestinationDescription,
} from '@aws-sdk/client-firehose';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState, type ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../../area-root';
import { under, type FieldErrors, type GroupProps } from '../common/contract';
import { FormFields } from '../common/form-fields';
import {
  httpConfiguration,
  httpDraft,
  httpErrors,
  httpUpdate,
  losesKey,
  type HttpDraft,
  type KeyDecision,
} from './http';
import { HttpFields, KeyLossDialog } from './http-fields';
import { snowflakeConfiguration, snowflakeDraft, snowflakeErrors, snowflakeUpdate } from './snowflake';
import { SnowflakeFields } from './snowflake-fields';
import { splunkConfiguration, splunkDraft, splunkErrors, splunkUpdate } from './splunk';
import { SplunkFields } from './splunk-fields';

// The test plays the engine behind the page's `fetch`, in each API's own protocol. Every family is driven through its
// fields and submitted as the pages of this service submit it.

const ACCOUNT = '000000000000';
const roleArn = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const bucketArn = (name: string) => `arn:aws:s3:::${name}`;
const secretArn = (name: string) => `arn:aws:secretsmanager:us-east-1:${ACCOUNT}:secret:${name}-AbCdEf`;
const SERVICE = 'com.amazonaws.vpce.us-east-1.vpce-svc-0123456789abcdef0';

const xml = (body: string) => new Response(body, { headers: { 'content-type': 'text/xml' } });
const TRUST = encodeURIComponent(
  JSON.stringify({
    Statement: [{ Effect: 'Allow', Principal: { Service: 'firehose.amazonaws.com' }, Action: 'sts:AssumeRole' }],
  }),
);

const ANSWERS: Record<string, () => Response> = {
  ListRoles: () =>
    xml(
      `<ListRolesResponse><ListRolesResult><IsTruncated>false</IsTruncated><Roles>${['delivery', 'backup']
        .map(
          (name) =>
            `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><AssumeRolePolicyDocument>${TRUST}</AssumeRolePolicyDocument></member>`,
        )
        .join('')}</Roles></ListRolesResult></ListRolesResponse>`,
    ),
  ListBuckets: () =>
    xml(
      `<ListAllMyBucketsResult><Buckets><Bucket><Name>raw</Name><BucketArn>${bucketArn('raw')}</BucketArn></Bucket></Buckets></ListAllMyBucketsResult>`,
    ),
  ListSecrets: () => Response.json({ SecretList: [{ Name: 'token', ARN: secretArn('token') }] }),
  DescribeLogGroups: () => Response.json({ logGroups: [{ logGroupName: '/a' }] }),
  DescribeLogStreams: () => Response.json({ logStreams: [{ logStreamName: 'errors' }] }),
  DescribeVpcEndpointServiceConfigurations: () =>
    xml(
      `<DescribeVpcEndpointServiceConfigurationsResponse><serviceConfigurationSet><item><serviceName>${SERVICE}</serviceName><serviceId>vpce-svc-0123456789abcdef0</serviceId><serviceState>Available</serviceState></item></serviceConfigurationSet></DescribeVpcEndpointServiceConfigurationsResponse>`,
    ),
};

let endpoint: string;
let port = 9870;

beforeEach(() => {
  endpoint = engineEndpoint(++port);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'test-token-176-s9' });
    const operation =
      request.headers.get('x-amz-target')?.split('.').at(-1) ??
      new URLSearchParams(await request.text()).get('Action') ??
      'ListBuckets';
    const answer = ANSWERS[operation];
    if (answer === undefined) throw new Error(`No answer for ${operation}`);
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

interface Family<Held, Draft> {
  Fields: ComponentType<GroupProps<Draft>>;
  draft: (held?: Held) => Draft;
  errors: (draft: Draft, start: Draft) => FieldErrors;
  configuration: (draft: Draft) => unknown;
  update: (draft: Draft, held: Held) => unknown;
  asks?: (draft: Draft, start: Draft) => boolean;
}

const HTTP: Family<HttpEndpointDestinationDescription, HttpDraft> = {
  Fields: HttpFields,
  draft: httpDraft,
  errors: httpErrors,
  configuration: httpConfiguration,
  update: httpUpdate,
  asks: losesKey,
};
const SPLUNK: Family<SplunkDestinationDescription, ReturnType<typeof splunkDraft>> = {
  Fields: SplunkFields,
  draft: splunkDraft,
  errors: splunkErrors,
  configuration: splunkConfiguration,
  update: splunkUpdate,
};
const SNOWFLAKE: Family<SnowflakeDestinationDescription, ReturnType<typeof snowflakeDraft>> = {
  Fields: SnowflakeFields,
  draft: snowflakeDraft,
  errors: snowflakeErrors,
  configuration: snowflakeConfiguration,
  update: snowflakeUpdate,
};

type AnyFamily = Family<unknown, unknown>;
const FAMILIES = { HTTP, SPLUNK, SNOWFLAKE } as unknown as Record<'HTTP' | 'SPLUNK' | 'SNOWFLAKE', AnyFamily>;

interface FormProps {
  family: AnyFamily;
  held: unknown;
  pending?: boolean;
  onSave: (value: unknown) => void;
}

function Form({ family: { Fields, draft: draftOf, ...family }, held, pending = false, onSave }: FormProps) {
  const [start] = useState(() => draftOf(held));
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState(false);
  const save = () => onSave(held === undefined ? family.configuration(draft) : family.update(draft, held));
  return (
    <FormFields
      connection={{ result: undefined, engineOrigin: endpoint }}
      errors={errors}
      attempt={attempt}
      pending={pending}
    >
      <Fields path="Destination" start={start} draft={draft} onChange={setDraft} />
      <button
        onClick={() => {
          const found = under('Destination', family.errors(draft, start));
          setErrors(found);
          if (Object.keys(found).length > 0) setAttempt((count) => count + 1);
          else if (family.asks?.(draft, start) === true) setAsking(true);
          else save();
        }}
      >
        Submit
      </button>
      <KeyLossDialog
        visible={asking}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          save();
        }}
      />
    </FormFields>
  );
}

function Page(props: FormProps & { kind: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [client] = useState(() => new QueryClient());
  return (
    <div ref={root}>
      <AreaRootContext value={root}>
        <QueryClientProvider client={client}>
          <Form key={props.kind} {...props} />
        </QueryClientProvider>
      </AreaRootContext>
    </div>
  );
}

/** The family in a form of its own. `submit` gives what is sent, or `'blocked'` when nothing is. */
function open<Held, Draft>(chosen: Family<Held, Draft>, held?: Held, pending = false) {
  const saved = vi.fn<(value: unknown) => void>();
  const family = chosen as unknown as AnyFamily;
  const view = render(<Page kind="first" family={family} held={held} pending={pending} onSave={saved} />);
  return {
    ...view,
    saved,
    submit: (): unknown => {
      saved.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
      return saved.mock.calls.length === 0 ? 'blocked' : saved.mock.calls[0]?.[0];
    },
    switchTo: (kind: string, next: AnyFamily) =>
      view.rerender(<Page kind={kind} family={next} held={undefined} onSave={saved} />),
  };
}

const group = (name: string) => screen.getByRole('group', { name, hidden: true });
const s3 = () => group('S3 location');
const logging = () => group('Destination error logging - optional');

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

const errorOf = (label: string, scope?: HTMLElement) => field(label, scope).findError()?.getElement().textContent;

async function choose(label: string, value: string, scope?: HTMLElement) {
  const control = select(label, scope);
  act(() => control.openDropdown());
  await waitFor(() => {
    if (control.findDropdown().findOptionByValue(value) === null) throw new Error(`Waiting for ${value}`);
  });
  act(() => control.selectOptionByValue(value));
}

function optionsOf(label: string) {
  act(() => select(label).openDropdown());
  const options = select(label).findDropdown().findOptions();
  const labels = options.map((option) => option.findLabel().getElement().textContent);
  act(() => select(label).closeDropdown());
  return labels;
}

function input(label: string, scope?: HTMLElement) {
  const found = createWrapper(field(label, scope).getElement()).findInput();
  if (found === null) throw new Error(`No input ${label}`);
  return found.findNativeInput().getElement();
}

const type = (label: string, value: string, scope?: HTMLElement) =>
  fireEvent.change(input(label, scope), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** A choice of what becomes of the endpoint's key, by the value the form holds for it. */
function keyChoice(value: KeyDecision) {
  const found = createWrapper(field('Endpoint key').getElement()).findRadioGroup()?.findInputByValue(value);
  if (found === undefined || found === null) throw new Error(`No key choice ${value}`);
  return found.getElement();
}

const pick = (value: KeyDecision) => fireEvent.click(keyChoice(value));

async function chooseLocation() {
  await choose('Bucket', bucketArn('raw'), s3());
  await choose('IAM role', roleArn('backup'), s3());
}

const LOCATION = { RoleARN: roleArn('backup'), BucketARN: bucketArn('raw') };

const HELD_S3: S3DestinationDescription = {
  RoleARN: roleArn('gone'),
  BucketARN: bucketArn('gone'),
  Prefix: 'in/',
  ErrorOutputPrefix: '',
  BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 0 },
  CompressionFormat: 'GZIP',
  EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
  CloudWatchLoggingOptions: { Enabled: false },
};

const HELD_COMMON = {
  BufferingHints: { SizeInMBs: 3, IntervalInSeconds: 0 },
  RetryOptions: { DurationInSeconds: 0 },
  ProcessingConfiguration: {
    Enabled: false,
    Processors: [
      {
        Type: 'AppendDelimiterToRecord' as const,
        Parameters: [{ ParameterName: 'Delimiter' as const, ParameterValue: '\\n' }],
      },
    ],
  },
  CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/gone', LogStreamName: 'gone' },
  SecretsManagerConfiguration: { Enabled: false, SecretARN: secretArn('gone'), RoleARN: roleArn('gone') },
  S3DestinationDescription: HELD_S3,
};

const HELD_HTTP: HttpEndpointDestinationDescription = {
  ...HELD_COMMON,
  EndpointConfiguration: { Url: 'https://one.invalid/in', Name: 'one' },
  RequestConfiguration: {
    ContentEncoding: 'GZIP',
    CommonAttributes: [
      { AttributeName: 'env', AttributeValue: 'local' },
      { AttributeName: 'blank', AttributeValue: '' },
    ],
  },
  RoleARN: roleArn('gone'),
  S3BackupMode: 'FailedDataOnly',
};

const HELD_TOKEN = 'held-test-token';
const HELD_SPLUNK: SplunkDestinationDescription = {
  ...HELD_COMMON,
  HECEndpoint: 'https://splunk.invalid:8088',
  HECEndpointType: 'Raw',
  HECToken: HELD_TOKEN,
  HECAcknowledgmentTimeoutInSeconds: 180,
  S3BackupMode: 'FailedEventsOnly',
};

const HELD_SNOWFLAKE: SnowflakeDestinationDescription = {
  ...HELD_COMMON,
  AccountUrl: 'https://one.snowflakecomputing.com',
  User: 'loader',
  Database: 'db',
  Schema: 'sc',
  Table: 'tb',
  SnowflakeRoleConfiguration: { Enabled: true, SnowflakeRole: 'writer' },
  DataLoadingOption: 'VARIANT_CONTENT_MAPPING',
  ContentColumnName: 'content',
  SnowflakeVpcConfiguration: { PrivateLinkVpceId: SERVICE },
  RoleARN: roleArn('gone'),
};

const HELD = { HTTP: HELD_HTTP, SPLUNK: HELD_SPLUNK, SNOWFLAKE: HELD_SNOWFLAKE };

const REQUIRED = {
  HTTP: () => type('URL', 'https://two.invalid/in'),
  SPLUNK: async () => {
    type('HEC endpoint', 'https://splunk.invalid:8088');
    await choose('HEC endpoint type', 'Raw');
  },
  SNOWFLAKE: async () => {
    type('Account URL', 'https://two.snowflakecomputing.com');
    for (const label of ['Database', 'Schema', 'Table']) type(label, label.toLowerCase());
    await choose('Destination IAM role', roleArn('delivery'));
  },
};

describe('a new HTTP endpoint', () => {
  it('takes an HTTPS URL alone and sends no key', async () => {
    const { submit } = open(HTTP);
    expect(field('URL').findConstraint()?.getElement()).toHaveTextContent('Use an HTTPS URL.');
    await chooseLocation();
    expect(submit()).toBe('blocked');
    expect(errorOf('URL')).toBe('Enter a URL.');
    expect(input('URL')).toHaveFocus();
    for (const url of ['http://two.invalid/in', 'https://']) {
      type('URL', url);
      expect(submit()).toBe('blocked');
      expect(errorOf('URL')).toBe('Use an HTTPS URL.');
    }
    type('URL', 'https://two.invalid/in');
    expect(submit()).toStrictEqual({
      EndpointConfiguration: { Url: 'https://two.invalid/in' },
      S3Configuration: LOCATION,
    });
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('sends the masked key, the encoding and the attributes in order', async () => {
    const { submit } = open(HTTP);
    type('URL', 'https://two.invalid/in');
    type('Name - optional', 'two');
    expect(input('Access key - optional')).toHaveAttribute('type', 'password');
    expect(screen.getByText('Use a test value. The current key cannot be read back.')).toBeInTheDocument();
    type('Access key - optional', 'test-key');
    press('Show key');
    expect(input('Access key - optional')).toHaveAttribute('type', 'text');
    press('Hide key');
    expect(input('Access key - optional')).toHaveAttribute('type', 'password');

    await choose('Content encoding', 'GZIP');
    press('Add attribute');
    expect(input('Attribute name')).toHaveFocus();
    type('Attribute name', 'zone');
    press('Add attribute');
    const names = screen.getAllByRole('textbox', { name: 'Attribute name', hidden: true });
    fireEvent.change(names[1] as HTMLElement, { target: { value: 'env' } });
    const values = screen.getAllByRole('textbox', { name: 'Attribute value', hidden: true });
    fireEvent.change(values[1] as HTMLElement, { target: { value: 'local' } });
    await choose('Destination IAM role - optional', roleArn('delivery'));
    await chooseLocation();
    expect(submit()).toStrictEqual({
      EndpointConfiguration: { Url: 'https://two.invalid/in', Name: 'two', AccessKey: 'test-key' },
      RequestConfiguration: {
        ContentEncoding: 'GZIP',
        CommonAttributes: [
          { AttributeName: 'zone', AttributeValue: '' },
          { AttributeName: 'env', AttributeValue: 'local' },
        ],
      },
      RoleARN: roleArn('delivery'),
      S3Configuration: LOCATION,
    });
  });

  it('refuses a name of spaces and an attribute without a name', async () => {
    const { submit } = open(HTTP);
    type('URL', 'https://two.invalid/in');
    type('Name - optional', '  ');
    press('Add attribute');
    await chooseLocation();
    expect(submit()).toBe('blocked');
    expect(errorOf('Name - optional')).toBe('Enter more than spaces.');
    expect(screen.getByText('Enter a name.')).toBeInTheDocument();
  });
});

describe('an edit of an HTTP endpoint', () => {
  const NEW_URL = 'https://two.invalid/in';

  it('leaves the endpoint out while neither its URL nor its name changes', () => {
    const { submit } = open(HTTP, HELD_HTTP);
    type('Buffer size in MB - optional', '4', group('Buffering and retries - optional'));
    expect(submit()).toStrictEqual({ BufferingHints: { SizeInMBs: 4, IntervalInSeconds: 0 } });
    expect(screen.queryByLabelText(/Access key/)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it.each([
    ['URL', NEW_URL, { Url: NEW_URL, Name: 'one' }],
    ['Name - optional', 'two', { Url: 'https://one.invalid/in', Name: 'two' }],
  ])('sends the sibling of a changed %s with the key entered for it', (label, value, visible) => {
    const { submit } = open(HTTP, HELD_HTTP);
    type(label, value);
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(submit()).toBe('blocked');
    expect(errorOf('Endpoint key')).toBe('Choose whether to enter a key.');
    expect(keyChoice('enter')).toHaveAccessibleName('Enter a key');
    expect(keyChoice('omit')).toHaveAccessibleName('Continue without a key');

    pick('enter');
    expect(submit()).toBe('blocked');
    expect(errorOf('Access key')).toBe('Enter a key.');
    expect(input('Access key')).toHaveAttribute('type', 'password');
    type('Access key', 'fresh-key');
    expect(submit()).toStrictEqual({ EndpointConfiguration: { ...visible, AccessKey: 'fresh-key' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before it saves without a key, and a cancelled save keeps the draft', async () => {
    const { submit, saved } = open(HTTP, HELD_HTTP);
    type('URL', NEW_URL);
    pick('enter');
    type('Access key', 'dropped-key');
    pick('omit');
    const warning = 'Saving without a key removes any existing endpoint key from this stream in your local emulator.';

    expect(submit()).toBe('blocked');
    expect(within(await screen.findByRole('dialog')).getByText(warning)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(submit()).toBe('blocked');
    const reopened = await screen.findByRole('dialog');
    await waitFor(() => expect(reopened).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(saved).not.toHaveBeenCalled();
    expect(input('URL')).toHaveValue(NEW_URL);
    expect(keyChoice('omit')).toBeChecked();
    expect(keyChoice('omit')).toHaveAccessibleName('Continue without a key');

    expect(submit()).toBe('blocked');
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Continue without a key' }));
    expect(saved.mock.calls).toStrictEqual([[{ EndpointConfiguration: { Url: NEW_URL, Name: 'one' } }]]);
    pick('enter');
    expect(input('Access key')).toHaveValue('');
  });

  it('drops the key and the decision once both values are back', () => {
    const { submit } = open(HTTP, HELD_HTTP);
    type('URL', NEW_URL);
    type('Name - optional', 'two');
    pick('enter');
    type('Access key', 'fresh-key');
    type('URL', 'https://one.invalid/in');
    expect(input('Access key')).toHaveValue('fresh-key');
    type('Name - optional', 'one');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(submit()).toBeUndefined();

    type('Name - optional', 'two');
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    pick('enter');
    expect(input('Access key')).toHaveValue('');
  });

  it('leaves a cleared name out of the replacement', () => {
    const { submit } = open(HTTP, HELD_HTTP);
    type('Name - optional', '');
    pick('enter');
    type('Access key', 'fresh-key');
    expect(submit()).toStrictEqual({
      EndpointConfiguration: { Url: 'https://one.invalid/in', AccessKey: 'fresh-key' },
    });
  });

  it('carries the other request settings with a changed one', async () => {
    const { submit } = open(HTTP, HELD_HTTP);
    const attributes = HELD_HTTP.RequestConfiguration?.CommonAttributes;
    await choose('Content encoding', 'NONE');
    expect(submit()).toStrictEqual({
      RequestConfiguration: { ContentEncoding: 'NONE', CommonAttributes: attributes },
    });
    await choose('Content encoding', 'GZIP');
    press('Remove attribute 1');
    expect(submit()).toStrictEqual({
      RequestConfiguration: { ContentEncoding: 'GZIP', CommonAttributes: [attributes?.[1]] },
    });
    press('Remove attribute 1');
    expect(submit()).toStrictEqual({ RequestConfiguration: { ContentEncoding: 'GZIP', CommonAttributes: [] } });
  });
});

describe('a Splunk destination', () => {
  it('sends its endpoint, type, token and timeout, each in its own type', async () => {
    const { submit } = open(SPLUNK);
    await chooseLocation();
    expect(submit()).toBe('blocked');
    expect(errorOf('HEC endpoint')).toBe('Enter an endpoint.');
    expect(errorOf('HEC endpoint type')).toBe('Choose an endpoint type.');
    expect(optionsOf('HEC endpoint type')).toEqual(['Raw', 'Event']);
    await REQUIRED.SPLUNK();
    expect(submit()).toStrictEqual({
      HECEndpoint: 'https://splunk.invalid:8088',
      HECEndpointType: 'Raw',
      S3Configuration: LOCATION,
    });
    type('HEC token - optional', 'test-token');
    for (const seconds of ['179', '601']) {
      type('HEC acknowledgment timeout in seconds', seconds);
      expect(submit()).toBe('blocked');
      expect(errorOf('HEC acknowledgment timeout in seconds')).toBe('Enter a whole number from 180 to 600.');
    }
    type('HEC acknowledgment timeout in seconds', '600');
    expect(submit()).toStrictEqual({
      HECEndpoint: 'https://splunk.invalid:8088',
      HECEndpointType: 'Raw',
      HECToken: 'test-token',
      HECAcknowledgmentTimeoutInSeconds: 600,
      S3Configuration: LOCATION,
    });
  });

  it('masks the token it holds until asked, and sends only one that changed', () => {
    const { submit, container } = open(SPLUNK, HELD_SPLUNK);
    const token = 'HEC token - optional';
    expect(input(token)).toHaveAttribute('type', 'password');
    expect(container).not.toHaveTextContent(HELD_TOKEN);
    press('Show token');
    expect(input(token)).toHaveAttribute('type', 'text');
    expect(input(token)).toHaveValue(HELD_TOKEN);
    press('Hide token');
    expect(input(token)).toHaveAttribute('type', 'password');
    type('HEC endpoint', 'https://other.invalid:8088');
    expect(submit()).toStrictEqual({ HECEndpoint: 'https://other.invalid:8088' });
    type('HEC endpoint', 'https://splunk.invalid:8088');
    type(token, 'next-token');
    expect(submit()).toStrictEqual({ HECToken: 'next-token' });
    type(token, HELD_TOKEN);
    expect(submit()).toBeUndefined();
  });
});

describe('a Snowflake destination', () => {
  it('sends the account, role, table, loading and mapping settings and the endpoint service', async () => {
    const { submit } = open(SNOWFLAKE);
    await chooseLocation();
    expect(submit()).toBe('blocked');
    for (const [label, message] of [
      ['Account URL', 'Enter an account URL.'],
      ['Destination IAM role', 'Choose a role.'],
      ['Database', 'Enter a database.'],
      ['Schema', 'Enter a schema.'],
      ['Table', 'Enter a table.'],
    ] as const) {
      expect(errorOf(label)).toBe(message);
    }
    await REQUIRED.SNOWFLAKE();
    const least = {
      AccountUrl: 'https://two.snowflakecomputing.com',
      Database: 'database',
      Schema: 'schema',
      Table: 'table',
      RoleARN: roleArn('delivery'),
      S3Configuration: LOCATION,
    };
    expect(submit()).toStrictEqual(least);

    type('User - optional', 'loader');
    await choose('Custom Snowflake role', 'true');
    expect(submit()).toBe('blocked');
    expect(errorOf('Snowflake role')).toBe('Enter a Snowflake role.');
    type('Snowflake role', 'writer');
    await choose('Data loading', 'VARIANT_CONTENT_AND_METADATA_MAPPING');
    type('Content column - optional', 'content');
    type('Metadata column - optional', 'meta');
    await choose('Private link endpoint service', SERVICE);
    expect(submit()).toStrictEqual({
      ...least,
      User: 'loader',
      SnowflakeRoleConfiguration: { Enabled: true, SnowflakeRole: 'writer' },
      DataLoadingOption: 'VARIANT_CONTENT_AND_METADATA_MAPPING',
      ContentColumnName: 'content',
      MetaDataColumnName: 'meta',
      SnowflakeVpcConfiguration: { PrivateLinkVpceId: SERVICE },
    });
  });

  it('offers no private key or passphrase and refuses another account address', () => {
    const { submit, container } = open(SNOWFLAKE);
    const labels = createWrapper(container)
      .findAllFormFields()
      .map((each) => each.findLabel()?.getElement().textContent ?? '');
    expect(labels.filter((label) => /private key|passphrase/i.test(label))).toEqual([]);
    expect(container.querySelector('input[type="password"]')).toBeNull();
    for (const url of ['https://two.invalid', '.snowflakecomputing.com']) {
      type('Account URL', url);
      submit();
      expect(errorOf('Account URL')).toBe('Enter a URL that ends in .snowflakecomputing.com.');
    }
  });

  it('edits everything but the endpoint service, the role settings as one group', async () => {
    const { submit } = open(SNOWFLAKE, HELD_SNOWFLAKE);
    expect(screen.queryByText('Private link endpoint service')).toBeNull();
    type('Snowflake role', 'reader');
    expect(submit()).toStrictEqual({ SnowflakeRoleConfiguration: { Enabled: true, SnowflakeRole: 'reader' } });
    type('Snowflake role', 'writer');
    await choose('Custom Snowflake role', 'false');
    type('Table', 'other');
    expect(submit()).toStrictEqual({
      Table: 'other',
      SnowflakeRoleConfiguration: { Enabled: false, SnowflakeRole: 'writer' },
    });
    type('User - optional', '');
    expect(submit()).toBe('blocked');
    expect(errorOf('User - optional')).toBe('Enter a name. The one the stream holds cannot be removed.');
  });
});

describe.each(['HTTP', 'SPLUNK', 'SNOWFLAKE'] as const)('the settings %s shares', (kind) => {
  const family = FAMILIES[kind];

  it('are all sent for a new destination', async () => {
    const { submit } = open(family);
    await REQUIRED[kind]();
    await chooseLocation();
    await choose('Secrets Manager', 'true');
    await choose('Secret', secretArn('token'));
    await choose('Secret access role - optional', roleArn('delivery'));
    const buffering = group('Buffering and retries - optional');
    type('Buffer size in MB - optional', '2', buffering);
    type('Buffer interval in seconds - optional', '0', buffering);
    type('Retry duration in seconds - optional', '0');
    await choose('Record processing - optional', 'false');
    await choose('CloudWatch error logging - optional', 'true', logging());
    await choose('Log group - optional', '/a', logging());
    await choose('Log stream - optional', 'errors', logging());
    type('Prefix - optional', 'failed/', s3());
    const mode = kind === 'SPLUNK' ? 'AllEvents' : 'AllData';
    await choose('S3 backup mode', mode);
    expect(submit()).toMatchObject({
      BufferingHints: { SizeInMBs: 2, IntervalInSeconds: 0 },
      RetryOptions: { DurationInSeconds: 0 },
      ProcessingConfiguration: { Enabled: false },
      SecretsManagerConfiguration: { Enabled: true, SecretARN: secretArn('token'), RoleARN: roleArn('delivery') },
      CloudWatchLoggingOptions: { Enabled: true, LogGroupName: '/a', LogStreamName: 'errors' },
      S3BackupMode: mode,
      S3Configuration: { ...LOCATION, Prefix: 'failed/' },
    });
  });

  it('are left out of an unchanged edit', () => {
    expect(open(family, HELD[kind]).submit()).toBeUndefined();
  });

  it('go whole when one of their members changes, the S3 location by member', async () => {
    const { submit } = open(family, HELD[kind]);
    const buffering = group('Buffering and retries - optional');
    type('Buffer size in MB - optional', '4', buffering);
    type('Retry duration in seconds - optional', '60');
    await choose('Record processing - optional', 'true');
    await choose('Secrets Manager', 'true');
    await choose('CloudWatch error logging - optional', 'false', logging());
    type('Prefix - optional', '', s3());
    expect(submit()).toStrictEqual({
      BufferingHints: { SizeInMBs: 4, IntervalInSeconds: 0 },
      RetryOptions: { DurationInSeconds: 60 },
      ProcessingConfiguration: { ...HELD_COMMON.ProcessingConfiguration, Enabled: true },
      SecretsManagerConfiguration: { ...HELD_COMMON.SecretsManagerConfiguration, Enabled: true },
      CloudWatchLoggingOptions: { ...HELD_COMMON.CloudWatchLoggingOptions, Enabled: false },
      S3Update: { Prefix: '' },
    });
  });

  it('stand under a heading of the destination, apart from the S3 location', () => {
    open(family, HELD[kind]);
    const title = `Delivery to ${{ HTTP: 'the HTTP endpoint', SPLUNK: 'Splunk', SNOWFLAKE: 'Snowflake' }[kind]}`;
    const headings = screen.getAllByRole('heading', { level: 3 }).map((each) => each.textContent);
    expect(headings[headings.indexOf('S3 location') + 1]).toBe(title);
    const delivery = group(title);
    expect(delivery).toContainElement(group('Buffering and retries - optional'));
    expect(delivery).toContainElement(logging());
    expect(delivery).not.toContainElement(s3());
    expect(s3()).not.toContainElement(logging());
  });

  it('hold the family to its own buffer', () => {
    const { submit } = open(family, HELD[kind]);
    const most = { HTTP: 64, SPLUNK: 5, SNOWFLAKE: 128 }[kind];
    const buffering = group('Buffering and retries - optional');
    type('Buffer size in MB - optional', String(most + 1), buffering);
    expect(submit()).toBe('blocked');
    expect(errorOf('Buffer size in MB - optional', buffering)).toBe(`Enter a whole number from 1 to ${String(most)}.`);
  });

  it('cannot be changed while a save is pending', () => {
    open(family, HELD[kind], true);
    for (const text of screen.getAllByRole('textbox', { hidden: true })) expect(text).toHaveAttribute('readonly');
  });
});

describe('the backup mode', () => {
  it.each([
    ['FailedDataOnly', 'AllData'],
    ['AllData', 'FailedDataOnly'],
  ] as const)('of an HTTP endpoint goes from %s to %s', async (from, to) => {
    const { submit } = open(HTTP, { ...HELD_HTTP, S3BackupMode: from });
    expect(screen.queryByText(/cannot be (changed back|turned off) here/)).not.toBeInTheDocument();
    await choose('S3 backup mode', to);
    expect(submit()).toStrictEqual({ S3BackupMode: to });
  });

  it.each([
    ['SPLUNK', 'FailedEventsOnly', 'AllEvents'],
    ['SNOWFLAKE', 'FailedDataOnly', 'AllData'],
  ] as const)('of %s is turned on and never off', async (kind, failed, all) => {
    const enabling = open(FAMILIES[kind], { ...HELD[kind], S3BackupMode: failed });
    const warning = `Once saved as ${all}, it cannot be changed back here.`;
    expect(screen.getByText(warning)).toBeInTheDocument();
    await choose('S3 backup mode', all);
    expect(enabling.submit()).toStrictEqual({ S3BackupMode: all });
    enabling.unmount();

    open(FAMILIES[kind], { ...HELD[kind], S3BackupMode: all });
    expect(optionsOf('S3 backup mode')).toEqual([all]);
    expect(screen.getByText(warning)).toBeInTheDocument();
  });
});

it('carries no secret from one family to another', async () => {
  const { submit, switchTo, container } = open(SPLUNK);
  type('HEC token - optional', 'splunk-only');
  press('Show token');
  switchTo('http', FAMILIES.HTTP);
  expect(input('Access key - optional')).toHaveValue('');
  expect(input('Access key - optional')).toHaveAttribute('type', 'password');
  type('Access key - optional', 'http-only');
  switchTo('splunk', FAMILIES.SPLUNK);
  expect(input('HEC token - optional')).toHaveValue('');
  switchTo('snowflake', FAMILIES.SNOWFLAKE);
  await REQUIRED.SNOWFLAKE();
  await chooseLocation();
  expect(JSON.stringify(submit())).not.toMatch(/splunk-only|http-only/);
  for (const each of container.querySelectorAll('input')) expect(each.value).not.toMatch(/splunk-only|http-only/);
});
