import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import { creationDateText } from '../../components/format-date';
import AwsArea from '../../index';
import { useDbSnapshotListing } from './db-snapshot-queries';

// The DB snapshot flows of issue 579 inside the area's layout. The test plays the engine behind the page's `fetch`, so
// each case reads the whole request a screen sends.

const ENGINE = 'http://127.0.0.1:8573';
const EMULATOR = { endpoint: 'https://127.0.0.1:9573', port: 9573 };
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
const DETAIL = `${INSTANCES}/instance/app-db`;
const NAME = 'DB snapshot name';
const FINAL_NAME = 'Final DB snapshot name';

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
  if (typeof answer === 'string') {
    return new Response(
      `<${action}Response xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><${action}Result>${answer}</${action}Result></${action}Response>`,
      { headers },
    );
  }
  const { status, code, message } = answer;
  return new Response(
    `<ErrorResponse><Error><Type>Sender</Type><Code>${code}</Code><Message>${message}</Message></Error></ErrorResponse>`,
    { status, headers },
  );
}

async function engineFetch(request: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const asked = request instanceof Request ? request : new Request(String(request), init);
  if (new URL(asked.url).pathname === '/__emuforge/session') {
    return new Response(JSON.stringify({ token: 'emuforge-test-token-579' }));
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
// What the emulator holds.

const CREATED = '2026-12-20T01:02:03.000Z';

const tag = (name: string, value: string | undefined) => (value === undefined ? '' : `<${name}>${value}</${name}>`);

interface Snapshot {
  id: string;
  type?: string;
  source?: string;
  status?: string;
  progress?: string;
  created?: string;
  engine?: string;
  version?: string;
}

function snapshot(id: string, changes: Partial<Snapshot> = {}): Snapshot {
  return {
    id,
    type: 'manual',
    source: 'app-db',
    status: 'available',
    progress: '100',
    created: CREATED,
    engine: 'postgres',
    version: '18.4',
    ...changes,
  };
}

const snapshotsXml = (items: readonly Snapshot[], marker?: string) =>
  `<DBSnapshots>${items
    .map(
      (item) =>
        `<DBSnapshot>${tag('DBSnapshotIdentifier', item.id)}${tag('SnapshotType', item.type)}${tag('DBInstanceIdentifier', item.source)}${tag('Status', item.status)}${tag('PercentProgress', item.progress)}${tag('SnapshotCreateTime', item.created)}${tag('Engine', item.engine)}${tag('EngineVersion', item.version)}</DBSnapshot>`,
    )
    .join('')}</DBSnapshots>${tag('Marker', marker)}`;

interface Instance {
  id: string;
  cluster?: string;
  status?: string;
}

const instancesXml = (items: readonly Instance[]) =>
  `<DBInstances>${items
    .map(
      ({ id, cluster, status = 'available' }) =>
        `<DBInstance>${tag('DBInstanceIdentifier', id)}${tag('DBInstanceStatus', status)}<Engine>postgres</Engine><EngineVersion>18.4</EngineVersion><MasterUsername>admin1</MasterUsername><DBName>app</DBName>${tag('DBClusterIdentifier', cluster)}</DBInstance>`,
    )
    .join('')}</DBInstances>`;

/** The emulator's DB instances and DB snapshots, as every read finds them. */
function hold({ instances = [], snapshots = [] }: { instances?: Instance[]; snapshots?: Snapshot[] }) {
  const held = { instances, snapshots };
  handlers.set('DescribeDBInstances', ({ DBInstanceIdentifier: id }) => {
    const found = held.instances.filter((instance) => id === undefined || instance.id === id);
    return id !== undefined && found.length === 0
      ? refused('DBInstanceNotFound', `DBInstance ${id} not found.`, 404)
      : instancesXml(found);
  });
  handlers.set('DescribeDBSnapshots', () => snapshotsXml(held.snapshots));
  return held;
}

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

/** A list read held open beside the routed page, as one of an earlier moment is. */
function OtherListing() {
  const { items } = useDbSnapshotListing(ENGINE);
  return <output aria-label="Other listing">{items?.map(({ id, status }) => `${id} ${status}`).join(', ')}</output>;
}

function open(path: string, otherListing = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {otherListing && <OtherListing />}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const PAGE = createWrapper(document.body);
const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

function rows(): string[][] {
  return (PAGE.findTable()?.findRows() ?? []).map((row) =>
    [...row.getElement().querySelectorAll('td, th')].slice(1).map(text),
  );
}

const names = () => rows().map(([name]) => name);

async function expectNames(expected: string[]) {
  await waitFor(() => expect(names()).toEqual(expected));
}

/** A control of the page, outside any dialog. */
function control(name: string): HTMLElement {
  const found = screen
    .getAllByRole('button', { name, hidden: true })
    .find((element) => element.closest('[role="dialog"]') === null);
  if (found === undefined) throw new Error(`Missing control ${name}.`);
  return found;
}

async function press(name: string) {
  await waitFor(() => expect(isDisabled(control(name))).toBe(false));
  fireEvent.click(control(name));
}

const isDisabled = (element: HTMLElement) =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

function reasonOf(element: HTMLElement): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

async function select(name: string) {
  fireEvent.click(await screen.findByRole('radio', { name }));
}

const dialogOf = async () => within(await screen.findByRole('dialog'));
type Dialog = Awaited<ReturnType<typeof dialogOf>>;

const field = (dialog: Dialog, name: string) => dialog.getByRole<HTMLInputElement>('textbox', { name });
const CONFIRM = 'To confirm, type “delete” in the field.';

function enter(dialog: Dialog, name: string, value: string) {
  fireEvent.change(field(dialog, name), { target: { value } });
}

function submit(dialog: Dialog, name: string) {
  fireEvent.click(dialog.getByRole('button', { name }));
}

function flashes(type: 'success' | 'error' | 'info'): string[] {
  return (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) =>
    text(item.findContent()?.getElement() as Element),
  );
}

async function expectSuccess(content: string) {
  await waitFor(() => expect(flashes('success')).toEqual([content]));
}

async function openTake() {
  await press('Take DB snapshot');
  return dialogOf();
}

/** Opens the delete dialog of `app-db` from its page or from the list. */
async function openInstanceDelete(path: string) {
  if (path === INSTANCES) await select('app-db');
  await press('Delete');
  return dialogOf();
}

function takeFinal(dialog: Dialog, name: string) {
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Take a final DB snapshot' }));
  enter(dialog, FINAL_NAME, name);
}

async function openSnapshotDelete(name: string) {
  await select(name);
  await press('Delete');
  return dialogOf();
}

// ---------------------------------------------------------------------------------------------------------------

describe('the DB snapshot list', () => {
  it('pages every type on the service marker, keeps identities exact and starts over on Refresh', async () => {
    const automated = 'rds:app-db-2026-12-20-01-02';
    handlers.set('DescribeDBSnapshots', ({ Marker }) =>
      Marker === undefined
        ? snapshotsXml(
            [
              snapshot('Nightly'),
              snapshot('nightly', { source: 'gone-db', status: 'creating', progress: '40' }),
              snapshot('app-db-final', { engine: 'aurora-postgresql', version: '17.9' }),
            ],
            'page-2',
          )
        : snapshotsXml([snapshot(automated, { type: 'automated' }), { id: 'bare' }]),
    );
    open(SNAPSHOTS);
    const created = creationDateText(new Date(CREATED));
    await waitFor(() =>
      expect(rows()).toEqual([
        ['Nightly', 'available', '100%', 'manual', 'app-db', 'postgres 18.4', created],
        ['nightly', 'creating', '40%', 'manual', 'gone-db', 'postgres 18.4', created],
        ['app-db-final', 'available', '100%', 'manual', 'app-db', 'aurora-postgresql 17.9', created],
      ]),
    );
    expect(
      PAGE.findTable()
        ?.findColumnHeaders()
        .slice(1)
        .map((header) => text(header.getElement())),
    ).toEqual(['DB snapshot name', 'Status', 'Progress', 'Type', 'Source DB instance', 'Engine', 'Created']);
    expect(inputsOf('DescribeDBSnapshots')).toEqual([{ MaxRecords: '20' }]);

    await select('nightly');
    expect(screen.getByRole('radio', { name: 'nightly' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Nightly' })).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(rows()).toEqual([
        [automated, 'available', '100%', 'automated', 'app-db', 'postgres 18.4', created],
        ['bare', '-', '-', '-', '-', '-', '-'],
      ]),
    );
    expect(inputsOf('DescribeDBSnapshots').at(-1)).toEqual({ MaxRecords: '20', Marker: 'page-2' });
    expect(reasonOf(control('Delete'))).toBe('Select one DB snapshot.');

    fireEvent.click(control('Refresh'));
    await expectNames(['Nightly', 'nightly', 'app-db-final']);
    expect(inputsOf('DescribeDBSnapshots').at(-1)).toEqual({ MaxRecords: '20' });
    expect(PAGE.findPagination()?.findCurrentPage().getElement()).toHaveTextContent('1');
    // The sources are never looked up.
    expect(new Set(sent.map(({ action }) => action))).toEqual(new Set(['DescribeDBSnapshots']));
  });

  it.each([
    ['manual', 'Before-Upgrade'],
    ['automated', 'rds:app-db-2026-12-20-01-02'],
  ])('deletes one %s DB snapshot by its exact typed name', async (type, name) => {
    const held = hold({ snapshots: [snapshot(name, { type }), snapshot('kept')] });
    handlers.set('DeleteDBSnapshot', ({ DBSnapshotIdentifier }) => {
      held.snapshots = held.snapshots.filter(({ id }) => id !== DBSnapshotIdentifier);
      return '';
    });
    open(SNAPSHOTS);
    let dialog = await openSnapshotDelete(name);
    expect(dialog.getByText(/^Delete DB snapshot .*This cannot be undone\.$/)).toHaveTextContent(
      `Delete DB snapshot ${name}? This cannot be undone.`,
    );
    const label = `Enter ${name} to confirm.`;
    enter(dialog, label, name.toUpperCase());
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
    submit(dialog, 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(inputsOf('DeleteDBSnapshot')).toEqual([]);

    dialog = await openSnapshotDelete(name);
    enter(dialog, label, name);
    submit(dialog, 'Delete');
    await expectSuccess(`DB snapshot ${name} deleted.`);
    expect(inputsOf('DeleteDBSnapshot')).toEqual([{ DBSnapshotIdentifier: name }]);
    await expectNames(['kept']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps a refused delete open with its reason', async () => {
    hold({ snapshots: [snapshot('old')] });
    handlers.set('DeleteDBSnapshot', () => refused('DBSnapshotNotFound', 'DBSnapshot old not found.', 404));
    open(SNAPSHOTS);
    const dialog = await openSnapshotDelete('old');
    enter(dialog, 'Enter old to confirm.', 'old');
    submit(dialog, 'Delete');
    expect(await dialog.findByText(/DBSnapshot old not found\./)).toHaveTextContent('DBSnapshotNotFound');
    expect(field(dialog, 'Enter old to confirm.')).toHaveValue('old');
    expect(flashes('success')).toEqual([]);
  });

  it('keeps the success when the row goes before the answer, and a late older read never brings it back', async () => {
    const held = hold({ snapshots: [snapshot('old', { status: 'deleting' }), snapshot('kept')] });
    const removal = later();
    handlers.set('DeleteDBSnapshot', () => removal.answer);
    open(SNAPSHOTS, true);
    const dialog = await openSnapshotDelete('old');
    enter(dialog, 'Enter old to confirm.', 'old');
    submit(dialog, 'Delete');
    await waitFor(() => expect(inputsOf('DeleteDBSnapshot')).toHaveLength(1));

    // The list, read again by itself, no longer has the row while the delete waits for its answer.
    const stale = snapshotsXml(held.snapshots);
    held.snapshots = [snapshot('kept', { status: 'creating' })];
    await expectNames(['kept']);
    expect(field(dialog, 'Enter old to confirm.')).toHaveValue('old');

    // The next read starts before the answer and holds the older page.
    const late = later();
    const reads = inputsOf('DescribeDBSnapshots').length;
    handlers.set('DescribeDBSnapshots', () => late.answer);
    await waitFor(() => expect(inputsOf('DescribeDBSnapshots').length).toBeGreaterThan(reads));
    handlers.set('DescribeDBSnapshots', () => snapshotsXml([snapshot('kept')]));
    await act(async () => removal.give(''));
    await expectSuccess('DB snapshot old deleted.');
    await waitFor(() => expect(rows()[0]?.[1]).toBe('available'));
    await act(async () => late.give(stale));
    expect(names()).toEqual(['kept']);
    expect(screen.getByLabelText('Other listing')).toHaveTextContent('kept available');
    expect(flashes('success')).toEqual(['DB snapshot old deleted.']);
  });

  it('says a delete succeeded when the list cannot be read after it, until a retry reads it', async () => {
    hold({ snapshots: [snapshot('old')] });
    handlers.set('DeleteDBSnapshot', () => {
      handlers.set('DescribeDBSnapshots', () => refused('InternalFailure', 'broke'));
      return '';
    });
    open(SNAPSHOTS);
    const dialog = await openSnapshotDelete('old');
    enter(dialog, 'Enter old to confirm.', 'old');
    submit(dialog, 'Delete');
    const guidance = 'DeleteDBSnapshot succeeded. Could not refresh DB snapshots.';
    expect(await screen.findByText(guidance)).toBeInTheDocument();
    expect(flashes('success')).toEqual(['DB snapshot old deleted.']);
    hold({ snapshots: [snapshot('kept')] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await expectNames(['kept']);
    handlers.set('DescribeDBSnapshots', () => refused('InternalFailure', 'broke'));
    fireEvent.click(control('Refresh'));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText(guidance)).toBeNull();
  });
});

describe('taking a DB snapshot', () => {
  it.each([
    ['a standalone DB instance', undefined],
    ['a member of a DB cluster', 'app-aur'],
  ])('of %s sends the fixed source, the name and the checked tags in order', async (_, cluster) => {
    hold({ instances: [cluster === undefined ? { id: 'app-db' } : { id: 'app-db', cluster }] });
    const router = open(DETAIL);
    let dialog = await openTake();
    expect(screen.getByRole('dialog')).toHaveTextContent('Take a snapshot of app-db.');
    enter(dialog, NAME, 'never-sent');
    submit(dialog, 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    dialog = await openTake();
    submit(dialog, 'Take DB snapshot');
    expect(await dialog.findByText('Enter a value for DB snapshot name.')).toBeInTheDocument();
    expect(field(dialog, NAME)).toHaveFocus();
    enter(dialog, NAME, 'Before-Upgrade');

    const addTag = (index: number, key: string, value: string) => {
      submit(dialog, 'Add tag');
      const change = (label: RegExp, next: string) =>
        fireEvent.change(dialog.getAllByRole('textbox', { name: label })[index] as HTMLElement, {
          target: { value: next },
        });
      change(/^Key/, key);
      change(/^Value/, value);
    };
    addTag(0, 'team', 'studio');
    addTag(1, '', 'orphan');
    submit(dialog, 'Take DB snapshot');
    expect(await dialog.findByText('Enter a key.')).toBeInTheDocument();
    const second = () => dialog.getAllByRole('textbox', { name: /^Key/ })[1] as HTMLElement;
    expect(second()).toHaveFocus();
    fireEvent.change(second(), { target: { value: 'team' } });
    expect(await dialog.findByText('This key is already used.')).toBeInTheDocument();
    submit(dialog, 'Take DB snapshot');
    expect(inputsOf('CreateDBSnapshot')).toEqual([]);

    fireEvent.change(second(), { target: { value: 'Alpha' } });
    submit(dialog, 'Take DB snapshot');
    await waitFor(() => expect(router.state.location.pathname).toBe(SNAPSHOTS));
    expect(inputsOf('CreateDBSnapshot')).toEqual([
      {
        DBInstanceIdentifier: 'app-db',
        DBSnapshotIdentifier: 'Before-Upgrade',
        'Tags.Tag.1.Key': 'team',
        'Tags.Tag.1.Value': 'studio',
        'Tags.Tag.2.Key': 'Alpha',
        'Tags.Tag.2.Value': 'orphan',
      },
    ]);
  });

  it('leaves Tags out without a row', async () => {
    hold({ instances: [{ id: 'app-db' }] });
    open(DETAIL);
    const dialog = await openTake();
    enter(dialog, NAME, 'plain');
    submit(dialog, 'Take DB snapshot');
    await expectSuccess('Snapshot requested for app-db.');
    expect(inputsOf('CreateDBSnapshot')).toEqual([{ DBInstanceIdentifier: 'app-db', DBSnapshotIdentifier: 'plain' }]);
  });

  it('shows the requested snapshot as it is read, whatever an older list read answers last', async () => {
    const held = hold({ instances: [{ id: 'app-db' }] });
    const stale = later();
    handlers.set('DescribeDBSnapshots', () => stale.answer);
    open(DETAIL, true);
    const dialog = await openTake();
    enter(dialog, NAME, 'fresh');
    await waitFor(() => expect(inputsOf('DescribeDBSnapshots')).toHaveLength(1));
    held.snapshots = [snapshot('fresh', { status: 'creating', progress: '0' })];
    handlers.set('DescribeDBSnapshots', () => snapshotsXml(held.snapshots));
    submit(dialog, 'Take DB snapshot');
    await waitFor(() => expect(rows()[0]?.slice(0, 3)).toEqual(['fresh', 'creating', '0%']));
    await act(async () => stale.give(snapshotsXml([])));
    expect(names()).toEqual(['fresh']);
    expect(screen.getByLabelText('Other listing')).toHaveTextContent('fresh creating');
    expect(flashes('success')).toEqual(['Snapshot requested for app-db.']);

    held.snapshots = [snapshot('fresh')];
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(rows()[0]?.slice(0, 3)).toEqual(['fresh', 'available', '100%']));
    expect(flashes('success')).toEqual(['Snapshot requested for app-db.']);
  });

  it('keeps the result apart from a list that cannot be read after it', async () => {
    hold({ instances: [{ id: 'app-db' }] });
    handlers.set('DescribeDBSnapshots', () => refused('InternalFailure', 'broke'));
    open(DETAIL);
    const dialog = await openTake();
    enter(dialog, NAME, 'fresh');
    submit(dialog, 'Take DB snapshot');
    expect(await screen.findByText('CreateDBSnapshot succeeded. Could not refresh DB snapshots.')).toBeInTheDocument();
    expect(PAGE.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent(/InternalFailure: broke/);
    expect(flashes('success')).toEqual(['Snapshot requested for app-db.']);
    hold({ snapshots: [snapshot('fresh')] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await expectNames(['fresh']);
  });

  it.each([
    ['a duplicate name', 'DBSnapshotAlreadyExists', 400],
    ['an invalid name', 'InvalidParameterValue', 400],
    ['a missing source', 'DBInstanceNotFound', 404],
    ['a stopped source', 'InvalidDBInstanceState', 400],
  ])('keeps the inputs of %s refused, to send again', async (_, code, status) => {
    const stopped = code === 'InvalidDBInstanceState';
    hold({ instances: [stopped ? { id: 'app-db', status: 'stopped' } : { id: 'app-db' }] });
    handlers.set('CreateDBSnapshot', () => refused(code, `Refused by ${code}.`, status));
    const router = open(DETAIL);
    const dialog = await openTake();
    enter(dialog, NAME, 'taken');
    submit(dialog, 'Add tag');
    enter(dialog, 'Key', 'team');
    submit(dialog, 'Take DB snapshot');
    expect(await dialog.findByText(new RegExp(`Refused by ${code}\\.`))).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(DETAIL);
    expect(flashes('success')).toEqual([]);
    expect(field(dialog, NAME)).toHaveValue('taken');
    expect(field(dialog, 'Key')).toHaveValue('team');

    handlers.set('CreateDBSnapshot', () => '');
    enter(dialog, NAME, 'free');
    submit(dialog, 'Take DB snapshot');
    await expectSuccess('Snapshot requested for app-db.');
    expect(inputsOf('CreateDBSnapshot').map((input) => input.DBSnapshotIdentifier)).toEqual(['taken', 'free']);
  });
});

describe('deleting a DB instance', () => {
  for (const path of [INSTANCES, DETAIL]) {
    const place = path === INSTANCES ? 'the list' : 'its page';

    it(`from ${place} skips the final snapshot by default and after switching back`, async () => {
      hold({ instances: [{ id: 'app-db' }] });
      open(path);
      const dialog = await openInstanceDelete(path);
      const warning = 'app-db is deleted from the local emulator with no final snapshot. This cannot be undone.';
      expect(screen.getByRole('dialog')).toHaveTextContent(warning);
      takeFinal(dialog, 'not-sent');
      expect(screen.getByRole('dialog')).not.toHaveTextContent(warning);
      fireEvent.click(dialog.getByRole('checkbox', { name: 'Take a final DB snapshot' }));
      expect(screen.getByRole('dialog')).toHaveTextContent(warning);
      expect(dialog.queryByRole('textbox', { name: FINAL_NAME })).toBeNull();
      enter(dialog, CONFIRM, 'delete');
      submit(dialog, 'Delete');
      await expectSuccess('Deleting app-db');
      expect(inputsOf('DeleteDBInstance')).toEqual([{ DBInstanceIdentifier: 'app-db', SkipFinalSnapshot: 'true' }]);
    });

    it(`from ${place} asks for a final snapshot by its exact name, still confirmed by typing delete`, async () => {
      hold({ instances: [{ id: 'app-db' }] });
      open(path);
      const dialog = await openInstanceDelete(path);
      takeFinal(dialog, '');
      enter(dialog, CONFIRM, 'delete');
      submit(dialog, 'Delete');
      expect(await dialog.findByText('Enter a value for Final DB snapshot name.')).toBeInTheDocument();
      expect(field(dialog, FINAL_NAME)).toHaveFocus();
      enter(dialog, FINAL_NAME, 'App-Final');
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Delete app-db and request final DB snapshot App-Final? This cannot be undone.',
      );
      enter(dialog, CONFIRM, 'Delete');
      expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
      expect(inputsOf('DeleteDBInstance')).toEqual([]);
      enter(dialog, CONFIRM, 'delete');
      submit(dialog, 'Delete');
      await expectSuccess('Deleting app-db. Final DB snapshot App-Final requested.');
      expect(inputsOf('DeleteDBInstance')).toEqual([
        { DBInstanceIdentifier: 'app-db', FinalDBSnapshotIdentifier: 'App-Final' },
      ]);
    });

    it.each([
      ['a duplicate final name', 'DBSnapshotAlreadyExists', 'DBSnapshot kept already exists.'],
      ['deletion protection', 'InvalidParameterCombination', 'Cannot delete protected DB Instance.'],
    ])(
      `from ${place} keeps the name and the confirmation on %s, whatever the reads after it answer`,
      async (_, code, message) => {
        hold({ instances: [{ id: 'app-db' }] });
        handlers.set('DeleteDBInstance', () => {
          handlers.set('DescribeDBInstances', () => refused('InternalFailure', 'broke'));
          return refused(code, message);
        });
        open(path);
        const dialog = await openInstanceDelete(path);
        takeFinal(dialog, 'kept');
        enter(dialog, CONFIRM, 'delete');
        submit(dialog, 'Delete');
        expect(await dialog.findByText(new RegExp(message))).toHaveTextContent(code);
        await screen.findAllByText(/InternalFailure/);
        expect(field(dialog, FINAL_NAME)).toHaveValue('kept');
        expect(field(dialog, CONFIRM)).toHaveValue('delete');
        expect(flashes('success')).toEqual([]);

        submit(dialog, 'Cancel');
        hold({ instances: [{ id: 'app-db' }] });
        fireEvent.click(control('Refresh'));
        const again = await openInstanceDelete(path);
        expect(again.queryByText(new RegExp(message))).toBeNull();
        expect(field(again, CONFIRM)).toHaveValue('');
      },
    );

    it.each([
      ['a standalone DB instance', undefined],
      ['a member', 'app-aur'],
    ])(
      `from ${place} names the final snapshot of %s when a refresh fails, and the inventory then holds it`,
      async (_, cluster) => {
        const held = hold({
          instances: [cluster === undefined ? { id: 'app-db' } : { id: 'app-db', cluster }],
          snapshots: [snapshot('earlier')],
        });
        handlers.set('DeleteDBInstance', ({ FinalDBSnapshotIdentifier = '' }) => {
          held.instances = [];
          held.snapshots = [...held.snapshots, snapshot(FinalDBSnapshotIdentifier)];
          handlers.set('DescribeDBInstances', () => refused('InternalFailure', 'broke'));
          return '';
        });
        const router = open(path, true);
        await waitFor(() => expect(screen.getByLabelText('Other listing')).toHaveTextContent(/^earlier available$/));
        const dialog = await openInstanceDelete(path);
        takeFinal(dialog, 'App-Final');
        enter(dialog, CONFIRM, 'delete');
        submit(dialog, 'Delete');
        const result = 'Deleting app-db. Final DB snapshot App-Final requested.';
        await expectSuccess(result);
        expect(
          await screen.findByText('DeleteDBInstance succeeded. Could not refresh DB instances.'),
        ).toBeInTheDocument();
        expect(flashes('success')).toEqual([result]);
        await waitFor(() =>
          expect(screen.getByLabelText('Other listing')).toHaveTextContent('earlier available, App-Final available'),
        );

        hold({ snapshots: held.snapshots });
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        expect(await screen.findByText('No DB instances')).toBeInTheDocument();
        expect(flashes('success')).toEqual([result]);

        await act(() => router.navigate(SNAPSHOTS));
        await expectNames(['earlier', 'App-Final']);
        expect(rows()[1]?.slice(3, 5)).toEqual(['manual', 'app-db']);
      },
    );
  }
});

describe('the surfaces', () => {
  it('the inventory has its notice, title, entry, crumbs and links', async () => {
    const read = later();
    handlers.set('DescribeDBSnapshots', () => read.answer);
    const router = open(SNAPSHOTS);
    expect(await screen.findByText('These DB snapshots are in your local emulator')).toBeInTheDocument();
    expect(screen.getByText('Loading DB snapshots')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /^DB snapshots/ })).toBeInTheDocument();
    expect(
      PAGE.findBreadcrumbGroup()
        ?.findBreadcrumbLinks()
        .map((crumb) => text(crumb.getElement()))
        .slice(-2),
    ).toEqual(['RDS', 'DB snapshots']);
    expect(PAGE.findSideNavigation()?.findActiveLink()?.getElement()).toHaveAttribute('href', SNAPSHOTS);

    await act(async () => read.give(snapshotsXml([])));
    expect(await screen.findByText('No DB snapshots found.')).toBeInTheDocument();
    const empty = PAGE.findTable()?.findEmptySlot()?.getElement() as HTMLElement;
    fireEvent.click(within(empty).getByRole('link', { name: 'DB instances' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(INSTANCES));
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
      'an unsupported read',
      refused('NotImplemented', '', 501),
      ['Not implemented by the emulator', '501 Not Implemented for DescribeDBSnapshots'],
    ],
    ['the service', refused('InternalFailure', 'broke'), ['Could not load DB snapshots.', 'InternalFailure: broke']],
  ])('a list failure of %s has its own words and a retry', async (_, failure, words) => {
    handlers.set('DescribeDBSnapshots', () => failure);
    open(SNAPSHOTS);
    const first = await screen.findByRole('button', { name: 'Retry' });
    const reads = inputsOf('DescribeDBSnapshots').length;
    fireEvent.click(first);
    await waitFor(() => expect(inputsOf('DescribeDBSnapshots').length).toBeGreaterThan(reads));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    for (const word of words) expect(PAGE.findTable()?.findEmptySlot()?.getElement()).toHaveTextContent(word);
    hold({ snapshots: [snapshot('back')] });
    fireEvent.click(retry);
    await expectNames(['back']);
  });

  it('an engine that does not answer and an emulator that is not started have different words', async () => {
    handlers.set('DescribeDBSnapshots', () => Promise.reject(new TypeError('Failed to fetch')));
    const first = open(SNAPSHOTS);
    const empty = () => PAGE.findTable()?.findEmptySlot()?.getElement();
    await waitFor(() => expect(empty()).toHaveTextContent(`The EmuForge engine at ${ENGINE} did not answer`));
    connection = NOT_STARTED;
    await act(() => first.navigate(INSTANCES));
    await act(() => first.navigate(SNAPSHOTS));
    await waitFor(() => expect(empty()).toHaveTextContent('Not started on port 9573'));
    expect(within(empty() as HTMLElement).getByRole('link', { name: 'Connection status' })).toBeInTheDocument();
  });

  it('an unsupported CreateDBSnapshot is named and its control stays, unavailable', async () => {
    hold({ instances: [{ id: 'app-db' }] });
    handlers.set('CreateDBSnapshot', () => refused('NotImplemented', '', 501));
    open(DETAIL);
    expect(await screen.findByText('These DB instances are in your local emulator')).toBeInTheDocument();
    const dialog = await openTake();
    enter(dialog, NAME, 'fresh');
    submit(dialog, 'Take DB snapshot');
    await waitFor(() =>
      expect(flashes('info')).toEqual([expect.stringContaining('Not Implemented for CreateDBSnapshot')]),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(isDisabled(control('Take DB snapshot'))).toBe(true);
    expect(reasonOf(control('Take DB snapshot'))).toBe('The emulator does not implement CreateDBSnapshot.');
  });

  it('an unsupported DeleteDBSnapshot is named and its control stays, unavailable', async () => {
    hold({ snapshots: [snapshot('old')] });
    handlers.set('DeleteDBSnapshot', () => refused('NotImplemented', '', 501));
    open(SNAPSHOTS);
    const dialog = await openSnapshotDelete('old');
    enter(dialog, 'Enter old to confirm.', 'old');
    submit(dialog, 'Delete');
    await waitFor(() =>
      expect(flashes('info')).toEqual([expect.stringContaining('Not Implemented for DeleteDBSnapshot')]),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(reasonOf(control('Delete'))).toBe('The emulator does not implement DeleteDBSnapshot.');
    expect(names()).toEqual(['old']);
  });

  it.each([INSTANCES, DETAIL])(
    'an unsupported DeleteDBInstance at %s is named and its control stays, unavailable',
    async (path) => {
      hold({ instances: [{ id: 'app-db' }] });
      handlers.set('DeleteDBInstance', () => refused('NotImplemented', '', 501));
      open(path);
      const dialog = await openInstanceDelete(path);
      takeFinal(dialog, 'App-Final');
      enter(dialog, CONFIRM, 'delete');
      submit(dialog, 'Delete');
      await waitFor(() =>
        expect(flashes('info')).toEqual([expect.stringContaining('Not Implemented for DeleteDBInstance')]),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(reasonOf(control('Delete'))).toBe('The emulator does not implement DeleteDBInstance.');
    },
  );
});

describe('a write in flight', () => {
  it.each([
    ['CreateDBSnapshot', 'Snapshot requested for app-db.'],
    ['DeleteDBSnapshot', 'DB snapshot old deleted.'],
    ['DeleteDBInstance', 'Deleting app-db. Final DB snapshot App-Final requested.'],
  ])('%s is sent once and says so only when it is accepted', async (operation, result) => {
    hold({ instances: [{ id: 'app-db' }], snapshots: [snapshot('old')] });
    const write = later();
    handlers.set(operation, () => write.answer);
    open(operation === 'DeleteDBSnapshot' ? SNAPSHOTS : DETAIL);
    let dialog: Dialog;
    let button = 'Delete';
    let last: string;
    if (operation === 'CreateDBSnapshot') {
      dialog = await openTake();
      button = 'Take DB snapshot';
      last = NAME;
      enter(dialog, last, 'fresh');
    } else if (operation === 'DeleteDBSnapshot') {
      dialog = await openSnapshotDelete('old');
      last = 'Enter old to confirm.';
      enter(dialog, last, 'old');
    } else {
      dialog = await openInstanceDelete(DETAIL);
      takeFinal(dialog, 'App-Final');
      last = CONFIRM;
      enter(dialog, last, 'delete');
    }
    submit(dialog, button);
    await waitFor(() => expect(inputsOf(operation)).toHaveLength(1));
    submit(dialog, button);
    fireEvent.keyDown(field(dialog, last), { key: 'Enter', keyCode: 13 });
    submit(dialog, 'Cancel');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(flashes('success')).toEqual([]);
    await act(async () => write.give(''));
    await expectSuccess(result);
    expect(inputsOf(operation)).toHaveLength(1);
  });
});
