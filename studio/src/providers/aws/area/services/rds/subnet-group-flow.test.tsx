import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import { usePagedChoices } from '../../components/use-paged-choices';
import AwsArea from '../../index';
import { subnetGroupChoices, useSubnetGroup } from './choices-queries';
import { restoreSubnetGroupChoices } from './db-restore-queries';
import { subnetsError } from './subnet-group-form';

// The DB subnet group flows of issue 581 inside the area's layout. The test plays the engine behind the page's `fetch`,
// for RDS and EC2 alike, so each case reads the whole request a screen sends.

const ENGINE = 'http://127.0.0.1:8581';
const EMULATOR = { endpoint: 'https://127.0.0.1:9581', port: 9581 };
const CONNECTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR },
};
const NOT_STARTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'emulator-unreachable', checkedAt: 0, emulator: EMULATOR, reason: 'not_started', message: '' },
};
const GROUPS = '/aws/rds/db-subnet-groups';
const CREATE_PATH = `${GROUPS}/create`;
const CREATE = 'Create DB subnet group';
const NAME = 'DB subnet group name';
const DESCRIPTION = 'Description';
const VPC = 'VPC';
const SUBNETS = 'Subnets';
const RULE = 'Choose subnets in at least two Availability Zones in one VPC.';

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
const EC2_ACTIONS = ['DescribeVpcs', 'DescribeSubnets'];

function response(action: string, answer: Answer): Response {
  const headers = { 'content-type': 'text/xml' };
  const ec2 = EC2_ACTIONS.includes(action);
  if (typeof answer !== 'string') {
    const { status, code, message } = answer;
    const error = `<Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error>`;
    const body = ec2 ? `<Response><Errors>${error}</Errors></Response>` : `<ErrorResponse>${error}</ErrorResponse>`;
    return new Response(body, { status, headers });
  }
  return new Response(
    ec2
      ? `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${answer}</${action}Response>`
      : `<${action}Response xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><${action}Result>${answer}</${action}Result></${action}Response>`,
    { headers },
  );
}

async function engineFetch(request: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const asked = request instanceof Request ? request : new Request(String(request), init);
  if (new URL(asked.url).pathname === '/__emuforge/session') {
    return new Response(JSON.stringify({ token: 'emuforge-test-token-581' }));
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
const arnOf = (name: string) => `arn:aws:rds:us-east-1:000000000000:subgrp:${name}`;

interface Group {
  name: string;
  description?: string;
  status?: string;
  vpc?: string;
  arn?: string;
  /** Each subnet with its zone. */
  subnets?: [string, string?][];
}

function group(name: string, changes: Partial<Group> = {}): Group {
  return {
    name,
    description: `${name} text`,
    status: 'Complete',
    vpc: 'vpc-app',
    arn: arnOf(name),
    subnets: [
      ['subnet-a', 'us-east-1a'],
      ['subnet-b', 'us-east-1b'],
    ],
    ...changes,
  };
}

const groupXml = ({ name, description, status, vpc, arn, subnets = [] }: Group) =>
  `<DBSubnetGroup>${tag('DBSubnetGroupName', name)}${tag('DBSubnetGroupDescription', description)}${tag('SubnetGroupStatus', status)}${tag('VpcId', vpc)}${tag('DBSubnetGroupArn', arn)}<Subnets>${subnets
    .map(
      ([id, zone]) =>
        `<Subnet>${tag('SubnetIdentifier', id)}${zone === undefined ? '' : `<SubnetAvailabilityZone>${tag('Name', zone)}</SubnetAvailabilityZone>`}</Subnet>`,
    )
    .join('')}</Subnets></DBSubnetGroup>`;
const groupsXml = (groups: readonly Group[], marker?: string) =>
  `<DBSubnetGroups>${groups.map(groupXml).join('')}</DBSubnetGroups>${tag('Marker', marker)}`;

const nameTag = (name: string | undefined) =>
  name === undefined ? '' : `<tagSet><item><key>Name</key><value>${name}</value></item></tagSet>`;

interface Vpc {
  id: string;
  cidr?: string;
  name?: string;
  isDefault?: boolean;
}
const vpcsXml = (vpcs: readonly Vpc[], token?: string) =>
  `<vpcSet>${vpcs
    .map(
      ({ id, cidr, name, isDefault = false }) =>
        `<item>${tag('vpcId', id)}${tag('cidrBlock', cidr)}<isDefault>${String(isDefault)}</isDefault>${nameTag(name)}</item>`,
    )
    .join('')}</vpcSet>${tag('nextToken', token)}`;

interface Subnet {
  id: string;
  zone: string;
  cidr?: string;
  name?: string;
}
const subnetsXml = (vpc: string, subnets: readonly Subnet[], token?: string) =>
  `<subnetSet>${subnets
    .map(
      ({ id, zone, cidr, name }) =>
        `<item>${tag('subnetId', id)}${tag('vpcId', vpc)}${tag('availabilityZone', zone)}${tag('cidrBlock', cidr)}${nameTag(name)}</item>`,
    )
    .join('')}</subnetSet>${tag('nextToken', token)}`;

const vpcAsked = (input: Input) => input['Filter.1.Value.1'] ?? '';

const APP_SUBNETS: Subnet[] = [
  { id: 'subnet-a', zone: 'us-east-1a', cidr: '10.0.1.0/24', name: 'app one' },
  { id: 'subnet-b', zone: 'us-east-1b', cidr: '10.0.2.0/24' },
  { id: 'subnet-c', zone: 'us-east-1a', cidr: '10.0.3.0/24' },
];
const PEER_SUBNETS: Subnet[] = [{ id: 'subnet-p', zone: 'us-east-1a', cidr: '10.1.1.0/24' }];

/** Every read answered from `groups`, two VPCs and their subnets; a creation lowers the name, as the emulator does. */
function hold(...groups: Group[]) {
  const held = { groups };
  handlers.set('DescribeDBSubnetGroups', () => groupsXml(held.groups));
  handlers.set('DescribeVpcs', () =>
    vpcsXml([
      { id: 'vpc-app', cidr: '10.0.0.0/16', name: 'app' },
      { id: 'vpc-peer', cidr: '10.1.0.0/16' },
    ]),
  );
  handlers.set('DescribeSubnets', (input) =>
    subnetsXml(vpcAsked(input), vpcAsked(input) === 'vpc-app' ? APP_SUBNETS : PEER_SUBNETS),
  );
  handlers.set('CreateDBSubnetGroup', ({ DBSubnetGroupName = '' }) => {
    const made = group(DBSubnetGroupName.toLowerCase());
    held.groups = [...held.groups, made];
    return groupXml(made);
  });
  handlers.set('DeleteDBSubnetGroup', ({ DBSubnetGroupName }) => {
    held.groups = held.groups.filter(({ name }) => name !== DBSubnetGroupName);
    return '';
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

/** The other forms' reads of DB subnet groups, held open beside the routed page. */
function OtherForms() {
  const create = usePagedChoices(subnetGroupChoices(ENGINE), true, '');
  const restore = usePagedChoices(restoreSubnetGroupChoices(ENGINE), true, '');
  const lookup = useSubnetGroup(ENGINE, 'app-net');
  const names = (choices: readonly { name: string }[] | undefined) => choices?.map(({ name }) => name).join(', ');
  return (
    <>
      <output aria-label="Create choices">{names(create.choices)}</output>
      <output aria-label="Restore choices">{names(restore.choices)}</output>
      <output aria-label="Lookup">{lookup.data === null ? 'none' : lookup.data?.name}</output>
    </>
  );
}

function open(path: string, otherForms = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {otherForms && <OtherForms />}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The body cell of the page's table at `row` and `column`, both from 0, its selection control left out. */
const cell = (row: number, column: number) => PAGE.findTable()?.findBodyCell(row + 1, column + 2) ?? null;
const columnHeaders = () =>
  (PAGE.findTable()?.findColumnHeaders() ?? []).slice(1).map((header) => text(header.getElement()));

/** What each row of the page's table shows, its selection control left out. */
function rows(): string[][] {
  const columns = columnHeaders();
  return (PAGE.findTable()?.findRows() ?? []).map((_, row) =>
    columns.map((_header, column) => text(cell(row, column)?.getElement())),
  );
}

/** The subnets of the group at `row`, opened in place. */
function subnetsOf(row: number) {
  const found = cell(row, 3)?.findExpandableSection();
  if (!found) throw new Error(`Row ${String(row)} has no subnets to open.`);
  return found;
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
const crumbs = () => PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? [];

/** The area's notice, an alert above the page. */
async function expectNotice() {
  await waitFor(() =>
    expect(text(PAGE.findAlert()?.findHeader()?.getElement())).toBe(
      'These DB subnet groups are in your local emulator',
    ),
  );
}

// The dialogs.

function modal() {
  const found = PAGE.findModal();
  if (found === null) throw new Error('No dialog is open.');
  return found;
}

const dialogOf = async () => within(await waitFor(() => modal().getElement()));
const expectNoDialog = () => waitFor(() => expect(PAGE.findModal()).toBeNull());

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
/** The key field of the tag at `row`, from 1. */
const tagKey = (row: number) => PAGE.findAttributeEditor()?.findRow(row)?.findField(1);
const tagKeyErrorOf = (row: number) => text(tagKey(row)?.findError()?.getElement());

/** The failure of a refused creation, inside the form. */
const refusal = () => PAGE.findForm()?.findContent()?.findAlert();

function selectOf(label: string) {
  const root = createWrapper(field(label));
  const found = label === SUBNETS ? root.findMultiselect() : root.findSelect();
  if (found === null) throw new Error(`Missing select ${label}.`);
  return found;
}

const trigger = (label: string) => selectOf(label).findTrigger().getElement() as HTMLButtonElement;
const isOpen = (label: string) => trigger(label).getAttribute('aria-expanded') === 'true';

async function openList(label: string) {
  await waitFor(() => expect(trigger(label).disabled).toBe(false));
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

async function loadMore(label: string) {
  fireEvent.click(await within(dropdown(label).getElement()).findByRole('button', { name: 'Load more' }));
}

const chosen = () =>
  createWrapper(field(SUBNETS))
    .findMultiselect()
    ?.findTokens()
    .map((token) => text(token.findLabel().getElement())) ?? [];

const input = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const submitButton = () => screen.getByRole('button', { name: /^(Create DB subnet group|Creating DB subnet group)/ });
const submit = () => fireEvent.click(submitButton());
const cancel = () => fireEvent.click(control('Cancel'));

async function openForm(otherForms = false) {
  const router = open(CREATE_PATH, otherForms);
  await screen.findByRole('textbox', { name: NAME });
  return router;
}

/** Fills the form with a two-zone pair of `vpc-app`. */
async function fill(name = 'App-Net') {
  enter(NAME, name);
  enter(DESCRIPTION, 'For the app');
  await choose(VPC, 'vpc-app');
  await choose(SUBNETS, 'subnet-a');
  await choose(SUBNETS, 'subnet-b');
}

function addTag(index: number, key: string, value: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  const change = (label: RegExp, next: string) =>
    fireEvent.change(screen.getAllByRole('textbox', { name: label })[index] as HTMLElement, {
      target: { value: next },
    });
  change(/^Key/, key);
  change(/^Value/, value);
}

const FILLED = {
  DBSubnetGroupName: 'App-Net',
  DBSubnetGroupDescription: 'For the app',
  'SubnetIds.SubnetIdentifier.1': 'subnet-a',
  'SubnetIds.SubnetIdentifier.2': 'subnet-b',
};

// ---------------------------------------------------------------------------------------------------------------

describe('the DB subnet group list', () => {
  it('pages every group on the service marker, opens each subnet with its zone and starts over on Refresh', async () => {
    handlers.set('DescribeDBSubnetGroups', ({ Marker }) =>
      Marker === undefined
        ? groupsXml(
            [
              group('default', { description: 'default', vpc: 'vpc-default', subnets: [['subnet-d', 'us-east-1f']] }),
              group('from-terraform', {
                subnets: [
                  ['subnet-a', 'us-east-1a'],
                  ['subnet-b', 'us-east-1b'],
                  ['subnet-b', 'us-east-1b'],
                ],
              }),
            ],
            'page-2',
          )
        : groupsXml([{ name: 'bare' }]),
    );
    open(GROUPS);
    await expectNames(['default', 'from-terraform']);
    expect(columnHeaders()).toEqual([NAME, 'Status', 'VPC', 'Subnets', 'Description', 'ARN']);
    const cells = (row: number) => rows()[row] as string[];
    expect([...cells(0).slice(0, 3), ...cells(0).slice(4)]).toEqual([
      'default',
      'Complete',
      'vpc-default',
      'default',
      arnOf('default'),
    ]);
    expect(cells(1)[2]).toBe('vpc-app');

    const members = subnetsOf(1);
    expect(members.findExpandButton().getElement()).toHaveAccessibleName('3 subnets in 2 zones, from-terraform');
    expect(members.findExpandedContent()).toBeNull();
    fireEvent.click(members.findExpandButton().getElement());
    expect(text(members.findExpandedContent()?.getElement())).toBe(
      'subnet-a us-east-1asubnet-b us-east-1bsubnet-b us-east-1b',
    );
    expect(subnetsOf(0).findExpandButton().getElement()).toHaveAccessibleName('1 subnet in 1 zone, default');
    expect(inputsOf('DescribeDBSubnetGroups')).toEqual([{ MaxRecords: '20' }]);

    fireEvent.click(screen.getByRole('radio', { name: 'default' }));
    fireEvent.click(PAGE.findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await waitFor(() => expect(rows()).toEqual([['bare', '-', '-', '-', '-', '-']]));
    expect(inputsOf('DescribeDBSubnetGroups').at(-1)).toEqual({ MaxRecords: '20', Marker: 'page-2' });
    expect(reasonOf(control('Delete'))).toBe('Select one DB subnet group.');

    fireEvent.click(control('Refresh'));
    await expectNames(['default', 'from-terraform']);
    expect(inputsOf('DescribeDBSubnetGroups').at(-1)).toEqual({ MaxRecords: '20' });
    expect(PAGE.findPagination()?.findCurrentPage().getElement()).toHaveTextContent('1');
  });

  it('deletes the selected group by its exact typed name, and every list of groups follows', async () => {
    hold(group('app-net'), group('kept'));
    open(GROUPS, true);
    await waitFor(() => {
      expect(screen.getByLabelText('Create choices')).toHaveTextContent('app-net, kept');
      expect(screen.getByLabelText('Restore choices')).toHaveTextContent('app-net, kept');
      expect(screen.getByLabelText('Lookup')).toHaveTextContent('app-net');
    });
    let dialog = await openDelete('app-net');
    expect(modal().findContent().getElement()).toHaveTextContent(
      'Delete DB subnet group app-net? This cannot be undone.',
    );
    confirm(dialog, 'app-net', 'App-Net');
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await expectNoDialog();
    expect(inputsOf('DeleteDBSubnetGroup')).toEqual([]);

    dialog = await openDelete('app-net');
    confirm(dialog, 'app-net');
    await expectSuccess('DB subnet group app-net deleted.');
    expect(inputsOf('DeleteDBSubnetGroup')).toEqual([{ DBSubnetGroupName: 'app-net' }]);
    await expectNames(['kept']);
    await waitFor(() => {
      expect(screen.getByLabelText('Create choices')).toHaveTextContent(/^kept$/);
      expect(screen.getByLabelText('Restore choices')).toHaveTextContent(/^kept$/);
      expect(screen.getByLabelText('Lookup')).toHaveTextContent('none');
    });
  });

  it.each([
    ['the default group', 'default', 'InvalidParameterValue', 'The default group cannot be deleted.'],
    ['a group in use', 'app-net', 'InvalidDBSubnetGroupStateFault', 'app-net is used by app-db.'],
    ['a group of a deleting instance', 'app-net', 'InvalidDBSubnetGroupStateFault', 'app-db is still deleting.'],
  ])('keeps %s with the reason of its refusal', async (_, name, code, message) => {
    hold(group(name));
    handlers.set('DeleteDBSubnetGroup', () => refused(code, message));
    open(GROUPS);
    const dialog = await openDelete(name);
    const reads = inputsOf('DescribeDBSubnetGroups').length;
    confirm(dialog, name);
    await waitFor(() =>
      expect(modal().findContent().findAlert()?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`),
    );
    await waitFor(() => expect(inputsOf('DescribeDBSubnetGroups').length).toBeGreaterThan(reads));
    expect(names()).toEqual([name]);
    expect(dialog.getByRole('textbox', { name: confirmLabel(name) })).toHaveValue(name);
    expect(flashes('success')).toEqual([]);
  });

  it('keeps the success and the row gone when the choices answer first and an older list read last', async () => {
    const held = hold(group('app-net'), group('kept'));
    open(GROUPS, true);
    await expectNames(['app-net', 'kept']);
    await waitFor(() => expect(screen.getByLabelText('Lookup')).toHaveTextContent('app-net'));
    const stale = groupsXml(held.groups);
    const removal = later();
    const older = later();
    handlers.set('DeleteDBSubnetGroup', () => removal.answer);
    const dialog = await openDelete('app-net');
    // A list read that starts before the answer and holds the group.
    handlers.set('DescribeDBSubnetGroups', () => older.answer);
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(names()).toEqual([]));
    confirm(dialog, 'app-net');
    await waitFor(() => expect(inputsOf('DeleteDBSubnetGroup')).toHaveLength(1));

    const list = later();
    handlers.set('DescribeDBSubnetGroups', ({ MaxRecords }) =>
      MaxRecords === '20' ? list.answer : groupsXml([group('kept')]),
    );
    await act(async () => removal.give(''));
    await expectSuccess('DB subnet group app-net deleted.');
    await waitFor(() => expect(screen.getByLabelText('Create choices')).toHaveTextContent(/^kept$/));
    await act(async () => list.give(groupsXml([group('kept')])));
    await expectNames(['kept']);
    await act(async () => older.give(stale));
    expect(names()).toEqual(['kept']);
    expect(flashes('success')).toEqual(['DB subnet group app-net deleted.']);
  });

  it('says a delete succeeded when the list cannot be read after it, until a retry reads it', async () => {
    hold(group('app-net'));
    handlers.set('DeleteDBSubnetGroup', () => {
      handlers.set('DescribeDBSubnetGroups', () => refused('InternalFailure', 'broke'));
      return '';
    });
    open(GROUPS);
    confirm(await openDelete('app-net'), 'app-net');
    const guidance = 'DeleteDBSubnetGroup succeeded. Could not refresh DB subnet groups.';
    await expectEmptySlot('InternalFailure: broke', guidance);
    expect(flashes('success')).toEqual(['DB subnet group app-net deleted.']);
    hold(group('kept'));
    fireEvent.click(retry());
    await expectNames(['kept']);
    // The read settled the deletion: a later failure is the read's alone.
    handlers.set('DescribeDBSubnetGroups', () => refused('InternalFailure', 'broke again'));
    await press('Refresh');
    await expectEmptySlot('InternalFailure: broke again');
    expect(emptySlot()).not.toHaveTextContent(guidance);
  });
});

describe('the choices of a new DB subnet group', () => {
  it('pages the VPCs, then the subnets of the chosen one, each with what tells it apart', async () => {
    hold();
    handlers.set('DescribeVpcs', ({ NextToken }) =>
      NextToken === undefined
        ? vpcsXml([{ id: 'vpc-app', cidr: '10.0.0.0/16', name: 'app' }], 'vpcs-2')
        : vpcsXml([{ id: 'vpc-default', cidr: '172.31.0.0/16', isDefault: true }]),
    );
    handlers.set('DescribeSubnets', ({ NextToken, ...asked }) =>
      NextToken === undefined
        ? subnetsXml(vpcAsked(asked), APP_SUBNETS.slice(0, 1), 'subnets-2')
        : subnetsXml(vpcAsked(asked), APP_SUBNETS.slice(1, 2)),
    );
    await openForm();
    expect(constraintOf(SUBNETS)).toBe(RULE);
    expect(trigger(SUBNETS)).toBeDisabled();
    expect(trigger(SUBNETS)).toHaveTextContent('Choose a VPC first');
    expect(sent).toEqual([]);

    await expectListed(VPC, [['vpc-app', 'app · 10.0.0.0/16']]);
    await loadMore(VPC);
    await expectListed(VPC, [
      ['vpc-app', 'app · 10.0.0.0/16'],
      ['vpc-default', '172.31.0.0/16'],
    ]);
    expect(
      dropdown(VPC)
        .findOptions()
        .map((option) => (option.findTags() ?? []).map((each) => text(each.getElement()))),
    ).toEqual([[], ['Default VPC']]);
    expect(inputsOf('DescribeVpcs')).toEqual([{ MaxResults: '50' }, { MaxResults: '50', NextToken: 'vpcs-2' }]);
    expect(inputsOf('DescribeSubnets')).toEqual([]);

    await choose(VPC, 'vpc-app');
    await expectListed(SUBNETS, [['subnet-a', 'app one · us-east-1a · 10.0.1.0/24']]);
    await loadMore(SUBNETS);
    await expectListed(SUBNETS, [
      ['subnet-a', 'app one · us-east-1a · 10.0.1.0/24'],
      ['subnet-b', 'us-east-1b · 10.0.2.0/24'],
    ]);
    const scoped = { MaxResults: '50', 'Filter.1.Name': 'vpc-id', 'Filter.1.Value.1': 'vpc-app' };
    expect(inputsOf('DescribeSubnets')).toEqual([scoped, { ...scoped, NextToken: 'subnets-2' }]);
  });

  it.each([
    ['VPCs', VPC, 'DescribeVpcs', vpcsXml([]), 'No VPCs found.'],
    ['subnets', SUBNETS, 'DescribeSubnets', subnetsXml('vpc-app', []), 'No subnets found in this VPC.'],
  ])('tells no %s, a failed read and an unsupported one apart', async (things, label, operation, none, empty) => {
    hold();
    await openForm();
    if (label === SUBNETS) await choose(VPC, 'vpc-app');
    for (const [answer, words] of [
      [none, empty],
      [refused('InternalFailure', 'broke'), `The ${things} could not be loaded: InternalFailure: broke`],
      [
        refused('NotImplemented', '', 501),
        `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${operation}.`,
      ],
      [refused('AccessDenied', 'not allowed', 403), `Access denied. ${operation} was refused: not allowed`],
    ] as const) {
      handlers.set(operation, () => answer);
      await openList(label);
      await waitFor(() => expect(text(dropdown(label).getElement())).toContain(words));
      await closeList(label);
    }
  });

  it('reads again on every opening, and drops what the emulator no longer holds', async () => {
    hold();
    await openForm();
    await choose(VPC, 'vpc-app');
    await choose(SUBNETS, 'subnet-a');
    await choose(SUBNETS, 'subnet-b');
    handlers.set('DescribeSubnets', () =>
      subnetsXml('vpc-app', [
        { id: 'subnet-b', zone: 'us-east-1b' },
        { id: 'subnet-new', zone: 'us-east-1c' },
      ]),
    );
    await expectListed(SUBNETS, [
      ['subnet-b', 'us-east-1b'],
      ['subnet-new', 'us-east-1c'],
    ]);
    await waitFor(() => expect(chosen()).toEqual(['subnet-b']));
    expect(warningOf(SUBNETS)).toBe("subnet-a is no longer in the emulator's list.");
    await closeList(SUBNETS);

    handlers.set('DescribeVpcs', () => vpcsXml([{ id: 'vpc-new' }]));
    await expectListed(VPC, [['vpc-new', '']]);
    await waitFor(() => expect(trigger(VPC)).not.toHaveTextContent('vpc-app'));
    expect(warningOf(VPC)).toBe("vpc-app is no longer in the emulator's list.");
    expect(chosen()).toEqual([]);
    expect(trigger(SUBNETS)).toBeDisabled();
  });

  it('clears the subnets of another VPC and ignores what was still being read for it', async () => {
    hold();
    await openForm();
    await choose(VPC, 'vpc-app');
    await choose(SUBNETS, 'subnet-a');
    await choose(VPC, 'vpc-app');
    expect(chosen()).toEqual(['subnet-a']);

    const late = later();
    handlers.set('DescribeSubnets', (asked) =>
      vpcAsked(asked) === 'vpc-app' ? late.answer : subnetsXml('vpc-peer', PEER_SUBNETS),
    );
    const reads = inputsOf('DescribeSubnets').length;
    await openList(SUBNETS);
    await waitFor(() => expect(inputsOf('DescribeSubnets').length).toBeGreaterThan(reads));
    await choose(VPC, 'vpc-peer');
    expect(chosen()).toEqual([]);
    await closeList(SUBNETS);
    await expectListed(SUBNETS, [['subnet-p', 'us-east-1a · 10.1.1.0/24']]);
    await act(async () => late.give(subnetsXml('vpc-app', APP_SUBNETS)));
    expect(listed(SUBNETS)).toEqual([['subnet-p', 'us-east-1a · 10.1.1.0/24']]);
    expect(chosen()).toEqual([]);
  });
});

describe('creating a DB subnet group', () => {
  it('blocks what is missing, field by field, and a subnet chosen twice', async () => {
    hold();
    await openForm();
    submit();
    expect(errorOf(NAME)).toBe('Enter a value for DB subnet group name.');
    expect(errorOf(DESCRIPTION)).toBe('Enter a value for Description.');
    expect(errorOf(VPC)).toBe('Choose a VPC.');
    expect(errorOf(SUBNETS)).toBe('');
    expect(input(NAME)).toHaveFocus();
    enter(NAME, 'app-net');
    submit();
    expect(input(DESCRIPTION)).toHaveFocus();
    enter(DESCRIPTION, 'For the app');
    submit();
    expect(trigger(VPC)).toHaveFocus();
    await choose(VPC, 'vpc-app');
    submit();
    expect(trigger(SUBNETS)).toHaveFocus();
    expect(errorOf(SUBNETS)).toBe('Choose subnets in at least two Availability Zones.');
    await choose(SUBNETS, 'subnet-a');
    await choose(SUBNETS, 'subnet-c');
    submit();
    expect(errorOf(SUBNETS)).toBe('Every chosen subnet is in us-east-1a. Choose one in another Availability Zone.');
    await choose(SUBNETS, 'subnet-b');
    addTag(0, 'team', 'studio');
    addTag(1, '', 'orphan');
    submit();
    expect(tagKeyErrorOf(1)).toBe('');
    expect(tagKeyErrorOf(2)).toBe('Enter a key.');
    const second = () => tagKey(2)?.findControl()?.findInput()?.findNativeInput().getElement() as HTMLElement;
    expect(second()).toHaveFocus();
    fireEvent.change(second(), { target: { value: 'team' } });
    expect(tagKeyErrorOf(2)).toBe('This key is already used.');
    submit();
    expect(inputsOf('CreateDBSubnetGroup')).toEqual([]);

    const [a, b] = [
      { id: 'subnet-a', zone: 'us-east-1a' },
      { id: 'subnet-b', zone: 'us-east-1b' },
    ];
    expect(subnetsError([a, b, a])).toBe('Choose each subnet only once.');
    expect(subnetsError([a, b])).toBeUndefined();
  });

  it('sends the exact name, the distinct subnets and the checked tags in order, and never the VPC', async () => {
    hold();
    const router = await openForm();
    await fill('My App.net_1');
    // A subnet chosen a second time is taken out, never sent twice.
    await choose(SUBNETS, 'subnet-a');
    expect(chosen()).toEqual(['subnet-b']);
    await choose(SUBNETS, 'subnet-a');
    addTag(0, 'team', 'studio');
    addTag(1, 'Alpha', '');
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(GROUPS));
    expect(inputsOf('CreateDBSubnetGroup')).toEqual([
      {
        DBSubnetGroupName: 'My App.net_1',
        DBSubnetGroupDescription: 'For the app',
        'SubnetIds.SubnetIdentifier.1': 'subnet-b',
        'SubnetIds.SubnetIdentifier.2': 'subnet-a',
        'Tags.Tag.1.Key': 'team',
        'Tags.Tag.1.Value': 'studio',
        'Tags.Tag.2.Key': 'Alpha',
        'Tags.Tag.2.Value': '',
      },
    ]);
  });

  it.each([
    ['a duplicate name', 'DBSubnetGroupAlreadyExists', 'DB subnet group app-net already exists.'],
    ['an invalid subnet', 'InvalidParameterValue', 'subnet-a does not exist.'],
  ])('keeps the form of %s refused, to send again', async (_, code, message) => {
    hold();
    const accept = handlers.get('CreateDBSubnetGroup') as Handler;
    handlers.set('CreateDBSubnetGroup', () => refused(code, message));
    const router = await openForm();
    await fill();
    submit();
    await waitFor(() => expect(refusal()?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`));
    expect(text(refusal()?.findHeader()?.getElement())).toBe('Create DB subnet group App-Net failed');
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    expect(flashes('success')).toEqual([]);
    expect(input(NAME)).toHaveValue('App-Net');
    expect(input(DESCRIPTION)).toHaveValue('For the app');
    expect(trigger(VPC)).toHaveTextContent('vpc-app');
    expect(chosen()).toEqual(['subnet-a', 'subnet-b']);

    handlers.set('CreateDBSubnetGroup', accept);
    submit();
    await expectSuccess('DB subnet group app-net created.');
    expect(inputsOf('CreateDBSubnetGroup')).toEqual([FILLED, FILLED]);
  });

  it('names the group as the emulator does, in a list and choices read again, the choices first', async () => {
    const held = hold(group('earlier'));
    const router = await openForm(true);
    await waitFor(() => expect(screen.getByLabelText('Create choices')).toHaveTextContent(/^earlier$/));
    await fill();
    const list = later();
    handlers.set('DescribeDBSubnetGroups', ({ MaxRecords }) =>
      MaxRecords === '20' ? list.answer : groupsXml(held.groups),
    );
    submit();
    await waitFor(() => expect(router.state.location.pathname).toBe(GROUPS));
    await waitFor(() => expect(screen.getByLabelText('Create choices')).toHaveTextContent('app-net, earlier'));
    await waitFor(() => expect(screen.getByLabelText('Lookup')).toHaveTextContent('app-net'));
    await expectSuccess('DB subnet group app-net created.');
    expect(names()).toEqual([]);
    await act(async () => list.give(groupsXml(held.groups)));
    await expectNames(['earlier', 'app-net']);
    await waitFor(() => expect(screen.getByLabelText('Restore choices')).toHaveTextContent('earlier, app-net'));
    expect(flashes('success')).toEqual(['DB subnet group app-net created.']);
  });

  it('keeps the result apart from a list that cannot be read after it', async () => {
    const held = hold();
    await openForm();
    await fill();
    handlers.set('DescribeDBSubnetGroups', () => refused('InternalFailure', 'broke'));
    submit();
    const guidance = 'CreateDBSubnetGroup succeeded. Could not refresh DB subnet groups.';
    await expectEmptySlot('InternalFailure: broke', guidance);
    expect(flashes('success')).toEqual(['DB subnet group app-net created.']);
    handlers.set('DescribeDBSubnetGroups', () => groupsXml(held.groups));
    fireEvent.click(retry());
    await expectNames(['app-net']);
  });

  it.each([
    ['no group', ''],
    ['a group without a name', groupXml({ name: '', description: 'For the app' })],
  ])(
    'an accepted creation answered with %s says the name is missing and never takes the entered one',
    async (_, answer) => {
      hold(group('earlier'));
      const router = await openForm(true);
      await waitFor(() => expect(screen.getByLabelText('Create choices')).toHaveTextContent(/^earlier$/));
      await fill('Entered');
      const list = later();
      handlers.set('CreateDBSubnetGroup', () => {
        handlers.set('DescribeDBSubnetGroups', ({ MaxRecords }) =>
          MaxRecords === '20' ? list.answer : groupsXml([group('as-held'), group('earlier')]),
        );
        return answer;
      });
      submit();
      await expectSuccess('DB subnet group created.');
      expect(flashes('info')).toEqual(['The emulator did not return the name of the new DB subnet group.']);
      expect(router.state.location.pathname).toBe(GROUPS);
      await waitFor(() => expect(screen.getByLabelText('Create choices')).toHaveTextContent('as-held, earlier'));

      await act(async () => list.give(refused('InternalFailure', 'broke')));
      await expectEmptySlot(
        'InternalFailure: broke',
        'CreateDBSubnetGroup succeeded. Could not refresh DB subnet groups.',
      );
      handlers.set('DescribeDBSubnetGroups', () => groupsXml([group('as-held'), group('earlier')]));
      fireEvent.click(retry());
      await expectNames(['as-held', 'earlier']);
      expect(flashes('success')).toEqual(['DB subnet group created.']);
      expect(document.body).not.toHaveTextContent(/entered/i);
      expect(inputsOf('CreateDBSubnetGroup')).toHaveLength(1);
    },
  );
});

describe('the surfaces', () => {
  it('the list has its notice, title, entry, crumbs and links', async () => {
    const read = later();
    handlers.set('DescribeDBSubnetGroups', () => read.answer);
    const router = open(GROUPS);
    await expectNotice();
    expect(text(PAGE.findTable()?.findLoadingText()?.getElement())).toBe('Loading DB subnet groups');
    const title = PAGE.findTable()?.findHeaderSlot()?.findHeader()?.findHeadingText().getElement();
    expect(text(title)).toBe('DB subnet groups');
    expect(title?.closest('h1')).not.toBeNull();
    expect(
      crumbs()
        .map((crumb) => text(crumb.getElement()))
        .slice(-2),
    ).toEqual(['RDS', 'DB subnet groups']);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', GROUPS);
    await act(async () => read.give(groupsXml([])));
    await expectEmptySlot('No DB subnet groups found.');
    fireEvent.click(within(emptySlot()).getByRole('link', { name: CREATE }));
    await waitFor(() => expect(router.state.location.pathname).toBe(CREATE_PATH));
  });

  it('the create form has its notice, title, entry, crumbs and link back', async () => {
    hold();
    await openForm();
    await expectNotice();
    const title = PAGE.findAllHeaders()
      .map((header) => header.findHeadingText().getElement())
      .find((heading) => text(heading) === CREATE);
    expect(title?.closest('h1')).not.toBeNull();
    expect(title).toBeDefined();
    expect(
      crumbs()
        .map((crumb) => text(crumb.getElement()))
        .slice(-3),
    ).toEqual(['RDS', 'DB subnet groups', CREATE]);
    expect(crumbs().at(-2)?.getElement()).toHaveAttribute('href', GROUPS);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', GROUPS);
  });

  it.each([
    [
      'access',
      refused('AccessDenied', 'not allowed', 403),
      ['Access denied', 'DescribeDBSubnetGroups was refused: not allowed'],
    ],
    [
      'the emulator',
      refused('EmulatorUnavailable', 'refused to connect', 502),
      ['The emulator did not answer', 'refused to connect'],
    ],
    [
      'the service',
      refused('InternalFailure', 'broke'),
      ['Could not load DB subnet groups.', 'InternalFailure: broke'],
    ],
  ])('a list failure of %s has its own words and a retry', async (_, failure, words) => {
    handlers.set('DescribeDBSubnetGroups', () => failure);
    open(GROUPS);
    await expectEmptySlot(...words);
    const reads = inputsOf('DescribeDBSubnetGroups').length;
    fireEvent.click(retry());
    await waitFor(() => expect(inputsOf('DescribeDBSubnetGroups').length).toBeGreaterThan(reads));
    await expectEmptySlot(...words);
    expect(isDisabled(control('Refresh'))).toBe(false);
    hold(group('back'));
    fireEvent.click(retry());
    await expectNames(['back']);
  });

  it('an unsupported read is named, and every control that would send it again stays, unavailable', async () => {
    handlers.set('DescribeDBSubnetGroups', ({ Marker }) =>
      Marker === undefined ? groupsXml([group('app-net')], 'page-2') : refused('NotImplemented', '', 501),
    );
    const router = open(GROUPS);
    await expectNames(['app-net']);
    fireEvent.click(PAGE.findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectEmptySlot('Not implemented by the emulator', '501 Not Implemented for DescribeDBSubnetGroups');
    const reads = inputsOf('DescribeDBSubnetGroups').length;
    const previous = PAGE.findPagination()?.findPreviousPageButton().getElement() as HTMLElement;
    expect(isDisabled(previous)).toBe(true);
    for (const again of [retry(), control('Refresh')]) {
      expect(isDisabled(again)).toBe(true);
      expect(reasonOf(again)).toBe('The emulator does not implement DescribeDBSubnetGroups.');
    }
    for (const again of [retry(), control('Refresh'), previous]) await act(async () => fireEvent.click(again));
    expect(PAGE.findTable()?.findLoadingText()).toBeNull();
    expect(inputsOf('DescribeDBSubnetGroups')).toHaveLength(reads);
    // Creating a group is another operation, and stays available.
    fireEvent.click(control(CREATE));
    await waitFor(() => expect(router.state.location.pathname).toBe(CREATE_PATH));
  });

  it('an unsupported read after an accepted creation keeps the result apart from it', async () => {
    hold();
    await openForm();
    await fill();
    handlers.set('DescribeDBSubnetGroups', () => refused('NotImplemented', '', 501));
    submit();
    await expectEmptySlot(
      '501 Not Implemented for DescribeDBSubnetGroups',
      'CreateDBSubnetGroup succeeded. Could not refresh DB subnet groups.',
    );
    expect(isDisabled(retry())).toBe(true);
    expect(flashes('success')).toEqual(['DB subnet group app-net created.']);
  });

  it('an engine that does not answer and an emulator that is not started have different words', async () => {
    handlers.set('DescribeDBSubnetGroups', () => Promise.reject(new TypeError('Failed to fetch')));
    const router = open(GROUPS);
    await expectEmptySlot(`The EmuForge engine at ${ENGINE} did not answer`);
    connection = NOT_STARTED;
    await act(() => router.navigate(CREATE_PATH));
    await act(() => router.navigate(GROUPS));
    await expectEmptySlot('Not started on port 9581');
    expect(within(emptySlot()).getByRole('link', { name: 'Connection status' })).toBeInTheDocument();
  });

  it('an unsupported DeleteDBSubnetGroup is named and its control stays, unavailable', async () => {
    hold(group('app-net'));
    handlers.set('DeleteDBSubnetGroup', () => refused('NotImplemented', '', 501));
    open(GROUPS);
    confirm(await openDelete('app-net'), 'app-net');
    await waitFor(() =>
      expect(flashes('info')).toEqual([expect.stringContaining('Not Implemented for DeleteDBSubnetGroup')]),
    );
    expect(PAGE.findModal()).toBeNull();
    expect(reasonOf(control('Delete'))).toBe('The emulator does not implement DeleteDBSubnetGroup.');
    expect(names()).toEqual(['app-net']);
  });

  it('an unsupported CreateDBSubnetGroup is named and its control stays, unavailable', async () => {
    hold();
    handlers.set('CreateDBSubnetGroup', () => refused('NotImplemented', '', 501));
    await openForm();
    await fill();
    submit();
    await waitFor(() =>
      expect(refusal()?.findContent().getElement()).toHaveTextContent('501 Not Implemented for CreateDBSubnetGroup.'),
    );
    expect(isDisabled(submitButton())).toBe(true);
    submit();
    expect(inputsOf('CreateDBSubnetGroup')).toHaveLength(1);
    expect(input(NAME)).toHaveValue('App-Net');
  });
});

describe('a write in flight', () => {
  it('CreateDBSubnetGroup is sent once and says so only when it is accepted', async () => {
    hold();
    const write = later();
    handlers.set('CreateDBSubnetGroup', () => write.answer);
    const router = await openForm();
    await fill();
    submit();
    await waitFor(() => expect(inputsOf('CreateDBSubnetGroup')).toEqual([FILLED]));
    submit();
    // The button is held while the creation is in flight, so the form itself is submitted again, as Enter in it does.
    const { form } = input(NAME);
    const resubmitted = vi.fn();
    form?.addEventListener('submit', resubmitted);
    await act(async () => form?.requestSubmit());
    expect(resubmitted).toHaveBeenCalledOnce();
    expect(flashes('success')).toEqual([]);
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    await act(async () => write.give(groupXml(group('app-net'))));
    await expectSuccess('DB subnet group app-net created.');
    expect(inputsOf('CreateDBSubnetGroup')).toHaveLength(1);
  });

  it('DeleteDBSubnetGroup is sent once and says so only when it is accepted', async () => {
    hold(group('app-net'));
    const write = later();
    handlers.set('DeleteDBSubnetGroup', () => write.answer);
    open(GROUPS);
    const dialog = await openDelete('app-net');
    confirm(dialog, 'app-net');
    await waitFor(() => expect(inputsOf('DeleteDBSubnetGroup')).toHaveLength(1));
    const typed = dialog.getByRole('textbox', { name: confirmLabel('app-net') });
    fireEvent.keyDown(typed, { key: 'Enter', keyCode: 13 });
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(PAGE.findModal()).not.toBeNull();
    expect(flashes('success')).toEqual([]);
    await act(async () => write.give(''));
    await expectSuccess('DB subnet group app-net deleted.');
    expect(inputsOf('DeleteDBSubnetGroup')).toHaveLength(1);
  });
});

describe('Cancel', () => {
  it.each([
    ['clean', () => undefined],
    [
      'reverted',
      () => {
        enter(NAME, 'app-net');
        enter(DESCRIPTION, 'For the app');
        addTag(0, 'team', '');
        enter(NAME, '');
        enter(DESCRIPTION, '');
        fireEvent.click(screen.getByRole('button', { name: 'Remove tag 1' }));
      },
    ],
  ])('leaves a %s form at once', async (_, edit) => {
    hold();
    const router = await openForm();
    edit();
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(GROUPS));
    expect(PAGE.findModal()).toBeNull();
  });

  it('asks before it discards, and sends nothing', async () => {
    hold();
    const router = await openForm();
    await choose(VPC, 'vpc-app');
    const dialog = async () => {
      cancel();
      const opened = await dialogOf();
      expect(text(modal().findHeader().getElement())).toBe('Discard what you entered?');
      return opened;
    };
    fireEvent.click((await dialog()).getByRole('button', { name: 'Keep editing' }));
    await expectNoDialog();
    await dialog();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await expectNoDialog();
    expect(router.state.location.pathname).toBe(CREATE_PATH);
    expect(trigger(VPC)).toHaveTextContent('vpc-app');
    fireEvent.click((await dialog()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(GROUPS));
    expect(inputsOf('CreateDBSubnetGroup')).toEqual([]);
  });
});
