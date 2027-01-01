import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import { creationDateText } from '../../components/format-date';
import AwsArea from '../../index';
import { useInstanceListing } from './queries';

// "Restore DB snapshot" of issue 579 inside the area's layout. The test plays the engine behind the page's `fetch`, for
// RDS, EC2 and KMS alike, so each case reads the whole request the form sends.

const ENGINE = 'http://127.0.0.1:8574';
const EMULATOR = { endpoint: 'https://127.0.0.1:9574', port: 9574 };
const CONNECTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: 0, emulator: EMULATOR },
};
const NOT_STARTED: AreaConnection = {
  engineOrigin: ENGINE,
  result: { kind: 'emulator-unreachable', checkedAt: 0, emulator: EMULATOR, reason: 'not_started', message: '' },
};
const SNAPSHOTS = '/aws/rds/db-snapshots';
const INSTANCES = '/aws/rds/instances';
const RESTORE = 'RestoreDBInstanceFromDBSnapshot';
const TITLE = 'Restore DB snapshot';
const ID = 'DB instance identifier';
const SUBNET_GROUP = 'DB subnet group - optional';
const SECURITY = 'Security groups - optional';
const ZONE = 'Availability Zone - optional';
const MULTI_AZ = 'Multi-AZ - optional';
const NETWORK = 'Network type - optional';
const PARAMETERS = 'DB parameter group - optional';
const OPTIONS = 'Option group - optional';
const CERTIFICATE = 'CA certificate - optional';
const PASSWORD = 'Manage master user password - optional';
const KEY = 'Master user secret KMS key - optional';
const UNSET = 'Chosen by the emulator';
const UNSET_TEXT = 'Leave this setting out of the request.';
const restorePath = (id: string) => `${SNAPSHOTS}/restore/${encodeURIComponent(id)}`;

type Input = Record<string, string>;
interface Refusal {
  status: number;
  code: string;
  message: string;
}
type Answer = string | object | Refusal;
type Handler = (input: Input) => Answer | Promise<Answer>;

let handlers: Map<string, Handler>;
let sent: { action: string; input: Input }[];
let connection: AreaConnection;

const refused = (code: string, message: string, status = 400): Refusal => ({ status, code, message });
const isRefusal = (answer: Answer): answer is Refusal => typeof answer === 'object' && 'status' in answer;
const inputsOf = (action: string) => sent.filter((request) => request.action === action).map(({ input }) => input);
const UNSUPPORTED = refused('NotImplemented', '', 501);
const EC2_ACTIONS = ['DescribeVpcs', 'DescribeSecurityGroups', 'DescribeAvailabilityZones'];

function response(action: string, answer: Answer): Response {
  const headers = { 'content-type': 'text/xml' };
  if (isRefusal(answer)) {
    const { status, code, message } = answer;
    const error = `<Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error>`;
    const body = EC2_ACTIONS.includes(action)
      ? `<Response><Errors>${error}</Errors></Response>`
      : `<ErrorResponse>${error}</ErrorResponse>`;
    return new Response(body, { status, headers });
  }
  if (typeof answer !== 'string') return Response.json(answer);
  return new Response(
    EC2_ACTIONS.includes(action)
      ? `<${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${answer}</${action}Response>`
      : `<${action}Response xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><${action}Result>${answer}</${action}Result></${action}Response>`,
    { headers },
  );
}

async function engineFetch(request: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const asked = request instanceof Request ? request : new Request(String(request), init);
  if (new URL(asked.url).pathname === '/__emuforge/session') {
    return new Response(JSON.stringify({ token: 'emuforge-test-token-579-s2' }));
  }
  const target = asked.headers.get('x-amz-target')?.split('.').at(-1);
  let action = target ?? '';
  let input: Input;
  if (target === undefined) {
    const params = new URLSearchParams(await asked.text());
    action = params.get('Action') ?? '';
    params.delete('Action');
    params.delete('Version');
    input = Object.fromEntries(params);
  } else {
    input = (await asked.json()) as Input;
  }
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
const list = (name: string, member: string, values: readonly string[]) =>
  `<${name}>${values.map((value) => `<${member}>${value}</${member}>`).join('')}</${name}>`;

const CREATED = '2026-12-20T01:02:03.000Z';
const EXPIRES = '2061-05-24T00:00:00.000Z';
const AUTOMATED = 'rds:app-db-2026-12-20-01-02';

interface Snapshot {
  id: string;
  type?: string;
  engine?: string | undefined;
  version?: string | undefined;
  storage?: string | undefined;
}

const snapshotXml = ({ id, type = 'manual', ...given }: Snapshot) => {
  const { engine, version, storage } = { engine: 'postgres', version: '18.4', storage: 'gp2', ...given };
  return `<DBSnapshot>${tag('DBSnapshotIdentifier', id)}${tag('SnapshotType', type)}<DBInstanceIdentifier>app-db</DBInstanceIdentifier><Status>available</Status><PercentProgress>100</PercentProgress>${tag('SnapshotCreateTime', CREATED)}${tag('Engine', engine)}${tag('EngineVersion', version)}${tag('StorageType', storage)}<AllocatedStorage>20</AllocatedStorage></DBSnapshot>`;
};
const snapshotsXml = (...items: Snapshot[]) => `<DBSnapshots>${items.map(snapshotXml).join('')}</DBSnapshots>`;

interface Option {
  storage?: string;
  zones?: string[];
  networks?: string[];
  multiAz?: boolean;
}

const optionsXml = (rows: readonly Option[], marker?: string) =>
  `<OrderableDBInstanceOptions>${rows
    .map(
      ({ storage = 'gp2', zones = ['us-east-1a', 'us-east-1b'], networks = ['IPV4', 'DUAL'], multiAz = true }) =>
        `<OrderableDBInstanceOption>${tag('StorageType', storage)}<MultiAZCapable>${String(multiAz)}</MultiAZCapable>${list(
          'AvailabilityZones',
          'AvailabilityZone',
          zones.map((zone) => `<Name>${zone}</Name>`),
        )}${list('SupportedNetworkTypes', 'member', networks)}</OrderableDBInstanceOption>`,
    )
    .join('')}</OrderableDBInstanceOptions>${tag('Marker', marker)}`;

interface SubnetGroup {
  name: string;
  vpc?: string;
  zones?: string[];
  networks?: string[];
}

const subnetGroupsXml = (groups: readonly SubnetGroup[], marker?: string) =>
  `<DBSubnetGroups>${groups
    .map(
      ({ name, vpc, zones = [], networks = [] }) =>
        `<DBSubnetGroup>${tag('DBSubnetGroupName', name)}<DBSubnetGroupDescription>${name} subnets</DBSubnetGroupDescription>${tag('VpcId', vpc)}${list(
          'Subnets',
          'Subnet',
          zones.map((zone) => `<SubnetAvailabilityZone><Name>${zone}</Name></SubnetAvailabilityZone>`),
        )}${list('SupportedNetworkTypes', 'member', networks)}</DBSubnetGroup>`,
    )
    .join('')}</DBSubnetGroups>${tag('Marker', marker)}`;

const parameterGroupsXml = (groups: readonly (readonly [string, string])[], marker?: string) =>
  `<DBParameterGroups>${groups
    .map(
      ([name, family]) =>
        `<DBParameterGroup>${tag('DBParameterGroupName', name)}${tag('DBParameterGroupFamily', family)}<Description>${name} text</Description></DBParameterGroup>`,
    )
    .join('')}</DBParameterGroups>${tag('Marker', marker)}`;

const optionGroupsXml = (groups: readonly (readonly [string, string, string])[], marker?: string) =>
  `<OptionGroupsList>${groups
    .map(
      ([name, engine, major]) =>
        `<OptionGroup>${tag('OptionGroupName', name)}${tag('EngineName', engine)}${tag('MajorEngineVersion', major)}<OptionGroupDescription>${name} text</OptionGroupDescription></OptionGroup>`,
    )
    .join('')}</OptionGroupsList>${tag('Marker', marker)}`;

const certificatesXml = (ids: readonly string[], marker?: string) =>
  `<Certificates>${ids
    .map(
      (id) =>
        `<Certificate>${tag('CertificateIdentifier', id)}<CertificateType>CA</CertificateType>${tag('ValidTill', EXPIRES)}</Certificate>`,
    )
    .join('')}</Certificates>${tag('Marker', marker)}`;

interface Version {
  version?: string;
  family?: string | undefined;
  major?: string | undefined;
  certificates?: string[];
}

const versionsXml = (rows: readonly Version[], marker?: string) =>
  `<DBEngineVersions>${rows
    .map(
      ({ version = '18.4', family, major, certificates = [] }) =>
        `<DBEngineVersion><Engine>postgres</Engine>${tag('EngineVersion', version)}${tag('DBParameterGroupFamily', family)}${tag('MajorEngineVersion', major)}${list('SupportedCACertificateIdentifiers', 'member', certificates)}</DBEngineVersion>`,
    )
    .join('')}</DBEngineVersions>${tag('Marker', marker)}`;

const securityGroupsXml = (groups: readonly (readonly [string, string])[], vpc: string, token?: string) =>
  `<securityGroupInfo>${groups
    .map(
      ([id, name]) =>
        `<item><groupId>${id}</groupId><groupName>${name}</groupName><vpcId>${vpc}</vpcId><groupDescription>${name} text</groupDescription></item>`,
    )
    .join('')}</securityGroupInfo>${tag('nextToken', token)}`;

const zonesXml = (zones: readonly (readonly [string, string, string])[]) =>
  `<availabilityZoneInfo>${zones
    .map(
      ([name, id, state]) =>
        `<item><zoneName>${name}</zoneName><zoneId>${id}</zoneId><zoneState>${state}</zoneState></item>`,
    )
    .join('')}</availabilityZoneInfo>`;

const keyArn = (id: string) => `arn:aws:kms:us-east-1:000000000000:key/${id}`;

const APP_GROUP: SubnetGroup = {
  name: 'app-net',
  vpc: 'vpc-app',
  zones: ['us-east-1b', 'us-east-1c'],
  networks: ['IPV4'],
};
const PEER_GROUP: SubnetGroup = {
  name: 'peer-net',
  vpc: 'vpc-app',
  zones: ['us-east-1a', 'us-east-1b'],
  networks: ['IPV4', 'DUAL'],
};
const OTHER_GROUP: SubnetGroup = { name: 'other-net', vpc: 'vpc-other', zones: ['us-east-1a'], networks: ['DUAL'] };

/** Every read answered, for a PostgreSQL 18.4 snapshot on gp2. */
function hold(...snapshots: Snapshot[]) {
  handlers.set('DescribeDBSnapshots', ({ DBSnapshotIdentifier: id }) => {
    const found = snapshots.filter((snapshot) => id === undefined || snapshot.id === id);
    return id !== undefined && found.length === 0
      ? refused('DBSnapshotNotFound', `DBSnapshot ${id} not found.`, 404)
      : snapshotsXml(...found);
  });
  handlers.set('DescribeDBEngineVersions', () =>
    versionsXml([{ family: 'postgres18', major: '18', certificates: ['rds-ca-rsa2048-g1', 'rds-ca-rsa4096-g1'] }]),
  );
  handlers.set('DescribeOrderableDBInstanceOptions', () => optionsXml([{}]));
  handlers.set(
    'DescribeVpcs',
    () => '<vpcSet><item><vpcId>vpc-default</vpcId><isDefault>true</isDefault></item></vpcSet>',
  );
  handlers.set('DescribeDBSubnetGroups', () => subnetGroupsXml([APP_GROUP, PEER_GROUP, OTHER_GROUP]));
  handlers.set('DescribeSecurityGroups', (input) => {
    const vpc = input['Filter.1.Value.1'] ?? '';
    return securityGroupsXml(
      [
        [`sg-${vpc}-1`, `${vpc} web`],
        [`sg-${vpc}-2`, `${vpc} data`],
      ],
      vpc,
    );
  });
  handlers.set('DescribeAvailabilityZones', () =>
    zonesXml([
      ['us-east-1a', 'use1-az1', 'available'],
      ['us-east-1b', 'use1-az2', 'impaired'],
      ['us-east-1c', 'use1-az3', 'available'],
    ]),
  );
  handlers.set('DescribeDBParameterGroups', () => parameterGroupsXml([['app-params', 'postgres18']]));
  handlers.set('DescribeOptionGroups', () => optionGroupsXml([['app-options', 'postgres', '18']]));
  handlers.set('DescribeCertificates', () => certificatesXml(['rds-ca-ecc384-g1', 'rds-ca-rsa2048-g1']));
  handlers.set('ListKeys', () => ({ Keys: [{ KeyId: 'key-1' }, { KeyId: 'key-off' }] }));
  handlers.set('ListAliases', () => ({ Aliases: [{ TargetKeyId: 'key-1', AliasName: 'alias/app' }] }));
  handlers.set('DescribeKey', ({ KeyId = '' }) => ({
    KeyMetadata: { KeyId, Arn: keyArn(KeyId), KeyState: KeyId === 'key-off' ? 'Disabled' : 'Enabled' },
  }));
  handlers.set(RESTORE, ({ DBInstanceIdentifier: id = '' }) => {
    const restored = `<DBInstanceIdentifier>${id.toLowerCase()}</DBInstanceIdentifier><DBInstanceStatus>creating</DBInstanceStatus><Engine>postgres</Engine>`;
    handlers.set('DescribeDBInstances', () => `<DBInstances><DBInstance>${restored}</DBInstance></DBInstances>`);
    return `<DBInstance>${restored}</DBInstance>`;
  });
}

beforeEach(() => {
  handlers = new Map();
  sent = [];
  connection = CONNECTED;
  hold({ id: 'Nightly' });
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

/** The DB instance list, read beside the routed page. */
function OtherInstances() {
  const { items, failure } = useInstanceListing(ENGINE);
  const shown = items?.map(({ id, status }) => `${id} ${status}`).join(', ');
  return <output aria-label="Other instances">{failure === undefined ? shown : 'failed'}</output>;
}

function open(path: string, otherInstances = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {otherInstances && <OtherInstances />}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Opens the restore of `id` and waits until its parents are read, so every field has settled. */
async function openForm(id = 'Nightly', otherInstances = false) {
  const router = open(restorePath(id), otherInstances);
  await screen.findByRole('textbox', { name: ID });
  await expectChecked();
  return router;
}

const PAGE = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

const statuses = () => PAGE.findAllStatusIndicators().map((status) => text(status.getElement()));
const expectChecked = () =>
  waitFor(() => expect(statuses().filter((status) => status.startsWith('Checking '))).toEqual([]));

function formField(label: string) {
  const found = PAGE.findAllFormFields().find((each) => text(each.findLabel()?.getElement()) === label);
  if (found === undefined) throw new Error(`Missing field ${label}.`);
  return found;
}

const field = (label: string): HTMLElement => formField(label).getElement();
// A field's error, warning and constraint are found by a `:scope` selector, which jsdom answers by touching the tree: inside
// a `waitFor`, which looks again after each change, a miss never ends. Each is read once what it follows has settled.
const errorOf = (label: string) => text(formField(label).findError()?.getElement());
const warningOf = (label: string) => text(formField(label).findWarning()?.getElement());
const descriptionOf = (label: string) => text(formField(label).findDescription()?.getElement());
/** Why the field is held back, when its parent's read gave nothing for it. */
const reasonOf = (label: string) => text(formField(label).findConstraint()?.getElement());
/** The field's control, with the status of the read it waits for. */
const controlOf = (label: string) => formField(label).findControl()?.getElement() as HTMLElement;

const tagKeyErrorOf = (row: number) =>
  text(PAGE.findAttributeEditor()?.findRow(row)?.findField(1)?.findError()?.getElement());

/** What the page shows in the place of the form. */
const placeholder = () => PAGE.findContainer()?.findContent().getElement() as HTMLElement;

async function expectPlaceholder(...words: string[]) {
  await waitFor(() => {
    for (const word of words) expect(placeholder()).toHaveTextContent(word);
  });
}

const retry = () => within(placeholder()).getByRole('button', { name: 'Retry' });

/** The header of the restore page. */
function pageHeader() {
  const found = PAGE.findAllHeaders().find((each) => text(each.findHeadingText().getElement()) === TITLE);
  if (found === undefined) throw new Error('The page has no header.');
  return found;
}

/** The failure of a refused restore, inside the form. */
const refusal = () => PAGE.findForm()?.findContent()?.findAlert();

const isMultiple = (label: string) => label === SECURITY;

function selectOf(label: string) {
  const root = createWrapper(field(label));
  const found = isMultiple(label) ? root.findMultiselect() : root.findSelect();
  if (found === null) throw new Error(`Missing select ${label}.`);
  return found;
}

const trigger = (label: string) => selectOf(label).findTrigger().getElement();
const isLocked = (label: string) => (trigger(label) as HTMLButtonElement).disabled;
const isOpen = (label: string) => trigger(label).getAttribute('aria-expanded') === 'true';
const tokens = () =>
  createWrapper(field(SECURITY))
    .findMultiselect()
    ?.findTokens()
    .map((token) => text(token.findLabel().getElement())) ?? [];

async function openList(label: string) {
  await waitFor(() => expect(isLocked(label)).toBe(false));
  if (!isOpen(label)) await act(async () => selectOf(label).openDropdown());
}

async function closeList(label: string) {
  if (isOpen(label)) await act(async () => selectOf(label).closeDropdown());
}

const dropdownText = (label: string) => text(selectOf(label).findDropdown().getElement());

/** Each option's label and description, but the fixed first one. */
function listed(label: string): [string, string][] {
  return selectOf(label)
    .findDropdown()
    .findOptions()
    .map((option): [string, string] => [
      text(option.findLabel().getElement()),
      text(option.findDescription()?.getElement()),
    ])
    .filter(([name]) => name !== UNSET);
}

const labels = (label: string) => listed(label).map(([name]) => name);

async function expectLabels(label: string, expected: string[]) {
  await openList(label);
  await waitFor(() => expect(labels(label)).toEqual(expected));
}

async function choose(label: string, option: string) {
  await openList(label);
  const found = () =>
    selectOf(label)
      .findDropdown()
      .findOptions()
      .findIndex((each) => text(each.findLabel().getElement()) === option);
  await waitFor(() => expect(found()).toBeGreaterThanOrEqual(0));
  await act(async () => selectOf(label).selectOption(found() + 1));
  await closeList(label);
}

const unset = (label: string) => choose(label, UNSET);

async function loadMore(label: string) {
  fireEvent.click(
    await within(selectOf(label).findDropdown().getElement()).findByRole('button', { name: 'Load more' }),
  );
}

function name(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: ID }), { target: { value } });
}

const submitButton = () => screen.getByRole('button', { name: new RegExp(`^(${TITLE}|Requesting restore)`) });
const submit = () => fireEvent.click(submitButton());
const cancel = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

/** Sends the form and answers the one request it made beyond the two identities. */
async function restored(id = 'copy'): Promise<Input> {
  name(id);
  submit();
  await waitFor(() => expect(inputsOf(RESTORE)).toHaveLength(1));
  const { DBInstanceIdentifier, DBSnapshotIdentifier, ...settings } = inputsOf(RESTORE)[0] as Input;
  expect([DBInstanceIdentifier, DBSnapshotIdentifier]).toEqual([id, 'Nightly']);
  return settings;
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

const flashes = (type: 'success' | 'info' = 'success') =>
  (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.findContent()?.getElement()));

// ---------------------------------------------------------------------------------------------------------------

describe('the DB snapshot to restore', () => {
  it.each([
    ['an automated', AUTOMATED, 'rds%3Aapp-db-2026-12-20-01-02'],
    ['a mixed-case', 'Nightly', 'Nightly'],
  ])('%s one opens from its row by its exact identifier and is shown as returned', async (_, id, segment) => {
    hold({ id: 'nightly' }, { id: 'Nightly' }, { id: AUTOMATED, type: 'automated' });
    const router = open(SNAPSHOTS);
    fireEvent.click(await screen.findByRole('radio', { name: id }));
    const link = await screen.findByRole('link', { name: 'Restore' });
    expect(link).toHaveAttribute('href', `${SNAPSHOTS}/restore/${segment}`);
    fireEvent.click(link);
    await screen.findByRole('textbox', { name: ID });
    expect(router.state.location.pathname).toBe(`${SNAPSHOTS}/restore/${segment}`);
    expect(inputsOf('DescribeDBSnapshots').at(-1)).toEqual({ DBSnapshotIdentifier: id });
    const summary = PAGE.findKeyValuePairs()?.findItems() ?? [];
    expect(summary.map((item) => [text(item.findLabel()?.getElement()), text(item.findValue()?.getElement())])).toEqual(
      [
        ['DB snapshot name', id],
        ['Status', 'available'],
        ['Source DB instance', 'app-db'],
        ['Engine', 'postgres 18.4'],
        ['Storage', '20 GiB gp2'],
        ['Created', creationDateText(new Date(CREATED))],
      ],
    );
    expect(text(pageHeader().findDescription()?.getElement())).toBe(`Create a new DB instance from ${id}.`);
  });

  it('is asked for by the list until a row is selected', async () => {
    open(SNAPSHOTS);
    await screen.findByRole('radio', { name: 'Nightly' });
    expect(screen.queryByRole('link', { name: 'Restore' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Restore/ })).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([
    ['is missing', () => refused('DBSnapshotNotFound', 'DBSnapshot Nightly not found.', 404)],
    ['is another in the answer', () => snapshotsXml({ id: 'nightly' })],
  ])('blocks the restore when it %s', async (_, answer) => {
    handlers.set('DescribeDBSnapshots', answer);
    const router = open(restorePath('Nightly'));
    await expectPlaceholder('DB snapshot not found');
    expect(screen.queryByRole('textbox', { name: ID })).toBeNull();
    expect(screen.queryByRole('button', { name: TITLE })).toBeNull();
    fireEvent.click(within(placeholder()).getByRole('link', { name: 'View DB snapshots' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(SNAPSHOTS));
  });

  it('needs a new identifier, and untouched settings send the two identities alone', async () => {
    await openForm();
    submit();
    expect(errorOf(ID)).toBe(`Enter a value for ${ID}.`);
    expect(screen.getByRole('textbox', { name: ID })).toHaveFocus();
    name('two--hyphens');
    submit();
    expect(errorOf(ID)).toBe('An identifier cannot have two hyphens in a row.');
    expect(inputsOf(RESTORE)).toEqual([]);
    expect(await restored()).toEqual({});
  });
});

describe('held choices', () => {
  const LISTS: [string, string, (names: string[], marker?: string) => string][] = [
    [
      SUBNET_GROUP,
      'DescribeDBSubnetGroups',
      (names, marker) =>
        subnetGroupsXml(
          names.map((each) => ({ name: each, vpc: 'vpc-app' })),
          marker,
        ),
    ],
    [
      PARAMETERS,
      'DescribeDBParameterGroups',
      (names, marker) =>
        parameterGroupsXml(
          names.map((each) => [each, 'postgres18']),
          marker,
        ),
    ],
    [
      OPTIONS,
      'DescribeOptionGroups',
      (names, marker) =>
        optionGroupsXml(
          names.map((each) => [each, 'postgres', '18']),
          marker,
        ),
    ],
  ];

  it.each(LISTS)(
    '%s is read afresh, page by page, and keeps only what the emulator still holds',
    async (label, action, xml) => {
      let pages = [['first'], ['second']];
      handlers.set(action, ({ Marker }) =>
        Marker === undefined ? xml(pages[0] ?? [], 'page-2') : xml(pages[1] ?? []),
      );
      await openForm();
      expect(inputsOf(action)).toEqual([]);
      await expectLabels(label, ['first']);
      await loadMore(label);
      await expectLabels(label, ['first', 'second']);
      expect(inputsOf(action).map(({ MaxRecords, Marker }) => [MaxRecords, Marker])).toEqual([
        ['20', undefined],
        ['20', 'page-2'],
      ]);
      await choose(label, 'second');
      expect(trigger(label)).toHaveTextContent('second');

      // Another client adds one; the choice made is on a page not read yet, so it stays.
      pages = [['first', 'new'], ['second']];
      await expectLabels(label, ['first', 'new']);
      expect(trigger(label)).toHaveTextContent('second');
      await loadMore(label);
      await expectLabels(label, ['first', 'new', 'second']);
      expect(trigger(label)).toHaveTextContent('second');
      await closeList(label);

      // It is gone from the whole list.
      pages = [['first'], ['new']];
      await expectLabels(label, ['first']);
      expect(trigger(label)).toHaveTextContent('second');
      await loadMore(label);
      await waitFor(() => expect(trigger(label)).toHaveTextContent(UNSET));
      expect(warningOf(label)).toBe("second is no longer in the emulator's list.");
      await closeList(label);
      expect(await restored()).toEqual({});
    },
  );

  it('describe each choice with what the emulator gives', async () => {
    await openForm();
    await openList(SUBNET_GROUP);
    await waitFor(() =>
      expect(listed(SUBNET_GROUP)[0]).toEqual(['app-net', 'vpc-app · us-east-1b, us-east-1c · app-net subnets']),
    );
    await closeList(SUBNET_GROUP);
    await openList(SECURITY);
    await waitFor(() =>
      expect(listed(SECURITY)[0]).toEqual(['vpc-default web', 'sg-vpc-default-1 · vpc-default web text']),
    );
    expect(dropdownText(SECURITY)).toContain('vpc-default');
    await closeList(SECURITY);
    await openList(ZONE);
    await waitFor(() =>
      expect(listed(ZONE)).toEqual([
        ['us-east-1a', 'use1-az1 · available'],
        ['us-east-1b', 'use1-az2 · impaired'],
      ]),
    );
    await closeList(ZONE);
    await openList(NETWORK);
    expect(listed(NETWORK)).toEqual([
      ['IPV4', 'Supported by postgres 18.4.'],
      ['DUAL', 'Supported by postgres 18.4.'],
    ]);
    await closeList(NETWORK);
    await openList(PARAMETERS);
    await waitFor(() => expect(listed(PARAMETERS)).toEqual([['app-params', 'postgres18 · app-params text']]));
    await closeList(PARAMETERS);
    await openList(OPTIONS);
    await waitFor(() => expect(listed(OPTIONS)).toEqual([['app-options', 'postgres 18 · app-options text']]));
    await closeList(OPTIONS);
    await openList(CERTIFICATE);
    await waitFor(() =>
      expect(listed(CERTIFICATE)).toEqual([
        ['rds-ca-rsa2048-g1', `CA · Expires ${creationDateText(new Date(EXPIRES))}`],
      ]),
    );
  });

  it.each([
    [SUBNET_GROUP, 'DescribeDBSubnetGroups', 'DB subnet groups', () => subnetGroupsXml([])],
    [PARAMETERS, 'DescribeDBParameterGroups', 'DB parameter groups', () => parameterGroupsXml([['old', 'postgres17']])],
    [OPTIONS, 'DescribeOptionGroups', 'option groups', () => optionGroupsXml([])],
    [CERTIFICATE, 'DescribeCertificates', 'CA certificates', () => certificatesXml(['rds-ca-ecc384-g1'])],
  ])('%s tells loading, empty, failed, refused and unsupported apart', async (label, action, things, none) => {
    const first = later();
    handlers.set(action, () => first.answer);
    await openForm();
    await openList(label);
    expect(dropdownText(label)).toContain(`Loading ${things}`);
    await act(async () => first.give(none()));
    await waitFor(() => expect(dropdownText(label)).toContain(`No ${things} found.`));
    for (const [failure, words] of [
      [refused('InternalFailure', 'broke'), 'InternalFailure: broke'],
      [refused('AccessDenied', 'not allowed', 403), `Access denied. ${action} was refused: not allowed`],
      [refused('NotImplemented', '', 501), `501 Not Implemented for ${action}`],
    ] as const) {
      await closeList(label);
      handlers.set(action, () => failure);
      await openList(label);
      await waitFor(() => expect(dropdownText(label)).toContain(words));
    }
    await closeList(label);
    expect(await restored()).toEqual({});
  });
});

describe('missing or failed parents', () => {
  const versionFields: [string, string][] = [
    [PARAMETERS, 'DB parameter groups'],
    [OPTIONS, 'option groups'],
    [CERTIFICATE, 'CA certificates'],
  ];

  it('a snapshot without a version holds back what depends on it alone', async () => {
    hold({ id: 'Nightly', version: undefined });
    await openForm();
    for (const [label, things] of [
      ...versionFields,
      [ZONE, 'Availability Zones'],
      [NETWORK, 'network types'],
    ] as const) {
      expect(isLocked(label)).toBe(true);
      expect(reasonOf(label)).toBe(`No ${things} returned for DB snapshot Nightly.`);
    }
    expect(reasonOf(MULTI_AZ)).toBe('No Multi-AZ options returned for DB snapshot Nightly.');
    expect(isLocked(SUBNET_GROUP)).toBe(false);
    expect(isLocked(SECURITY)).toBe(false);
    expect(inputsOf('DescribeDBEngineVersions')).toEqual([]);
    expect(inputsOf('DescribeOrderableDBInstanceOptions')).toEqual([]);
    expect(await restored()).toEqual({});
  });

  it('a version without compatibility sets offers nothing in their place', async () => {
    handlers.set('DescribeDBEngineVersions', () => versionsXml([{}]));
    await openForm();
    for (const [label, things] of versionFields) {
      expect(isLocked(label)).toBe(true);
      expect(reasonOf(label)).toBe(`No ${things} returned for postgres 18.4.`);
    }
    expect(await restored()).toEqual({});
  });

  it('a version read being made, failed and unsupported are apart, and a retry frees the fields', async () => {
    const first = later();
    handlers.set('DescribeDBEngineVersions', () => first.answer);
    open(restorePath('Nightly'));
    await screen.findByRole('textbox', { name: ID });
    await waitFor(() => expect(controlOf(PARAMETERS)).toHaveTextContent('Checking engine version details'));
    expect(isLocked(PARAMETERS)).toBe(true);
    await act(async () => first.give(refused('InternalFailure', 'broke')));
    await waitFor(() => expect(controlOf(PARAMETERS)).toHaveTextContent('InternalFailure: broke'));
    handlers.set('DescribeDBEngineVersions', () => refused('NotImplemented', '', 501));
    fireEvent.click(within(controlOf(PARAMETERS)).getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(controlOf(OPTIONS)).toHaveTextContent(
        'The emulator answered 501 Not Implemented for DescribeDBEngineVersions.',
      ),
    );
    expect(isLocked(OPTIONS)).toBe(true);
    expect(await restored()).toEqual({});
  });

  it('no default VPC and a subnet group without metadata hold back placement alone', async () => {
    handlers.set('DescribeVpcs', () => '<vpcSet/>');
    handlers.set('DescribeDBSubnetGroups', () => subnetGroupsXml([{ name: 'bare' }, APP_GROUP]));
    await openForm();
    expect(isLocked(SECURITY)).toBe(true);
    expect(reasonOf(SECURITY)).toBe('No security groups returned for the default VPC.');
    await choose(SUBNET_GROUP, 'bare');
    expect(reasonOf(SECURITY)).toBe('No security groups returned for bare.');
    expect(reasonOf(ZONE)).toBe('No Availability Zones returned for postgres 18.4 in bare.');
    expect(reasonOf(NETWORK)).toBe('No network types returned for postgres 18.4 in bare.');
    for (const label of [SECURITY, ZONE, NETWORK]) expect(isLocked(label)).toBe(true);
    expect(isLocked(PARAMETERS)).toBe(false);
    expect(await restored()).toEqual({ DBSubnetGroupName: 'bare' });
  });
});

describe('placement', () => {
  it('follows the DB subnet group, keeps what still fits and drops the rest', async () => {
    await openForm();
    await expectLabels(SECURITY, ['vpc-default web', 'vpc-default data']);
    expect(inputsOf('DescribeSecurityGroups').at(-1)).toMatchObject({
      'Filter.1.Name': 'vpc-id',
      'Filter.1.Value.1': 'vpc-default',
    });
    await closeList(SECURITY);

    await choose(SUBNET_GROUP, 'app-net');
    await expectLabels(ZONE, ['us-east-1b']);
    await closeList(ZONE);
    await expectLabels(NETWORK, ['IPV4']);
    await closeList(NETWORK);
    await choose(ZONE, 'us-east-1b');
    await choose(NETWORK, 'IPV4');

    // The second is on a later page than the one read again below.
    handlers.set('DescribeSecurityGroups', ({ 'Filter.1.Value.1': vpc = '', NextToken }) =>
      NextToken === undefined
        ? securityGroupsXml([[`sg-${vpc}-1`, `${vpc} web`]], vpc, 'page-2')
        : securityGroupsXml([[`sg-${vpc}-2`, `${vpc} data`]], vpc),
    );
    await expectLabels(SECURITY, ['vpc-app web']);
    await loadMore(SECURITY);
    await choose(SECURITY, 'vpc-app data');
    expect(tokens()).toEqual(['vpc-app data']);

    // The same VPC, with the zone and the network type in it.
    await choose(SUBNET_GROUP, 'peer-net');
    await expectLabels(SECURITY, ['vpc-app web']);
    await closeList(SECURITY);
    expect(tokens()).toEqual(['vpc-app data']);
    expect(trigger(ZONE)).toHaveTextContent('us-east-1b');
    expect(trigger(NETWORK)).toHaveTextContent('IPV4');

    // Another VPC, without either.
    await choose(SUBNET_GROUP, 'other-net');
    await waitFor(() => expect(tokens()).toEqual([UNSET]));
    expect(trigger(ZONE)).toHaveTextContent(UNSET);
    expect(trigger(NETWORK)).toHaveTextContent(UNSET);
    await expectLabels(SECURITY, ['vpc-other web']);
    await choose(SECURITY, 'vpc-other web');

    // Left out, the default VPC applies again.
    await unset(SUBNET_GROUP);
    await waitFor(() => expect(tokens()).toEqual([UNSET]));
    await expectLabels(SECURITY, ['vpc-default web']);
    await closeList(SECURITY);
    expect(await restored()).toEqual({});
  });

  it('never shows an answer for an earlier DB subnet group', async () => {
    const old = later();
    const scoped = handlers.get('DescribeSecurityGroups') as Handler;
    handlers.set('DescribeSecurityGroups', (input) =>
      input['Filter.1.Value.1'] === 'vpc-default' ? old.answer : scoped(input),
    );
    await openForm();
    await openList(SECURITY);
    await waitFor(() => expect(inputsOf('DescribeSecurityGroups')).toHaveLength(1));
    await closeList(SECURITY);
    await choose(SUBNET_GROUP, 'app-net');
    await expectLabels(SECURITY, ['vpc-app web', 'vpc-app data']);
    await act(async () => old.give(securityGroupsXml([['sg-late', 'late']], 'vpc-default')));
    expect(labels(SECURITY)).toEqual(['vpc-app web', 'vpc-app data']);
  });

  it('waits for the default VPC before it sends security groups chosen in another', async () => {
    const vpcs = later();
    handlers.set('DescribeVpcs', () => vpcs.answer);
    open(restorePath('Nightly'));
    await screen.findByRole('textbox', { name: ID });
    expect(controlOf(SECURITY)).toHaveTextContent('Checking default VPC');
    await choose(SUBNET_GROUP, 'app-net');
    await choose(SECURITY, 'vpc-app web');
    await unset(SUBNET_GROUP);
    name('copy');
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    submit();
    expect(inputsOf(RESTORE)).toEqual([]);
    await act(async () =>
      vpcs.give('<vpcSet><item><vpcId>vpc-default</vpcId><isDefault>true</isDefault></item></vpcSet>'),
    );
    await waitFor(() => expect(tokens()).toEqual([UNSET]));
    expect(await restored()).toEqual({});
  });
});

describe('Multi-AZ', () => {
  const NEGATIVE = 'No matching option lists Multi-AZ support for this snapshot.';
  const onOption = () => {
    const option = selectOf(MULTI_AZ)
      .findDropdown()
      .findOptions()
      .find((each) => text(each.findLabel().getElement()) === 'On');
    return option?.isDisabled() === false ? 'offered' : 'held';
  };

  it('On waits for every page, says a completed lookup found none, and Off stays', async () => {
    const second = later();
    handlers.set('DescribeOrderableDBInstanceOptions', ({ Marker }) =>
      Marker === undefined ? optionsXml([{ storage: 'io1' }, { multiAz: false }], 'page-2') : second.answer,
    );
    open(restorePath('Nightly'));
    await screen.findByRole('textbox', { name: ID });
    await waitFor(() => expect(inputsOf('DescribeOrderableDBInstanceOptions')).toHaveLength(2));
    expect(inputsOf('DescribeOrderableDBInstanceOptions')).toEqual([
      { Engine: 'postgres', EngineVersion: '18.4', MaxRecords: '100' },
      { Engine: 'postgres', EngineVersion: '18.4', MaxRecords: '100', Marker: 'page-2' },
    ]);
    expect(controlOf(MULTI_AZ)).toHaveTextContent('Checking DB instance options');
    expect(reasonOf(MULTI_AZ)).toBe('');
    await openList(MULTI_AZ);
    expect(onOption()).toBe('held');
    await closeList(MULTI_AZ);
    await act(async () => second.give(optionsXml([{ multiAz: false }])));
    await expectChecked();
    expect(reasonOf(MULTI_AZ)).toBe(NEGATIVE);
    await openList(MULTI_AZ);
    expect(onOption()).toBe('held');
    await choose(MULTI_AZ, 'Off');
    expect(await restored()).toEqual({ MultiAZ: 'false' });
  });

  it('a failed lookup holds On back and a retry that finds a later capable row offers it', async () => {
    handlers.set('DescribeOrderableDBInstanceOptions', ({ Marker }) =>
      Marker === undefined ? optionsXml([{}], 'page-2') : refused('InternalFailure', 'broke'),
    );
    await openForm();
    expect(controlOf(MULTI_AZ)).toHaveTextContent('InternalFailure: broke');
    expect(reasonOf(MULTI_AZ)).toBe('');
    await openList(MULTI_AZ);
    expect(onOption()).toBe('held');
    await closeList(MULTI_AZ);
    handlers.set('DescribeOrderableDBInstanceOptions', ({ Marker }) =>
      Marker === undefined ? optionsXml([{ multiAz: false }], 'page-2') : optionsXml([{}]),
    );
    fireEvent.click(within(controlOf(MULTI_AZ)).getByRole('button', { name: 'Retry' }));
    await expectChecked();
    await openList(MULTI_AZ);
    expect(onOption()).toBe('offered');
  });

  it('a snapshot without a storage type takes any capable row, and On clears and locks the zone', async () => {
    hold({ id: 'Nightly', storage: undefined });
    handlers.set('DescribeOrderableDBInstanceOptions', () => optionsXml([{ multiAz: false }, { storage: 'io2' }]));
    await openForm();
    await choose(ZONE, 'us-east-1a');
    await choose(MULTI_AZ, 'On');
    expect(isLocked(ZONE)).toBe(true);
    expect(trigger(ZONE)).toHaveTextContent(UNSET);
    expect(reasonOf(ZONE)).toBe('Leave the Availability Zone unset for Multi-AZ.');
    expect(await restored()).toEqual({ MultiAZ: 'true' });
  });
});

describe('the exact version', () => {
  it('narrows the groups and certificates on every page', async () => {
    handlers.set('DescribeDBEngineVersions', ({ Marker }) =>
      Marker === undefined
        ? versionsXml([{ version: '18.40', family: 'wrong', major: '9', certificates: ['rds-ca-ecc384-g1'] }], 'page-2')
        : versionsXml([{ family: 'postgres18', major: '18', certificates: ['rds-ca-rsa4096-g1'] }]),
    );
    handlers.set('DescribeDBParameterGroups', ({ Marker }) => {
      if (Marker === undefined)
        return parameterGroupsXml(
          [
            ['old', 'postgres17'],
            ['near', 'postgres180'],
          ],
          'page-2',
        );
      return Marker === 'page-2'
        ? parameterGroupsXml(
            [
              ['fits', 'postgres18'],
              ['mysql', 'mysql8.0'],
            ],
            'page-3',
          )
        : parameterGroupsXml([['fits-late', 'postgres18']]);
    });
    handlers.set('DescribeOptionGroups', () =>
      optionGroupsXml([
        ['other-major', 'postgres', '17'],
        ['other-engine', 'mysql', '18'],
        ['fits', 'postgres', '18'],
      ]),
    );
    handlers.set('DescribeCertificates', ({ Marker }) =>
      Marker === undefined
        ? certificatesXml(['rds-ca-ecc384-g1', 'rds-ca-rsa2048-g1'], 'page-2')
        : certificatesXml(['rds-ca-rsa4096-g1']),
    );
    await openForm();
    expect(inputsOf('DescribeDBEngineVersions')[0]).toEqual({
      Engine: 'postgres',
      EngineVersion: '18.4',
      MaxRecords: '100',
    });
    await expectLabels(PARAMETERS, ['fits']);
    await loadMore(PARAMETERS);
    await expectLabels(PARAMETERS, ['fits', 'fits-late']);
    await closeList(PARAMETERS);
    await expectLabels(OPTIONS, ['fits']);
    expect(inputsOf('DescribeOptionGroups')).toEqual([
      { EngineName: 'postgres', MajorEngineVersion: '18', MaxRecords: '20' },
    ]);
    await closeList(OPTIONS);
    await expectLabels(CERTIFICATE, ['rds-ca-rsa4096-g1']);
  });
});

describe('access and protection', () => {
  const FLAGS: [string, string][] = [
    ['Multi-AZ', 'MultiAZ'],
    ['Publicly accessible', 'PubliclyAccessible'],
    ['Customer-owned IP', 'EnableCustomerOwnedIp'],
    ['IAM database authentication', 'EnableIAMDatabaseAuthentication'],
    ['Deletion protection', 'DeletionProtection'],
    ['Copy tags to snapshot', 'CopyTagsToSnapshot'],
    ['Manage master user password', 'ManageMasterUserPassword'],
  ];

  it.each([
    ['On', 'true'],
    ['Off', 'false'],
  ])('every flag describes what it sends and sends %s', async (choice, value) => {
    await openForm();
    for (const [setting] of FLAGS) {
      const label = `${setting} - optional`;
      expect(trigger(label)).toHaveTextContent(`${UNSET}${UNSET_TEXT}`);
      await openList(label);
      expect(listed(label)).toEqual([
        ['On', `Send true for ${setting}.`],
        ['Off', `Send false for ${setting}.`],
      ]);
      await choose(label, choice);
    }
    expect(await restored()).toEqual(Object.fromEntries(FLAGS.map(([, member]) => [member, value])));
  });

  it('a flag left to the emulator again is not sent, and the warnings stand', async () => {
    await openForm();
    for (const [setting] of FLAGS) {
      await choose(`${setting} - optional`, 'On');
      await unset(`${setting} - optional`);
    }
    expect(descriptionOf('Deletion protection - optional')).toBe(
      'Deletion protection can prevent deletion of the restored instance.',
    );
    expect(PAGE.findForm()?.findContent()?.getElement()).toHaveTextContent(
      "Leave tags empty to keep the snapshot's tags. Adding tags replaces that set.",
    );
    expect(await restored()).toEqual({});
  });

  it('the locked key says in its description what frees it', async () => {
    await openForm();
    expect(isLocked(KEY)).toBe(true);
    expect(descriptionOf(KEY)).toMatch(/^A key can be chosen only while Manage master user password is On\./);
  });

  it('a managed password frees an enabled key, sent by ARN, and leaving On clears it', async () => {
    await openForm();
    expect(isLocked(KEY)).toBe(true);
    expect(trigger(KEY)).toHaveTextContent('Choose On for Manage master user password first');
    expect(descriptionOf(KEY)).toContain('Leave the key unset to let the emulator choose it.');
    await choose(PASSWORD, 'On');
    await openList(KEY);
    await waitFor(() => expect(listed(KEY)).toEqual([['alias/app', 'Enabled · alias/app']]));
    expect(dropdownText(KEY)).toContain('key-1');
    await choose(KEY, 'alias/app');
    for (const leave of ['Off', UNSET]) {
      await choose(PASSWORD, leave);
      expect(isLocked(KEY)).toBe(true);
      await choose(PASSWORD, 'On');
      expect(trigger(KEY)).toHaveTextContent(UNSET);
      await choose(KEY, 'alias/app');
    }
    expect(await restored()).toEqual({ ManageMasterUserPassword: 'true', MasterUserSecretKmsKeyId: keyArn('key-1') });
  });
});

/** Every offered setting that can go together, with a zone. */
async function configure() {
  await choose(SUBNET_GROUP, 'app-net');
  await choose(SECURITY, 'vpc-app web');
  await choose(SECURITY, 'vpc-app data');
  await choose(ZONE, 'us-east-1b');
  await choose(NETWORK, 'IPV4');
  await choose('Publicly accessible - optional', 'Off');
  await choose('Customer-owned IP - optional', 'Off');
  await choose(PARAMETERS, 'app-params');
  await choose(OPTIONS, 'app-options');
  await choose(CERTIFICATE, 'rds-ca-rsa2048-g1');
  await choose('IAM database authentication - optional', 'On');
  await choose('Deletion protection - optional', 'On');
  await choose('Copy tags to snapshot - optional', 'On');
  await choose(PASSWORD, 'On');
  await choose(KEY, 'alias/app');
}

const CONFIGURED = {
  DBSubnetGroupName: 'app-net',
  'VpcSecurityGroupIds.VpcSecurityGroupId.1': 'sg-vpc-app-1',
  'VpcSecurityGroupIds.VpcSecurityGroupId.2': 'sg-vpc-app-2',
  AvailabilityZone: 'us-east-1b',
  NetworkType: 'IPV4',
  PubliclyAccessible: 'false',
  EnableCustomerOwnedIp: 'false',
  DBParameterGroupName: 'app-params',
  OptionGroupName: 'app-options',
  CACertificateIdentifier: 'rds-ca-rsa2048-g1',
  EnableIAMDatabaseAuthentication: 'true',
  DeletionProtection: 'true',
  CopyTagsToSnapshot: 'true',
  ManageMasterUserPassword: 'true',
  MasterUserSecretKmsKeyId: keyArn('key-1'),
};

describe('the restore', () => {
  it('sends exactly what was configured, the checked tags in order', async () => {
    await openForm();
    await configure();
    addTag(0, 'team', 'studio');
    addTag(1, '', 'orphan');
    name('copy');
    submit();
    expect(tagKeyErrorOf(2)).toBe('Enter a key.');
    const second = () => screen.getAllByRole('textbox', { name: /^Key/ })[1] as HTMLElement;
    expect(second()).toHaveFocus();
    fireEvent.change(second(), { target: { value: 'team' } });
    expect(tagKeyErrorOf(2)).toBe('This key is already used.');
    submit();
    expect(inputsOf(RESTORE)).toEqual([]);
    fireEvent.change(second(), { target: { value: 'Alpha' } });
    expect(await restored()).toEqual({
      ...CONFIGURED,
      'Tags.Tag.1.Key': 'team',
      'Tags.Tag.1.Value': 'studio',
      'Tags.Tag.2.Key': 'Alpha',
      'Tags.Tag.2.Value': 'orphan',
    });
  });

  it.each([
    ['an existing target', refused('DBInstanceAlreadyExists', 'DB instance already exists')],
    ['a vanished snapshot', refused('DBSnapshotNotFound', 'DBSnapshot Nightly not found.', 404)],
    ['a refused key', refused('InternalFailure', 'invalid KMS key', 500)],
  ])('%s keeps its reason and every selection', async (_, answer) => {
    const accept = handlers.get(RESTORE) as Handler;
    handlers.set(RESTORE, () => answer);
    const router = await openForm();
    await configure();
    name('copy');
    submit();
    await waitFor(() =>
      expect(text(refusal()?.findContent().getElement())).toContain(`${answer.code}: ${answer.message}`),
    );
    expect(text(refusal()?.findHeader()?.getElement())).toBe('Restore DB snapshot Nightly failed');
    expect(router.state.location.pathname).toBe(restorePath('Nightly'));
    expect(flashes()).toEqual([]);

    // Sent again as it stands: the client repeats a request answered 500 by itself, so only the last one counts.
    const refusedCount = inputsOf(RESTORE).length;
    handlers.set(RESTORE, accept);
    submit();
    await waitFor(() => expect(flashes()).toEqual(['Restore requested for copy.']));
    expect(inputsOf(RESTORE).slice(refusedCount)).toEqual([
      { DBInstanceIdentifier: 'copy', DBSnapshotIdentifier: 'Nightly', ...CONFIGURED },
    ]);
  });

  it('leads to the instance by its returned identifier, in the state it is read in', async () => {
    const router = await openForm();
    await restored('App-Copy');
    await waitFor(() => expect(router.state.location.pathname).toBe('/aws/rds/instances/instance/app-copy'));
    await waitFor(() => expect(flashes()).toEqual(['Restore requested for app-copy.']));
    await waitFor(() => expect(statuses()).toContain('creating'));
    expect(inputsOf('DescribeDBInstances')[0]).toEqual({ DBInstanceIdentifier: 'app-copy' });
  });

  /** The page the restore led to names the read it cannot make, beside the result, and never sends it again. */
  async function expectReadHeld(failed: () => Element | null | undefined, resources: string, result: string) {
    const READ = 'DescribeDBInstances';
    const expectShown = () => {
      expect(failed()).toHaveTextContent('Not implemented by the emulator');
      expect(failed()).toHaveTextContent(`501 Not Implemented for ${READ}`);
      expect(failed()).toHaveTextContent(`${RESTORE} succeeded. Could not refresh ${resources}.`);
      expect(flashes()).toEqual([result]);
    };
    await waitFor(expectShown);
    const reads = inputsOf(READ);
    for (const again of ['Retry', 'Refresh']) {
      const button = () => screen.getByRole('button', { name: again });
      expect(button()).toHaveAttribute('aria-disabled', 'true');
      expect(button()).toHaveAccessibleDescription(`The emulator does not implement ${READ}.`);
      await act(async () => fireEvent.click(button()));
      // A read sent again would show in the place of the failure before it is answered.
      expectShown();
    }
    expect(inputsOf(READ)).toEqual(reads);
  }

  describe('whose instance and list are then read apart', () => {
    const DETAIL = `${INSTANCES}/instance/copy`;
    const GUIDANCE = `${RESTORE} succeeded. Could not refresh DB instance.`;
    const BROKEN = refused('InternalFailure', 'broke');
    const instances = (status: string) =>
      `<DBInstances><DBInstance><DBInstanceIdentifier>copy</DBInstanceIdentifier><DBInstanceStatus>${status}</DBInstanceStatus><Engine>postgres</Engine></DBInstance></DBInstances>`;
    const others = () => screen.getByLabelText('Other instances').textContent;
    const content = () => PAGE.findContentLayout()?.findContent().getElement();
    const answerReads = (detail: Handler, inventory: Handler) =>
      handlers.set('DescribeDBInstances', (input) =>
        input['DBInstanceIdentifier'] === undefined ? inventory(input) : detail(input),
      );

    /** Restores with the list shown beside the page, and holds both reads that follow the acceptance. */
    async function restoreAndHold() {
      const detail = later();
      const inventory = later();
      handlers.set('DescribeDBInstances', () => '<DBInstances/>');
      handlers.set(RESTORE, () => {
        answerReads(
          () => detail.answer,
          () => inventory.answer,
        );
        return '<DBInstance><DBInstanceIdentifier>copy</DBInstanceIdentifier></DBInstance>';
      });
      const router = await openForm('Nightly', true);
      const before = inputsOf('DescribeDBInstances').length;
      await restored();
      await waitFor(() => expect(router.state.location.pathname).toBe(DETAIL));
      await waitFor(() => expect(inputsOf('DescribeDBInstances')).toHaveLength(before + 2));
      expect(
        inputsOf('DescribeDBInstances')
          .slice(before)
          .map(({ DBInstanceIdentifier }) => DBInstanceIdentifier)
          .sort(),
      ).toEqual(['copy', undefined]);
      expect(flashes()).toEqual(['Restore requested for copy.']);
      expect(statuses()).toContain('Loading DB instance');
      return { detail, inventory };
    }

    async function expectDetailFailure() {
      await waitFor(() => expect(content()).toHaveTextContent('InternalFailure: broke'));
      expect(content()).toHaveTextContent(GUIDANCE);
      expect(flashes()).toEqual(['Restore requested for copy.']);
    }

    async function retryDetail() {
      answerReads(
        () => instances('creating'),
        () => instances('creating'),
      );
      fireEvent.click(within(content() as HTMLElement).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(statuses()).toContain('creating'));
      expect(content()).not.toHaveTextContent(GUIDANCE);
      expect(flashes()).toEqual(['Restore requested for copy.']);
    }

    it('keeps its result when the instance fails before the list answers', async () => {
      const { detail, inventory } = await restoreAndHold();
      await act(async () => detail.give(BROKEN));
      await expectDetailFailure();
      expect(others()).not.toContain('copy');
      await act(async () => inventory.give(instances('creating')));
      await waitFor(() => expect(others()).toBe('copy creating'));
      await expectDetailFailure();
      await retryDetail();
    });

    it('keeps its result when the list fails before the instance does', async () => {
      const { detail, inventory } = await restoreAndHold();
      await act(async () => inventory.give(BROKEN));
      await waitFor(() => expect(others()).toBe('failed'));
      expect(statuses()).toContain('Loading DB instance');
      expect(flashes()).toEqual(['Restore requested for copy.']);
      await act(async () => detail.give(BROKEN));
      await expectDetailFailure();
      await retryDetail();
    });

    it('holds an instance read the emulator does not implement, and the list beside it', async () => {
      const { detail, inventory } = await restoreAndHold();
      await act(async () => {
        detail.give(UNSUPPORTED);
        inventory.give(UNSUPPORTED);
      });
      await waitFor(() => expect(others()).toBe('failed'));
      await expectReadHeld(content, 'DB instance', 'Restore requested for copy.');
    });

    it('shows the instance while the list is still being read', async () => {
      const { detail, inventory } = await restoreAndHold();
      await act(async () => detail.give(instances('available')));
      await waitFor(() => expect(statuses()).toContain('available'));
      expect(content()).not.toHaveTextContent(GUIDANCE);
      expect(others()).not.toContain('copy');
      await act(async () => inventory.give(BROKEN));
      await waitFor(() => expect(others()).toBe('failed'));
      expect(statuses()).toContain('available');
      expect(flashes()).toEqual(['Restore requested for copy.']);
    });
  });

  const UNIDENTIFIED: [string, string][] = [
    ['no DB instance', ''],
    ['a DB instance without an identifier', '<DBInstance><DBInstanceStatus>creating</DBInstanceStatus></DBInstance>'],
  ];

  it.each(UNIDENTIFIED)(
    'answered with %s says it was accepted and leads to the list, never to the entered name',
    async (_, answer) => {
      handlers.set(RESTORE, () => {
        handlers.set('DescribeDBInstances', () => refused('InternalFailure', 'broke'));
        return answer;
      });
      const router = await openForm();
      await restored('Entered');
      await waitFor(() => expect(router.state.location.pathname).toBe(INSTANCES));
      await waitFor(() => expect(flashes()).toEqual(['Restore requested from DB snapshot Nightly.']));
      expect(flashes('info')).toEqual(['The emulator did not return the identifier of the new DB instance.']);
      const slot = () => PAGE.findTable()?.findEmptySlot()?.getElement() as HTMLElement;
      await waitFor(() => expect(slot()).toHaveTextContent('InternalFailure: broke'));
      expect(slot()).toHaveTextContent(`${RESTORE} succeeded. Could not refresh DB instances.`);

      handlers.set(
        'DescribeDBInstances',
        () =>
          '<DBInstances><DBInstance><DBInstanceIdentifier>as-held</DBInstanceIdentifier><DBInstanceStatus>available</DBInstanceStatus></DBInstance></DBInstances>',
      );
      fireEvent.click(within(slot()).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(text(PAGE.findTable()?.findBodyCell(1, 2)?.getElement())).toBe('as-held'));
      expect(flashes()).toEqual(['Restore requested from DB snapshot Nightly.']);
      // The list alone was read: nothing was asked for by the entered name.
      expect(inputsOf('DescribeDBInstances').filter((input) => 'DBInstanceIdentifier' in input)).toEqual([]);
    },
  );

  it.each(UNIDENTIFIED)('answered with %s holds a list read the emulator does not implement', async (_, answer) => {
    handlers.set(RESTORE, () => {
      handlers.set('DescribeDBInstances', () => UNSUPPORTED);
      return answer;
    });
    const router = await openForm();
    await restored('Entered');
    await waitFor(() => expect(router.state.location.pathname).toBe(INSTANCES));
    await expectReadHeld(
      () => PAGE.findTable()?.findEmptySlot()?.getElement(),
      'DB instances',
      'Restore requested from DB snapshot Nightly.',
    );
    expect(flashes('info')).toEqual(['The emulator did not return the identifier of the new DB instance.']);
    expect(inputsOf('DescribeDBInstances').filter((input) => 'DBInstanceIdentifier' in input)).toEqual([]);
  });

  it('is sent once while it is in flight and says so only when it is accepted', async () => {
    const write = later();
    handlers.set(RESTORE, () => write.answer);
    const router = await openForm();
    name('copy');
    submit();
    await waitFor(() => expect(inputsOf(RESTORE)).toHaveLength(1));
    submit();
    // The button is held while the restore is in flight, so the form itself is submitted again, as Enter in it does.
    const { form } = screen.getByRole<HTMLInputElement>('textbox', { name: ID });
    const resubmitted = vi.fn();
    form?.addEventListener('submit', resubmitted);
    await act(async () => form?.requestSubmit());
    expect(resubmitted).toHaveBeenCalledOnce();
    expect(flashes()).toEqual([]);
    expect(router.state.location.pathname).toBe(restorePath('Nightly'));
    await act(async () => write.give('<DBInstance><DBInstanceIdentifier>copy</DBInstanceIdentifier></DBInstance>'));
    await waitFor(() => expect(flashes()).toEqual(['Restore requested for copy.']));
    expect(inputsOf(RESTORE)).toHaveLength(1);
  });

  it('that the emulator does not implement is named, and its control stays, unavailable', async () => {
    handlers.set(RESTORE, () => refused('NotImplemented', '', 501));
    await openForm();
    await restored();
    await waitFor(() =>
      expect(text(refusal()?.findContent().getElement())).toContain(`501 Not Implemented for ${RESTORE}.`),
    );
    expect(submitButton()).toHaveAttribute('aria-disabled', 'true');
    submit();
    expect(inputsOf(RESTORE)).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: ID })).toHaveValue('copy');
  });
});

describe('the surface', () => {
  it('has its notice, title, entry, crumbs and links while it loads', async () => {
    const read = later();
    handlers.set('DescribeDBSnapshots', () => read.answer);
    open(restorePath(AUTOMATED));
    await waitFor(() =>
      expect(text(PAGE.findAlert()?.findHeader()?.getElement())).toBe('These DB snapshots are in your local emulator'),
    );
    expect(text(placeholder())).toBe('Loading DB snapshot');
    expect(pageHeader().findHeadingText().getElement().closest('h1')).not.toBeNull();
    const crumbs = PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks() ?? [];
    expect(crumbs.map((crumb) => text(crumb.getElement())).slice(-3)).toEqual(['RDS', 'DB snapshots', TITLE]);
    expect(crumbs.at(-2)?.getElement()).toHaveAttribute('href', SNAPSHOTS);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', SNAPSHOTS);
  });

  it.each([
    [
      'access',
      refused('AccessDenied', 'not allowed', 403),
      ['Access denied', 'DescribeDBSnapshots was refused: not allowed'],
    ],
    [
      'the emulator',
      refused('EmulatorUnavailable', 'refused to connect', 502),
      ['The emulator did not answer', 'refused to connect'],
    ],
    [
      'the service',
      refused('InternalFailure', 'broke'),
      ['The DB snapshot could not be read', 'InternalFailure: broke'],
    ],
  ])('a read failure of %s has its own words and a retry', async (_, failure, words) => {
    handlers.set('DescribeDBSnapshots', () => failure);
    open(restorePath('Nightly'));
    await expectPlaceholder(...words);
    const reads = inputsOf('DescribeDBSnapshots').length;
    fireEvent.click(retry());
    await waitFor(() => expect(inputsOf('DescribeDBSnapshots').length).toBeGreaterThan(reads));
    await expectPlaceholder(...words);
    hold({ id: 'Nightly' });
    fireEvent.click(retry());
    expect(await screen.findByRole('textbox', { name: ID })).toBeInTheDocument();
  });

  it('an unsupported read is named, and its retry stays, unavailable', async () => {
    handlers.set('DescribeDBSnapshots', () => refused('NotImplemented', '', 501));
    open(restorePath('Nightly'));
    await expectPlaceholder('Not implemented by the emulator', '501 Not Implemented for DescribeDBSnapshots');
    const reads = inputsOf('DescribeDBSnapshots').length;
    const again = createWrapper(placeholder()).findButton();
    expect(text(again?.findTextRegion()?.getElement())).toBe('Retry');
    expect(again?.isDisabled()).toBe(true);
    expect(retry()).toHaveAccessibleDescription('The emulator does not implement DescribeDBSnapshots.');
    await act(async () => fireEvent.click(retry()));
    await expectPlaceholder('Not implemented by the emulator');
    expect(inputsOf('DescribeDBSnapshots')).toHaveLength(reads);
    expect(screen.queryByRole('textbox', { name: ID })).toBeNull();
  });

  it.each([
    ['an engine that does not answer', CONNECTED, `The EmuForge engine at ${ENGINE} did not answer`],
    ['an emulator that is not started', NOT_STARTED, 'The DB snapshot could not be read.'],
  ])('%s has its own guidance', async (_, state, words) => {
    connection = state;
    handlers.set('DescribeDBSnapshots', () => Promise.reject(new TypeError('Failed to fetch')));
    open(restorePath('Nightly'));
    await expectPlaceholder(words);
    expect(createWrapper(placeholder()).findButton()?.isDisabled()).toBe(false);
  });
});

describe('Cancel', () => {
  it.each([
    ['clean', async () => undefined],
    [
      'reverted',
      async () => {
        name('copy');
        await choose(SUBNET_GROUP, 'app-net');
        await choose(MULTI_AZ, 'Off');
        addTag(0, 'team', '');
        name('');
        await unset(SUBNET_GROUP);
        await unset(MULTI_AZ);
        fireEvent.click(screen.getByRole('button', { name: 'Remove tag 1' }));
      },
    ],
  ])('leaves a %s form at once', async (_, edit) => {
    const router = await openForm();
    await edit();
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(SNAPSHOTS));
    expect(PAGE.findModal()).toBeNull();
  });

  it('asks before it discards, and sends nothing', async () => {
    const router = await openForm();
    await choose(PARAMETERS, 'app-params');
    const dialog = async () => {
      cancel();
      const modal = await waitFor(() => {
        const found = PAGE.findModal();
        expect(text(found?.findHeader().getElement())).toBe('Discard what you entered?');
        return found;
      });
      return within(modal?.getElement() as HTMLElement);
    };
    fireEvent.click((await dialog()).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await dialog();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(router.state.location.pathname).toBe(restorePath('Nightly'));
    expect(trigger(PARAMETERS)).toHaveTextContent('app-params');
    fireEvent.click((await dialog()).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(SNAPSHOTS));
    expect(inputsOf(RESTORE)).toEqual([]);
  });
});
