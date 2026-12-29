import type { WorkGroupConfiguration } from '@aws-sdk/client-athena';
import createWrapper, { ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { NOT_IN_LIST } from '../../../components/choice-select';
import { listPath, WORK_GROUPS_PATH } from '../paths';
import { choiceField, FakeAthena, paged, refused, renderAthena, type Pages } from '../shared/athena-kit.test';
import { AthenaVisit } from '../shared/athena-visit';
import {
  AccessGrantsFields,
  EngineVersionField,
  ExecutionRoleField,
  IdentityCenterFields,
  SavedIdentityCenter,
} from './access-fields';
import { advancedConfiguration, advancedDraft, advancedErrors, advancedUpdates } from './advanced';
import { hasErrors } from './collections';
import { EngineFields } from './engine-fields';
import { MonitoringFields } from './monitoring-fields';

const PAGE = listPath(WORK_GROUPS_PATH);

const ENGINE = 'Engine version';
const ROLE = 'Execution role';
const INSTANCE = 'Identity Center instance';
const LOG_GROUP = 'Log group';
const COORDINATOR = 'Coordinator size';
const EXECUTOR = 'Default executor size';
const MAXIMUM = 'Maximum concurrent DPUs';
const STREAM_PREFIX = 'Log stream prefix';

const SQL_ENGINE = 'Athena engine version 3';
const SPARK_ENGINE = 'Apache Spark version 3.5';
const DIRECTORY = 'DIRECTORY_IDENTITY';

const roleArn = (name: string) => `arn:aws:iam::000000000000:role/${name}`;
const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;
const instanceArn = (id: string) => `arn:aws:sso:::instance/${id}`;
const logArn = (name: string) => `arn:aws:logs:us-east-1:000000000000:log-group:${name}`;

let athena: FakeAthena;

const holdEngines = (...pages: { SelectedEngineVersion: string; EffectiveEngineVersion?: string }[][]) => {
  athena.handlers.ListEngineVersions = paged('EngineVersions', pages);
};

/** Answers `ListRoles` in pages, each after the first by the marker of the one before. */
function holdRoles(...pages: { name: string; description?: string }[][]) {
  athena.handlers.ListRoles = ({ Marker }) => {
    const at = Marker === undefined ? 0 : Number(String(Marker).slice(1));
    const roles = present(pages[at], 'a page of roles').map(
      ({ name, description = '' }) =>
        `<member><RoleName>${name}</RoleName><Arn>${roleArn(name)}</Arn><Description>${description}</Description></member>`,
    );
    const more = at + 1 < pages.length;
    return new Response(
      `<ListRolesResponse><ListRolesResult><Roles>${roles.join('')}</Roles><IsTruncated>${String(more)}</IsTruncated>${
        more ? `<Marker>r${String(at + 1)}</Marker>` : ''
      }</ListRolesResult></ListRolesResponse>`,
    );
  };
}

/** Every operation's refusal in its own protocol: IAM answers in XML. */
const refusal = (operation: string) =>
  operation === 'ListRoles'
    ? new Response(
        '<ErrorResponse><Error><Type>Sender</Type><Code>Refused</Code><Message>Try later.</Message></Error></ErrorResponse>',
        { status: 400 },
      )
    : refused('Refused', 'Try later.');

function holdLogGroups(...pages: string[][]) {
  athena.handlers.DescribeLogGroups = ({ nextToken }) => {
    const at = nextToken === undefined ? 0 : Number(String(nextToken).slice(1));
    return Response.json({
      logGroups: pages[at]?.map((name) => ({
        logGroupName: name,
        arn: `${logArn(name)}:*`,
        logGroupArn: logArn(name),
        logGroupClass: 'STANDARD',
      })),
      ...(at + 1 < pages.length && { nextToken: `g${String(at + 1)}` }),
    });
  };
}

function holdKeys(...ids: string[]) {
  athena.handlers.ListAliases = () => Response.json({ Aliases: [] });
  athena.handlers.ListKeys = () =>
    Response.json({ Keys: ids.map((id) => ({ KeyId: id, KeyArn: keyArn(id) })), Truncated: false });
  athena.handlers.DescribeKey = ({ KeyId }) =>
    Response.json({
      KeyMetadata: { KeyId, Arn: keyArn(String(KeyId)), KeyState: 'Enabled', KeyUsage: 'ENCRYPT_DECRYPT' },
    });
}

beforeEach(() => {
  athena = new FakeAthena().install();
  holdEngines([
    { SelectedEngineVersion: 'AUTO' },
    { SelectedEngineVersion: SQL_ENGINE },
    { SelectedEngineVersion: SPARK_ENGINE },
  ]);
  holdRoles([{ name: 'runner', description: 'Runs queries' }, { name: 'other' }]);
  holdLogGroups(['/first', '/second']);
  holdKeys('one', 'two');
  athena.handlers.ListInstances = paged('Instances', [
    [{ InstanceArn: instanceArn('one'), Name: 'Main', Status: 'ACTIVE' }],
  ]);
  athena.handlers.ListApplicationDPUSizes = paged('ApplicationDPUSizes', [
    [
      { ApplicationRuntimeId: 'PySpark Cordinator', SupportedDPUSizes: [1] },
      { ApplicationRuntimeId: 'Notebook Server', SupportedDPUSizes: [7] },
      { ApplicationRuntimeId: 'PySpark Worker', SupportedDPUSizes: [1, 2] },
    ],
  ]);
  athena.handlers.ListBuckets = () =>
    new Response(
      '<ListAllMyBucketsResult><Buckets><Bucket><Name>logs</Name></Bucket></Buckets></ListAllMyBucketsResult>',
    );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string, inside: HTMLElement = document.body) =>
  act(async () => fireEvent.click(within(inside).getByRole('button', { name })));
const group = (name: string, inside: HTMLElement = document.body) => within(inside).getByRole('group', { name });
/** The checkbox that sends a map or a list, on the group of its title. */
const send = (title: string, inside?: HTMLElement) =>
  act(async () => fireEvent.click(present(within(group(title, inside)).getAllByRole('checkbox')[0], title)));

/** The field of this label at a place, in one part of the page. */
function field(label: string, at = 0, inside: HTMLElement = document.body) {
  const fields = new ElementWrapper(inside)
    .findAllFormFields()
    .filter((each) => each.findLabel()?.getElement().textContent === label);
  return present(fields[at], `field ${label} ${String(at)}`);
}
const input = (...at: Parameters<typeof field>) =>
  present(
    field(...at)
      .findControl()
      ?.findInput() ?? null,
    at[0],
  );
const type = (text: string, ...at: Parameters<typeof field>) => act(async () => input(...at).setInputValue(text));
const errorOf = (...at: Parameters<typeof field>) =>
  field(...at)
    .findError()
    ?.getElement().textContent;
const hasField = (label: string) =>
  createWrapper()
    .findAllFormFields()
    .some((each) => each.findLabel()?.getElement().textContent === label);

/** The fields and titled groups drawn right after another one, with no space of the layout between them. */
const touching = (inside: HTMLElement) => {
  const parts = [
    ...new ElementWrapper(inside).findAllFormFields().map((each) => each.getElement()),
    ...within(inside).queryAllByRole('group'),
  ];
  return parts
    .filter((part) => parts.some((other) => other === part.nextElementSibling))
    .map((part) => part.textContent);
};

/** Choose the fixed first choice of a field, which has no value of its own to be found by. */
async function chooseFirst(label: string, name = 'Not set') {
  const { select } = choiceField(label);
  await act(async () => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().findOption(1)?.getElement().textContent).toContain(name));
  await act(async () => select.selectOption(1));
}

/** A create without `saved`, and an edit with it. "Send" gives what the form would send. */
function renderFields(saved?: WorkGroupConfiguration) {
  const sent = vi.fn<(payload: unknown) => void>();
  function Form() {
    const [draft, setDraft] = useState(() => advancedDraft(saved));
    const errors = advancedErrors(draft, saved);
    const handleSend = () => {
      if (hasErrors(errors)) return;
      sent(saved === undefined ? advancedConfiguration(draft) : advancedUpdates(draft, saved));
    };
    const change = (part: Partial<typeof draft>) => setDraft({ ...draft, ...part });
    return (
      <>
        <EngineVersionField
          saved={saved?.EngineVersion}
          value={draft.engineVersion}
          onChange={(engineVersion) => change({ engineVersion })}
        />
        <ExecutionRoleField saved={saved?.ExecutionRole} value={draft.role} onChange={(role) => change({ role })} />
        {saved === undefined ? (
          <IdentityCenterFields draft={draft.identity} onChange={(identity) => change({ identity })} />
        ) : (
          <SavedIdentityCenter saved={saved.IdentityCenterConfiguration} />
        )}
        <AccessGrantsFields
          saved={saved?.QueryResultsS3AccessGrantsConfiguration}
          draft={draft.grants}
          errors={errors.grants}
          onChange={(grants) => change({ grants })}
        />
        <MonitoringFields
          saved={saved?.MonitoringConfiguration}
          draft={draft.monitoring}
          errors={errors.monitoring}
          onChange={(monitoring) => change({ monitoring })}
        />
        <EngineFields
          saved={saved?.EngineConfiguration}
          draft={draft.engine}
          errors={errors.engine}
          onChange={(engine) => change({ engine })}
        />
        <button onClick={handleSend}>Send</button>
      </>
    );
  }
  const pages: Pages = ({ connection }) => (
    <AthenaVisit connection={connection}>
      <Form />
    </AthenaVisit>
  );
  renderAthena(athena, PAGE, pages);
  return {
    sends: async (payload: unknown) => {
      sent.mockClear();
      await press('Send');
      expect(sent.mock.calls).toStrictEqual([[payload]]);
    },
    refuses: async () => {
      sent.mockClear();
      await press('Send');
      expect(sent).not.toHaveBeenCalled();
    },
  };
}

const MONITORING = {
  CloudWatchLoggingConfiguration: {
    Enabled: true,
    LogGroup: '/gone',
    LogStreamNamePrefix: 'first',
    LogTypes: { SPARK_DRIVER: ['STDOUT', 'STDERR'], EMPTY: [] },
  },
  ManagedLoggingConfiguration: { Enabled: false, KmsKey: 'alias/gone' },
  S3LoggingConfiguration: { Enabled: true, KmsKey: keyArn('one'), LogLocation: 's3://logs' },
};
const ENGINE_BLOCK = {
  CoordinatorDpuSize: 1,
  DefaultExecutorDpuSize: 1,
  MaxConcurrentDpus: 4,
  AdditionalConfigs: { 'a.one': '1' },
  SparkProperties: {},
  Classifications: [
    { Name: 'spark-defaults', Properties: { 'p.one': '1', 'p.two': '2' } },
    { Name: 'spark-env', Properties: {} },
    { Name: 'bare' },
  ],
};
const GRANTS = { EnableS3AccessGrants: true, AuthenticationType: DIRECTORY, CreateUserLevelPrefix: true } as const;
const SAVED: WorkGroupConfiguration = {
  EngineVersion: { SelectedEngineVersion: SQL_ENGINE, EffectiveEngineVersion: SQL_ENGINE },
  ExecutionRole: roleArn('runner'),
  IdentityCenterConfiguration: { EnableIdentityCenter: true, IdentityCenterInstanceArn: instanceArn('one') },
  QueryResultsS3AccessGrantsConfiguration: GRANTS,
  MonitoringConfiguration: MONITORING,
  EngineConfiguration: ENGINE_BLOCK,
};

describe('choices', () => {
  it('lists engine versions a page at a time on every opening, and AUTO only when returned', async () => {
    holdEngines(
      [{ SelectedEngineVersion: SQL_ENGINE, EffectiveEngineVersion: 'Athena engine version 3.1' }],
      [{ SelectedEngineVersion: SPARK_ENGINE }],
    );
    const form = renderFields();
    expect(athena.sent).toEqual([]);
    const engines = choiceField(ENGINE);
    await engines.open();
    await waitFor(() => expect(engines.list()).toContain('Effective Athena engine version 3.1'));
    expect(engines.list()).not.toContain(SPARK_ENGINE);
    await engines.loadMore();
    await waitFor(() => expect(engines.list()).toContain(SPARK_ENGINE));
    expect(engines.list()).not.toContain('AUTO');
    expect(athena.asks('ListEngineVersions')).toEqual([{ MaxResults: 10 }, { MaxResults: 10, NextToken: 't1' }]);

    await engines.close();
    holdEngines([{ SelectedEngineVersion: 'AUTO' }]);
    await engines.choose('AUTO');
    expect(engines.shown()).toContain('AUTO');
    await form.sends({ EngineVersion: { SelectedEngineVersion: 'AUTO' } });
  });

  it('lists every role by name with its ARN and description, on further pages too', async () => {
    holdRoles([{ name: 'runner', description: 'Runs queries' }], [{ name: 'other' }]);
    const form = renderFields();
    const roles = choiceField(ROLE);
    await roles.open();
    await waitFor(() => expect(roles.options()[1]).toBe(`runner${roleArn('runner')}Runs queries`));
    await roles.loadMore();
    await waitFor(() => expect(roles.options()[2]).toBe(`other${roleArn('other')}`));
    expect(athena.asks('ListRoles').map(({ Marker }) => Marker)).toEqual([undefined, 'r1']);
    await act(async () => roles.select.selectOptionByValue(roleArn('other')));
    await form.sends({ ExecutionRole: roleArn('other') });
  });

  it('lists log groups with their ARN and class, and reads a refused page again', async () => {
    holdLogGroups(['/first'], ['/second']);
    renderFields();
    await choiceField('Send to CloudWatch Logs').choose('Yes');
    const groups = choiceField(LOG_GROUP);
    await groups.open();
    await waitFor(() => expect(groups.options()[1]).toBe(`/first${logArn('/first')}STANDARD`));
    const answer = present(athena.handlers.DescribeLogGroups, 'the answer');
    athena.handlers.DescribeLogGroups = () => refused('ServiceUnavailableException', 'Try later.');
    await groups.loadMore();
    await waitFor(() => expect(groups.list()).toContain('ServiceUnavailableException: Try later.'));
    expect(groups.list()).toContain('/first');
    athena.handlers.DescribeLogGroups = answer;
    await groups.retry();
    await waitFor(() => expect(groups.list()).toContain('/second'));
  });

  it('lists the instances with name and status, and ends at an empty further page', async () => {
    athena.handlers.ListInstances = ({ NextToken }) =>
      Response.json(
        NextToken === undefined
          ? { Instances: [{ InstanceArn: instanceArn('one'), Name: 'Main', Status: 'ACTIVE' }], NextToken: 'more' }
          : { Instances: [], NextToken: 'again' },
      );
    renderFields();
    const instances = choiceField(INSTANCE);
    await instances.open();
    await waitFor(() => expect(instances.options()[1]).toBe(`${instanceArn('one')}MainACTIVE`));
    await instances.loadMore();
    await waitFor(() => expect(instances.list()).not.toContain('Load more'));
    expect(instances.options()).toHaveLength(2);
    expect(athena.asks('ListInstances')).toHaveLength(2);
  });

  it('offers each part of an engine the sizes of its own runtime, passing over a page with none', async () => {
    athena.handlers.ListApplicationDPUSizes = paged('ApplicationDPUSizes', [
      [{ ApplicationRuntimeId: 'PySpark Cordinator', SupportedDPUSizes: [1] }],
      [{ ApplicationRuntimeId: 'Notebook Server', SupportedDPUSizes: [7] }],
      [{ ApplicationRuntimeId: 'PySpark Worker', SupportedDPUSizes: [1, 2] }],
    ]);
    const form = renderFields();
    const executors = choiceField(EXECUTOR);
    await executors.open();
    await waitFor(() => expect(executors.options().slice(1)).toEqual(['1PySpark Worker', '2PySpark Worker']));
    await act(async () => executors.select.selectOptionByValue('2'));
    const coordinators = choiceField(COORDINATOR);
    await coordinators.open();
    await waitFor(() => expect(coordinators.options().slice(1)).toEqual(['1PySpark Cordinator']));
    await act(async () => coordinators.select.selectOptionByValue('1'));
    await form.sends({ EngineConfiguration: { CoordinatorDpuSize: 1, DefaultExecutorDpuSize: 2 } });
  });

  it.each([
    [ROLE, 'ListRoles', roleArn('runner')],
    [ENGINE, 'ListEngineVersions', SQL_ENGINE],
    [INSTANCE, 'ListInstances', instanceArn('one')],
    [LOG_GROUP, 'DescribeLogGroups', '/first'],
    [COORDINATOR, 'ListApplicationDPUSizes', 'PySpark Cordinator'],
    [EXECUTOR, 'ListApplicationDPUSizes', 'PySpark Worker'],
  ])('reads the choices of "%s" again after a refusal and on every opening', async (label, operation, listed) => {
    const answer = present(athena.handlers[operation], 'the answer');
    athena.handlers[operation] = () => refusal(operation);
    renderFields();
    await choiceField('Send to CloudWatch Logs').choose('Yes');
    const choices = choiceField(label);
    await choices.open();
    await waitFor(() => expect(choices.list()).toContain('Try later.'));
    expect(choices.list()).not.toContain(listed);
    athena.handlers[operation] = answer;
    await choices.retry();
    await waitFor(() => expect(choices.list()).toContain(listed));
    await choices.close();
    const asked = athena.asks(operation).length;
    await choices.open();
    await waitFor(() => expect(choices.list()).toContain(listed));
    expect(athena.asks(operation)).toHaveLength(asked + 1);
  });

  it('invents no choice when the emulator lists none', async () => {
    holdEngines([]);
    renderFields();
    const engines = choiceField(ENGINE);
    await engines.open();
    await waitFor(() => expect(engines.list()).toContain('No engine versions found.'));
    expect(engines.options()).toHaveLength(1);
    expect(engines.options()[0]).toContain('Not set');
  });

  it('keeps every saved choice through failed reads, an unrelated change and a retry', async () => {
    const roles = present(athena.handlers.ListRoles, 'the answer');
    for (const operation of ['ListRoles', 'ListEngineVersions', 'DescribeLogGroups', 'ListApplicationDPUSizes']) {
      athena.handlers[operation] = () => refusal(operation);
    }
    const form = renderFields(SAVED);
    // One each for the engine, the role, the log group and the two sizes.
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(5));
    expect(choiceField(ROLE).shown()).toContain(roleArn('runner'));
    expect(choiceField(ENGINE).shown()).toContain(SQL_ENGINE);
    expect(choiceField(LOG_GROUP).shown()).toContain('/gone');
    expect(choiceField(COORDINATOR).shown()).toContain('1');
    expect(choiceField(ROLE).shown()).not.toContain(NOT_IN_LIST);
    await form.sends(undefined);
    await type('8', MAXIMUM);
    await form.sends({ EngineConfiguration: { ...ENGINE_BLOCK, MaxConcurrentDpus: 8 } });

    athena.handlers.ListRoles = roles;
    const [, retryRole] = screen.getAllByRole('button', { name: 'Retry' });
    await act(async () => fireEvent.click(present(retryRole, 'Retry')));
    await waitFor(() => expect(choiceField(ROLE).shown()).toBe(`runner${roleArn('runner')}Runs queries`));
  });
});

describe('engine version, role and Identity Center', () => {
  it('switches the engine alone, keeps every other setting and never sends the effective version', async () => {
    const form = renderFields(SAVED);
    expect(screen.getByText('Saved effective engine version')).toBeInTheDocument();
    await choiceField(ENGINE).choose(SPARK_ENGINE);
    await form.sends({ EngineVersion: { SelectedEngineVersion: SPARK_ENGINE } });
    expect(input(MAXIMUM).getInputValue()).toBe('4');
    expect(input(STREAM_PREFIX).getInputValue()).toBe('first');
    expect(choiceField('Authentication type').shown()).toContain(DIRECTORY);
    await choiceField(ENGINE).choose(SQL_ENGINE);
    await form.sends(undefined);
  });

  it('replaces a saved engine or role, and offers no removal the API lacks', async () => {
    const form = renderFields(SAVED);
    for (const label of [ENGINE, ROLE, 'Use S3 access grants', 'Authentication type']) {
      await choiceField(label).open();
      await waitFor(() => expect(choiceField(label).options().length).toBeGreaterThan(0));
      expect(choiceField(label).list()).not.toMatch(/Not set|Remove/);
      await choiceField(label).close();
    }
    await choiceField(ROLE).choose(roleArn('other'));
    await form.sends({ ExecutionRole: roleArn('other') });
  });

  it('sets Identity Center on a create, each part on its own', async () => {
    const form = renderFields();
    await choiceField('Use Identity Center').choose('No');
    expect(choiceField('Use Identity Center').shown()).toBe('NoSend false for Identity Center.');
    await form.sends({ IdentityCenterConfiguration: { EnableIdentityCenter: false } });
    await choiceField(INSTANCE).choose(instanceArn('one'));
    await form.sends({
      IdentityCenterConfiguration: { EnableIdentityCenter: false, IdentityCenterInstanceArn: instanceArn('one') },
    });
    await chooseFirst('Use Identity Center');
    await form.sends({ IdentityCenterConfiguration: { IdentityCenterInstanceArn: instanceArn('one') } });
  });

  it('only shows Identity Center on an edit', () => {
    renderFields(SAVED);
    expect(document.body).toHaveTextContent(instanceArn('one'));
    expect(hasField(INSTANCE)).toBe(false);
    expect(hasField('Use Identity Center')).toBe(false);
  });
});

describe('S3 access grants', () => {
  it('sends an explicit false with its required authentication type, and the prefix only when set', async () => {
    const form = renderFields();
    await form.sends(undefined);
    await choiceField('Use S3 access grants').choose('No');
    expect(choiceField('Authentication type').error()).toBe('Choose an authentication type.');
    await form.refuses();
    await choiceField('Authentication type').choose(DIRECTORY);
    expect(choiceField('Authentication type').shown()).toContain(
      'Send directory identity authentication for access grants.',
    );
    const required = { EnableS3AccessGrants: false, AuthenticationType: DIRECTORY };
    await form.sends({ QueryResultsS3AccessGrantsConfiguration: required });
    await choiceField('Create user-level prefix').choose('No');
    await form.sends({ QueryResultsS3AccessGrantsConfiguration: { ...required, CreateUserLevelPrefix: false } });
    await chooseFirst('Use S3 access grants');
    await form.sends(undefined);
  });

  it('sends the whole block for one change, and nothing once it is as saved', async () => {
    const form = renderFields(SAVED);
    await choiceField('Use S3 access grants').choose('No');
    await form.sends({ QueryResultsS3AccessGrantsConfiguration: { ...GRANTS, EnableS3AccessGrants: false } });
    await choiceField('Use S3 access grants').choose('Yes');
    await form.sends(undefined);
  });

  it.each([
    [true, 'Yes'],
    [false, 'No'],
  ])('clears a saved user-level prefix of %s by "Remove", and keeps it otherwise', async (prefix, choice) => {
    const grants = { ...GRANTS, CreateUserLevelPrefix: prefix };
    const form = renderFields({ QueryResultsS3AccessGrantsConfiguration: grants });
    const { shown, choose } = choiceField('Create user-level prefix');
    expect(shown()).toBe(`${choice}Send ${String(prefix)} for a user-level prefix.`);
    await form.sends(undefined);
    await choiceField('Use S3 access grants').choose('No');
    await form.sends({ QueryResultsS3AccessGrantsConfiguration: { ...grants, EnableS3AccessGrants: false } });
    await choiceField('Use S3 access grants').choose('Yes');
    await chooseFirst('Create user-level prefix', 'Remove');
    expect(shown()).toBe('RemoveClear the saved user-level prefix.');
    await form.sends({
      QueryResultsS3AccessGrantsConfiguration: { EnableS3AccessGrants: true, AuthenticationType: DIRECTORY },
    });
    await choose(choice);
    await form.sends(undefined);
  });

  it('offers "Not set" for a user-level prefix the group does not hold', async () => {
    const grants = { EnableS3AccessGrants: true, AuthenticationType: DIRECTORY } as const;
    const form = renderFields({ QueryResultsS3AccessGrantsConfiguration: grants });
    const { shown, choose } = choiceField('Create user-level prefix');
    expect(shown()).toBe('Not setLeave this setting out of the request.');
    await choose('No');
    await form.sends({ QueryResultsS3AccessGrantsConfiguration: { ...grants, CreateUserLevelPrefix: false } });
    await chooseFirst('Create user-level prefix');
    await form.sends(undefined);
  });

  it('keeps the fields it opens apart', async () => {
    renderFields();
    await choiceField('Use S3 access grants').choose('Yes');
    const opened = field('Create user-level prefix').getElement().parentElement?.parentElement;
    const parts = present(opened, 'the opened fields');
    expect(parts).toContainElement(field('Authentication type').getElement());
    expect(touching(parts)).toEqual([]);
  });
});

describe('monitoring', () => {
  it.each([
    ['Send to CloudWatch Logs', 'CloudWatchLoggingConfiguration'],
    ['Keep managed logs', 'ManagedLoggingConfiguration'],
    ['Send to S3', 'S3LoggingConfiguration'],
  ])('sends "%s" alone with nothing but its switch', async (label, member) => {
    const form = renderFields();
    await choiceField(label).choose('Yes');
    await form.sends({ MonitoringConfiguration: { [member]: { Enabled: true } } });
    await choiceField(label).choose('No');
    await form.sends({ MonitoringConfiguration: { [member]: { Enabled: false } } });
    await chooseFirst(label);
    await form.sends(undefined);
  });

  it('sends the three destinations together with every field, log types in order', async () => {
    const form = renderFields();
    await choiceField('Send to CloudWatch Logs').choose('Yes');
    await choiceField(LOG_GROUP).choose('/second');
    await type('runs/', STREAM_PREFIX);
    await send('Log types');
    await press('Add log type');
    const first = group('Log type 1');
    expect(first).toContainElement(document.activeElement as HTMLElement);
    await type('SPARK_DRIVER', 'Name', 0, first);
    await press('Add value', first);
    await press('Add value', first);
    await type('STDERR', 'Value', 0, first);
    await type(' STDOUT', 'Value', 1, first);
    await press('Add log type');
    await type('NONE', 'Name', 0, group('Log type 2'));
    await choiceField('Keep managed logs').choose('No');
    await choiceField('Managed logs key').choose(keyArn('one'));
    await choiceField('Send to S3').choose('Yes');
    await choiceField('S3 logs bucket').choose('logs');
    await type('a  b//', 'S3 logs prefix');
    await choiceField('S3 logs key').choose(keyArn('two'));
    await form.sends({
      MonitoringConfiguration: {
        CloudWatchLoggingConfiguration: {
          Enabled: true,
          LogGroup: '/second',
          LogStreamNamePrefix: 'runs/',
          LogTypes: { SPARK_DRIVER: ['STDERR', ' STDOUT'], NONE: [] },
        },
        ManagedLoggingConfiguration: { Enabled: false, KmsKey: keyArn('one') },
        S3LoggingConfiguration: { Enabled: true, KmsKey: keyArn('two'), LogLocation: 's3://logs/a  b//' },
      },
    });
  });

  it('keeps the parts of an added log type apart, under a removal that names it', async () => {
    renderFields();
    await choiceField('Send to CloudWatch Logs').choose('Yes');
    await send('Log types');
    await press('Add log type');
    await press('Add log type');
    const second = group('Log type 2');
    await press('Add value', second);
    field('Value', 0, second);
    // The name field and the list of values are the two parts of a log type.
    expect(field('Name', 0, second).getElement().nextElementSibling).toBeNull();
    expect(touching(group('Log types'))).toEqual([]);
    expect(screen.getByRole('button', { name: 'Remove log type 2' })).toHaveTextContent('Remove log type 2');
  });

  it('checks the stream prefix and the names of log types', async () => {
    const form = renderFields();
    await choiceField('Send to CloudWatch Logs').choose('Yes');
    expect(field(STREAM_PREFIX).findConstraint()?.getElement().textContent).toBe(
      'Up to 512 characters, without a colon or an asterisk.',
    );
    await type('a:b', STREAM_PREFIX);
    expect(errorOf(STREAM_PREFIX)).toBe('Use up to 512 characters, without a colon or an asterisk.');
    await form.refuses();
    await type('', STREAM_PREFIX);
    await send('Log types');
    await form.sends({
      MonitoringConfiguration: { CloudWatchLoggingConfiguration: { Enabled: true, LogTypes: {} } },
    });
    await press('Add log type');
    await press('Add log type');
    expect(errorOf('Name', 0, group('Log type 1'))).toBe('Enter a log type.');
    await type('A', 'Name', 0, group('Log type 1'));
    await type('A', 'Name', 0, group('Log type 2'));
    expect(errorOf('Name', 0, group('Log type 2'))).toBe('This log type is already used.');
    await form.refuses();
    await press('Remove log type 2');
    expect(screen.getByRole('button', { name: 'Add log type' })).toHaveFocus();
    await form.sends({
      MonitoringConfiguration: { CloudWatchLoggingConfiguration: { Enabled: true, LogTypes: { A: [] } } },
    });
  });

  it('sends every destination again for one nested change, and nothing once it is as saved', async () => {
    const form = renderFields(SAVED);
    await waitFor(() => expect(choiceField(LOG_GROUP).shown()).toContain(`/gone${NOT_IN_LIST}`));
    await waitFor(() => expect(choiceField('Managed logs key').shown()).toContain(`alias/gone${NOT_IN_LIST}`));
    const logs = MONITORING.CloudWatchLoggingConfiguration;
    const withLogs = (changed: object) => ({
      MonitoringConfiguration: { ...MONITORING, CloudWatchLoggingConfiguration: { ...logs, ...changed } },
    });
    await type('second', STREAM_PREFIX);
    await form.sends(withLogs({ LogStreamNamePrefix: 'second' }));
    await type('first', STREAM_PREFIX);
    await form.sends(undefined);

    const driver = group('Log type 1');
    await press('Remove value 1', driver);
    await form.sends(withLogs({ LogTypes: { SPARK_DRIVER: ['STDERR'], EMPTY: [] } }));
    // The same values in another order are another list.
    await press('Add value', driver);
    await type('STDOUT', 'Value', 1, driver);
    await form.sends(withLogs({ LogTypes: { SPARK_DRIVER: ['STDERR', 'STDOUT'], EMPTY: [] } }));
    await type('STDOUT', 'Value', 0, driver);
    await type('STDERR', 'Value', 1, driver);
    await form.sends(undefined);

    await type('x', 'S3 logs prefix');
    await form.sends({
      MonitoringConfiguration: {
        ...MONITORING,
        S3LoggingConfiguration: { ...MONITORING.S3LoggingConfiguration, LogLocation: 's3://logs/x' },
      },
    });
  });

  it('leaves out a destination that is not set any more, and the last one leaves the block empty', async () => {
    const form = renderFields({ MonitoringConfiguration: { ManagedLoggingConfiguration: { Enabled: true } } });
    expect(screen.getByText(/A change here sends all monitoring settings again\./)).toBeInTheDocument();
    await chooseFirst('Keep managed logs');
    await form.sends({ MonitoringConfiguration: {} });
    await choiceField('Keep managed logs').choose('Yes');
    await form.sends(undefined);
  });
});

describe('engine settings', () => {
  it.each([
    ['Additional engine settings', 'AdditionalConfigs', {}],
    ['Spark properties', 'SparkProperties', {}],
    ['Classifications', 'Classifications', []],
  ])('tells an empty "%s" from one left out', async (title, member, empty) => {
    const form = renderFields();
    await form.sends(undefined);
    await send(title);
    await form.sends({ EngineConfiguration: { [member]: empty } });
    await send(title);
    await form.sends(undefined);
  });

  it('takes a whole maximum in its range', async () => {
    const form = renderFields();
    expect(field(MAXIMUM).findConstraint()?.getElement().textContent).toBe('A whole number from 2 to 5000.');
    for (const text of ['1', '5001', '2.5', 'many']) {
      await type(text, MAXIMUM);
      expect(errorOf(MAXIMUM)).toBe('Enter a whole number from 2 to 5000.');
      await form.refuses();
    }
    for (const size of [2, 5000]) {
      await type(String(size), MAXIMUM);
      await form.sends({ EngineConfiguration: { MaxConcurrentDpus: size } });
    }
  });

  it('sends maps and ordered classifications with their literal keys and values', async () => {
    const form = renderFields();
    await send('Additional engine settings');
    const additional = group('Additional engine settings');
    await press('Add engine setting', additional);
    await type(' a.one ', 'Key', 0, additional);
    await send('Spark properties');
    const spark = group('Spark properties');
    await press('Add Spark property', spark);
    await type('spark.one', 'Key', 0, spark);
    await type(' true  1 ', 'Value', 0, spark);
    await send('Classifications');
    await press('Add classification');
    await type('z-last', 'Name', 0, group('Classification 1'));
    await press('Add classification');
    const second = group('Classification 2');
    await type('a-first', 'Name', 0, second);
    await send('Properties', second);
    await form.sends({
      EngineConfiguration: {
        AdditionalConfigs: { ' a.one ': '' },
        SparkProperties: { 'spark.one': ' true  1 ' },
        Classifications: [{ Name: 'z-last' }, { Name: 'a-first', Properties: {} }],
      },
    });
    await press('Add property', second);
    await type('p', 'Key', 0, second);
    await type('v', 'Value', 0, second);
    await press('Remove classification 1');
    expect(screen.getByRole('button', { name: 'Remove classification 1' })).toHaveFocus();
    await form.sends({
      EngineConfiguration: {
        AdditionalConfigs: { ' a.one ': '' },
        SparkProperties: { 'spark.one': ' true  1 ' },
        Classifications: [{ Name: 'a-first', Properties: { p: 'v' } }],
      },
    });
  });

  it('keeps the parts of an added classification apart, under a removal that names it', async () => {
    renderFields();
    await send('Classifications');
    await press('Add classification');
    await press('Add classification');
    const second = group('Classification 2');
    await send('Properties', second);
    expect(touching(group('Classifications'))).toEqual([]);
    await press('Add property', second);
    field('Key', 0, second);
    expect(field('Name', 0, second).getElement().nextElementSibling).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove classification 2' })).toHaveTextContent(
      'Remove classification 2',
    );
  });

  it('refuses a row without a key, a key used twice and a classification without a name', async () => {
    const form = renderFields();
    await send('Spark properties');
    const spark = group('Spark properties');
    await press('Add Spark property', spark);
    expect(errorOf('Key', 0, spark)).toBe('Enter a key.');
    await form.refuses();
    await type('k', 'Key', 0, spark);
    await press('Add Spark property', spark);
    await type('k', 'Key', 1, spark);
    expect(errorOf('Key', 1, spark)).toBe('This key is already used.');
    await form.refuses();
    await press('Remove Spark property 2', spark);
    await form.sends({ EngineConfiguration: { SparkProperties: { k: '' } } });
    await send('Classifications');
    await press('Add classification');
    expect(errorOf('Name', 0, group('Classification 1'))).toBe('Enter a name.');
    await form.refuses();
    await type('n'.repeat(129), 'Name', 0, group('Classification 1'));
    expect(errorOf('Name', 0, group('Classification 1'))).toBe('Use up to 128 characters.');
    await form.refuses();
  });

  it('sends every engine setting again for one property, and nothing once it is as saved', async () => {
    const form = renderFields(SAVED);
    await form.sends(undefined);
    const defaults = group('Classification 1');
    await type('3', 'Value', 1, defaults);
    const [, env, bare] = ENGINE_BLOCK.Classifications;
    await form.sends({
      EngineConfiguration: {
        ...ENGINE_BLOCK,
        Classifications: [{ Name: 'spark-defaults', Properties: { 'p.one': '1', 'p.two': '3' } }, env, bare],
      },
    });
    await type('2', 'Value', 1, defaults);
    await form.sends(undefined);
  });

  it('empties or leaves out a saved map, and brings its rows back', async () => {
    const form = renderFields(SAVED);
    const additional = group('Additional engine settings');
    const { AdditionalConfigs, ...others } = ENGINE_BLOCK;
    await send('Additional engine settings');
    await form.sends({ EngineConfiguration: others });
    await send('Additional engine settings');
    expect(input('Key', 0, additional).getInputValue()).toBe(Object.keys(AdditionalConfigs)[0]);
    await form.sends(undefined);
    await press('Remove engine setting 1', additional);
    await form.sends({ EngineConfiguration: { ...others, AdditionalConfigs: {} } });
  });
});
