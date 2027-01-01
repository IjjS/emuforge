import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../test/home-test-kit';
import { creationDateText } from '../../../components/format-date';
import { editPath, itemPath, WORK_GROUPS_PATH } from '../paths';
import { FakeAthena, flashText, paged, refused, renderAthena, type Pages } from '../shared/athena-kit.test';
import { WorkGroupPage } from './detail';
import { WorkGroupsPage } from './list';

const LIST = 'ListWorkGroups';

const GET = 'GetWorkGroup';
const IDENTITY = 'GetCallerIdentity';
const TAGS = 'ListTagsForResource';
const TAG = 'TagResource';
const UNTAG = 'UntagResource';
const DELETE = 'DeleteWorkGroup';

const pages: Pages = ({ pathname, connection }) => {
  if (pathname === WORK_GROUPS_PATH) return <WorkGroupsPage connection={connection} />;
  // The area gives a page the segment decoded once.
  const id = pathname.match(/\/work-groups\/item\/([^/]+)$/)?.[1];
  return id === undefined ? (
    <p>Elsewhere</p>
  ) : (
    <WorkGroupPage connection={connection} params={{ id: decodeURIComponent(id) }} />
  );
};

let athena: FakeAthena;

beforeEach(() => {
  athena = new FakeAthena().install();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const press = (name: string) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const listed = (...names: string[]) => Response.json({ WorkGroups: names.map((Name) => ({ Name })) });
const table = () => present(createWrapper().findTable(), 'the table');
const rows = () =>
  table()
    .findRows()
    .map((row) => [...row.getElement().children].map(({ textContent }) => textContent));
const shows = (...names: string[]) => waitFor(() => expect(rows().map(([name]) => name)).toEqual(names));

describe('the Work groups list', () => {
  it('shows what the emulator lists of each group, in its order', async () => {
    const CreationTime = 1_798_419_221;
    athena.handlers[LIST] = paged('WorkGroups', [
      [
        {
          Name: 'reports',
          State: 'DISABLED',
          Description: 'two  spaces',
          EngineVersion: { SelectedEngineVersion: 'AUTO', EffectiveEngineVersion: 'Athena engine version 3' },
          CreationTime,
        },
        {
          Name: 'primary',
          State: 'ENABLED',
          Description: '',
          EngineVersion: { SelectedEngineVersion: 'v3', EffectiveEngineVersion: 'v3' },
        },
        { Name: 'bare' },
      ],
    ]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('reports', 'primary', 'bare');
    expect(
      table()
        .findColumnHeaders()
        .map((header) => header.getElement().textContent),
    ).toEqual(['Name', 'State', 'Description', 'Engine version', 'Created']);
    expect(rows()).toEqual([
      [
        'reports',
        'DISABLED',
        'two  spaces',
        'AUTOEffective: Athena engine version 3',
        creationDateText(new Date(CreationTime * 1000)),
      ],
      ['primary', 'ENABLED', '-', 'v3', '-'],
      ['bare', '-', '-', '-', '-'],
    ]);
  });

  it('links each name to its own address, dots included, and leads to creation', async () => {
    athena.handlers[LIST] = () => listed('.', '..', 'a.b', 'primary');
    const view = renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('.', '..', 'a.b', 'primary');
    const hrefs = table()
      .findRows()
      .map((row) => row.find('a')?.getElement().getAttribute('href'));
    expect(hrefs).toEqual(['v.', 'v..', 'va.b', 'vprimary'].map((segment) => `${WORK_GROUPS_PATH}/item/${segment}`));
    await act(async () => fireEvent.click(screen.getByRole('link', { name: '..' })));
    expect(view.address()).toBe(`${WORK_GROUPS_PATH}/item/v..`);
    await view.go(-1);
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Create work group' })));
    expect(view.address()).toBe(`${WORK_GROUPS_PATH}/new`);
  });

  it('goes through the pages by their tokens and reads the shown one again', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }]]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await shows('b');
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }, { Name: 'made outside' }]]);
    await press('Refresh');
    await shows('b', 'made outside');
    await press('Previous page');
    await shows('a');
    const second = { MaxResults: 25, NextToken: 't1' };
    expect(athena.asks(LIST)).toEqual([{ MaxResults: 25 }, second, second, { MaxResults: 25 }]);
  });

  it('starts again from the first page with another page size', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], [{ Name: 'b' }]]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await shows('b');
    const preferences = present(createWrapper().findCollectionPreferences(), 'the preferences');
    await act(async () => preferences.findTriggerButton().click());
    const modal = present(preferences.findModal(), 'the dialog');
    await act(async () =>
      present(
        modal
          .findPageSizePreference()
          ?.findOptions()
          .map((option) => option.findNativeInput())
          .find((input) => input.getElement().value === '5'),
        'page size 5',
      ).click(),
    );
    await act(async () => present(modal.findConfirmButton(), 'Confirm').click());
    await shows('a');
    expect(athena.asks(LIST).at(-1)).toEqual({ MaxResults: 5 });
  });

  it('offers the way back from a further page that came back empty', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'a' }], []]);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('a');
    await press('Next page');
    await screen.findByText('No work groups found on this page.');
    await press('Previous');
    await shows('a');
  });
});

describe('the states of the Work groups list', () => {
  it('says that it reads, and that nothing is there', async () => {
    const answer = athena.hold(LIST);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await screen.findByText('Loading work groups…');
    expect(screen.queryByText('No work groups found.')).toBeNull();
    await answer(0, listed());
    await screen.findByText('No work groups found.');
  });

  it.each([
    [
      'refused',
      () => refused('InvalidRequestException', 'Not now.'),
      /Could not load work groups\..*InvalidRequestException: Not now\./,
    ],
    [
      'denied',
      () => refused('AccessDeniedException', 'No permission.'),
      /Access denied.*ListWorkGroups was refused: No permission\./,
    ],
  ])('shows why a refresh was %s in the place of the old rows, and recovers', async (_what, answer, reason) => {
    athena.handlers[LIST] = () => listed('old');
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('old');
    athena.handlers[LIST] = answer;
    await press('Refresh');
    await waitFor(() => expect(table().getElement().textContent).toMatch(reason));
    expect(table().getElement().textContent).not.toMatch(/old|No work groups found/);
    athena.handlers[LIST] = () => listed('new');
    await press('Retry');
    await shows('new');
  });

  it('names the operation the emulator does not implement, with nothing to retry', async () => {
    athena.handlers[LIST] = () => refused('NotImplemented', 'Not implemented.', 501);
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await screen.findByText('Not implemented by the emulator');
    screen.getByText(/501 Not Implemented for ListWorkGroups, so Studio cannot show the work groups\./);
    expect(isOff('Refresh')).toBe(true);
    expect(await offReason('Refresh')).toBe('ListWorkGroups is not implemented by the emulator.');
    await press('Refresh');
    expect(athena.asks(LIST)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('tells an engine that does not answer from an emulator that does not', async () => {
    athena.handlers[LIST] = () => Promise.reject(new TypeError('Failed to fetch'));
    renderAthena(athena, WORK_GROUPS_PATH, pages);
    await waitFor(() => expect(table().getElement().textContent).toMatch(/The EmuForge engine at .* did not answer/));
    screen.getByText('Could not load work groups.');
    athena.handlers[LIST] = () => refused('EmulatorUnavailable', 'Connection refused.', 502);
    await press('Retry');
    await screen.findByText('The emulator did not answer');
    athena.handlers[LIST] = () => listed('back');
    await press('Retry');
    await shows('back');
  });

  it('shows nothing of the target before, not even its late answer', async () => {
    athena.handlers[LIST] = () => listed('first');
    const view = renderAthena(athena, WORK_GROUPS_PATH, pages);
    await shows('first');
    const answer = athena.hold(LIST);
    await press('Refresh');
    await view.switchTarget('second');
    await screen.findByText('Loading work groups…');
    expect(rows()).toEqual([]);
    await answer(0, listed('late'));
    await screen.findByText('Loading work groups…');
    expect(rows()).toEqual([]);
    await answer(1, listed('second'));
    await shows('second');
  });
});

const ARN = 'arn:aws:athena:us-east-1:123456789012:workgroup/reports';
const REPORTS = itemPath(WORK_GROUPS_PATH, 'reports');

const group = (more: object = {}) => Response.json({ WorkGroup: { Name: 'reports', State: 'ENABLED', ...more } });
const account = (id = '123456789012') =>
  new Response(
    `<GetCallerIdentityResponse><GetCallerIdentityResult><Account>${id}</Account></GetCallerIdentityResult></GetCallerIdentityResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );
const tagged = (tags: Record<string, string>) =>
  Response.json({ Tags: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })) });
const refusal = (message = 'Not now.') => refused('InvalidRequestException', message);
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const silent = () => refused('EmulatorUnavailable', 'Connection refused.', 502);
const denied = () => refused('AccessDeniedException', 'No permission.');
const missing = () => refused('NotImplemented', 'Not implemented.', 501);

const wrapper = () => createWrapper();
/** The page's buttons, without those of a dialog. Each name is one of the page's own. */
const button = (name: string) => screen.getByRole('button', { name });
const isOff = (name: string) => {
  const element = button(name);
  return element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';
};
/** Why a button is off, as it says once it has the focus. */
const offReason = async (name: string) => {
  const element = button(name);
  await act(async () => element.focus());
  const found = wrapper()
    .findAllButtons()
    .find((each) => each.getElement() === element);
  return present(found, name).findDisabledReason()?.getElement().textContent;
};
const ready = () =>
  waitFor(() => {
    screen.getByRole('heading', { name: 'Details' });
    expect(isOff('Add or overwrite tags')).toBe(false);
  });

/** What stands beside a label, in every place that has it. */
const valuesOf = (label: string) =>
  wrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .filter((item) => item.findLabel()?.getElement().textContent === label)
    .map((item) => item.findValue()?.getElement().textContent?.trim());
const structure = (title: string) =>
  present(screen.getByRole('heading', { name: title }).parentElement?.parentElement, title).textContent;

const tagTable = () =>
  present(
    wrapper()
      .findAllTables()
      .find((each) => each.find('table')?.getElement().getAttribute('aria-label') === 'Tags'),
    'the tags',
  );
const tagRows = () =>
  tagTable()
    .findRows()
    .map((row) => [...row.getElement().children].slice(1).map(({ textContent }) => textContent));
const tagText = () => tagTable().getElement().textContent;
const selectTag = (row: number) =>
  act(async () => present(tagTable().findRowSelectionArea(row), `row ${String(row)}`).click());

const dialog = () => present(wrapper().findModal(), 'the dialog');
const dialogText = () => dialog().getElement().textContent;
const dialogButton = (name: string) => within(dialog().getElement()).getByRole('button', { name });
const inDialog = (name: string) => act(async () => dialogButton(name).click());
const isSendable = (name: string) =>
  !dialogButton(name).hasAttribute('disabled') && dialogButton(name).getAttribute('aria-disabled') !== 'true';
const confirmInput = () => present(dialog().findContent().findInput(), 'the name field');
const type = (text: string) => act(async () => confirmInput().setInputValue(text));
const noDialog = () => waitFor(() => expect(wrapper().findModal()).toBeNull());

const editor = () => present(dialog().findContent().findAttributeEditor(), 'the tag rows');
const enter = async (row: number, key: string, value: string) => {
  const field = (column: number) =>
    present(editor().findRow(row)?.findField(column)?.findControl()?.findInput(), 'field');
  await act(async () => field(1).setInputValue(key));
  await act(async () => field(2).setInputValue(value));
};
const entered = () =>
  editor()
    .findRows()
    .map((row) =>
      [1, 2].map((column) => row.findField(column)?.findControl()?.findInput()?.findNativeInput().getElement().value),
    );
const addRow = () => act(async () => editor().findAddButton().click());

function play() {
  athena.handlers[LIST] = () => listed('primary');
  athena.handlers[GET] = () => group();
  athena.handlers[IDENTITY] = () => account();
  athena.handlers[TAGS] = () => tagged({ env: 'dev', team: 'a' });
}

async function open(path = REPORTS) {
  const view = renderAthena(athena, path, pages);
  await ready();
  return view;
}

describe('the detail of a work group', () => {
  beforeEach(play);

  it('shows every returned setting', async () => {
    const CreationTime = 1_798_419_221;
    athena.handlers[GET] = () =>
      group({
        State: 'DISABLED',
        Description: 'two  spaces',
        CreationTime,
        IdentityCenterApplicationArn: 'arn:aws:sso::123456789012:application/app',
        Configuration: {
          ResultConfiguration: {
            OutputLocation: 's3://results/a//b/',
            ExpectedBucketOwner: '000011112222',
            AclConfiguration: { S3AclOption: 'BUCKET_OWNER_FULL_CONTROL' },
            EncryptionConfiguration: { EncryptionOption: 'SSE_KMS', KmsKey: 'alias/results' },
          },
          ManagedQueryResultsConfiguration: { Enabled: true, EncryptionConfiguration: { KmsKey: 'alias/managed' } },
          EnforceWorkGroupConfiguration: true,
          PublishCloudWatchMetricsEnabled: false,
          BytesScannedCutoffPerQuery: 10_000_000,
          RequesterPaysEnabled: true,
          EnableMinimumEncryptionConfiguration: false,
          EngineVersion: { SelectedEngineVersion: 'AUTO', EffectiveEngineVersion: 'Athena engine version 3' },
          AdditionalConfiguration: 'extra',
          ExecutionRole: 'arn:aws:iam::123456789012:role/run',
          CustomerContentEncryptionConfiguration: { KmsKey: 'alias/content' },
          IdentityCenterConfiguration: {
            EnableIdentityCenter: false,
            IdentityCenterInstanceArn: 'arn:aws:sso:::instance/one',
          },
          QueryResultsS3AccessGrantsConfiguration: {
            EnableS3AccessGrants: true,
            CreateUserLevelPrefix: false,
            AuthenticationType: 'DIRECTORY_IDENTITY',
          },
          MonitoringConfiguration: {
            CloudWatchLoggingConfiguration: { Enabled: true, LogGroup: '/athena/logs', LogStreamNamePrefix: 'first' },
            ManagedLoggingConfiguration: { Enabled: false, KmsKey: 'alias/logs' },
            S3LoggingConfiguration: { Enabled: true, KmsKey: 'alias/s3', LogLocation: 's3://logs/a/' },
          },
          EngineConfiguration: { CoordinatorDpuSize: 1, DefaultExecutorDpuSize: 2, MaxConcurrentDpus: 20 },
        },
      });
    await open();
    const shown = {
      State: 'DISABLED',
      Description: 'two  spaces',
      Created: creationDateText(new Date(CreationTime * 1000)),
      ARN,
      'Output location': 's3://results/a//b/',
      'Expected bucket owner': '000011112222',
      'Object ACL': 'BUCKET_OWNER_FULL_CONTROL',
      'Requested encryption': 'SSE_KMS',
      'Result encryption key': 'alias/results',
      'Managed query results': 'Yes',
      'Managed storage key': 'alias/managed',
      'Enforce work group settings': 'Yes',
      'Scan limit per query': '10,000,000 bytes',
      'Publish CloudWatch metrics': 'No',
      'Requester pays': 'Yes',
      'Enforce minimum encryption': 'No',
      'Selected engine version': 'AUTO',
      'Effective engine version': 'Athena engine version 3',
      'Execution role': 'arn:aws:iam::123456789012:role/run',
      'Customer content key': 'alias/content',
      'Coordinator size': '1 DPU',
      'Default executor size': '2 DPU',
      'Maximum concurrent DPUs': '20',
      'Send to CloudWatch Logs': 'Yes',
      'Log group': '/athena/logs',
      'Log stream prefix': 'first',
      'Keep managed logs': 'No',
      'Managed logs key': 'alias/logs',
      'Send to S3': 'Yes',
      'Log location': 's3://logs/a/',
      'S3 logs key': 'alias/s3',
      'Use Identity Center': 'No',
      'Identity Center instance': 'arn:aws:sso:::instance/one',
      'Identity Center application': 'arn:aws:sso::123456789012:application/app',
      'Use S3 access grants': 'Yes',
      'Authentication type': 'DIRECTORY_IDENTITY',
      'Create user-level prefix': 'No',
    };
    expect(Object.fromEntries(Object.keys(shown).map((label) => [label, valuesOf(label)]))).toEqual(
      Object.fromEntries(Object.entries(shown).map(([label, value]) => [label, [value]])),
    );
    expect(athena.asks(GET)).toEqual([{ WorkGroup: 'reports' }]);
  });

  it('tells absent, blank, false, zero and empty apart', async () => {
    athena.handlers[GET] = () =>
      group({
        Description: '',
        Configuration: {
          ResultConfiguration: {},
          RequesterPaysEnabled: false,
          BytesScannedCutoffPerQuery: 0,
          AdditionalConfiguration: '',
          MonitoringConfiguration: { CloudWatchLoggingConfiguration: { Enabled: true, LogTypes: {} } },
          EngineConfiguration: { MaxConcurrentDpus: 0, SparkProperties: {}, Classifications: [] },
        },
      });
    await open();
    expect(valuesOf('Description')).toEqual(['Empty text']);
    expect(valuesOf('Additional configuration')).toEqual(['Empty text']);
    expect(valuesOf('Created')).toEqual(['No value returned']);
    expect(valuesOf('Requester pays')).toEqual(['No']);
    expect(valuesOf('Publish CloudWatch metrics')).toEqual(['No value returned']);
    expect(valuesOf('Scan limit per query')).toEqual(['0 bytes']);
    expect(valuesOf('Maximum concurrent DPUs')).toEqual(['0']);
    expect(valuesOf('Coordinator size')).toEqual(['No value returned']);
    expect(valuesOf('Log types')).toEqual(['Empty map']);
    expect(valuesOf('Spark properties')).toEqual(['Empty map']);
    expect(valuesOf('Additional engine settings')).toEqual(['No value returned']);
    expect(valuesOf('Classifications')).toEqual(['Empty list']);
    expect(structure('Result location')).toContain('Returned without settings');
    expect(structure('Managed storage')).toContain('No value returned');
  });

  it('says that no configuration came', async () => {
    await open();
    screen.getByText('The emulator returned no configuration.');
  });

  it('keeps configuration text and maps off the page until they are asked for', async () => {
    athena.handlers[GET] = () =>
      group({
        Configuration: {
          AdditionalConfiguration: 'private  text',
          MonitoringConfiguration: {
            CloudWatchLoggingConfiguration: {
              Enabled: true,
              LogTypes: { privateDriver: ['privateOut', ''], privateNone: [] },
            },
          },
          EngineConfiguration: {
            AdditionalConfigs: { 'private.a': 'private one' },
            SparkProperties: { 'private.b': '' },
            Classifications: [
              { Name: 'private-env', Properties: { 'private.c': 'private two' } },
              { Name: 'private-bare', Properties: {} },
            ],
          },
        },
      });
    const view = await open();
    expect(view.container.innerHTML).not.toContain('private');
    const reveal = async (name: string) => {
      await press(name);
      const section = present(button(name).closest('[class*="awsui_root"]'), name);
      return section.textContent;
    };
    expect(await reveal('Additional configuration')).toContain('private  text');
    expect(await reveal('Log types (2 entries)')).toMatch(
      /privateDriver.*privateOut.*Empty text.*privateNone.*Empty list/,
    );
    expect(await reveal('Additional engine settings (1 entry)')).toMatch(/private\.a.*private one/);
    expect(await reveal('Spark properties (1 entry)')).toMatch(/private\.b.*Empty text/);
    expect(await reveal('Classifications (2 entries)')).toMatch(
      /private-env.*private\.c.*private two.*private-bare.*Empty map/,
    );
    await press('Additional configuration');
    expect(view.container.textContent).not.toContain('private  text');
    await view.switchTarget('second');
    await ready();
    expect(view.container.innerHTML).not.toContain('private');
  });

  it('leads to the SQL of the group and to its edit form, dots included', async () => {
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: '..' } });
    const view = await open(itemPath(WORK_GROUPS_PATH, '..'));
    expect(athena.asks(GET)).toEqual([{ WorkGroup: '..' }]);
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('Query executions')).toBe('/aws/athena/query-executions?workGroup=..');
    expect(href('Named queries')).toBe('/aws/athena/named-queries?workGroup=..');
    expect(href('Prepared statements')).toBe('/aws/athena/prepared-statements?workGroup=..');
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Edit' })));
    expect(view.address()).toBe(editPath(WORK_GROUPS_PATH, '..'));
  });

  it('asks nothing for an address that names no group', async () => {
    renderAthena(athena, `${WORK_GROUPS_PATH}/item/reports`, pages);
    await screen.findByText('This address names no work group.');
    expect(athena.sent).toEqual([]);
  });

  it('sets every container apart from the next', async () => {
    athena.handlers[GET] = () => group({ Configuration: {} });
    await open();
    const containers = wrapper()
      .findAllContainers()
      .map((each) => each.getElement());
    expect(containers.length).toBeGreaterThan(7);
    // A spaced item holds one container. Two in the same parent stand flush.
    expect(new Set(containers.map(({ parentElement }) => parentElement)).size).toBe(containers.length);
  });

  const SQL_LINKS = ['Query executions', 'Named queries', 'Prepared statements'];
  const sqlLinks = () => SQL_LINKS.filter((name) => screen.queryByRole('link', { name }) !== null);
  const offers = (name: string) => screen.queryByRole('button', { name }) !== null;

  it('shows a refusal of the group as it came, never as an absent group, and recovers', async () => {
    athena.handlers[LIST] = paged('WorkGroups', [[{ Name: 'primary' }], [{ Name: 'reports' }]]);
    athena.handlers[GET] = () => refusal('WorkGroup is not found.');
    renderAthena(athena, REPORTS, pages);
    await screen.findByText('Could not load work group.');
    screen.getByText(/InvalidRequestException/);
    screen.getByText(/WorkGroup is not found\./);
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(2));
    expect(screen.queryByText(/^Work group .*not found\.$/)).toBeNull();
    expect(isOff('Delete')).toBe(true);
    expect(sqlLinks()).toEqual(SQL_LINKS);
    await waitFor(() => expect(tagRows()).toHaveLength(2));
    athena.handlers[GET] = () => group();
    await press('Retry');
    await ready();
    expect(isOff('Delete')).toBe(false);
  });

  it('hides what acts on the group once the whole list does not hold it, with its reason and the way back', async () => {
    const view = await open();
    athena.handlers[GET] = () => refusal('WorkGroup is not found.');
    athena.handlers[TAGS] = () => refusal('No such resource.');
    const answerList = athena.hold(LIST);
    await press('Refresh');
    await screen.findByText(/WorkGroup is not found\./);
    expect(sqlLinks()).toEqual(SQL_LINKS);
    await answerList(0, Response.json({ WorkGroups: [{ Name: 'primary' }], NextToken: 't1' }));
    expect(sqlLinks()).toEqual(SQL_LINKS);
    await answerList(1, listed('Reports'));
    await screen.findByText('Work group not found.');
    expect(view.container.textContent).toContain('InvalidRequestException: WorkGroup is not found.');
    expect(sqlLinks()).toEqual([]);
    expect(offers('Delete')).toBe(false);
    expect(offers('Edit')).toBe(false);
    // The tags keep a failure and a Retry of their own.
    await waitFor(() => expect(tagText()).toMatch(/Could not load tags\..*No such resource\..*Retry/));
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
    athena.handlers[LIST] = () => listed('primary');
    await act(async () => fireEvent.click(screen.getByRole('link', { name: 'Go to work groups' })));
    expect(view.address()).toBe(WORK_GROUPS_PATH);
  });

  it('brings the actions back when a group that was gone is read again', async () => {
    athena.handlers[GET] = () => refusal('WorkGroup is not found.');
    renderAthena(athena, REPORTS, pages);
    await screen.findByText('Work group not found.');
    athena.handlers[GET] = () => group();
    await act(async () => present(screen.getAllByRole('button', { name: 'Retry' })[0], 'Retry').click());
    await ready();
    expect(screen.queryByText('Work group not found.')).toBeNull();
    expect(sqlLinks()).toEqual(SQL_LINKS);
    expect(isOff('Delete')).toBe(false);
  });

  it('takes no group for gone while the list cannot be read', async () => {
    athena.handlers[GET] = () => refusal('WorkGroup is not found.');
    const answerList = athena.hold(LIST);
    renderAthena(athena, REPORTS, pages);
    await answerList(0, refusal());
    expect(screen.queryByText('Work group not found.')).toBeNull();
    expect(sqlLinks()).toEqual(SQL_LINKS);
    expect(offers('Delete')).toBe(true);
  });

  const reads = () => [GET, IDENTITY, TAGS].map((operation) => athena.asks(operation).length);

  it.each([
    ['group', GET, [1, 2, 2]],
    ['identity', IDENTITY, [2, 1, 0]],
    ['tags', TAGS, [2, 2, 1]],
  ])('refreshes the other sections when the read of the %s is not implemented', async (_what, operation, asked) => {
    athena.handlers[operation] = missing;
    const view = renderAthena(athena, REPORTS, pages);
    const reason = new RegExp(`501 Not Implemented for ${operation}`);
    await waitFor(() => expect(view.container.textContent).toMatch(reason));
    await waitFor(() => expect(reads()).toEqual(asked.map((times) => Math.min(times, 1))));
    await waitFor(() => expect(view.container.textContent).not.toContain('Loading'));
    expect(isOff('Refresh')).toBe(false);
    await press('Refresh');
    await waitFor(() => expect(reads()).toEqual(asked));
    await waitFor(() => expect(view.container.textContent).not.toContain('Loading'));
    expect(view.container.textContent).toMatch(reason);
    expect(isOff('Refresh tags')).toBe(operation !== GET);
    await press('Refresh tags');
    await waitFor(() => expect(reads()).toEqual(operation === GET ? [1, 2, 3] : asked));
  });

  it('says in one plain sentence that the identity for the tags cannot be read', async () => {
    athena.handlers[IDENTITY] = missing;
    renderAthena(athena, REPORTS, pages);
    await waitFor(() =>
      expect(tagText()).toContain(
        '501 Not Implemented for GetCallerIdentity, so Studio cannot show the account identity for tags.',
      ),
    );
  });

  it('offers no refresh once the emulator implements neither the group nor its tags', async () => {
    athena.handlers[GET] = missing;
    athena.handlers[TAGS] = missing;
    renderAthena(athena, REPORTS, pages);
    await waitFor(() => expect(isOff('Refresh')).toBe(true));
    await press('Refresh');
    await press('Refresh tags');
    expect(reads()).toEqual([1, 1, 1]);
  });

  it('does not ask for the tags again when the identity recovers after they were not implemented', async () => {
    athena.handlers[TAGS] = missing;
    renderAthena(athena, REPORTS, pages);
    await waitFor(() => expect(tagText()).toContain('501 Not Implemented for ListTagsForResource'));
    athena.handlers[IDENTITY] = silent;
    await press('Refresh');
    await waitFor(() => expect(tagText()).toContain('Could not load account identity for tags.'));
    athena.handlers[IDENTITY] = () => account();
    await press('Retry');
    await waitFor(() => expect(tagText()).toContain('501 Not Implemented for ListTagsForResource'));
    await waitFor(() => expect(valuesOf('ARN')[0]).toContain(ARN));
    expect(athena.asks(TAGS)).toHaveLength(1);
  });

  it('asks once for a list the emulator does not implement, and takes no group for gone by it', async () => {
    athena.handlers[GET] = () => refusal('WorkGroup is not found.');
    athena.handlers[LIST] = missing;
    renderAthena(athena, REPORTS, pages);
    await waitFor(() => expect(athena.asks(LIST)).toHaveLength(1));
    await press('Refresh');
    await waitFor(() => expect(athena.asks(GET)).toHaveLength(2));
    await screen.findByText(/WorkGroup is not found\./);
    expect(screen.queryByText('Work group not found.')).toBeNull();
    expect(sqlLinks()).toEqual(SQL_LINKS);
    expect(athena.asks(LIST)).toHaveLength(1);
  });

  it.each([
    ['denied', denied, /Access denied.*GetWorkGroup was refused: No permission\./, true],
    ['not implemented', missing, /501 Not Implemented for GetWorkGroup, so Studio cannot show the work group\./, false],
    ['left without an engine', lost, /The EmuForge engine at .* did not answer/, true],
    ['left without an emulator', silent, /The emulator did not answer.*Connection refused\./, true],
  ])('says why the group is %s in the place of what it showed', async (_what, answer, reason, retry) => {
    const view = await open();
    athena.handlers[GET] = answer;
    await press('Refresh');
    await waitFor(() => expect(view.container.textContent).toMatch(reason));
    expect(screen.queryByRole('heading', { name: 'Details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' }) !== null).toBe(retry);
    // Nothing here tells that the group is gone, so nothing asks.
    expect(screen.getByRole('link', { name: 'Go to work groups' }).getAttribute('href')).toBe(WORK_GROUPS_PATH);
    expect(sqlLinks()).toEqual(SQL_LINKS);
    expect(athena.asks(LIST)).toEqual([]);
  });

  it('shows nothing of the target before, not even its late answer', async () => {
    const answer = athena.hold(GET);
    const view = renderAthena(athena, REPORTS, pages);
    await screen.findByText('Loading work group…');
    await view.switchTarget('second');
    await answer(0, group({ Description: 'late' }));
    await screen.findByText('Loading work group…');
    expect(screen.queryByText('late')).toBeNull();
    await answer(1, group({ Description: 'current' }));
    await screen.findByText('current');
  });
});

describe('the tags of a work group', () => {
  beforeEach(play);

  it('reads them by the exact ARN, page by page, and again on refresh', async () => {
    athena.handlers[TAGS] = paged('Tags', [[{ Key: 'env', Value: 'two  spaces' }], [{ Key: 'blank', Value: '' }]]);
    athena.handlers[IDENTITY] = () => account('210987654321');
    await open();
    expect(tagRows()).toEqual([['env', 'two  spaces']]);
    await press('Next page');
    await waitFor(() => expect(tagRows()).toEqual([['blank', 'Empty text']]));
    await press('Refresh tags');
    await waitFor(() => expect(athena.asks(TAGS)).toHaveLength(3));
    await waitFor(() => expect(tagRows()).toEqual([['blank', 'Empty text']]));
    const first = { ResourceARN: 'arn:aws:athena:us-east-1:210987654321:workgroup/reports' };
    const second = { ...first, NextToken: 't1' };
    expect(athena.asks(TAGS)).toEqual([first, second, second]);
  });

  it.each([
    ['identity', IDENTITY, /Could not load account identity for tags\./, () => account()],
    ['tags', TAGS, /Could not load tags\..*Not now\./, () => tagged({ env: 'dev', team: 'a' })],
  ])('keeps the group and offers no edit while the %s cannot be read', async (_what, operation, reason, answer) => {
    athena.handlers[operation] = () =>
      operation === IDENTITY
        ? new Response(
            '<ErrorResponse><Error><Code>Throttling</Code><Message>Not now.</Message></Error></ErrorResponse>',
            {
              status: 400,
              headers: { 'content-type': 'text/xml' },
            },
          )
        : refusal();
    renderAthena(athena, REPORTS, pages);
    await waitFor(() => expect(tagText()).toMatch(reason));
    await screen.findByRole('heading', { name: 'Details' });
    expect(isOff('Add or overwrite tags')).toBe(true);
    expect(isOff('Remove tags')).toBe(true);
    expect(isOff('Delete')).toBe(false);
    athena.handlers[operation] = answer;
    await press('Retry');
    await ready();
    expect(tagRows()).toEqual([
      ['env', 'dev'],
      ['team', 'a'],
    ]);
  });

  it('warns of overwriting and sends only the rows that change something', async () => {
    athena.handlers[TAG] = () => {
      athena.handlers[TAGS] = () => tagged({ env: 'dev', team: '', new: '' });
      return Response.json({});
    };
    await open();
    await press('Add or overwrite tags');
    expect(dialogText()).toContain('A matching key replaces its saved value.');
    expect(isSendable('Save tags')).toBe(true);
    await enter(1, 'env', 'dev');
    expect(isSendable('Save tags')).toBe(false);
    await addRow();
    await enter(2, 'team', '');
    await addRow();
    await enter(3, 'new', '');
    expect(dialogText()).toMatch(/These keys get a new value:team/);
    expect(dialogText()).toMatch(/already have this value and are not sent:env/);
    await inDialog('Save tags');
    await waitFor(() => expect(flashText()).toBe('Tags updated.'));
    await noDialog();
    expect(athena.asks(TAG)).toEqual([
      {
        ResourceARN: ARN,
        Tags: [
          { Key: 'team', Value: '' },
          { Key: 'new', Value: '' },
        ],
      },
    ]);
    await waitFor(() => expect(tagRows()).toHaveLength(3));
  });

  const twoPages = paged('Tags', [
    [{ Key: 'env', Value: 'dev' }],
    [
      { Key: 'team', Value: 'a' },
      { Key: 'owner', Value: 'b' },
    ],
  ]);

  // The emulator can answer a page without tags that is not the last one.
  const emptyBetween = paged('Tags', [
    [{ Key: 'env', Value: 'dev' }],
    [],
    [
      { Key: 'team', Value: 'a' },
      { Key: 'owner', Value: 'b' },
    ],
  ]);

  it.each([
    ['another page', twoPages, ['t1']],
    ['a page after an empty one', emptyBetween, ['t1', 't2']],
  ])('leaves out a tag that %s already holds with the same value', async (_where, answer, tokens) => {
    athena.handlers[TAGS] = answer;
    athena.handlers[TAG] = () => Response.json({});
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'team', 'a');
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toContain('Nothing to save'));
    expect(dialogText()).toMatch(/already have this value and are not sent:team/);
    expect(isSendable('Save tags')).toBe(false);
    expect(athena.asks(TAG)).toEqual([]);
    expect(athena.asks(TAGS).slice(1)).toEqual([
      { ResourceARN: ARN },
      ...tokens.map((NextToken) => ({ ResourceARN: ARN, NextToken })),
    ]);
    await addRow();
    await enter(2, 'new', 'c');
    expect(dialogText()).not.toContain('Nothing to save');
    await inDialog('Save tags');
    await waitFor(() => expect(flashText()).toBe('Tags updated.'));
    expect(athena.asks(TAG)).toEqual([{ ResourceARN: ARN, Tags: [{ Key: 'new', Value: 'c' }] }]);
  });

  it.each([
    ['another page', twoPages],
    ['a page after an empty one', emptyBetween],
  ])('warns of a key that %s holds before it overwrites it', async (_where, answer) => {
    athena.handlers[TAGS] = answer;
    athena.handlers[TAG] = () => Response.json({});
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'team', 'z');
    await addRow();
    await enter(2, 'owner', 'b');
    expect(dialogText()).not.toContain('These keys get a new value');
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toContain('Tags not saved yet'));
    expect(dialogText()).toMatch(/These keys get a new value:team/);
    expect(dialogText()).toMatch(/already have this value and are not sent:owner/);
    // The keys follow the notice, before the fields, so they are in view with it in a narrow window.
    expect(dialogText()).toMatch(/Tags not saved yet.*then save again\.These keys get a new value:team.*Tags to save/);
    expect(dialogText().match(/These keys get a new value/g)).toHaveLength(1);
    expect(entered()).toEqual([
      ['team', 'z'],
      ['owner', 'b'],
    ]);
    expect(athena.asks(TAG)).toEqual([]);
    expect(flashText()).toBe('');
    await inDialog('Save tags');
    await waitFor(() => expect(flashText()).toBe('Tags updated.'));
    await noDialog();
    expect(athena.asks(TAG)).toEqual([{ ResourceARN: ARN, Tags: [{ Key: 'team', Value: 'z' }] }]);
  });

  it.each([
    ['refused', () => refusal(), /Load tags failed.*InvalidRequestException: Not now\..*nothing was saved/, true],
    ['left without an engine', lost, /The EmuForge engine at .* did not answer.*nothing was saved/, true],
    ['not implemented', missing, /501 Not Implemented for ListTagsForResource.*nothing was saved/, false],
  ])('keeps what was entered when the comparison is %s', async (_what, answer, reason, again) => {
    athena.handlers[TAG] = () => Response.json({});
    await open();
    athena.handlers[TAGS] = ({ NextToken: token }) =>
      token === undefined ? Response.json({ Tags: [{ Key: 'env', Value: 'dev' }], NextToken: 't1' }) : answer();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toMatch(reason));
    // The change was never sent, so nothing says that it may have been made.
    expect(dialogText()).not.toContain('may have made the change');
    expect(entered()).toEqual([['key', 'value']]);
    expect(isSendable('Save tags')).toBe(again);
    expect(athena.asks(TAG)).toEqual([]);
    if (!again) return;
    athena.handlers[TAGS] = twoPages;
    await inDialog('Save tags');
    await waitFor(() => expect(flashText()).toBe('Tags updated.'));
    expect(athena.asks(TAG)).toEqual([{ ResourceARN: ARN, Tags: [{ Key: 'key', Value: 'value' }] }]);
  });

  it('saves nothing by a comparison that the emulator leads round in a circle', async () => {
    athena.handlers[TAG] = () => Response.json({});
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'env', 'prod');
    await addRow();
    await enter(2, 'key', 'value');
    athena.handlers[TAGS] = ({ NextToken: token }) =>
      Response.json({ Tags: token === undefined ? [{ Key: 'env', Value: 'dev' }] : [], NextToken: 't1' });
    await inDialog('Save tags');
    await waitFor(() =>
      expect(dialogText()).toMatch(/Load tags failed.*The emulator repeated a page token.*nothing was saved/),
    );
    expect(dialogText()).not.toMatch(/Nothing to save|Tags not saved yet|may have made the change/);
    expect(entered()).toEqual([
      ['env', 'prod'],
      ['key', 'value'],
    ]);
    expect(athena.asks(TAGS).slice(1)).toEqual([{ ResourceARN: ARN }, { ResourceARN: ARN, NextToken: 't1' }]);
    expect(athena.asks(TAG)).toEqual([]);
    expect(flashText()).toBe('');
    // Saving again reads every page again, and a list that ends lets the change through.
    athena.handlers[TAGS] = twoPages;
    await inDialog('Save tags');
    await waitFor(() => expect(flashText()).toBe('Tags updated.'));
    expect(athena.asks(TAG)).toEqual([
      {
        ResourceARN: ARN,
        Tags: [
          { Key: 'env', Value: 'prod' },
          { Key: 'key', Value: 'value' },
        ],
      },
    ]);
  });

  it('reads and edits no tags on this visit once the comparison was not implemented', async () => {
    athena.handlers[TAGS] = twoPages;
    await open();
    await selectTag(1);
    expect(isOff('Remove tags')).toBe(false);
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    athena.handlers[TAGS] = missing;
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toMatch(/501 Not Implemented for ListTagsForResource.*nothing was saved/));
    expect(entered()).toEqual([['key', 'value']]);
    await inDialog('Cancel');
    await inDialog('Keep editing');
    expect(entered()).toEqual([['key', 'value']]);
    expect(dialogText()).toContain('501 Not Implemented for ListTagsForResource');
    await inDialog('Cancel');
    await inDialog('Discard');
    await noDialog();
    expect(tagText()).toContain('501 Not Implemented for ListTagsForResource, so Studio cannot show the tags.');
    expect(tagRows()).toEqual([]);
    for (const name of ['Refresh tags', 'Remove tags', 'Add or overwrite tags']) {
      expect(isOff(name)).toBe(true);
      expect(await offReason(name)).toBe('ListTagsForResource is not implemented by the emulator.');
      await press(name);
    }
    expect(wrapper().findModal()).toBeNull();
    expect(isOff('Next page')).toBe(true);
    await press('Next page');
    const counts = () => [GET, IDENTITY, TAGS, UNTAG, TAG].map((operation) => athena.asks(operation).length);
    expect(counts()).toEqual([1, 1, 2, 0, 0]);
    expect(isOff('Refresh')).toBe(false);
    athena.handlers[GET] = () => group({ Description: 'read again' });
    await press('Refresh');
    await waitFor(() => expect(valuesOf('Description')).toEqual(['read again']));
    await waitFor(() => expect(valuesOf('ARN')[0]).toContain(ARN));
    expect(tagText()).toContain('501 Not Implemented for ListTagsForResource');
    expect(counts()).toEqual([2, 2, 2, 0, 0]);

    // The identity fails next. It has a Retry of its own, and takes nothing from what is known of the tags.
    athena.handlers[GET] = () => group({ Description: 'read a third time' });
    athena.handlers[IDENTITY] = silent;
    await press('Refresh');
    await waitFor(() => expect(valuesOf('Description')).toEqual(['read a third time']));
    await waitFor(() => expect(tagText()).toContain('Could not load account identity for tags.'));
    const staysOff = async () => {
      expect(tagText()).toContain('501 Not Implemented for ListTagsForResource, so Studio cannot show the tags.');
      for (const name of ['Refresh tags', 'Remove tags', 'Add or overwrite tags']) {
        expect(isOff(name)).toBe(true);
        expect(await offReason(name)).toBe('ListTagsForResource is not implemented by the emulator.');
        await press(name);
      }
      expect(tagTable().findPagination()).toBeNull();
      expect(wrapper().findModal()).toBeNull();
    };
    await staysOff();
    expect(counts()).toEqual([3, 3, 2, 0, 0]);
    const answerIdentity = athena.hold(IDENTITY);
    await press('Retry');
    await waitFor(() => expect(counts()).toEqual([3, 4, 2, 0, 0]));
    await staysOff();
    await answerIdentity(0, account());
    await waitFor(() => expect(valuesOf('ARN')[0]).toContain(ARN));
    expect(tagText()).not.toContain('account identity');
    await staysOff();
    expect(counts()).toEqual([3, 4, 2, 0, 0]);
  });

  it('sends nothing when the page is left during the comparison', async () => {
    const view = await open();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    const answer = athena.hold(TAGS);
    await inDialog('Save tags');
    await waitFor(() => expect(athena.asks(TAGS)).toHaveLength(2));
    await view.go(WORK_GROUPS_PATH);
    await answer(0, tagged({ env: 'dev' }));
    await shows('primary');
    expect(athena.asks(TAG)).toEqual([]);
    expect(flashText()).toBe('');
  });

  it('shows the rule of a row and sends nothing until every row follows it', async () => {
    await open();
    await press('Add or overwrite tags');
    expect(dialogText()).toContain('Use 1 to 128 characters for a key, each key once, and up to 256 for a value.');
    await enter(1, '', 'value');
    await inDialog('Save tags');
    expect(dialogText()).toContain('Enter a key.');
    await enter(1, 'k'.repeat(129), 'value');
    expect(dialogText()).toContain('A key can have up to 128 characters.');
    await enter(1, 'key', 'v'.repeat(257));
    expect(dialogText()).toContain('A value can have up to 256 characters.');
    await enter(1, 'key', 'value');
    await addRow();
    await enter(2, 'key', 'other');
    expect(dialogText()).toContain('This key is already used.');
    await inDialog('Save tags');
    expect(athena.asks(TAG)).toEqual([]);
  });

  it('asks before it drops entered rows', async () => {
    await open();
    await press('Add or overwrite tags');
    await inDialog('Cancel');
    await noDialog();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    await inDialog('Cancel');
    expect(dialogText()).toContain('Discard what you entered?');
    await inDialog('Keep editing');
    expect(entered()).toEqual([['key', 'value']]);
    await inDialog('Cancel');
    await inDialog('Discard');
    await noDialog();
    expect(athena.asks(TAG)).toEqual([]);
  });

  it('removes the selected keys alone, once the group is typed', async () => {
    athena.handlers[UNTAG] = () => Response.json({});
    await open();
    await waitFor(() => expect(isOff('Remove tags')).toBe(true));
    await selectTag(2);
    await press('Remove tags');
    expect(dialogText()).toContain('Remove the selected tags from reports in the local emulator?');
    expect(dialogText()).toContain('Selected keys:team');
    expect(dialogText()).not.toContain('env');
    await type('report');
    expect(isSendable('Remove tags')).toBe(false);
    await type('reports');
    athena.handlers[TAGS] = () => tagged({ env: 'dev' });
    await inDialog('Remove tags');
    await waitFor(() => expect(flashText()).toBe('Tags removed.'));
    await noDialog();
    expect(athena.asks(UNTAG)).toEqual([{ ResourceARN: ARN, TagKeys: ['team'] }]);
    await waitFor(() => expect(tagRows()).toEqual([['env', 'dev']]));
    expect(isOff('Remove tags')).toBe(true);
  });

  it('keeps what was entered or selected after a refusal, and reads the tags again on request', async () => {
    athena.handlers[TAG] = () => refusal('Group gone.');
    athena.handlers[UNTAG] = () => refusal('Group gone.');
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toMatch(/Update tags failed.*InvalidRequestException: Group gone\./));
    expect(entered()).toEqual([['key', 'value']]);
    expect(flashText()).toBe('');
    await inDialog('Cancel');
    await inDialog('Discard');
    await selectTag(1);
    await press('Remove tags');
    await type('reports');
    await inDialog('Remove tags');
    await waitFor(() => expect(dialogText()).toMatch(/Remove tags failed.*InvalidRequestException: Group gone\./));
    expect(dialogText()).toContain('Selected keys:env');
    expect(confirmInput().findNativeInput().getElement().value).toBe('reports');
    await inDialog('Cancel');
    expect(isOff('Remove tags')).toBe(false);
    expect(flashText()).toBe('');
    athena.handlers[TAGS] = () => refused('ResourceNotFoundException', 'No such ARN.');
    await press('Refresh tags');
    await waitFor(() => expect(tagText()).toMatch(/Could not load tags\..*ResourceNotFoundException: No such ARN\./));
    screen.getByRole('heading', { name: 'Details' });
  });

  it.each([
    ['denied', denied, /Access denied.*TagResource was refused: No permission\./, true],
    ['left without an engine', lost, /did not answer.*may have made the change/, true],
    ['left without an emulator', silent, /The emulator did not answer.*may have made the change/, true],
    ['not implemented', missing, /501 Not Implemented for TagResource/, false],
  ])('says why a save was %s', async (_what, answer, reason, again) => {
    athena.handlers[TAG] = answer;
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    await inDialog('Save tags');
    await waitFor(() => expect(dialogText()).toMatch(reason));
    expect(isSendable('Save tags')).toBe(again);
    await inDialog('Cancel');
    await inDialog('Discard');
    expect(isOff('Add or overwrite tags')).toBe(!again);
    expect(athena.asks(TAG)).toHaveLength(1);
  });

  it.each([
    ['answers', () => tagged({ env: 'test' }), /envtest/],
    ['fails', () => refusal(), /Could not load tags\./],
  ])('keeps the success when the new read of the tags %s before the group', async (_what, answer, shown) => {
    athena.handlers[TAG] = () => {
      athena.handlers[TAGS] = answer;
      return Response.json({});
    };
    await open();
    const answerGroup = athena.hold(GET);
    await press('Refresh');
    await ready();
    await press('Add or overwrite tags');
    await enter(1, 'env', 'test');
    await inDialog('Save tags');
    await waitFor(() => expect(tagText()).toMatch(shown));
    expect(flashText()).toBe('Tags updated.');
    await answerGroup(0, group({ Description: 'after' }));
    await screen.findByText('after');
    expect(flashText()).toBe('Tags updated.');
  });

  it('shows no out-of-date tags after a change, and allows none to start from them', async () => {
    let answer = athena.hold(TAG);
    athena.handlers[TAG] = () => {
      answer = athena.hold(TAGS);
      return Response.json({});
    };
    await open();
    await press('Add or overwrite tags');
    await enter(1, 'env', 'test');
    await inDialog('Save tags');
    await noDialog();
    expect(tagText()).toContain('Loading tags…');
    expect(tagRows()).toEqual([]);
    expect(isOff('Add or overwrite tags')).toBe(true);
    await answer(0, tagged({ env: 'test' }));
    await waitFor(() => expect(tagRows()).toEqual([['env', 'test']]));
    expect(isOff('Add or overwrite tags')).toBe(false);
  });

  it('sends one request, and tells nothing of it on another page', async () => {
    const answer = athena.hold(TAG);
    const view = await open();
    await press('Add or overwrite tags');
    await enter(1, 'key', 'value');
    await inDialog('Save tags');
    await waitFor(() => expect(athena.asks(TAG)).toHaveLength(1));
    const form = present(dialog().findContent().find('form'), 'the form').getElement();
    await act(async () => fireEvent.submit(form));
    await inDialog('Cancel');
    expect(entered()).toEqual([['key', 'value']]);
    await view.go(WORK_GROUPS_PATH);
    await answer(0, Response.json({}));
    await shows('primary');
    expect(flashText()).toBe('');
    expect(athena.asks(TAG)).toHaveLength(1);
  });
});

describe('the deletion of a work group', () => {
  beforeEach(play);

  const RECURSIVE_TEXT = 'Allow deletion with query history or named queries present.';
  const HINT = 'To delete it anyway, choose “Recursive deletion” below, then delete again.';
  const mode = () => present(dialog().findContent().findRadioGroup(), 'the choice');
  const chooseRecursive = () => act(async () => present(mode().findInputByValue('recursive'), 'recursive').click());
  const chosen = () =>
    mode()
      .findButtons()
      .map((each) => each.findNativeInput().getElement().checked);

  it('is not available for primary', async () => {
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'primary' } });
    await open(itemPath(WORK_GROUPS_PATH, 'primary'));
    expect(isOff('Delete')).toBe(true);
    await press('Delete');
    expect(wrapper().findModal()).toBeNull();
  });

  it('warns, asks for the name, and leaves the recursive option out unless it is chosen', async () => {
    athena.handlers[DELETE] = () => Response.json({});
    const view = await open();
    await press('Delete');
    const text = dialogText();
    expect(text).toContain('Delete work group reports from the local emulator?');
    expect(text).toContain('Deleting this work group can remove prepared statements.');
    expect(text).toContain(
      'Query history can be lost. Named queries may remain and appear again if you reuse this work group name.',
    );
    expect(text).toContain('Request deletion without recursive removal.');
    expect(text).toContain(RECURSIVE_TEXT);
    expect(chosen()).toEqual([true, false]);
    expect(isSendable('Delete')).toBe(false);
    await type('Reports');
    expect(isSendable('Delete')).toBe(false);
    await type('reports');
    await inDialog('Delete');
    await shows('primary');
    expect(view.address()).toBe(WORK_GROUPS_PATH);
    expect(flashText()).toBe('Work group reports deleted.');
    expect(athena.asks(DELETE)).toEqual([{ WorkGroup: 'reports' }]);
  });

  it('never becomes recursive by itself, and keeps the choice after a refusal', async () => {
    athena.handlers[DELETE] = () => refusal('WorkGroup reports is not empty');
    await open();
    await press('Delete');
    await type('reports');
    await inDialog('Delete');
    await waitFor(() => expect(dialogText()).toMatch(/Delete work group failed.*WorkGroup reports is not empty/));
    expect(dialogText()).toContain(HINT);
    expect(chosen()).toEqual([true, false]);
    await inDialog('Delete');
    await waitFor(() => expect(isSendable('Delete')).toBe(true));
    await chooseRecursive();
    await inDialog('Delete');
    await waitFor(() => expect(athena.asks(DELETE)).toHaveLength(3));
    await waitFor(() => expect(isSendable('Delete')).toBe(true));
    expect(chosen()).toEqual([false, true]);
    // The choice it would point to was the one sent.
    expect(dialogText()).not.toContain(HINT);
    expect(athena.asks(DELETE)).toEqual([
      { WorkGroup: 'reports' },
      { WorkGroup: 'reports' },
      { WorkGroup: 'reports', RecursiveDeleteOption: true },
    ]);
    expect(flashText()).toBe('');
  });

  it('points to the recursive choice for no other refusal', async () => {
    athena.handlers[DELETE] = () => refusal();
    await open();
    await press('Delete');
    await type('reports');
    await inDialog('Delete');
    await waitFor(() => expect(dialogText()).toMatch(/Delete work group failed.*Not now\./));
    expect(dialogText()).not.toContain(HINT);
  });

  it.each([
    ['before the list answers', () => listed('primary')],
    ['and the list cannot be read', () => refusal()],
  ])('keeps its result when the group is gone %s', async (_what, answer) => {
    athena.handlers[DELETE] = () => {
      athena.handlers[GET] = () => refusal('WorkGroup is not found.');
      return Response.json({});
    };
    const view = await open();
    const answerList = athena.hold(LIST);
    await press('Delete');
    await type('reports');
    await inDialog('Delete');
    await waitFor(() => expect(view.address()).toBe(WORK_GROUPS_PATH));
    expect(flashText()).toBe('Work group reports deleted.');
    await answerList(0, answer());
    await waitFor(() => expect(table().getElement().textContent).toMatch(/primary|Could not load work groups\./));
    expect(flashText()).toBe('Work group reports deleted.');
  });

  it('sends one request, and tells nothing of it once the page was left', async () => {
    const answer = athena.hold(DELETE);
    const view = await open();
    await press('Delete');
    await type('reports');
    await inDialog('Delete');
    await act(async () =>
      fireEvent.keyDown(confirmInput().findNativeInput().getElement(), { key: 'Enter', keyCode: 13 }),
    );
    await inDialog('Cancel');
    dialog();
    const other = itemPath(WORK_GROUPS_PATH, 'other');
    athena.handlers[GET] = () => Response.json({ WorkGroup: { Name: 'other' } });
    await view.go(other);
    await answer(0, Response.json({}));
    await ready();
    expect(view.address()).toBe(other);
    expect(flashText()).toBe('');
    expect(athena.asks(DELETE)).toHaveLength(1);
  });

  it('is not offered again once the emulator does not implement it', async () => {
    athena.handlers[DELETE] = missing;
    await open();
    await press('Delete');
    await type('reports');
    await inDialog('Delete');
    await waitFor(() => expect(dialogText()).toMatch(/501 Not Implemented for DeleteWorkGroup/));
    expect(isSendable('Delete')).toBe(false);
    await inDialog('Cancel');
    expect(isOff('Delete')).toBe(true);
  });
});
