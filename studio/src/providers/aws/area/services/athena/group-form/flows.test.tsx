import type { WorkGroupConfiguration } from '@aws-sdk/client-athena';
import createWrapper, { ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { WorkGroupPage } from '../groups/detail';
import { editPath, itemPath, listPath, newPath, WORK_GROUPS_PATH } from '../paths';
import {
  choiceField,
  FakeAthena,
  flashText,
  paged,
  refused,
  renderAthena,
  type Input,
  type Pages,
} from '../shared/athena-kit.test';
import { CreateWorkGroupPage } from './create';
import { EditWorkGroupPage } from './edit';

const GET = 'GetWorkGroup';
const CREATE = 'CreateWorkGroup';
const UPDATE = 'UpdateWorkGroup';
const TAGS = 'ListTagsForResource';

const NEW = newPath(WORK_GROUPS_PATH);
const LIST = listPath(WORK_GROUPS_PATH);
const EDIT = editPath(WORK_GROUPS_PATH, 'reports');
const DETAIL = itemPath(WORK_GROUPS_PATH, 'reports');

const SQL_ENGINE = 'Athena engine version 3';
const SPARK_ENGINE = 'Apache Spark version 3.5';

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;
const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;
const INSTANCE = 'arn:aws:sso:::instance/ssoins-1';

const pages: Pages = ({ pathname, connection }) => {
  if (pathname === NEW) return <CreateWorkGroupPage connection={connection} />;
  // The area gives a page the segment decoded once.
  const [, segment, edit] = /\/work-groups\/item\/([^/]+)(\/edit)?$/.exec(pathname) ?? [];
  if (segment === undefined) return <p>The list</p>;
  const params = { id: decodeURIComponent(segment) };
  return edit === undefined ? (
    <WorkGroupPage connection={connection} params={params} />
  ) : (
    <EditWorkGroupPage connection={connection} params={params} />
  );
};

let athena: FakeAthena;

const groupOf = (Configuration: WorkGroupConfiguration = {}, more: Input = {}) =>
  Response.json({ WorkGroup: { Name: 'reports', State: 'ENABLED', Description: 'Daily', Configuration, ...more } });

beforeEach(() => {
  athena = new FakeAthena().install();
  const { handlers } = athena;
  handlers[GET] = ({ WorkGroup }) => groupOf({}, { Name: WorkGroup });
  handlers[CREATE] = () => Response.json({});
  handlers[UPDATE] = () => Response.json({});
  handlers[TAGS] = () => Response.json({ Tags: [] });
  handlers.GetCallerIdentity = () =>
    new Response(
      '<GetCallerIdentityResponse><GetCallerIdentityResult><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>',
      { headers: { 'content-type': 'text/xml' } },
    );
  handlers.ListBuckets = () =>
    new Response(
      '<ListAllMyBucketsResult><Buckets><Bucket><Name>out</Name></Bucket></Buckets></ListAllMyBucketsResult>',
    );
  handlers.ListAliases = () => Response.json({ Aliases: [] });
  handlers.ListKeys = () =>
    Response.json({ Keys: ['one', 'two'].map((id) => ({ KeyId: id, KeyArn: keyArn(id) })), Truncated: false });
  handlers.DescribeKey = ({ KeyId }) =>
    Response.json({
      KeyMetadata: { KeyId, Arn: keyArn(String(KeyId)), KeyState: 'Enabled', KeyUsage: 'ENCRYPT_DECRYPT' },
    });
  handlers.ListRoles = () =>
    new Response(
      `<ListRolesResponse><ListRolesResult><Roles>${['runner', 'other']
        .map((name) => `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn></member>`)
        .join('')}</Roles><IsTruncated>false</IsTruncated></ListRolesResult></ListRolesResponse>`,
    );
  handlers.ListEngineVersions = paged('EngineVersions', [
    [{ SelectedEngineVersion: 'AUTO' }, { SelectedEngineVersion: SQL_ENGINE }, { SelectedEngineVersion: SPARK_ENGINE }],
  ]);
  handlers.DescribeLogGroups = () => Response.json({ logGroups: [{ logGroupName: '/athena' }] });
  handlers.ListInstances = paged('Instances', [[{ InstanceArn: INSTANCE, Name: 'Main', Status: 'ACTIVE' }]]);
  handlers.ListApplicationDPUSizes = paged('ApplicationDPUSizes', [
    [
      { ApplicationRuntimeId: 'PySpark Cordinator', SupportedDPUSizes: [1] },
      { ApplicationRuntimeId: 'PySpark Worker', SupportedDPUSizes: [1] },
    ],
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const body = () => document.body.textContent;
/** What a screen reader was last told of the page. */
const announced = () => present(document.querySelector('.aws-area-announcer'), 'the announcer').textContent;
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string, inside: HTMLElement = document.body) =>
  act(async () => fireEvent.click(within(inside).getByRole('button', { name })));
const isOff = (name: string) =>
  button(name).hasAttribute('disabled') || button(name).getAttribute('aria-disabled') === 'true';
const region = (name: string, inside: HTMLElement = document.body) => within(inside).getByRole('group', { name });
const check = (name: string | RegExp, inside: HTMLElement = document.body) =>
  act(async () => fireEvent.click(present(within(inside).getAllByRole('checkbox', { name })[0], String(name))));

/** The field of this label at a place, in one part of the page. */
function field(label: string, at = 0, inside: HTMLElement = document.body) {
  const fields = new ElementWrapper(inside)
    .findAllFormFields()
    .filter((each) => each.findLabel()?.getElement().textContent === label);
  return present(fields[at], `field ${label} ${String(at)}`);
}
const hasField = (label: string) =>
  createWrapper()
    .findAllFormFields()
    .some((each) => each.findLabel()?.getElement().textContent === label);
const control = (...at: Parameters<typeof field>) => {
  const inside = field(...at).findControl();
  return present(inside?.findTextarea() ?? inside?.findInput() ?? null, at[0]);
};
const type = (text: string, ...at: Parameters<typeof field>) =>
  act(async () => {
    const target = control(...at);
    if ('setTextareaValue' in target) target.setTextareaValue(text);
    else target.setInputValue(text);
  });
const valueOf = (...at: Parameters<typeof field>) => {
  const native = control(...at)
    .getElement()
    .querySelector('input, textarea') as HTMLInputElement | null;
  return (native ?? (control(...at).getElement() as HTMLInputElement)).value;
};
const errorOf = (...at: Parameters<typeof field>) =>
  field(...at)
    .findError()
    ?.getElement().textContent;
const choose = (label: string, value: string) => choiceField(label).choose(value);

/** Choose the fixed first choice of a field, which has no value of its own to be found by. */
async function chooseFirst(label: string, name: string) {
  const { select } = choiceField(label);
  await act(async () => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().findOption(1)?.getElement().textContent).toContain(name));
  await act(async () => select.selectOption(1));
}

async function openCreate() {
  const view = renderAthena(athena, NEW, pages);
  await screen.findByRole('heading', { name: 'Create work group' });
  return view;
}

async function openEdit(configuration?: WorkGroupConfiguration, more?: Input) {
  if (configuration !== undefined) athena.handlers[GET] = () => groupOf(configuration, more);
  const view = renderAthena(athena, EDIT, pages);
  await screen.findByRole('button', { name: 'Save changes' });
  return view;
}

const create = () => press('Create work group');
const save = () => press('Save changes');

// A request leaves some time after its submission, once it is signed. Wait for what it leads to before reading it.
const flashed = (text: string) => waitFor(() => expect(flashText()).toBe(text));
const created = (name: string) => flashed(`Work group ${name} created.`);
const updated = () => flashed('Work group reports updated.');
const asked = (operation: string, times: number) => waitFor(() => expect(athena.asks(operation)).toHaveLength(times));

describe('a new work group', () => {
  it.each(['.', '..', 'a'])('is sent by its name alone: %s', async (name) => {
    const view = await openCreate();
    await type(name, 'Name');
    await create();
    await created(name);
    expect(athena.asks(CREATE)).toStrictEqual([{ Name: name }]);
    expect(view.address()).toBe(itemPath(WORK_GROUPS_PATH, name));
  });

  it('sends its description and tags in their order, without a configuration', async () => {
    await openCreate();
    await type('daily', 'Name');
    await type('two  spaces\nand a line', 'Description - optional');
    for (const [at, key, value] of [
      [0, 'z', '1'],
      [1, 'a', ''],
    ] as const) {
      await press('Add tag');
      await type(key, 'Key', at);
      await type(value, 'Value - optional', at);
    }
    await create();
    await created('daily');
    expect(athena.asks(CREATE)).toStrictEqual([
      {
        Name: 'daily',
        Description: 'two  spaces\nand a line',
        Tags: [
          { Key: 'z', Value: '1' },
          { Key: 'a', Value: '' },
        ],
      },
    ]);
  });

  it('sends its result location, managed storage and controls together', async () => {
    await openCreate();
    await type('daily', 'Name');
    await choose('Output bucket', 'out');
    await type('a//b/', 'Output prefix');
    await type('000000000000', 'Expected bucket owner');
    await choose('Object ownership', 'BUCKET_OWNER_FULL_CONTROL');
    await choose('Encryption mode', 'SSE_KMS');
    await choose('KMS key', keyArn('one'));
    expect(hasField('Managed storage key')).toBe(false);
    await choose('Managed query results', 'No');
    await choose('Managed storage key', keyArn('two'));
    await type('10000000', 'Scan limit per query');
    await choose('Enforce work group settings', 'No');
    await choose('Publish CloudWatch metrics', 'Yes');
    await choose('Requester pays', 'No');
    await choose('Enforce minimum encryption', 'Yes');
    await choose('Engine version', 'AUTO');
    await choose('Execution role', roleArn('runner'));
    await choose('Customer content key', keyArn('one'));
    await type(' {"a": 1}', 'Additional configuration');
    await create();
    await created('daily');
    expect(athena.asks(CREATE)).toStrictEqual([
      {
        Name: 'daily',
        Configuration: {
          ResultConfiguration: {
            OutputLocation: 's3://out/a//b/',
            ExpectedBucketOwner: '000000000000',
            AclConfiguration: { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' },
            EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: keyArn('one') },
          },
          ManagedQueryResultsConfiguration: { Enabled: false, EncryptionConfiguration: { KmsKey: keyArn('two') } },
          EnforceWorkGroupConfiguration: false,
          PublishCloudWatchMetricsEnabled: true,
          RequesterPaysEnabled: false,
          EnableMinimumEncryptionConfiguration: true,
          BytesScannedCutoffPerQuery: 10_000_000,
          AdditionalConfiguration: ' {"a": 1}',
          CustomerContentEncryptionConfiguration: { KmsKey: keyArn('one') },
          EngineVersion: { SelectedEngineVersion: 'AUTO' },
          ExecutionRole: roleArn('runner'),
        },
      },
    ]);
  });

  it('sends its engine, monitoring, identity and grants with what each requires', async () => {
    await openCreate();
    await type('daily', 'Name');
    await choose('Coordinator size', '1');
    await type('4', 'Maximum concurrent DPUs');
    await check('Spark properties');
    await check('Classifications');
    await press('Add classification');
    await type('spark-defaults', 'Name', 0, region('Classification 1'));
    await choose('Send to CloudWatch Logs', 'No');
    await choose('Log group', '/athena');
    await choose('Send to S3', 'Yes');
    await choose('S3 logs bucket', 'out');
    await choose('Use Identity Center', 'Yes');
    await choose('Identity Center instance', INSTANCE);
    await choose('Use S3 access grants', 'No');
    await create();
    expect(errorOf('Authentication type')).toBe('Choose an authentication type.');
    expect(athena.asks(CREATE)).toEqual([]);
    await choose('Authentication type', 'DIRECTORY_IDENTITY');
    await create();
    await created('daily');
    expect(athena.asks(CREATE)).toStrictEqual([
      {
        Name: 'daily',
        Configuration: {
          IdentityCenterConfiguration: { EnableIdentityCenter: true, IdentityCenterInstanceArn: INSTANCE },
          QueryResultsS3AccessGrantsConfiguration: {
            EnableS3AccessGrants: false,
            AuthenticationType: 'DIRECTORY_IDENTITY',
          },
          MonitoringConfiguration: {
            CloudWatchLoggingConfiguration: { Enabled: false, LogGroup: '/athena' },
            S3LoggingConfiguration: { Enabled: true, LogLocation: 's3://out/' },
          },
          EngineConfiguration: {
            CoordinatorDpuSize: 1,
            MaxConcurrentDpus: 4,
            SparkProperties: {},
            Classifications: [{ Name: 'spark-defaults' }],
          },
        },
      },
    ]);
  });

  it('shows its rules first, and sends nothing that breaks one', async () => {
    await openCreate();
    const rules: [label: string, rule: string][] = [
      ['Name', '1 to 128 characters: letters, digits, periods, underscores and hyphens.'],
      ['Description - optional', 'Up to 1,024 characters.'],
      ['Expected bucket owner', '12 digits.'],
      ['Scan limit per query', 'Whole bytes, digits only. At least 10,000,000.'],
      ['Additional configuration', 'Up to 128 characters.'],
    ];
    for (const [label, rule] of rules) {
      expect(field(label).findConstraint()?.getElement().textContent).toBe(rule);
      expect(errorOf(label)).toBeUndefined();
    }
    expect(field('Description - optional').getElement().querySelector('textarea')).toHaveAttribute('rows', '4');
    screen.getByText('Needs an encryption mode. The key is sent with any mode, SSE_S3 included.');
    screen.getByText('Use 1 to 128 characters for a key, each key once, and up to 256 for a value.');

    await create();
    expect(errorOf('Name')).toBe('Enter a name.');
    expect(document.activeElement).toBe(control('Name').getElement().querySelector('input'));
    await type('a/b', 'Name');
    await type('d'.repeat(1025), 'Description - optional');
    await type('9999999', 'Scan limit per query');
    await type('x'.repeat(129), 'Additional configuration');
    await press('Add tag');
    await create();
    expect(errorOf('Name')).toBe('Use 1 to 128 letters, digits, periods, underscores and hyphens.');
    expect(errorOf('Description - optional')).toBe('Use up to 1,024 characters.');
    expect(errorOf('Scan limit per query')).toBe('Enter whole bytes, digits only. At least 10,000,000.');
    expect(errorOf('Additional configuration')).toBe('Use up to 128 characters.');
    expect(errorOf('Key')).toBe('Enter a key.');
    await type('9007199254740993', 'Scan limit per query');
    expect(errorOf('Scan limit per query')).toBe('Enter at most 9,007,199,254,740,991 bytes.');
    expect(athena.asks(CREATE)).toEqual([]);

    await type('a', 'Name');
    await type('d'.repeat(1024), 'Description - optional');
    await type('10000000', 'Scan limit per query');
    await type('x'.repeat(128), 'Additional configuration');
    await press('Remove tag 1');
    await create();
    await created('a');
    expect(athena.asks(CREATE)).toHaveLength(1);
  });
});

/** A group that holds every setting an edit can change, with references no list holds. */
const FULL: WorkGroupConfiguration = {
  ResultConfiguration: {
    OutputLocation: 's3://gone',
    ExpectedBucketOwner: '111111111111',
    AclConfiguration: { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' },
    EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: 'alias/gone' },
  },
  ManagedQueryResultsConfiguration: { Enabled: true, EncryptionConfiguration: { KmsKey: 'alias/managed' } },
  EnforceWorkGroupConfiguration: true,
  PublishCloudWatchMetricsEnabled: false,
  RequesterPaysEnabled: false,
  EnableMinimumEncryptionConfiguration: false,
  BytesScannedCutoffPerQuery: 20_000_000,
  EngineVersion: { SelectedEngineVersion: SQL_ENGINE, EffectiveEngineVersion: 'Athena engine version 3.1' },
  ExecutionRole: roleArn('gone'),
  AdditionalConfiguration: 'one',
  CustomerContentEncryptionConfiguration: { KmsKey: 'alias/content' },
  IdentityCenterConfiguration: { EnableIdentityCenter: true, IdentityCenterInstanceArn: INSTANCE },
  QueryResultsS3AccessGrantsConfiguration: {
    EnableS3AccessGrants: true,
    AuthenticationType: 'DIRECTORY_IDENTITY',
    CreateUserLevelPrefix: false,
  },
  MonitoringConfiguration: {
    CloudWatchLoggingConfiguration: {
      Enabled: true,
      LogGroup: '/gone',
      LogStreamNamePrefix: 'p',
      LogTypes: { SPARK_DRIVER: ['STDOUT', 'STDERR'], NONE: [] },
    },
    ManagedLoggingConfiguration: { Enabled: false, KmsKey: 'alias/logs' },
    S3LoggingConfiguration: { Enabled: true, KmsKey: keyArn('one'), LogLocation: 's3://logs' },
  },
  EngineConfiguration: {
    CoordinatorDpuSize: 1,
    DefaultExecutorDpuSize: 1,
    MaxConcurrentDpus: 4,
    AdditionalConfigs: { a: '1' },
    SparkProperties: {},
    Classifications: [{ Name: 'spark-env', Properties: { p: '1' } }],
  },
};

const OPTIONAL = [
  'Result encryption',
  'Managed storage',
  'Query controls',
  'Engine and access',
  'Engine configuration',
  'Monitoring',
  'Identity and access grants',
];

/** The sections that say they hold a change. */
const changedSections = () =>
  OPTIONAL.filter((title) =>
    createWrapper()
      .findAllExpandableSections()
      .some((section) => {
        const text = section.getElement().textContent;
        return text.startsWith(title) && text.includes('Has changes and stays open.');
      }),
  );

type Edit = [what: string, change: () => Promise<unknown>, changes: Input];

const updates = (ConfigurationUpdates: Input): Input => ({ ConfigurationUpdates });
const results = (ResultConfigurationUpdates: Input) => updates({ ResultConfigurationUpdates });
const managed = (ManagedQueryResultsConfigurationUpdates: Input) =>
  updates({ ManagedQueryResultsConfigurationUpdates });

describe('an edit of a work group', () => {
  it.each(['reports', 'primary', '..'])('starts from a fresh read of %s, with its name fixed', async (name) => {
    athena.handlers[GET] = () => groupOf(FULL, { Name: name });
    renderAthena(athena, editPath(WORK_GROUPS_PATH, name), pages);
    await screen.findByRole('button', { name: 'Save changes' });
    screen.getByRole('heading', { level: 1, name: `Edit work group ${name}` });
    expect(athena.asks(GET)).toEqual([{ WorkGroup: name }]);
    const facts = createWrapper()
      .findAllKeyValuePairs()
      .flatMap((pairs) => pairs.findItems())
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent?.trim()]);
    expect(facts).toEqual([
      ['Name', name],
      ['Saved effective engine version', 'Athena engine version 3.1'],
      ['Use Identity Center', 'Yes'],
      ['Identity Center instance', INSTANCE],
    ]);
    expect(hasField('Name')).toBe(true); // The classification's own.
    expect(hasField('Use Identity Center')).toBe(false);
    expect(hasField('Identity Center instance')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Add tag' })).toBeNull();
    expect(isOff('Save changes')).toBe(true);
  });

  const edits: Edit[] = [
    ['an emptied description', () => type('', 'Description - optional'), { Description: '' }],
    ['the state', () => choose('State', 'DISABLED'), { State: 'DISABLED' }],
    [
      'enforcement',
      () => choose('Enforce work group settings', 'No'),
      updates({ EnforceWorkGroupConfiguration: false }),
    ],
    ['metrics', () => choose('Publish CloudWatch metrics', 'Yes'), updates({ PublishCloudWatchMetricsEnabled: true })],
    ['requester pays', () => choose('Requester pays', 'Yes'), updates({ RequesterPaysEnabled: true })],
    [
      'minimum encryption',
      () => choose('Enforce minimum encryption', 'Yes'),
      updates({ EnableMinimumEncryptionConfiguration: true }),
    ],
    ['the scan limit', () => type('30000000', 'Scan limit per query'), updates({ BytesScannedCutoffPerQuery: 3e7 })],
    ['no scan limit', () => check('Remove scan limit'), updates({ RemoveBytesScannedCutoffPerQuery: true })],
    [
      'the additional configuration',
      () => type('two', 'Additional configuration'),
      updates({ AdditionalConfiguration: 'two' }),
    ],
    [
      'the engine',
      () => choose('Engine version', SPARK_ENGINE),
      updates({ EngineVersion: { SelectedEngineVersion: SPARK_ENGINE } }),
    ],
    ['the role', () => choose('Execution role', roleArn('other')), updates({ ExecutionRole: roleArn('other') })],
    [
      'the content key',
      () => choose('Customer content key', keyArn('two')),
      updates({ CustomerContentEncryptionConfiguration: { KmsKey: keyArn('two') } }),
    ],
    [
      'no content key',
      () => chooseFirst('Customer content key', 'Remove'),
      updates({ RemoveCustomerContentEncryptionConfiguration: true }),
    ],
    ['managed storage off', () => choose('Managed query results', 'No'), managed({ Enabled: false })],
    [
      'the managed key',
      () => choose('Managed storage key', keyArn('two')),
      managed({ EncryptionConfiguration: { KmsKey: keyArn('two') } }),
    ],
    [
      'no managed key',
      () => chooseFirst('Managed storage key', 'Remove'),
      managed({ RemoveEncryptionConfiguration: true }),
    ],
    [
      'the key alone of the result encryption',
      () => choose('KMS key', keyArn('two')),
      results({ EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: keyArn('two') } }),
    ],
    [
      'no key of the result encryption, whose mode stays',
      () => chooseFirst('KMS key', 'Remove'),
      results({ EncryptionConfiguration: { EncryptionOption: 'SSE_KMS' } }),
    ],
    [
      'the mode alone of the result encryption',
      () => choose('Encryption mode', 'CSE_KMS'),
      results({ EncryptionConfiguration: { EncryptionOption: 'CSE_KMS', KmsKey: 'alias/gone' } }),
    ],
    ['no output location', () => chooseFirst('Output bucket', 'Remove'), results({ RemoveOutputLocation: true })],
    [
      'one member of the grants',
      () => choose('Create user-level prefix', 'Yes'),
      updates({
        QueryResultsS3AccessGrantsConfiguration: {
          ...FULL.QueryResultsS3AccessGrantsConfiguration,
          CreateUserLevelPrefix: true,
        },
      }),
    ],
    [
      'one member of the monitoring',
      () => type('q', 'Log stream prefix'),
      updates({
        MonitoringConfiguration: {
          ...FULL.MonitoringConfiguration,
          CloudWatchLoggingConfiguration: {
            ...FULL.MonitoringConfiguration?.CloudWatchLoggingConfiguration,
            LogStreamNamePrefix: 'q',
          },
        },
      }),
    ],
    [
      'one member of the engine configuration',
      () => type('5', 'Maximum concurrent DPUs'),
      updates({ EngineConfiguration: { ...FULL.EngineConfiguration, MaxConcurrentDpus: 5 } }),
    ],
  ];

  it.each(edits)('sends %s and nothing else', async (_what, change, changes) => {
    await openEdit(FULL);
    await change();
    await save();
    await updated();
    expect(athena.asks(UPDATE)).toStrictEqual([{ WorkGroup: 'reports', ...changes }]);
  });

  it('sends ordinary and managed output together, on a group that had neither', async () => {
    await openEdit({});
    expect(hasField('Managed storage key')).toBe(false);
    await choose('Output bucket', 'out');
    await choose('Managed query results', 'Yes');
    await choose('Managed storage key', keyArn('one'));
    await save();
    await updated();
    expect(athena.asks(UPDATE)).toStrictEqual([
      {
        WorkGroup: 'reports',
        ConfigurationUpdates: {
          ResultConfigurationUpdates: { OutputLocation: 's3://out/' },
          ManagedQueryResultsConfigurationUpdates: {
            Enabled: true,
            EncryptionConfiguration: { KmsKey: keyArn('one') },
          },
        },
      },
    ]);
  });

  it('offers to remove only what the emulator can clear', async () => {
    await openEdit(FULL);
    const removable: string[] = [];
    for (const each of createWrapper().findAllFormFields()) {
      const label = each.findLabel()?.getElement().textContent ?? '';
      const select = each.findControl()?.findSelect();
      if (!select) continue;
      await act(async () => select.openDropdown());
      const first = select.findDropdown().findOption(1)?.getElement().textContent ?? '';
      if (first.startsWith('Remove')) removable.push(label);
      await act(async () => select.closeDropdown());
    }
    expect(removable).toEqual([
      'Output bucket',
      'Object ownership',
      'Encryption mode',
      'KMS key',
      'Managed storage key',
      'Customer content key',
      'Create user-level prefix',
    ]);
    const boxes = screen.getAllByRole('checkbox', { name: /^Remove / });
    expect(boxes).toHaveLength(2);
    screen.getByRole('checkbox', { name: /^Remove expected bucket owner/ });
    screen.getByRole('checkbox', { name: /^Remove scan limit/ });

    await type('', 'Additional configuration');
    await save();
    expect(errorOf('Additional configuration')).toBe(
      'Enter a configuration. A saved one can be replaced and not cleared.',
    );
    expect(athena.asks(UPDATE)).toEqual([]);
  });

  it('offers "Not set" for a result key the group does not hold', async () => {
    await openEdit({ ResultConfiguration: { EncryptionConfiguration: { EncryptionOption: 'SSE_S3' } } });
    expect(choiceField('KMS key').shown()).toBe('Not setLeave this setting out of the request.');
    await choose('KMS key', keyArn('one'));
    await chooseFirst('KMS key', 'Not set');
    expect(isOff('Save changes')).toBe(true);
  });

  it('says how a saved text is cleared once it was emptied, and only then', async () => {
    await openEdit(FULL);
    await type('', 'Scan limit per query');
    await type('', 'Expected bucket owner');
    await save();
    expect(errorOf('Scan limit per query')).toBe(
      'Enter whole bytes, digits only. At least 10,000,000. To clear the saved one, check Remove scan limit.',
    );
    expect(errorOf('Expected bucket owner')).toBe(
      'Enter an account number of 12 digits. To clear the saved one, check Remove expected bucket owner.',
    );
    await type('10,000,000', 'Scan limit per query');
    await type('1', 'Expected bucket owner');
    expect(errorOf('Scan limit per query')).toBe('Enter whole bytes, digits only. At least 10,000,000.');
    expect(errorOf('Expected bucket owner')).toBe('Enter an account number of 12 digits.');
    await check('Remove scan limit');
    await check('Remove expected bucket owner');
    await save();
    await updated();
    expect(athena.asks(UPDATE)).toStrictEqual([
      {
        WorkGroup: 'reports',
        ConfigurationUpdates: {
          ResultConfigurationUpdates: { RemoveExpectedBucketOwner: true },
          RemoveBytesScannedCutoffPerQuery: true,
        },
      },
    ]);
  });

  it('has nothing to save once every change is taken back', async () => {
    await openEdit(FULL);
    await type('other', 'Description - optional');
    await choose('State', 'DISABLED');
    await check('Remove scan limit');
    await choose('Managed query results', 'No');
    await type('5', 'Maximum concurrent DPUs');
    expect(isOff('Save changes')).toBe(false);
    await type('Daily', 'Description - optional');
    await choose('State', 'ENABLED');
    await check('Remove scan limit');
    await choose('Managed query results', 'Yes');
    await type('4', 'Maximum concurrent DPUs');
    expect(isOff('Save changes')).toBe(true);
    await press('Cancel');
    expect(athena.asks(UPDATE)).toEqual([]);
    await screen.findByRole('heading', { name: 'reports' });
  });

  // Each leaves something in a field that is no longer shown, or a text that reads as the saved value.
  const reverts: [section: string, change: () => Promise<unknown>, revert: () => Promise<unknown>][] = [
    [
      'Managed storage',
      async () => {
        await choose('Managed query results', 'Yes');
        await choose('Managed storage key', keyArn('one'));
      },
      () => chooseFirst('Managed query results', 'Not set'),
    ],
    [
      'Engine configuration',
      async () => {
        await check('Spark properties');
        await press('Add Spark property');
      },
      () => check('Spark properties'),
    ],
    [
      'Monitoring',
      async () => {
        await choose('Send to CloudWatch Logs', 'Yes');
        await type('p', 'Log stream prefix');
      },
      () => chooseFirst('Send to CloudWatch Logs', 'Not set'),
    ],
    [
      'Identity and access grants',
      async () => {
        await choose('Use S3 access grants', 'Yes');
        await choose('Authentication type', 'DIRECTORY_IDENTITY');
      },
      () => chooseFirst('Use S3 access grants', 'Not set'),
    ],
  ];

  it.each(reverts)('agrees with "Save changes" on %s, set and taken back', async (section, change, revert) => {
    await openEdit({});
    await change();
    expect(changedSections()).toEqual([section]);
    expect(isOff('Save changes')).toBe(false);
    await revert();
    expect(changedSections()).toEqual([]);
    expect(isOff('Save changes')).toBe(true);
    await press(section);
    expect(button(section).getAttribute('aria-expanded')).toBe('false');
  });

  it.each(reverts)('agrees with "Cancel" of a new group on %s, set and taken back', async (section, change, revert) => {
    const view = await openCreate();
    await change();
    expect(changedSections()).toEqual([section]);
    await revert();
    expect(changedSections()).toEqual([]);
    await press('Cancel');
    expect(view.address()).toBe(LIST);
  });

  it('counts an entry that cannot be sent as a change, and the saved number typed another way as none', async () => {
    await openEdit(FULL);
    await type('020000000', 'Scan limit per query');
    expect(changedSections()).toEqual([]);
    expect(isOff('Save changes')).toBe(true);
    await type('', 'Scan limit per query');
    await type('', 'Additional configuration');
    expect(changedSections()).toEqual(['Query controls', 'Engine and access']);
    await save();
    expect(errorOf('Scan limit per query')).toContain('Enter whole bytes');
    expect(errorOf('Additional configuration')).toContain('Enter a configuration.');
    await press('Query controls');
    expect(button('Query controls').getAttribute('aria-expanded')).toBe('true');
    expect(athena.asks(UPDATE)).toEqual([]);
  });

  it('says that an edit cannot set Identity Center, and not that it was set', async () => {
    await openEdit({});
    screen.getByText('Only a new work group can set Identity Center.');
    expect(body()).not.toContain('Set when the work group was created');
  });

  it('keeps the line breaks of a text that was not changed', async () => {
    await openEdit({}, { Description: 'a\r\nb' });
    await type('c', 'Description - optional');
    await type('a\nb', 'Description - optional');
    expect(isOff('Save changes')).toBe(true);
  });

  it('opens the sections that hold a setting, and no other', async () => {
    const open = () => OPTIONAL.filter((title) => button(title).getAttribute('aria-expanded') === 'true');
    const view = await openCreate();
    expect(open()).toEqual([]);
    screen.getByText('CloudWatch logs, managed logs and S3 logs');
    // A field in trouble is never behind a closed section.
    await type('1', 'Scan limit per query');
    await create();
    expect(errorOf('Scan limit per query')).toBe('Enter whole bytes, digits only. At least 10,000,000.');
    expect(open()).toEqual(['Query controls']);

    const edit = async (configuration: WorkGroupConfiguration) => {
      await view.go(LIST);
      athena.handlers[GET] = () => groupOf(configuration);
      await view.go(EDIT);
      await screen.findByRole('button', { name: 'Save changes' });
    };
    await edit({ ResultConfiguration: { OutputLocation: 's3://out/' } });
    expect(open()).toEqual([]);
    await edit({ RequesterPaysEnabled: false, AdditionalConfiguration: 'one' });
    expect(open()).toEqual(['Query controls', 'Engine and access']);
    await edit(FULL);
    expect(open()).toEqual(OPTIONAL);
  });

  it('keeps a changed section open', async () => {
    await openEdit({});
    const section = () => button('Monitoring');
    expect(section().getAttribute('aria-expanded')).toBe('false');
    await press('Monitoring');
    await choose('Keep managed logs', 'Yes');
    await press('Monitoring');
    expect(section().getAttribute('aria-expanded')).toBe('true');
    screen.getByText('Has changes and stays open. CloudWatch logs, managed logs and S3 logs');
    await chooseFirst('Keep managed logs', 'Not set');
    expect(body()).not.toContain('Has changes');
    await press('Monitoring');
    expect(section().getAttribute('aria-expanded')).toBe('false');
  });
});

describe('an accepted write', () => {
  it.each<[string, () => void, RegExp]>([
    [
      'before the tags',
      () => {
        athena.hold(TAGS);
      },
      /Loading tags/,
    ],
    [
      'after the tags',
      () => {
        athena.hold(GET);
      },
      /Loading work group…/,
    ],
    [
      'with a refusal',
      () => {
        athena.handlers[GET] = () => refused('InvalidRequestException', 'Gone again.');
      },
      /Gone again\./,
    ],
  ])('is told on the group, whose read answers %s', async (_when, arrange, shown) => {
    const view = await openEdit({});
    await type('new', 'Description - optional');
    arrange();
    await save();
    await waitFor(() => expect(body()).toMatch(shown));
    expect(flashText()).toBe('Work group reports updated.');
    expect(view.address()).toBe(DETAIL);
  });
});

const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const silent = () => refused('EmulatorUnavailable', 'Connection refused.', 502);

describe('a refused write', () => {
  it.each([
    [
      'refused',
      () => refused('InvalidRequestException', 'WorkGroup is already created'),
      /Create work group failed.*InvalidRequestException: WorkGroup is already created/,
      false,
    ],
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      /Access denied.*CreateWorkGroup was refused: No permission\./,
      false,
    ],
    ['lost with the emulator', silent, /The emulator did not answer.*may have been created/, true],
    ['lost with the engine', lost, /The EmuForge engine at .* did not answer.*may have been created/, true],
  ])('keeps what was entered when it is %s, and can be sent again', async (_what, answer, reason, isLost) => {
    athena.handlers[CREATE] = answer;
    const view = await openCreate();
    await type('daily', 'Name');
    await choose('Requester pays', 'No');
    await create();
    await waitFor(() => expect(createWrapper().findAlert()?.getElement().textContent).toMatch(reason));
    expect(screen.queryByRole('link', { name: 'Connection status' }) !== null).toBe(isLost);
    expect(view.address()).toBe(NEW);
    expect(flashText()).toBe('');
    expect(valueOf('Name')).toBe('daily');
    athena.handlers[CREATE] = () => Response.json({});
    await create();
    await waitFor(() => expect(flashText()).toBe('Work group daily created.'));
    const sent = { Name: 'daily', Configuration: { RequesterPaysEnabled: false } };
    expect(athena.asks(CREATE)).toEqual([sent, sent]);
  });

  it('keeps an edit of a group that is gone, with the reason as it came', async () => {
    athena.handlers[UPDATE] = () => refused('InvalidRequestException', 'WorkGroup is not found.');
    await openEdit(FULL);
    await type('new', 'Description - optional');
    await save();
    await screen.findByText(/WorkGroup is not found\./);
    expect(createWrapper().findAlert()?.getElement().textContent).toContain('Update work group failed');
    expect(valueOf('Description - optional')).toBe('new');
    expect(isOff('Save changes')).toBe(false);
  });

  it.each([
    ['Create work group', CREATE, () => openCreate(), 'Name'],
    ['Save changes', UPDATE, () => openEdit({}), 'Description - optional'],
  ])('leaves "%s" unavailable once the emulator does not implement it', async (action, operation, open, label) => {
    athena.handlers[operation] = () => refused('NotImplemented', 'Not implemented.', 501);
    await open();
    await type('new', label);
    await press(action);
    await screen.findByText(`The emulator answered 501 Not Implemented for ${operation}.`);
    expect(isOff(action)).toBe(true);
    expect(valueOf(label)).toBe('new');
  });
});

describe('a pending write', () => {
  it('is one request, and says nothing once its page was left', async () => {
    const answer = athena.hold(CREATE);
    const view = await openCreate();
    await type('daily', 'Name');
    const form = present(document.querySelector('form'), 'the form');
    await create();
    await act(async () => fireEvent.submit(form));
    await asked(CREATE, 1);
    expect(isOff('Cancel')).toBe(true);
    expect(flashText()).toBe('');
    await view.go(LIST);
    await answer(0, Response.json({}));
    expect(athena.asks(CREATE)).toHaveLength(1);
    expect(view.address()).toBe(LIST);
    expect(flashText()).toBe('');
  });

  it('says nothing on a later visit to the same form, whether accepted or refused', async () => {
    const answer = athena.hold(UPDATE);
    const view = await openEdit({});
    await type('new', 'Description - optional');
    await save();
    await asked(UPDATE, 1);
    await view.go(LIST);
    await view.go(EDIT);
    await screen.findByRole('button', { name: 'Save changes' });
    expect(valueOf('Description - optional')).toBe('Daily');
    await answer(0, refused('InvalidRequestException', 'Too late.'));
    expect(view.address()).toBe(EDIT);
    expect(body()).not.toContain('Too late.');
    expect(flashText()).toBe('');
  });
});

describe('Cancel', () => {
  it('leaves an untouched form at once, for the list or for the group', async () => {
    const view = await openCreate();
    await press('Cancel');
    expect(view.address()).toBe(LIST);
    await view.go(EDIT);
    await screen.findByRole('button', { name: 'Save changes' });
    await press('Cancel');
    expect(view.address()).toBe(DETAIL);
  });

  it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
    ['a name', () => type('a', 'Name'), () => type('', 'Name')],
    ['an empty tag row', () => press('Add tag'), () => press('Remove tag 1')],
    ['a choice', () => choose('Requester pays', 'No'), () => chooseFirst('Requester pays', 'Not set')],
    ['a key without its mode', () => choose('KMS key', keyArn('one')), () => chooseFirst('KMS key', 'Not set')],
  ])('asks before it drops %s, and not once that was taken back', async (_what, enter, undo) => {
    const view = await openCreate();
    await enter();
    await press('Cancel');
    const dialog = await screen.findByRole('dialog');
    within(dialog).getByText('Discard what you entered?');
    await press('Keep editing', dialog);
    expect(view.address()).toBe(NEW);
    await undo();
    await press('Cancel');
    expect(view.address()).toBe(LIST);
  });

  it('returns to the group when an edit is discarded', async () => {
    const view = await openEdit({});
    await type('new', 'Description - optional');
    await press('Cancel');
    await press('Discard', await screen.findByRole('dialog'));
    expect(view.address()).toBe(DETAIL);
    expect(athena.asks(UPDATE)).toEqual([]);
  });
});

describe('the read of an edit', () => {
  it.each([
    [
      'refused',
      () => refused('InvalidRequestException', 'WorkGroup is not found.'),
      /Could not load work group\..*InvalidRequestException: WorkGroup is not found\./,
    ],
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      /Access denied.*GetWorkGroup was refused: No permission\./,
    ],
    ['lost with the emulator', silent, /The emulator did not answer/],
    ['lost with the engine', lost, /The EmuForge engine at .* did not answer/],
  ])('shows why it was %s in place of the form, and recovers', async (_what, answer, reason) => {
    athena.handlers[GET] = answer;
    renderAthena(athena, EDIT, pages);
    await screen.findByRole('button', { name: 'Retry' });
    expect(body()).toMatch(reason);
    // The reason stands as it came. It does not say that the group is gone.
    expect(body()).not.toContain('Work group not found');
    expect(screen.getByRole('link', { name: 'Work groups' }).getAttribute('href')).toBe(LIST);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(body()).not.toContain('Only what you change is sent.');
    expect(announced()).toBe('Could not load work group.');

    // The focus stays in the group's place while Retry comes and goes.
    const again = athena.hold(GET);
    await act(async () => button('Retry').focus());
    await press('Retry');
    await screen.findByText('Loading work group…');
    expect(document.activeElement).toBe(region('Work group'));
    expect(announced()).toBe('');
    await again(0, refused('InvalidRequestException', 'Still not.'));
    await screen.findByRole('button', { name: 'Retry' });
    expect(document.activeElement).toBe(region('Work group'));
    expect(announced()).toBe('Could not load work group.');

    athena.handlers[GET] = () => groupOf();
    await press('Retry');
    await screen.findByRole('button', { name: 'Save changes' });
    expect(document.activeElement).toBe(region('Work group'));
    expect(announced()).toBe('');
    screen.getByText('Only what you change is sent.');
    expect(valueOf('Description - optional')).toBe('Daily');
  });

  it('names the operation the emulator does not implement, with nothing to retry', async () => {
    athena.handlers[GET] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, EDIT, pages);
    await screen.findByText(/501 Not Implemented for GetWorkGroup/);
    screen.getByRole('link', { name: 'Work groups' });
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(isOff('Refresh')).toBe(true);
  });

  it('starts the form again on Refresh, asking first about a change', async () => {
    await openEdit({});
    await type('mine', 'Description - optional');
    const answer = athena.hold(GET);
    await press('Refresh');
    await press('Keep editing', await screen.findByRole('dialog'));
    expect(valueOf('Description - optional')).toBe('mine');
    await press('Refresh');
    await press('Discard', await screen.findByRole('dialog'));
    await screen.findByText('Loading work group…');
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    await answer(0, groupOf({}, { Description: 'made outside' }));
    await screen.findByRole('button', { name: 'Save changes' });
    expect(valueOf('Description - optional')).toBe('made outside');
    expect(isOff('Save changes')).toBe(true);
  });

  it('shows nothing of the group or target before, not even its late answer', async () => {
    const view = await openEdit({});
    await type('mine', 'Description - optional');
    const answer = athena.hold(GET);
    await view.go(editPath(WORK_GROUPS_PATH, 'other'));
    await screen.findByText('Loading work group…');
    expect(body()).not.toMatch(/Daily|mine/);
    await asked(GET, 2);
    await view.switchTarget('second');
    await answer(0, groupOf({}, { Name: 'other', Description: 'late' }));
    await screen.findByText('Loading work group…');
    await answer(1, groupOf({}, { Name: 'other', Description: 'second' }));
    await screen.findByRole('button', { name: 'Save changes' });
    expect(valueOf('Description - optional')).toBe('second');
  });

  it('starts an empty new group on another visit and on another target', async () => {
    const view = await openCreate();
    await type('mine', 'Name');
    await view.switchTarget('second');
    expect(valueOf('Name')).toBe('');
    await type('mine', 'Name');
    await view.go(`${NEW}?from=list`);
    expect(valueOf('Name')).toBe('');
  });

  it('asks nothing for an address that names no group', async () => {
    renderAthena(athena, `${WORK_GROUPS_PATH}/item/reports/edit`, pages);
    await screen.findByText('This address names no work group.');
    expect(screen.getByRole('link', { name: 'Work groups' }).getAttribute('href')).toBe(LIST);
    expect(athena.sent).toEqual([]);
  });
});
