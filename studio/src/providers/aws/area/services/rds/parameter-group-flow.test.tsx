import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import { usePagedChoices } from '../../components/use-paged-choices';
import AwsArea from '../../index';
import { restoreParameterGroupChoices } from './db-restore-queries';

// The parameter group flows of issue 582 inside the area's layout, for both kinds. The test plays the engine behind the
// page's `fetch`, so each case reads the whole request a screen sends.

const ENGINE = 'http://127.0.0.1:8582';
const EMULATOR = { endpoint: 'https://127.0.0.1:9582', port: 9582 };
const CONNECTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR },
};
const NOT_STARTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'emulator-unreachable', checkedAt: 0, emulator: EMULATOR, reason: 'not_started', message: '' },
};

const DB = {
  one: 'DB parameter group',
  path: '/aws/rds/db-parameter-groups',
  tag: 'DBParameterGroup',
  arn: 'pg',
  list: 'DescribeDBParameterGroups',
  create: 'CreateDBParameterGroup',
  modify: 'ModifyDBParameterGroup',
  delete: 'DeleteDBParameterGroup',
  parameters: 'DescribeDBParameters',
};
const CLUSTER = {
  one: 'DB cluster parameter group',
  path: '/aws/rds/db-cluster-parameter-groups',
  tag: 'DBClusterParameterGroup',
  arn: 'cluster-pg',
  list: 'DescribeDBClusterParameterGroups',
  create: 'CreateDBClusterParameterGroup',
  modify: 'ModifyDBClusterParameterGroup',
  delete: 'DeleteDBClusterParameterGroup',
  parameters: 'DescribeDBClusterParameters',
};
type Kind = typeof DB;
const KINDS: [string, Kind, Kind][] = [
  ['DB', DB, CLUSTER],
  ['DB cluster', CLUSTER, DB],
];
const FAMILIES = 'DescribeDBEngineVersions';
const DESCRIPTION = 'Description';
const FAMILY = 'Parameter group family';
const DISCLAIMER = 'These settings describe the parameter group. They do not show what is running in the database.';

type Input = Record<string, string>;
interface Refusal {
  status: number;
  code: string;
  message: string;
}
type Answer = string | Refusal;
type Handler = (input: Input) => Answer | Promise<Answer>;

let handlers: Map<string, Handler>;
let sent: { action: string; input: Input }[];
let connection: AreaConnection;

const refused = (code: string, message: string, status = 400): Refusal => ({ status, code, message });
const inputsOf = (action: string) => sent.filter((request) => request.action === action).map(({ input }) => input);

function response(action: string, answer: Answer): Response {
  const headers = { 'content-type': 'text/xml' };
  if (typeof answer !== 'string') {
    const { status, code, message } = answer;
    return new Response(
      `<ErrorResponse><Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error></ErrorResponse>`,
      { status, headers },
    );
  }
  return new Response(
    `<${action}Response xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><${action}Result>${answer}</${action}Result></${action}Response>`,
    { headers },
  );
}

async function engineFetch(request: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const asked = request instanceof Request ? request : new Request(String(request), init);
  if (new URL(asked.url).pathname === '/__emuforge/session') {
    return new Response(JSON.stringify({ token: 'emuforge-test-token-582' }));
  }
  const params = new URLSearchParams(await asked.text());
  const action = params.get('Action') ?? '';
  params.delete('Action');
  params.delete('Version');
  const input = Object.fromEntries(params);
  sent.push({ action, input });
  return response(action, (await handlers.get(action)?.(input)) ?? '');
}

/** An answer the case gives when it chooses. */
function later() {
  let give: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    give = resolve;
  });
  return { answer, give };
}

// ---------------------------------------------------------------------------------------------------------------
// What the emulator holds.

const tag = (name: string, value: string | undefined) => (value === undefined ? '' : `<${name}>${value}</${name}>`);

interface Group {
  name: string;
  family?: string;
  description?: string;
  /** Left out for a group whose answer gives its name alone. */
  bare?: true;
}

const arnOf = (kind: Kind, name: string) => `arn:aws:rds:us-east-1:000000000000:${kind.arn}:${name}`;

const group = (name: string, family = 'postgres18', description = `${name} text`): Group => ({
  name,
  family,
  description,
});

const groupXml = (kind: Kind, { name, family, description, bare }: Group) =>
  `<${kind.tag}>${tag(`${kind.tag}Name`, name)}${tag('DBParameterGroupFamily', family)}${tag('Description', description)}${bare ? '' : tag(`${kind.tag}Arn`, arnOf(kind, name))}</${kind.tag}>`;
const groupsXml = (kind: Kind, groups: readonly Group[], marker?: string) =>
  `<${kind.tag}s>${groups.map((each) => groupXml(kind, each)).join('')}</${kind.tag}s>${tag('Marker', marker)}`;

interface Param {
  name: string;
  value?: string;
  description?: string;
  source?: string;
  applyType?: string;
  dataType?: string;
  allowed?: string;
  modifiable?: boolean;
  method?: string;
  minimum?: string;
  modes?: string[];
}

const paramXml = (each: Param) =>
  `<Parameter>${tag('ParameterName', each.name)}${tag('ParameterValue', each.value)}${tag('Description', each.description)}${tag('Source', each.source)}${tag('ApplyType', each.applyType)}${tag('DataType', each.dataType)}${tag('AllowedValues', each.allowed)}${tag('IsModifiable', each.modifiable === undefined ? undefined : String(each.modifiable))}${tag('ApplyMethod', each.method)}${tag('MinimumEngineVersion', each.minimum)}${each.modes === undefined ? '' : `<SupportedEngineModes>${each.modes.map((mode) => tag('member', mode)).join('')}</SupportedEngineModes>`}</Parameter>`;
const paramsXml = (params: readonly Param[], marker?: string) =>
  `<Parameters>${params.map(paramXml).join('')}</Parameters>${tag('Marker', marker)}`;

const param = (name: string, changes: Partial<Param> = {}): Param => ({
  name,
  description: `${name} text`,
  source: 'engine-default',
  applyType: 'dynamic',
  method: 'pending-reboot',
  modifiable: true,
  ...changes,
});

const BOOLEAN = param('autovacuum', { value: '1', dataType: 'boolean', allowed: '0,1' });
const STATEMENT = param('log_statement', { value: 'none', dataType: 'string', allowed: 'none,ddl,mod,all' });
const CONNECTIONS = param('log_connections', {
  dataType: 'list',
  allowed: 'receipt, authentication, authorization, all',
});
const DURATION = param('log_min_duration', { value: '-1', dataType: 'integer', allowed: '-1-2147483647' });
const MAXIMUM = param('max_connections', {
  value: 'LEAST({DBInstanceClassMemory/9531392},5000)',
  dataType: 'integer',
  allowed: '6-8388607',
  applyType: 'static',
});
const PATH = param('search_path', { dataType: 'string' });

interface Version {
  engine: string;
  version: string;
  family: string;
}
const versionsXml = (versions: readonly Version[], marker?: string) =>
  `<DBEngineVersions>${versions
    .map(
      ({ engine, version, family }) =>
        `<DBEngineVersion>${tag('Engine', engine)}${tag('EngineVersion', version)}${tag('DBParameterGroupFamily', family)}</DBEngineVersion>`,
    )
    .join('')}</DBEngineVersions>${tag('Marker', marker)}`;
const VERSIONS: Version[] = [
  { engine: 'postgres', version: '18.4', family: 'postgres18' },
  { engine: 'aurora-postgresql', version: '17.9', family: 'aurora-postgresql17' },
];

/** Every call of `kind` answered from what it holds; a creation lowers the name, as the emulator does. */
function hold(kind: Kind, groups: Group[], params: Param[] = []) {
  const held = { groups, params };
  const member = `${kind.tag}Name`;
  handlers.set(kind.list, (input) => {
    const name = input[member];
    if (name === undefined) return groupsXml(kind, held.groups);
    const found = held.groups.filter((each) => each.name === name);
    return found.length === 0 ? refused('DBParameterGroupNotFound', `${name} not found`, 404) : groupsXml(kind, found);
  });
  handlers.set(kind.parameters, () => paramsXml(held.params));
  handlers.set(FAMILIES, () => versionsXml(VERSIONS));
  handlers.set(kind.create, (input) => {
    const made = group((input[member] ?? '').toLowerCase(), input['DBParameterGroupFamily'], input['Description']);
    held.groups = [...held.groups, made];
    return groupXml(kind, made);
  });
  handlers.set(kind.delete, (input) => {
    held.groups = held.groups.filter(({ name }) => name !== input[member]);
    return '';
  });
  handlers.set(kind.modify, (input) => {
    held.params = held.params.map((each) =>
      each.name === input['Parameters.Parameter.1.ParameterName']
        ? {
            ...each,
            value: input['Parameters.Parameter.1.ParameterValue'] ?? '',
            method: input['Parameters.Parameter.1.ApplyMethod'] ?? '',
            source: 'user',
          }
        : each,
    );
    return tag(member, input[member]);
  });
  return held;
}

beforeEach(() => {
  handlers = new Map();
  sent = [];
  connection = CONNECTED;
  vi.stubGlobal('fetch', engineFetch);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 });
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={visit.count}
      connection={connection}
    />
  );
}

/** The restore form's read of DB parameter groups, held open beside the routed page. */
function RestoreChoices() {
  const { choices } = usePagedChoices(restoreParameterGroupChoices(ENGINE, 'postgres18'), true, '');
  return <output aria-label="Restore choices">{choices?.map(({ name }) => name).join(', ')}</output>;
}

function open(path: string, restoreChoices = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {restoreChoices && <RestoreChoices />}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

const columnHeaders = () =>
  (PAGE.findTable()?.findColumnHeaders() ?? []).slice(1).map((header) => text(header.getElement()));

/** What each row of the page's table shows, its selection control left out. */
function rows(): string[][] {
  const columns = columnHeaders();
  return (PAGE.findTable()?.findRows() ?? []).map((_, row) =>
    columns.map((_header, column) =>
      text(
        PAGE.findTable()
          ?.findBodyCell(row + 1, column + 2)
          ?.getElement(),
      ),
    ),
  );
}

const names = () => rows().map(([name]) => name);

async function expectNames(expected: string[]) {
  await waitFor(() => expect(names()).toEqual(expected));
}

/** A control of the page, outside any dialog. */
function control(name: string): HTMLElement {
  const found = [
    ...screen.queryAllByRole('button', { name, hidden: true }),
    ...screen.queryAllByRole('link', { name, hidden: true }),
  ].find((element) => element.closest('[role="dialog"]') === null);
  if (found === undefined) throw new Error(`Missing control ${name}.`);
  return found;
}

const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

async function press(name: string) {
  await waitFor(() => expect(isDisabled(control(name))).toBe(false));
  fireEvent.click(control(name));
}

function reasonOf(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

function flashes(type: 'success' | 'error' | 'info'): string[] {
  return (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.findContent()?.getElement()));
}

/** Where the links inside the page's flash lead. */
function flashLinks(): (string | null)[] {
  const flashbar = PAGE.findFlashbar()?.getElement();
  if (flashbar === undefined) throw new Error('The page shows no flash.');
  return createWrapper(flashbar)
    .findAllLinks()
    .map((link) => link.getElement().getAttribute('href'));
}

async function expectSuccess(content: string) {
  await waitFor(() => expect(flashes('success')).toEqual([content]));
}

/** What the page's table shows in the place of its rows. */
function emptySlot(): HTMLElement {
  const slot = PAGE.findTable()?.findEmptySlot()?.getElement();
  if (slot === undefined) throw new Error('The table shows no empty slot.');
  return slot;
}

async function expectEmptySlot(...words: string[]) {
  await waitFor(() => {
    for (const word of words) expect(emptySlot()).toHaveTextContent(word);
  });
}

/** "Retry" of the read that failed in the page's table. */
const retry = () => within(emptySlot()).getByRole('button', { name: 'Retry' });
const nextPage = () => PAGE.findPagination()?.findNextPageButton().getElement() as HTMLElement;
const previousPage = () => PAGE.findPagination()?.findPreviousPageButton().getElement() as HTMLElement;
const loadingText = () => text(PAGE.findTable()?.findLoadingText()?.getElement());

/** The area's notice, an alert above the page. */
async function expectNotice(kind: Kind) {
  await waitFor(() =>
    expect(text(PAGE.findAlert()?.findHeader()?.getElement())).toBe(`These ${kind.one}s are in your local emulator`),
  );
}

/** The page's one title, a heading of level 1. */
function expectTitle(title: string) {
  const titles = PAGE.findAllHeaders()
    .map((header) => header.findHeadingText().getElement())
    .filter((heading) => heading.closest('h1') !== null);
  expect(titles.map(text)).toEqual([title]);
}

/** Each of `controls` stays, unavailable for `reason`, and sends nothing when it is pressed. */
async function expectUnavailable(controls: readonly HTMLElement[], reason: string) {
  const requests = sent.length;
  for (const each of controls) {
    expect(isDisabled(each)).toBe(true);
    expect(reasonOf(each)).toBe(reason);
    await act(async () => fireEvent.click(each));
  }
  expect(sent).toHaveLength(requests);
}

const crumbs = () => PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? [];

// The dialogs.

function modal() {
  const found = PAGE.findModal();
  if (found === null) throw new Error('No dialog is open.');
  return found;
}

const dialogOf = async () => within(await waitFor(() => modal().getElement()));
const expectNoDialog = () => waitFor(() => expect(PAGE.findModal()).toBeNull());
/** The refusal of a submission, inside its dialog. */
const expectDialogRefusal = (words: string) =>
  waitFor(() => expect(modal().findContent().findAlert()?.findContent().getElement()).toHaveTextContent(words));

async function openDelete(name: string) {
  fireEvent.click(await screen.findByRole('radio', { name }));
  await press('Delete');
  return dialogOf();
}

const confirmLabel = (name: string) => `Enter ${name} to confirm.`;

function confirm(dialog: Awaited<ReturnType<typeof dialogOf>>, name: string, typed = name) {
  fireEvent.change(dialog.getByRole('textbox', { name: confirmLabel(name) }), { target: { value: typed } });
  fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
}

// The create form.

function formField(label: string) {
  const found = PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
  if (found === undefined) throw new Error(`Missing field ${label}.`);
  return found;
}

const field = (label: string): HTMLElement => formField(label).getElement();
// A field's error, warning and constraint are found by a `:scope` selector, which jsdom answers by touching the tree:
// inside a `waitFor`, which looks again after each change, a miss never ends. Each is read once what it follows has
// settled.
const errorOf = (label: string) => text(formField(label).findError()?.getElement());
const warningOf = (label: string) => text(formField(label).findWarning()?.getElement());
const constraintOf = (label: string) => text(formField(label).findConstraint()?.getElement());
/** The error of the key of the tag at `row`, from 1. */
const tagKeyErrorOf = (row: number) =>
  text(PAGE.findAttributeEditor()?.findRow(row)?.findField(1)?.findError()?.getElement());

/** The failure of a refused creation, inside the form. */
const formRefusal = () => PAGE.findForm()?.findContent()?.findAlert();

function selectOf(label: string) {
  const root = createWrapper(field(label));
  const found = root.findMultiselect() ?? root.findSelect();
  if (found === null) throw new Error(`Missing select ${label}.`);
  return found;
}

const trigger = (label: string) => selectOf(label).findTrigger().getElement() as HTMLButtonElement;
const isOpen = (label: string) => trigger(label).getAttribute('aria-expanded') === 'true';

async function openList(label: string) {
  if (!isOpen(label)) await act(async () => selectOf(label).openDropdown());
}

async function closeList(label: string) {
  if (isOpen(label)) await act(async () => selectOf(label).closeDropdown());
}

const dropdown = (label: string) => selectOf(label).findDropdown();
const listed = (label: string) =>
  dropdown(label)
    .findOptions()
    .map((option) => [text(option.findLabel().getElement()), text(option.findDescription()?.getElement())]);

async function expectListed(label: string, expected: [string, string][]) {
  await openList(label);
  await waitFor(() => expect(listed(label)).toEqual(expected));
}

async function choose(label: string, option: string) {
  await openList(label);
  const found = () => listed(label).findIndex(([name]) => name === option);
  await waitFor(() => expect(found()).toBeGreaterThanOrEqual(0));
  await act(async () => selectOf(label).selectOption(found() + 1));
  await closeList(label);
}

const input = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const nameOf = (kind: Kind) => `${kind.one} name`;
const submitButton = () => screen.getByRole('button', { name: /^(Create|Creating) DB/ });
const submit = () => fireEvent.click(submitButton());
const cancel = () => fireEvent.click(control('Cancel'));

async function openForm(kind: Kind, restoreChoices = false) {
  const router = open(`${kind.path}/create`, restoreChoices);
  await screen.findByRole('textbox', { name: nameOf(kind) });
  return router;
}

async function fill(kind: Kind, family = 'postgres18', name = 'App-Params') {
  enter(nameOf(kind), name);
  enter(DESCRIPTION, 'For the app');
  await choose(FAMILY, family);
}

function addTag(index: number, key: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  for (const [label, next] of [
    [/^Key/, key],
    [/^Value/, value],
  ] as const) {
    fireEvent.change(screen.getAllByRole('textbox', { name: label })[index] as HTMLElement, {
      target: { value: next },
    });
  }
}

const filled = (kind: Kind, family = 'postgres18') => ({
  [`${kind.tag}Name`]: 'App-Params',
  Description: 'For the app',
  DBParameterGroupFamily: family,
});

// The parameter editor.

const VALUE = 'Value';
const COLUMNS = [
  'Parameter name',
  'Value',
  'Apply method',
  'Source',
  'Allowed values',
  'Data type',
  'Apply type',
  'Modifiable',
  DESCRIPTION,
];

/** The card of the group's own read. */
function detailsCard(): HTMLElement {
  const found = PAGE.findAllContainers().find((each) => text(each.findHeader()?.getElement()) === 'Group details');
  if (found === undefined) throw new Error('Missing the group details.');
  return found.findContent().getElement();
}

const details = () =>
  (createWrapper(detailsCard()).findKeyValuePairs()?.findItems() ?? []).map((item) => [
    text(item.findLabel()?.getElement()),
    text(item.findValue()?.getElement()),
  ]);
const detailsOf = (kind: Kind) => [
  ['Family', 'postgres18'],
  [DESCRIPTION, 'app text'],
  ['ARN', arnOf(kind, 'app')],
];
/** The group's own read is shown. */
const expectDetails = (kind: Kind) => waitFor(() => expect(details()).toEqual(detailsOf(kind)));

async function expectDetailsFailure(...words: string[]) {
  await waitFor(() => {
    for (const word of words) expect(detailsCard()).toHaveTextContent(word);
  });
}

/** What the area's own live regions say. */
const announcements = () =>
  PAGE.findAll('.aws-area-announcer[aria-live="polite"]').map((region) => text(region.getElement()));

const retryDetails = () => within(detailsCard()).getByRole('button', { name: 'Retry' });
const groupPath = (kind: Kind, name = 'app') => `${kind.path}/group/${name}`;

async function openEditor(name: string) {
  fireEvent.click(await screen.findByRole('radio', { name }));
  await press('Edit parameter');
  return dialogOf();
}

type Dialog = Awaited<ReturnType<typeof dialogOf>>;
const saveButton = (dialog: Dialog) => dialog.getByRole('button', { name: /^(Save changes|Saving changes)/ });
const save = (dialog: Dialog) => fireEvent.click(saveButton(dialog));
const method = (dialog: Dialog, name: RegExp) => dialog.getByRole<HTMLInputElement>('radio', { name });
const chosenMethod = (dialog: Dialog) => dialog.getAllByRole<HTMLInputElement>('radio').find((each) => each.checked);
const tuple = (kind: Kind, name: string, value: string, apply: string) => ({
  [`${kind.tag}Name`]: 'app',
  'Parameters.Parameter.1.ParameterName': name,
  'Parameters.Parameter.1.ParameterValue': value,
  'Parameters.Parameter.1.ApplyMethod': apply,
});

const UNSUPPORTED = refused('NotImplemented', '', 501);
const unsupportedWords = (operation: string) => [
  'Not implemented by the emulator',
  `501 Not Implemented for ${operation}`,
];
const notImplemented = (operation: string) => `The emulator does not implement ${operation}.`;

/** The failures a read can be sent again after. */
const FAILURES = (operation: string) =>
  [
    ['access', refused('AccessDenied', 'not allowed', 403), ['Access denied', `${operation} was refused: not allowed`]],
    [
      'the emulator',
      refused('EmulatorUnavailable', 'refused to connect', 502),
      ['The emulator did not answer', 'refused to connect'],
    ],
    ['the service', refused('InternalFailure', 'broke'), ['Could not load', 'InternalFailure: broke']],
  ] as const;

// ---------------------------------------------------------------------------------------------------------------

describe.each(KINDS)('the %s parameter groups', (_, kind, other) => {
  const many = `${kind.one}s`;

  it('pages its own groups on the service marker, defaults included, and starts over on Refresh', async () => {
    handlers.set(kind.list, ({ Marker }) =>
      Marker === undefined
        ? groupsXml(kind, [group('default.postgres18'), group('app', 'aurora-postgresql17')], 'page-2')
        : groupsXml(kind, [{ name: 'bare', bare: true }]),
    );
    const router = open(kind.path);
    await expectNames(['default.postgres18', 'app']);
    expect(columnHeaders()).toEqual([nameOf(kind), 'Family', DESCRIPTION, 'ARN']);
    expect(rows()[1]).toEqual(['app', 'aurora-postgresql17', 'app text', arnOf(kind, 'app')]);
    fireEvent.click(screen.getByRole('radio', { name: 'app' }));
    fireEvent.click(nextPage());
    await waitFor(() => expect(rows()).toEqual([['bare', '-', '-', '-']]));
    expect(reasonOf(control('Delete'))).toBe(`Select one ${kind.one}.`);
    fireEvent.click(control('Refresh'));
    await expectNames(['default.postgres18', 'app']);
    expect(inputsOf(kind.list)).toEqual([
      { MaxRecords: '20' },
      { MaxRecords: '20', Marker: 'page-2' },
      { MaxRecords: '20' },
    ]);

    hold(kind, [group('default.postgres18')]);
    fireEvent.click(control('default.postgres18'));
    await waitFor(() => expect(router.state.location.pathname).toBe(groupPath(kind, 'default.postgres18')));
    expect(inputsOf(other.list)).toEqual([]);
  });

  it('deletes by the exact typed name, and the list and the choices follow', async () => {
    hold(kind, [group('app'), group('kept')]);
    if (kind !== DB) hold(DB, [group('app')]);
    open(kind.path, true);
    await waitFor(() => expect(screen.getByLabelText('Restore choices')).toHaveTextContent('app'));
    let dialog = await openDelete('app');
    expect(modal().findContent().getElement()).toHaveTextContent(`Delete ${kind.one} app?`);
    confirm(dialog, 'app', 'App');
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await expectNoDialog();
    expect(inputsOf(kind.delete)).toEqual([]);

    dialog = await openDelete('app');
    confirm(dialog, 'app');
    await expectSuccess(`${kind.one} app deleted.`);
    expect(inputsOf(kind.delete)).toEqual([{ [`${kind.tag}Name`]: 'app' }]);
    expect(inputsOf(other.delete)).toEqual([]);
    await expectNames(['kept']);
    // The restore offers DB parameter groups alone, so an equal name of the other kind stays there.
    await waitFor(() =>
      expect(screen.getByLabelText('Restore choices')).toHaveTextContent(kind === DB ? /^kept$/ : /^app$/),
    );
  });

  it.each([
    ['a default group', 'default.postgres18', 'default groups cannot be deleted'],
    ['a group in use', 'app', 'app is used by app-db'],
  ])('keeps %s with the reason of its refusal', async (_case, name, message) => {
    hold(kind, [group(name)]);
    handlers.set(kind.delete, () => refused('InvalidDBParameterGroupState', message));
    open(kind.path);
    const dialog = await openDelete(name);
    confirm(dialog, name);
    await expectDialogRefusal(`InvalidDBParameterGroupState: ${message}`);
    expect(names()).toEqual([name]);
    expect(flashes('success')).toEqual([]);
  });

  it('sends one delete, and keeps its result when the list is slow or cannot be read after it', async () => {
    hold(kind, [group('app'), group('kept')]);
    const write = later();
    handlers.set(kind.delete, () => write.answer);
    open(kind.path);
    const dialog = await openDelete('app');
    confirm(dialog, 'app');
    await waitFor(() => expect(inputsOf(kind.delete)).toHaveLength(1));
    fireEvent.keyDown(dialog.getByRole('textbox', { name: confirmLabel('app') }), { key: 'Enter', keyCode: 13 });
    expect(flashes('success')).toEqual([]);
    const list = later();
    handlers.set(kind.list, () => list.answer);
    await act(async () => write.give(''));
    await expectSuccess(`${kind.one} app deleted.`);
    await act(async () => list.give(refused('InternalFailure', 'broke')));
    const guidance = `${kind.delete} succeeded. Could not refresh ${many}.`;
    await expectEmptySlot('InternalFailure: broke', guidance);
    expect(flashes('success')).toEqual([`${kind.one} app deleted.`]);
    hold(kind, [group('kept')]);
    fireEvent.click(retry());
    await expectNames(['kept']);
    // The read settled the deletion: a later failure is the read's alone.
    handlers.set(kind.list, () => refused('InternalFailure', 'broke again'));
    await press('Refresh');
    await expectEmptySlot('InternalFailure: broke again');
    expect(emptySlot()).not.toHaveTextContent(guidance);
    expect(inputsOf(kind.delete)).toHaveLength(1);
  });

  it('has its notice, title, entry, crumbs and links while it loads and when it is empty', async () => {
    const read = later();
    handlers.set(kind.list, () => read.answer);
    const router = open(kind.path);
    await expectNotice(kind);
    expect(loadingText()).toBe(`Loading ${many}`);
    expectTitle(many);
    expect(
      crumbs()
        .map((crumb) => text(crumb.getElement()))
        .slice(-2),
    ).toEqual(['RDS', many]);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', kind.path);
    await act(async () => read.give(groupsXml(kind, [])));
    await expectEmptySlot(`No ${many} found.`);
    fireEvent.click(within(emptySlot()).getByRole('link', { name: `Create ${kind.one}` }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`${kind.path}/create`));
    await screen.findByRole('textbox', { name: nameOf(kind) });
    expectTitle(`Create ${kind.one}`);
    await expectNotice(kind);
    expect(crumbs().at(-2)?.getElement()).toHaveAttribute('href', kind.path);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', kind.path);
  });

  it.each(FAILURES(kind.list))('a list failure of %s has its own words and a retry', async (_case, failure, words) => {
    handlers.set(kind.list, () => failure);
    open(kind.path);
    await expectEmptySlot(...words);
    const reads = inputsOf(kind.list).length;
    fireEvent.click(retry());
    await waitFor(() => expect(inputsOf(kind.list).length).toBeGreaterThan(reads));
    await expectEmptySlot(...words);
    expect(isDisabled(control('Refresh'))).toBe(false);
    hold(kind, [group('back')]);
    fireEvent.click(retry());
    await expectNames(['back']);
  });

  it('names an unsupported list, and keeps every control that would read it again, unavailable', async () => {
    handlers.set(kind.list, ({ Marker }) =>
      Marker === undefined ? groupsXml(kind, [group('app')], 'page-2') : UNSUPPORTED,
    );
    const router = open(kind.path);
    await expectNames(['app']);
    fireEvent.click(nextPage());
    await expectEmptySlot(...unsupportedWords(kind.list));
    await expectUnavailable([retry(), control('Refresh')], notImplemented(kind.list));
    await expectUnavailable([previousPage()], '');
    expect(PAGE.findTable()?.findLoadingText()).toBeNull();
    // Creating a group is another operation, and stays available.
    fireEvent.click(control(`Create ${kind.one}`));
    await waitFor(() => expect(router.state.location.pathname).toBe(`${kind.path}/create`));
  });

  it('tells an engine that does not answer from an emulator that is not started', async () => {
    handlers.set(kind.list, () => Promise.reject(new TypeError('Failed to fetch')));
    const router = open(kind.path);
    await expectEmptySlot(`The EmuForge engine at ${ENGINE} did not answer`);
    connection = NOT_STARTED;
    await act(() => router.navigate(`${kind.path}/create`));
    await act(() => router.navigate(kind.path));
    await expectEmptySlot('Not started on port 9582');
    expect(within(emptySlot()).getByRole('link', { name: 'Connection status' })).toBeInTheDocument();
  });

  it('names an unsupported delete and keeps its control, unavailable', async () => {
    hold(kind, [group('app')]);
    handlers.set(kind.delete, () => UNSUPPORTED);
    open(kind.path);
    confirm(await openDelete('app'), 'app');
    await waitFor(() =>
      expect(flashes('info')).toEqual([expect.stringContaining(`Not Implemented for ${kind.delete}`)]),
    );
    expect(reasonOf(control('Delete'))).toBe(`The emulator does not implement ${kind.delete}.`);
    expect(names()).toEqual(['app']);
  });
});

describe.each(KINDS)('creating a %s parameter group', (_, kind, other) => {
  it('offers each family of every engine version page once, of either kind, read again on each opening', async () => {
    hold(kind, []);
    handlers.set(FAMILIES, ({ Marker }) =>
      Marker === undefined
        ? versionsXml([...VERSIONS, { engine: 'postgres', version: '18.3', family: 'postgres18' }], 'page-2')
        : versionsXml([
            { engine: 'aurora-postgresql', version: '17.8', family: 'aurora-postgresql17' },
            { engine: 'mysql', version: '8.0.44', family: 'mysql8.0' },
          ]),
    );
    await openForm(kind);
    expect(inputsOf(FAMILIES)).toEqual([]);
    await expectListed(FAMILY, [
      ['postgres18', 'postgres 18.4'],
      ['aurora-postgresql17', 'aurora-postgresql 17.9'],
      ['mysql8.0', 'mysql 8.0.44'],
    ]);
    expect(inputsOf(FAMILIES)).toEqual([{ MaxRecords: '100' }, { MaxRecords: '100', Marker: 'page-2' }]);
    await choose(FAMILY, 'mysql8.0');

    for (const [answer, words] of [
      [refused('InternalFailure', 'broke'), 'The parameter group families could not be loaded: InternalFailure: broke'],
      [UNSUPPORTED, `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${FAMILIES}.`],
      [versionsXml([]), 'No parameter group families found.'],
    ] as const) {
      expect(trigger(FAMILY)).toHaveTextContent('mysql8.0');
      handlers.set(FAMILIES, () => answer);
      await openList(FAMILY);
      await waitFor(() => expect(text(dropdown(FAMILY).findFooterRegion()?.getElement())).toContain(words));
      await closeList(FAMILY);
    }
    await waitFor(() => expect(trigger(FAMILY)).toHaveTextContent('Choose a parameter group family'));
    expect(warningOf(FAMILY)).toBe("mysql8.0 is no longer in the emulator's list.");
  });

  it('asks for the name, the description, the family and valid tags before it sends', async () => {
    hold(kind, []);
    await openForm(kind);
    submit();
    expect(errorOf(nameOf(kind))).toBe(`Enter a value for ${kind.one} name.`);
    expect(errorOf(DESCRIPTION)).toBe('Enter a value for Description.');
    expect(errorOf(FAMILY)).toBe('Choose a parameter group family.');
    expect(input(nameOf(kind))).toHaveFocus();
    enter(nameOf(kind), 'app');
    submit();
    expect(input(DESCRIPTION)).toHaveFocus();
    enter(DESCRIPTION, 'For the app');
    submit();
    expect(trigger(FAMILY)).toHaveFocus();
    await choose(FAMILY, 'postgres18');
    addTag(0, '', 'orphan');
    submit();
    expect(tagKeyErrorOf(1)).toBe('Enter a key.');
    expect(inputsOf(kind.create)).toEqual([]);
  });

  it('sends its own name member with the checked tags in order, after a refusal that keeps every input', async () => {
    const family = kind === DB ? 'aurora-postgresql17' : 'postgres18';
    hold(kind, []);
    const accept = handlers.get(kind.create) as Handler;
    const router = await openForm(kind);
    await fill(kind, family);
    for (const [code, message] of [
      ['DBParameterGroupAlreadyExists', 'app-params already exists'],
      ['InvalidParameterValue', 'the family is not valid'],
    ] as const) {
      handlers.set(kind.create, () => refused(code, message));
      submit();
      await waitFor(() => expect(formRefusal()?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`));
      expect(router.state.location.pathname).toBe(`${kind.path}/create`);
      expect(input(nameOf(kind))).toHaveValue('App-Params');
      expect(input(DESCRIPTION)).toHaveValue('For the app');
      expect(trigger(FAMILY)).toHaveTextContent(family);
    }
    expect(inputsOf(kind.create)).toEqual([filled(kind, family), filled(kind, family)]);
    handlers.set(kind.create, accept);
    addTag(0, 'team', 'studio');
    addTag(1, 'Alpha', '');
    submit();
    await expectSuccess(`${kind.one} app-params created.`);
    expect(inputsOf(kind.create).at(-1)).toEqual({
      ...filled(kind, family),
      'Tags.Tag.1.Key': 'team',
      'Tags.Tag.1.Value': 'studio',
      'Tags.Tag.2.Key': 'Alpha',
      'Tags.Tag.2.Value': '',
    });
    expect(inputsOf(other.create)).toEqual([]);
  });

  it('is sent once, and its normalized name survives choices read first and a list that fails', async () => {
    const held = hold(kind, []);
    if (kind !== DB) hold(DB, [group('restore')]);
    const router = await openForm(kind, true);
    await fill(kind);
    const accept = handlers.get(kind.create) as Handler;
    const write = later();
    handlers.set(kind.create, () => write.answer);
    submit();
    await waitFor(() => expect(inputsOf(kind.create)).toEqual([filled(kind)]));
    submit();
    fireEvent.submit(input(nameOf(kind)).closest('form') as HTMLFormElement);
    expect(flashes('success')).toEqual([]);
    expect(router.state.location.pathname).toBe(`${kind.path}/create`);

    const made = await accept(filled(kind));
    const list = later();
    let reads = 0;
    // For the DB kind the choices and the list share the operation; the choices, already open, are asked first.
    handlers.set(kind.list, () => {
      reads += 1;
      return kind === DB && reads === 1 ? groupsXml(kind, held.groups) : list.answer;
    });
    await act(async () => write.give(made));
    await waitFor(() => expect(router.state.location.pathname).toBe(kind.path));
    await expectSuccess(`${kind.one} app-params created.`);
    await waitFor(() =>
      expect(screen.getByLabelText('Restore choices')).toHaveTextContent(kind === DB ? 'app-params' : 'restore'),
    );
    await act(async () => list.give(refused('InternalFailure', 'broke')));
    await expectEmptySlot('InternalFailure: broke', `${kind.create} succeeded. Could not refresh ${kind.one}s.`);
    expect(flashes('success')).toEqual([`${kind.one} app-params created.`]);
    handlers.set(kind.list, () => groupsXml(kind, held.groups));
    fireEvent.click(retry());
    await expectNames(['app-params']);
    expect(inputsOf(kind.create)).toHaveLength(1);
  });

  it.each([
    ['no group', () => ''],
    ['a group without a name', () => groupXml(kind, { name: '', description: 'For the app' })],
  ])('says an accepted creation answered with %s has no name, and reads the list again', async (_case, answer) => {
    // The restore's choices are of the DB kind: a creation of the other kind leaves them as they are.
    hold(DB, [group('earlier')]);
    hold(kind, [group('earlier')]);
    const router = await openForm(kind, true);
    await waitFor(() => expect(screen.getByLabelText('Restore choices')).toHaveTextContent(/^earlier$/));
    await fill(kind, 'postgres18', 'Entered');
    const list = later();
    const after = groupsXml(kind, [group('as-held'), group('earlier')]);
    let reads = 0;
    handlers.set(kind.create, () => {
      // For the DB kind the choices and the list share the operation; the choices, already open, are asked first.
      handlers.set(kind.list, () => {
        reads += 1;
        return kind === DB && reads === 1 ? after : list.answer;
      });
      return answer();
    });
    submit();
    await expectSuccess(`${kind.one} created.`);
    expect(flashes('info')).toEqual([`The emulator did not return the name of the new ${kind.one}.`]);
    expect(flashLinks()).toEqual([]);
    expect(router.state.location.pathname).toBe(kind.path);
    await waitFor(() =>
      expect(screen.getByLabelText('Restore choices')).toHaveTextContent(
        kind === DB ? 'as-held, earlier' : /^earlier$/,
      ),
    );
    await act(async () => list.give(refused('InternalFailure', 'broke')));
    await expectEmptySlot('InternalFailure: broke', `${kind.create} succeeded. Could not refresh ${kind.one}s.`);
    handlers.set(kind.list, () => after);
    fireEvent.click(retry());
    await expectNames(['as-held', 'earlier']);
    expect(flashes('success')).toEqual([`${kind.one} created.`]);
    expect(document.body).not.toHaveTextContent(/entered/i);
    expect(inputsOf(kind.create)).toHaveLength(1);
  });

  it('keeps the result and its link apart from a list the emulator does not implement', async () => {
    hold(kind, []);
    await openForm(kind);
    await fill(kind);
    handlers.set(kind.list, () => UNSUPPORTED);
    submit();
    await expectEmptySlot(...unsupportedWords(kind.list), `${kind.create} succeeded. Could not refresh ${kind.one}s.`);
    await expectUnavailable([retry(), control('Refresh')], notImplemented(kind.list));
    expect(flashes('success')).toEqual([`${kind.one} app-params created.`]);
    expect(flashLinks()).toEqual([`${kind.path}/group/app-params`]);
  });

  it('links the created group in the flash on the list, which leads to the page of its kind', async () => {
    hold(kind, []);
    hold(other, []);
    const router = await openForm(kind);
    await fill(kind);
    submit();
    await expectSuccess(`${kind.one} app-params created.`);
    expect(router.state.location.pathname).toBe(kind.path);
    const flash = PAGE.findFlashbar()?.findItemsByType('success')[0]?.getElement() as HTMLElement;
    const link = within(flash).getByRole('link', { name: 'app-params' });
    expect(link).toHaveAttribute('href', `${kind.path}/group/app-params`);
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe(`${kind.path}/group/app-params`));
    await waitFor(() => expectTitle('app-params'));
    await waitFor(() => expect(inputsOf(kind.list).at(-1)).toEqual({ [`${kind.tag}Name`]: 'app-params' }));
    expect(inputsOf(other.list)).toEqual([]);
  });

  it('names an unsupported creation and keeps its control, unavailable', async () => {
    hold(kind, []);
    handlers.set(kind.create, () => UNSUPPORTED);
    await openForm(kind);
    await fill(kind);
    submit();
    await waitFor(() =>
      expect(formRefusal()?.findContent().getElement()).toHaveTextContent(`501 Not Implemented for ${kind.create}.`),
    );
    expect(isDisabled(submitButton())).toBe(true);
    submit();
    expect(inputsOf(kind.create)).toHaveLength(1);
  });

  it('leaves a clean or reverted form at once, and asks before it discards a dirty one', async () => {
    hold(kind, []);
    const router = await openForm(kind);
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(kind.path));
    await act(() => router.navigate(`${kind.path}/create`));
    enter(nameOf(kind), 'app');
    const asked = async () => {
      cancel();
      const opened = await dialogOf();
      expect(text(modal().findHeader().getElement())).toBe('Discard what you entered?');
      return opened;
    };
    fireEvent.click((await asked()).getByRole('button', { name: 'Keep editing' }));
    await expectNoDialog();
    await asked();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await expectNoDialog();
    expect(input(nameOf(kind))).toHaveValue('app');
    fireEvent.click((await asked()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(kind.path));
    await act(() => router.navigate(`${kind.path}/create`));
    enter(nameOf(kind), 'app');
    enter(nameOf(kind), '');
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(kind.path));
    expect(PAGE.findModal()).toBeNull();
    expect(inputsOf(kind.create)).toEqual([]);
  });
});

describe.each(KINDS)('a %s parameter group', (_, kind, other) => {
  it('shows the group and every returned field of its parameters, a page at a time and of its kind alone', async () => {
    hold(kind, [group('app')]);
    hold(other, [group('app', 'mysql8.0', 'the other kind')], [param('of_the_other_kind')]);
    handlers.set(kind.parameters, ({ Marker }) =>
      Marker === undefined
        ? paramsXml(
            [
              param('archive_timeout', {
                value: '60',
                dataType: 'integer',
                allowed: '0-1073741823',
                minimum: '17.4',
                modes: ['provisioned'],
              }),
              { name: 'no_value' },
              param('empty_value', { value: '', modifiable: false, source: 'user', method: 'immediate' }),
            ],
            'page-2',
          )
        : paramsXml([param('work_mem', { value: '4096' })]),
    );
    open(groupPath(kind));
    await expectNames(['archive_timeout', 'no_value', 'empty_value']);
    await expectDetails(kind);
    expect(text(PAGE.findTable()?.findHeaderSlot()?.findHeader()?.findDescription()?.getElement())).toBe(DISCLAIMER);
    expect(document.body).not.toHaveTextContent('the other kind');
    expect(columnHeaders()).toEqual(COLUMNS);
    expect(rows()).toEqual([
      [
        'archive_timeout',
        '60',
        'pending-reboot',
        'engine-default',
        '0-1073741823',
        'integer',
        'dynamic',
        'Yes',
        'archive_timeout textMinimum engine version: 17.4Supported engine modes: provisioned',
      ],
      ['no_value', 'No value returned', '-', '-', '-', '-', '-', '-', '-'],
      ['empty_value', 'Empty string', 'immediate', 'user', '-', '-', 'dynamic', 'No', 'empty_value text'],
    ]);
    expect(reasonOf(control('Edit parameter'))).toBe('Select one parameter.');
    fireEvent.click(screen.getByRole('radio', { name: 'empty_value' }));
    expect(reasonOf(control('Edit parameter'))).toBe('The emulator reports this parameter as not modifiable.');
    fireEvent.click(control('Edit parameter'));
    expect(PAGE.findModal()).toBeNull();

    fireEvent.click(nextPage());
    await expectNames(['work_mem']);
    fireEvent.click(control('Refresh'));
    await expectNames(['archive_timeout', 'no_value', 'empty_value']);
    const scoped = { [`${kind.tag}Name`]: 'app', MaxRecords: '20' };
    expect(inputsOf(kind.parameters)).toEqual([scoped, { ...scoped, Marker: 'page-2' }, scoped]);
    expect(inputsOf(kind.list)).toEqual([{ [`${kind.tag}Name`]: 'app' }, { [`${kind.tag}Name`]: 'app' }]);
    expect(inputsOf(other.parameters)).toEqual([]);
  });

  it('has its notice, title, crumbs and entry, and tells no group, no parameters and a failed page apart', async () => {
    hold(kind, [group('app')]);
    const read = later();
    handlers.set(kind.parameters, () => read.answer);
    const router = open(groupPath(kind));
    await waitFor(() => expect(loadingText()).toBe('Loading parameters'));
    await expectNotice(kind);
    expectTitle('app');
    expect(
      crumbs()
        .map((crumb) => text(crumb.getElement()))
        .slice(-3),
    ).toEqual(['RDS', `${kind.one}s`, 'app']);
    expect(crumbs().at(-2)?.getElement()).toHaveAttribute('href', kind.path);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', kind.path);
    await act(async () => read.give(paramsXml([])));
    await expectEmptySlot('No parameters returned for this group.');

    for (const [, failure, words] of FAILURES(kind.parameters)) {
      handlers.set(kind.parameters, () => failure);
      fireEvent.click(control('Refresh'));
      await expectEmptySlot(...words);
      await expectDetails(kind);
    }
    handlers.set(kind.parameters, () => paramsXml([BOOLEAN]));
    fireEvent.click(retry());
    await expectNames(['autovacuum']);

    await act(() => router.navigate(groupPath(kind, 'gone')));
    await waitFor(() =>
      expect(text(PAGE.findContainer()?.findContent().getElement())).toContain(`${kind.one} not found`),
    );
    expect(PAGE.findTable()).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: `View ${kind.one}s` }));
    await waitFor(() => expect(router.state.location.pathname).toBe(kind.path));
  });

  it('keeps the parameters when the group cannot be read, until a retry reads it', async () => {
    hold(kind, [group('app')], [BOOLEAN]);
    const answer = handlers.get(kind.list) as Handler;
    handlers.set(kind.list, () => refused('InternalFailure', 'broke'));
    open(groupPath(kind));
    const failure = `Could not load ${kind.one}.`;
    // Shown in the group's place.
    await expectDetailsFailure(failure);
    // Announced outside it.
    await waitFor(() => expect(announcements()).toContain(failure));
    await expectNames(['autovacuum']);
    handlers.set(kind.list, answer);
    fireEvent.click(retryDetails());
    await expectDetails(kind);
  });

  it('keeps a group read it cannot make unavailable, while the parameters are read, edited and refreshed', async () => {
    hold(kind, [group('app')], [DURATION]);
    handlers.set(kind.list, () => UNSUPPORTED);
    open(groupPath(kind));
    await expectDetailsFailure(...unsupportedWords(kind.list));
    await expectNames(['log_min_duration']);
    await expectUnavailable([retryDetails()], notImplemented(kind.list));
    const parameters = inputsOf(kind.parameters).length;
    await press('Refresh');
    await waitFor(() => expect(inputsOf(kind.parameters)).toHaveLength(parameters + 1));
    await expectNames(['log_min_duration']);

    const dialog = await openEditor('log_min_duration');
    fireEvent.change(dialog.getByRole('textbox', { name: VALUE }), { target: { value: '250' } });
    save(dialog);
    await expectSuccess('Parameter log_min_duration saved in app.');
    await waitFor(() => expect(rows()[0]?.[1]).toBe('250'));
    await expectDetailsFailure(
      ...unsupportedWords(kind.list),
      `${kind.modify} succeeded. Could not refresh ${kind.one}.`,
    );
    expect(isDisabled(retryDetails())).toBe(true);
    expect(inputsOf(kind.list)).toHaveLength(1);
  });

  it('keeps a parameter read it cannot make unavailable, while the group is refreshed', async () => {
    hold(kind, [group('app')]);
    handlers.set(kind.parameters, ({ Marker }) =>
      Marker === undefined ? paramsXml([DURATION], 'page-2') : UNSUPPORTED,
    );
    open(groupPath(kind));
    await expectNames(['log_min_duration']);
    await expectDetails(kind);
    fireEvent.click(nextPage());
    await expectEmptySlot(...unsupportedWords(kind.parameters));
    await expectUnavailable([retry()], notImplemented(kind.parameters));
    await expectUnavailable([previousPage()], '');
    const parameters = inputsOf(kind.parameters).length;
    const groups = inputsOf(kind.list).length;
    await press('Refresh');
    await waitFor(() => expect(inputsOf(kind.list)).toHaveLength(groups + 1));
    await expectDetails(kind);
    expect(isDisabled(retry())).toBe(true);
    expect(inputsOf(kind.parameters)).toHaveLength(parameters);
  });

  it('keeps Refresh unavailable when the emulator implements neither read', async () => {
    handlers.set(kind.list, () => UNSUPPORTED);
    handlers.set(kind.parameters, () => UNSUPPORTED);
    open(groupPath(kind));
    await expectDetailsFailure(...unsupportedWords(kind.list));
    await expectEmptySlot(...unsupportedWords(kind.parameters));
    await expectUnavailable([control('Refresh')], `${notImplemented(kind.list)} ${notImplemented(kind.parameters)}`);
    await expectUnavailable([retryDetails()], notImplemented(kind.list));
    await expectUnavailable([retry()], notImplemented(kind.parameters));
  });

  it('saves one whole changed tuple and shows the value, source and method read back on the edited page', async () => {
    const held = hold(kind, [group('app')], [BOOLEAN]);
    handlers.set(kind.parameters, ({ Marker }) =>
      Marker === undefined ? paramsXml([DURATION], 'page-2') : paramsXml(held.params),
    );
    open(groupPath(kind));
    await expectNames(['log_min_duration']);
    fireEvent.click(nextPage());
    await expectNames(['autovacuum']);
    const dialog = await openEditor('autovacuum');
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    expect(chosenMethod(dialog)).toBe(method(dialog, /^Pending reboot/));
    await expectListed(VALUE, [
      ['0', 'Send 0 as the parameter value.'],
      ['1', 'Send 1 as the parameter value.'],
    ]);
    await choose(VALUE, '0');
    await choose(VALUE, '1');
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    save(dialog);
    expect(inputsOf(kind.modify)).toEqual([]);
    await choose(VALUE, '0');
    fireEvent.click(method(dialog, /^Immediate/));
    const write = later();
    const accept = handlers.get(kind.modify) as Handler;
    handlers.set(kind.modify, () => write.answer);
    save(dialog);
    await waitFor(() => expect(inputsOf(kind.modify)).toHaveLength(1));
    save(dialog);
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(PAGE.findModal()).not.toBeNull();
    expect(flashes('success')).toEqual([]);
    const change = tuple(kind, 'autovacuum', '0', 'immediate');
    const answer = await accept(change);
    const reads = inputsOf(kind.list).length;
    await act(async () => write.give(answer));
    await expectSuccess('Parameter autovacuum saved in app.');
    expect(inputsOf(kind.modify)).toEqual([change]);
    expect(inputsOf(other.modify)).toEqual([]);
    await waitFor(() =>
      expect(rows()[0]?.slice(0, 7)).toEqual(['autovacuum', '0', 'immediate', 'user', '0,1', 'boolean', 'dynamic']),
    );
    expect(inputsOf(kind.parameters).at(-1)).toEqual({
      [`${kind.tag}Name`]: 'app',
      MaxRecords: '20',
      Marker: 'page-2',
    });
    expect(inputsOf(kind.list).length).toBeGreaterThan(reads);
  });

  it('sends a method-only change with the present value, and none without a value', async () => {
    hold(kind, [group('app')], [DURATION, PATH]);
    open(groupPath(kind));
    let dialog = await openEditor('log_min_duration');
    fireEvent.click(method(dialog, /^Immediate/));
    save(dialog);
    await expectSuccess('Parameter log_min_duration saved in app.');
    dialog = await openEditor('search_path');
    fireEvent.click(method(dialog, /^Immediate/));
    save(dialog);
    expect(errorOf(VALUE)).toBe('Enter a value, or choose Empty string.');
    expect(dialog.getByRole('textbox', { name: VALUE })).toHaveFocus();
    expect(inputsOf(kind.modify)).toEqual([tuple(kind, 'log_min_duration', '-1', 'immediate')]);
  });

  it.each([
    ['a default group', 'Cannot modify a default parameter group.'],
    ['an invalid value', 'Invalid parameter value: 99999999'],
  ])('keeps the editor and the reason of a refusal for %s', async (_case, message) => {
    hold(kind, [group('app')], [MAXIMUM]);
    handlers.set(kind.modify, () => refused('InvalidParameterValue', message));
    open(groupPath(kind));
    const dialog = await openEditor('max_connections');
    fireEvent.change(dialog.getByRole('textbox', { name: VALUE }), { target: { value: '99999999' } });
    save(dialog);
    await expectDialogRefusal(`InvalidParameterValue: ${message}`);
    expect(dialog.getByRole('textbox', { name: VALUE })).toHaveValue('99999999');
    expect(flashes('success')).toEqual([]);
  });

  it('keeps the result when the group answers first and the parameters cannot be read after it', async () => {
    hold(kind, [group('app')], [DURATION]);
    const accept = handlers.get(kind.modify) as Handler;
    const answer = handlers.get(kind.parameters) as Handler;
    const reread = later();
    handlers.set(kind.modify, (asked) => {
      handlers.set(kind.parameters, () => reread.answer);
      return accept(asked);
    });
    open(groupPath(kind));
    const dialog = await openEditor('log_min_duration');
    fireEvent.change(dialog.getByRole('textbox', { name: VALUE }), { target: { value: '250' } });
    const reads = inputsOf(kind.list).length;
    save(dialog);
    await expectSuccess('Parameter log_min_duration saved in app.');
    await waitFor(() => expect(inputsOf(kind.list).length).toBeGreaterThan(reads));
    await act(async () => reread.give(refused('InternalFailure', 'broke')));
    const guidance = `${kind.modify} succeeded. Could not refresh parameters.`;
    await expectEmptySlot('InternalFailure: broke', guidance);
    await expectDetails(kind);
    expect(flashes('success')).toEqual(['Parameter log_min_duration saved in app.']);
    handlers.set(kind.parameters, answer);
    fireEvent.click(retry());
    await waitFor(() => expect(rows()[0]?.[1]).toBe('250'));
    // The read settled the edit: a later failure is the read's alone.
    handlers.set(kind.parameters, () => refused('InternalFailure', 'broke again'));
    await press('Refresh');
    await expectEmptySlot('InternalFailure: broke again');
    expect(emptySlot()).not.toHaveTextContent(guidance);
  });

  it('names an unsupported edit and keeps its control, unavailable', async () => {
    hold(kind, [group('app')], [DURATION]);
    handlers.set(kind.modify, () => UNSUPPORTED);
    open(groupPath(kind));
    const dialog = await openEditor('log_min_duration');
    fireEvent.click(method(dialog, /^Immediate/));
    save(dialog);
    await waitFor(() =>
      expect(flashes('info')).toEqual([expect.stringContaining(`Not Implemented for ${kind.modify}`)]),
    );
    expect(PAGE.findModal()).toBeNull();
    expect(reasonOf(control('Edit parameter'))).toBe(`The emulator does not implement ${kind.modify}.`);
  });
});

// The editor is one for both kinds, so its controls are read on one of them.
describe('the value of a parameter', () => {
  const sentValues = () =>
    inputsOf(DB.modify).map((each) => [
      each['Parameters.Parameter.1.ParameterValue'],
      each['Parameters.Parameter.1.ApplyMethod'],
    ]);

  async function openFor(each: Param) {
    hold(DB, [group('app')], [each]);
    open(groupPath(DB));
    return openEditor(each.name);
  }

  it('keeps a current value and method the lists lack, each with why, until another is chosen', async () => {
    const dialog = await openFor({ ...STATEMENT, value: 'legacy', applyType: 'static', method: 'immediate' });
    expect(trigger(VALUE)).toHaveTextContent('legacy');
    expect(trigger(VALUE)).toHaveTextContent("Not in the emulator's list");
    const start = chosenMethod(dialog);
    expect(start).toBe(method(dialog, /^immediate/));
    await choose(VALUE, 'ddl');
    await expectListed(VALUE, [
      ['none', 'Send none as the parameter value.'],
      ['ddl', 'Send ddl as the parameter value.'],
      ['mod', 'Send mod as the parameter value.'],
      ['all', 'Send all as the parameter value.'],
    ]);
    await closeList(VALUE);
    save(dialog);
    expect(errorOf('Apply method')).toBe('Choose an apply method this parameter takes.');
    expect(inputsOf(DB.modify)).toEqual([]);
    fireEvent.click(method(dialog, /^Pending reboot/));
    expect(dialog.getAllByRole('radio')).toHaveLength(1);
    save(dialog);
    await expectSuccess('Parameter log_statement saved in app.');
    expect(sentValues()).toEqual([['ddl', 'pending-reboot']]);
  });

  it('joins the chosen members of a list, and sends an empty one only when it is chosen', async () => {
    let dialog = await openFor(CONNECTIONS);
    expect(text(formField(VALUE).findDescription()?.getElement())).toBe('No value returned.');
    await choose(VALUE, 'receipt');
    await choose(VALUE, 'receipt');
    expect(saveButton(dialog)).toHaveAttribute('aria-disabled', 'true');
    await choose(VALUE, 'receipt');
    await choose(VALUE, 'authorization');
    save(dialog);
    await expectSuccess('Parameter log_connections saved in app.');
    await waitFor(() => expect(rows()[0]?.[1]).toBe('receipt,authorization'));

    dialog = await openEditor('log_connections');
    await choose(VALUE, 'receipt');
    await choose(VALUE, 'authorization');
    save(dialog);
    expect(errorOf(VALUE)).toBe('Choose at least one value, or Empty string.');
    await choose(VALUE, 'all');
    await choose(VALUE, 'Empty string');
    const tokens = () =>
      createWrapper(field(VALUE))
        .findMultiselect()
        ?.findTokens()
        .map((token) => text(token.findLabel().getElement()));
    expect(tokens()).toEqual(['Empty string']);
    save(dialog);
    await waitFor(() => expect(rows()[0]?.[1]).toBe('Empty string'));
    expect(sentValues()).toEqual([
      ['receipt,authorization', 'pending-reboot'],
      ['', 'pending-reboot'],
    ]);
    await openEditor('log_connections');
    expect(tokens()).toEqual(['Empty string']);
    await choose(VALUE, 'all');
    expect(tokens()).toEqual(['all']);
  });

  it('sends a range or a formula exactly as entered, beside the returned constraint', async () => {
    let dialog = await openFor(MAXIMUM);
    const value = () => dialog.getByRole<HTMLInputElement>('textbox', { name: VALUE });
    expect(value()).toHaveValue('LEAST({DBInstanceClassMemory/9531392},5000)');
    expect(constraintOf(VALUE)).toBe('Data type: integer · Allowed values: 6-8388607');
    expect(dialog.getAllByRole('radio')).toHaveLength(1);
    expect(dialog.queryByRole('checkbox')).toBeNull();
    fireEvent.change(value(), { target: { value: '' } });
    save(dialog);
    expect(errorOf(VALUE)).toBe('Enter a value.');
    fireEvent.change(value(), { target: { value: ' {DBInstanceClassMemory/2} ' } });
    save(dialog);
    await expectSuccess('Parameter max_connections saved in app.');
    dialog = await openEditor('max_connections');
    fireEvent.change(value(), { target: { value: '-1' } });
    fireEvent.keyDown(value(), { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(sentValues()).toHaveLength(2));
    expect(sentValues()).toEqual([
      [' {DBInstanceClassMemory/2} ', 'pending-reboot'],
      ['-1', 'pending-reboot'],
    ]);
  });

  it('sends an unrestricted text empty only by its own choice', async () => {
    const dialog = await openFor(PATH);
    fireEvent.click(dialog.getByRole('checkbox', { name: /^Empty string/ }));
    expect(dialog.getByRole('textbox', { name: VALUE })).toBeDisabled();
    save(dialog);
    await expectSuccess('Parameter search_path saved in app.');
    expect(sentValues()).toEqual([['', 'pending-reboot']]);
  });
});
