import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import AwsArea from '../../index';
import { useClusterListing } from './cluster-queries';
import { useInstanceListing } from './queries';

// The tags of issue 584 on the four kinds that show them, inside the area's layout. The test plays the engine behind
// the page's `fetch`, so each case reads the whole request a screen sends.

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

const LIST = 'ListTagsForResource';
const SAVE = 'AddTagsToResource';
const REMOVE = 'RemoveTagsFromResource';

interface Surface {
  /** The kind as the screen names it. */
  word: string;
  id: string;
  arn: string;
  path: string;
  /** The read that holds the resource, and the notice's word. */
  read: string;
  notice: string;
  /** A snapshot's tags are opened from its row. */
  listed: boolean;
}

const arnOf = (kind: string, id: string) => `arn:aws:rds:us-east-1:000000000000:${kind}:${id}`;
const INSTANCE: Surface = {
  word: 'DB instance',
  id: 'app-db',
  arn: arnOf('db', 'app-db'),
  path: '/aws/rds/instances/instance/app-db',
  read: 'DescribeDBInstances',
  notice: 'DB instances',
  listed: false,
};
const CLUSTER: Surface = {
  word: 'DB cluster',
  id: 'app-aur',
  arn: arnOf('cluster', 'app-aur'),
  path: '/aws/rds/clusters/cluster/app-aur',
  read: 'DescribeDBClusters',
  notice: 'DB clusters',
  listed: false,
};
const SNAPSHOT: Surface = {
  word: 'DB snapshot',
  id: 'Before-Upgrade',
  arn: arnOf('snapshot', 'before-upgrade-as-returned'),
  path: '/aws/rds/db-snapshots',
  read: 'DescribeDBSnapshots',
  notice: 'DB snapshots',
  listed: true,
};
const AUTOMATED: Surface = {
  ...SNAPSHOT,
  id: 'rds:app-db-2026-12-20-01-02',
  arn: arnOf('snapshot', 'rds:app-db-2026-12-20-01-02'),
};
const CLUSTER_SNAPSHOT: Surface = {
  word: 'DB cluster snapshot',
  id: 'aur-nightly',
  arn: arnOf('cluster-snapshot', 'aur-nightly'),
  path: '/aws/rds/cluster-snapshots',
  read: 'DescribeDBClusterSnapshots',
  notice: 'DB cluster snapshots',
  listed: true,
};
const SURFACES: readonly [string, Surface][] = [
  ['a DB instance', INSTANCE],
  ['a DB cluster', CLUSTER],
  ['a manual DB snapshot', SNAPSHOT],
  ['an automated DB snapshot', AUTOMATED],
  ['a DB cluster snapshot', CLUSTER_SNAPSHOT],
];

// ---------------------------------------------------------------------------------------------------------------
// The engine, and what the emulator holds.

type Input = Record<string, string>;
interface Refusal {
  status: number;
  code: string;
  message: string;
}
type Answer = string | Refusal;
type Handler = (input: Input) => Answer | Promise<Answer>;
type HeldTag = [key: string, value?: string];

let handlers: Map<string, Handler>;
let sent: { action: string; input: Input }[];
let held: Map<string, HeldTag[]>;

const refused = (code: string, message: string, status = 400): Refusal => ({ status, code, message });
const inputsOf = (action: string) => sent.filter((request) => request.action === action).map(({ input }) => input);
const escaped = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const element = (name: string, value: string | undefined) =>
  value === undefined ? '' : `<${name}>${escaped(value)}</${name}>`;
const tagsXml = (tags: readonly HeldTag[]) =>
  `<TagList>${tags.map(([key, value]) => `<Tag>${element('Key', key)}${element('Value', value)}</Tag>`).join('')}</TagList>`;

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
    return new Response(JSON.stringify({ token: 'emuforge-test-token-584' }));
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

interface Row {
  id: string;
  arn?: string;
}

const RESOURCES: Readonly<Record<string, (rows: readonly Row[]) => string>> = {
  DescribeDBInstances: (rows) =>
    `<DBInstances>${rows.map(({ id, arn }) => `<DBInstance>${element('DBInstanceIdentifier', id)}${element('DBInstanceArn', arn)}<DBInstanceStatus>available</DBInstanceStatus><Engine>postgres</Engine></DBInstance>`).join('')}</DBInstances>`,
  DescribeDBClusters: (rows) =>
    `<DBClusters>${rows.map(({ id, arn }) => `<DBCluster>${element('DBClusterIdentifier', id)}${element('DBClusterArn', arn)}<Status>available</Status><Engine>aurora-postgresql</Engine></DBCluster>`).join('')}</DBClusters>`,
  DescribeDBSnapshots: (rows) =>
    `<DBSnapshots>${rows.map(({ id, arn }) => `<DBSnapshot>${element('DBSnapshotIdentifier', id)}${element('DBSnapshotArn', arn)}<Status>available</Status><SnapshotType>${id.startsWith('rds:') ? 'automated' : 'manual'}</SnapshotType></DBSnapshot>`).join('')}</DBSnapshots>`,
  DescribeDBClusterSnapshots: (rows) =>
    `<DBClusterSnapshots>${rows.map(({ id, arn }) => `<DBClusterSnapshot>${element('DBClusterSnapshotIdentifier', id)}${element('DBClusterSnapshotArn', arn)}<Status>available</Status><Engine>aurora-postgresql</Engine></DBClusterSnapshot>`).join('')}</DBClusterSnapshots>`,
};

/** The emulator holds `surface`, any `others` of its kind, and its tags, which each write changes. */
function hold(surface: Surface, tags: HeldTag[], others: readonly Row[] = []) {
  held.set(surface.arn, tags);
  handlers.set(surface.read, () => RESOURCES[surface.read]?.([surface, ...others]) ?? '');
  handlers.set(LIST, ({ ResourceName = '' }) => tagsXml(held.get(ResourceName) ?? []));
  handlers.set(SAVE, ({ ResourceName = '', 'Tags.Tag.1.Key': key = '', 'Tags.Tag.1.Value': value = '' }) => {
    const now = held.get(ResourceName) ?? [];
    const at = now.findIndex(([each]) => each === key);
    held.set(
      ResourceName,
      at < 0 ? [...now, [key, value]] : now.map((tag, index) => (index === at ? [key, value] : tag)),
    );
    return '';
  });
  handlers.set(REMOVE, ({ ResourceName = '', 'TagKeys.member.1': key }) => {
    held.set(
      ResourceName,
      (held.get(ResourceName) ?? []).filter(([each]) => each !== key),
    );
    return '';
  });
}

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.

let connection: AreaConnection;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const connect = (next: AreaConnection) =>
  act(() => {
    connection = next;
    for (const listener of listeners) listener();
  });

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
      connection={useSyncExternalStore(subscribe, () => connection)}
    />
  );
}

/** The lists of the databases, held open beside the routed page. */
function OtherLists() {
  const instances = useInstanceListing(ENGINE);
  const clusters = useClusterListing(ENGINE);
  return <output>{[...(instances.items ?? []), ...(clusters.items ?? [])].map(({ id }) => id).join(' ')}</output>;
}

const PAGE = createWrapper(document.body);
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

function open(path: string, otherLists = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {otherLists && <OtherLists />}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const select = async (name: string) => fireEvent.click(await screen.findByRole('radio', { name }));

/** Opens the page of `surface`, and the tags of a snapshot from its row. */
async function openTags(surface: Surface, otherLists = false) {
  const router = open(surface.path, otherLists);
  if (surface.listed) {
    await select(surface.id);
    fireEvent.click(control('Tags'));
  }
  await waitFor(() => expect(tagsTable()).toBeDefined());
  return router;
}

const tagsTable = () =>
  PAGE.findAllTables().find(
    (table) => text(table.findHeaderSlot()?.findHeader()?.findHeadingText().getElement()) === 'Tags',
  );

function tagRows(): string[][] {
  const table = tagsTable();
  return (table?.findRows() ?? []).map((_, row) =>
    [2, 3].map((column) => text(table?.findBodyCell(row + 1, column)?.getElement())),
  );
}

const expectTags = (expected: string[][]) => waitFor(() => expect(tagRows()).toEqual(expected));
const emptySlot = () => tagsTable()?.findEmptySlot()?.getElement() as HTMLElement;
const retry = () => within(emptySlot()).getByRole('button', { name: 'Retry' });
const loadingText = () => text(tagsTable()?.findLoadingText()?.getElement());

/** What the page shows of `surface` itself: its list's empty slot, or its own page's content. */
const resourceProblem = ({ listed }: Surface) =>
  text(
    listed
      ? PAGE.findTable()?.findEmptySlot()?.getElement()
      : PAGE.findContentLayout()?.findContent().findContainer()?.findContent().getElement(),
  );

/** A control of the page, outside any dialog. */
function control(name: string): HTMLElement {
  const found = screen
    .getAllByRole('button', { name, hidden: true })
    .find((node) => node.closest('[role="dialog"]') === null);
  if (found === undefined) throw new Error(`Missing control ${name}.`);
  return found;
}

const isDisabled = (node: HTMLElement) =>
  (node as HTMLButtonElement).disabled || node.getAttribute('aria-disabled') === 'true';

function reasonOf(node: HTMLElement): string {
  return (node.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

function modal() {
  const found = PAGE.findModal();
  if (found === null) throw new Error('No dialog is open.');
  return found;
}

const modalText = () => text(modal().findContent().getElement());
const dialogOf = async () => within(await waitFor(() => modal().getElement()));

async function press(name: string) {
  await waitFor(() => expect(isDisabled(control(name))).toBe(false));
  fireEvent.click(control(name));
  return dialogOf();
}

/** The error of the dialog's field `label`. Never read inside a `waitFor`: jsdom touches the tree to answer it. */
const errorOf = (label: string) =>
  text(
    modal()
      .findContent()
      .findAllFormFields()
      .find((each) => text(each.findLabel()?.getElement()) === label)
      ?.findError()
      ?.getElement(),
  );
const refusalText = () => text(modal().findContent().findAlert()?.getElement());

type Dialog = Awaited<ReturnType<typeof press>>;
const field = (dialog: Dialog, name: string) => dialog.getByRole<HTMLInputElement>('textbox', { name });
const enter = (dialog: Dialog, name: string, value: string) =>
  fireEvent.change(field(dialog, name), { target: { value } });
const submit = (dialog: Dialog, name: string) => fireEvent.click(dialog.getByRole('button', { name }));
const expectClosed = () => waitFor(() => expect(PAGE.findModal()).toBeNull());

const flashes = (type: 'success' | 'error' | 'info') =>
  (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.findContent()?.getElement()));
const expectSuccess = (content: string) => waitFor(() => expect(flashes('success')).toEqual([content]));

beforeEach(() => {
  handlers = new Map();
  sent = [];
  held = new Map();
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

describe.each(SURFACES)('the tags of %s', (_, surface) => {
  const { word, id, arn, read, notice } = surface;
  const target = `${word} ${id}`;

  it('are read by the returned ARN alone and changed one at a time, with the lists and the page read again', async () => {
    hold(surface, [
      ['team', 'studio'],
      ['aws:made', 'x'],
      ['rds:made', 'y'],
    ]);
    await openTags(surface, true);
    expect(text(PAGE.findAlert()?.findHeader()?.getElement())).toBe(`These ${notice} are in your local emulator`);
    await expectTags([
      ['team', 'studio'],
      ['aws:made', 'x'],
      ['rds:made', 'y'],
    ]);
    expect(text(tagsTable()?.findHeaderSlot()?.findHeader()?.findDescription()?.getElement())).toBe(target);
    expect(inputsOf(LIST)).toEqual([{ ResourceName: arn }]);

    // Each accepted write reads every holder of the resource again, exactly once more each.
    const holders = surface.listed ? 1 : 2;
    await waitFor(() => expect(inputsOf(read).length).toBeGreaterThanOrEqual(holders));
    const settled = async (reads: number) => waitFor(() => expect(inputsOf(read)).toHaveLength(reads + holders));

    let reads = inputsOf(read).length;
    let dialog = await press('Add tag');
    expect(modalText()).toContain(`Add a tag to ${target}.`);
    enter(dialog, 'Key', ' cost center ');
    enter(dialog, 'Value', ' a  b ');
    submit(dialog, 'Add tag');
    await waitFor(() => expect(inputsOf(SAVE)).toHaveLength(1));
    expect(inputsOf(SAVE)).toEqual([
      { ResourceName: arn, 'Tags.Tag.1.Key': ' cost center ', 'Tags.Tag.1.Value': ' a  b ' },
    ]);
    await expectClosed();
    await waitFor(() => expect(tagRows()).toHaveLength(4));
    expect(flashes('success')).toEqual([`Tag \\u0020cost center\\u0020 saved on ${target}.`]);
    await settled(reads);

    reads = inputsOf(read).length;
    await select('team');
    dialog = await press('Edit value');
    expect(modalText()).toContain(`Edit the value of team on ${target}.`);
    expect(dialog.queryByRole('textbox', { name: 'Key' })).toBeNull();
    expect(field(dialog, 'Value')).toHaveValue('studio');
    enter(dialog, 'Value', '');
    submit(dialog, 'Save changes');
    await expectSuccess(`Tag team saved on ${target}.`);
    expect(inputsOf(SAVE).at(-1)).toEqual({ ResourceName: arn, 'Tags.Tag.1.Key': 'team', 'Tags.Tag.1.Value': '' });
    await waitFor(() => expect(tagRows()[0]).toEqual(['team', 'Empty string']));
    expect(tagRows()).toHaveLength(4);
    await settled(reads);

    for (const key of ['aws:made', 'rds:made']) {
      reads = inputsOf(read).length;
      const writes = inputsOf(REMOVE).length;
      await select(key);
      dialog = await press('Remove tag');
      expect(modalText()).toBe(`Remove tag ${key} from ${target}?`);
      submit(dialog, 'Cancel');
      await expectClosed();
      expect(inputsOf(REMOVE)).toHaveLength(writes);

      dialog = await press('Remove tag');
      submit(dialog, 'Remove tag');
      await expectSuccess(`Tag ${key} removed from ${target}.`);
      expect(inputsOf(REMOVE)).toHaveLength(writes + 1);
      expect(inputsOf(REMOVE).at(-1)).toEqual({ ResourceName: arn, 'TagKeys.member.1': key });
      await waitFor(() => expect(tagRows().map(([each]) => each)).not.toContain(key));
      await waitFor(() => expect(tagRows()[0]).toEqual(['team', 'Empty string']));
      await settled(reads);
    }
    expect(new Set(inputsOf(LIST).map((input) => JSON.stringify(input)))).toEqual(
      new Set([JSON.stringify({ ResourceName: arn })]),
    );
  });

  it('say that no ARN was returned, and ask nothing', async () => {
    hold(surface, []);
    handlers.set(read, () => RESOURCES[read]?.([{ id }]) ?? '');
    await openTags(surface);
    expect(emptySlot()).toHaveTextContent('No ARN was returned for this resource.');
    for (const name of ['Add tag', 'Edit value', 'Remove tag']) {
      expect(isDisabled(control(name)), name).toBe(true);
      expect(reasonOf(control(name)), name).toBe('No ARN was returned for this resource.');
    }
    expect(control('Refresh tags')).toBeDisabled();
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(inputsOf(read).length).toBeGreaterThan(1));
    expect(sent.filter(({ action }) => [LIST, SAVE, REMOVE].includes(action))).toEqual([]);
  });

  it('keep the result and the other tags whatever the resource read answers, and drop a late older read', async () => {
    hold(surface, [['kept', '1']]);
    await openTags(surface);
    await expectTags([['kept', '1']]);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'new');

    // A read of the tags starts before the write and answers after it.
    const stale = later();
    handlers.set(LIST, () => stale.answer);
    const lists = inputsOf(LIST).length;
    fireEvent.click(control('Refresh tags'));
    await waitFor(() => expect(inputsOf(LIST)).toHaveLength(lists + 1));

    // The resource cannot be read again, and says so before the tags are back.
    const fresh = later();
    handlers.set(SAVE, () => {
      handlers.set(LIST, () => fresh.answer);
      handlers.set(read, () => refused('InternalFailure', 'resource broke'));
      return '';
    });
    submit(dialog, 'Add tag');
    await expectSuccess(`Tag new saved on ${target}.`);
    await waitFor(() => expect(resourceProblem(surface)).toContain('resource broke'));
    await act(async () =>
      fresh.give(
        tagsXml([
          ['kept', '1'],
          ['new', ''],
        ]),
      ),
    );
    const expected = [
      ['kept', '1'],
      ['new', 'Empty string'],
    ];
    await expectTags(expected);
    await act(async () => stale.give(tagsXml([['kept', '1']])));
    expect(tagRows()).toEqual(expected);
    expect(flashes('success')).toEqual([`Tag new saved on ${target}.`]);
  });

  it('are changed and read again while the resource read is not implemented, which is not sent again', async () => {
    hold(surface, [['kept', '1']]);
    await openTags(surface, true);
    await expectTags([['kept', '1']]);

    // The page's own read is refused; the list held open beside a database's page is still answered.
    const answered = handlers.get(read);
    handlers.set(read, (input) =>
      surface.listed || Object.values(input).includes(id)
        ? refused('NotImplemented', '', 501)
        : (answered?.(input) ?? ''),
    );
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(resourceProblem(surface)).toContain(`501 Not Implemented for ${read}`));
    await expectTags([['kept', '1']]);

    /** One accepted write, and the reads of the resource it led to. */
    const write = async (name: string, change: (dialog: Dialog) => void, result: string, rows: string[][]) => {
      const reads = inputsOf(read).length;
      const lists = inputsOf(LIST).length;
      const dialog = await press(name);
      change(dialog);
      submit(dialog, name);
      await expectSuccess(result);
      await expectTags(rows);
      await act(async () => undefined);
      expect(inputsOf(LIST).slice(lists)).toEqual([{ ResourceName: arn }]);
      return inputsOf(read).slice(reads);
    };
    const saved = `Tag new saved on ${target}.`;
    const both = [
      ['kept', '1'],
      ['new', 'Empty string'],
    ];
    const others = await write('Add tag', (dialog) => enter(dialog, 'Key', 'new'), saved, both);
    expect(others).toHaveLength(surface.listed ? 0 : 1);
    expect(others.flatMap((input) => Object.values(input))).not.toContain(id);
    expect(resourceProblem(surface)).toContain(`501 Not Implemented for ${read}`);

    await select('new');
    const removed = await write('Remove tag', () => undefined, `Tag new removed from ${target}.`, [['kept', '1']]);
    expect(removed).toHaveLength(surface.listed ? 0 : 1);
    expect(removed.flatMap((input) => Object.values(input))).not.toContain(id);

    // Once a new connection answers the read, a write leads to it again.
    handlers.set(read, answered ?? (() => ''));
    connect(NOT_STARTED);
    connect(CONNECTED);
    await waitFor(() => expect(resourceProblem(surface)).not.toContain('501 Not Implemented'));
    await waitFor(() => expect(isDisabled(control('Refresh'))).toBe(false));
    if (surface.listed) {
      // The list of DB cluster snapshots closes the tags when the connection returns.
      await select(id);
      fireEvent.click(control('Tags'));
      await expectTags([['kept', '1']]);
    }
    const again = await write('Add tag', (dialog) => enter(dialog, 'Key', 'new'), saved, both);
    expect(again).toHaveLength(surface.listed ? 1 : 2);
  });
});

it('the tags of a DB instance just restored are changed without its unsupported read being sent again', async () => {
  const RESTORE = 'RestoreDBInstanceFromDBSnapshot';
  hold(SNAPSHOT, []);
  hold(INSTANCE, [['team', 'studio']]);
  handlers.set(RESTORE, () => RESOURCES[INSTANCE.read]?.([INSTANCE]).replace(/<\/?DBInstances>/g, '') ?? '');
  const router = open(`${SNAPSHOT.path}/restore/${SNAPSHOT.id}`);
  fireEvent.change(await screen.findByRole('textbox', { name: 'DB instance identifier' }), {
    target: { value: INSTANCE.id },
  });
  fireEvent.click(control('Restore DB snapshot'));
  await waitFor(() => expect(router.state.location.pathname).toBe(INSTANCE.path));
  await expectSuccess(`Restore requested for ${INSTANCE.id}.`);
  await expectTags([['team', 'studio']]);

  handlers.set(INSTANCE.read, () => refused('NotImplemented', '', 501));
  fireEvent.click(control('Refresh'));
  await waitFor(() => expect(resourceProblem(INSTANCE)).toContain(`501 Not Implemented for ${INSTANCE.read}`));
  await expectTags([['team', 'studio']]);
  const reads = inputsOf(INSTANCE.read).length;
  await select('team');
  submit(await press('Remove tag'), 'Remove tag');
  await expectSuccess('Tag team removed from DB instance app-db.');
  await waitFor(() => expect(emptySlot()).toHaveTextContent(/^No tags found\.$/));
  await act(async () => undefined);
  expect(inputsOf(INSTANCE.read)).toHaveLength(reads);
  expect(resourceProblem(INSTANCE)).toContain(`501 Not Implemented for ${INSTANCE.read}`);
});

const USED = 'This key is already used. Edit its value instead.';

describe('what is entered', () => {
  it('an empty inventory differs from a tag with no value, an empty one and markup, and reading writes nothing', async () => {
    const markup = '<img src=x onerror=alert(1)>&amp;';
    hold(INSTANCE, []);
    await openTags(INSTANCE);
    await waitFor(() => expect(emptySlot()).toHaveTextContent(/^No tags found\.$/));
    held.set(INSTANCE.arn, [['absent'], ['empty', ''], [markup, markup]]);
    fireEvent.click(control('Refresh tags'));
    await expectTags([
      ['absent', 'No value returned'],
      ['empty', 'Empty string'],
      [markup, markup],
    ]);
    expect(document.querySelector('img[src="x"]')).toBeNull();

    await select('empty');
    let dialog = await press('Edit value');
    expect(isDisabled(dialog.getByRole('button', { name: 'Save changes' }))).toBe(true);
    submit(dialog, 'Cancel');
    await expectClosed();

    // No value is not the empty string: opening it, or clearing what was typed, leaves nothing to save.
    await select('absent');
    dialog = await press('Edit value');
    const save = () => dialog.getByRole('button', { name: 'Save changes' });
    expect(isDisabled(save())).toBe(true);
    enter(dialog, 'Value', 'typed');
    expect(isDisabled(save())).toBe(false);
    enter(dialog, 'Value', '');
    expect(isDisabled(save())).toBe(true);
    fireEvent.keyDown(field(dialog, 'Value'), { key: 'Enter', keyCode: 13 });
    expect(inputsOf(SAVE)).toEqual([]);
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Empty string' }));
    fireEvent.click(save());
    await expectSuccess('Tag absent saved on DB instance app-db.');
    expect(inputsOf(SAVE)).toEqual([
      { ResourceName: INSTANCE.arn, 'Tags.Tag.1.Key': 'absent', 'Tags.Tag.1.Value': '' },
    ]);
    await waitFor(() => expect(tagRows()[0]).toEqual(['absent', 'Empty string']));
  });

  it('an addition needs a key that is not held, and one that differs by case is another key', async () => {
    hold(INSTANCE, [['team', 'studio']]);
    await openTags(INSTANCE);
    await expectTags([['team', 'studio']]);
    const dialog = await press('Add tag');
    submit(dialog, 'Add tag');
    expect(errorOf('Key')).toBe('Enter a key.');
    expect(field(dialog, 'Key')).toHaveFocus();
    enter(dialog, 'Key', 'team');
    submit(dialog, 'Add tag');
    expect(errorOf('Key')).toBe(USED);
    expect(inputsOf(SAVE)).toEqual([]);
    enter(dialog, 'Key', 'Team');
    submit(dialog, 'Add tag');
    await expectTags([
      ['team', 'studio'],
      ['Team', 'Empty string'],
    ]);
  });

  it.each([
    ['is pending', undefined, ''],
    ['failed', refused('InternalFailure', 'broke'), 'Could not load tags.'],
    ['is not implemented', refused('NotImplemented', '', 501), 'Not implemented by the emulator'],
  ])('a key read before is not added over while the next read %s', async (_, answer, words) => {
    hold(INSTANCE, [['team', 'studio']]);
    await openTags(INSTANCE);
    await expectTags([['team', 'studio']]);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'team');
    enter(dialog, 'Value', 'mine');
    const next = later();
    handlers.set(LIST, () => answer ?? next.answer);
    const lists = inputsOf(LIST).length;
    connect(NOT_STARTED);
    connect(CONNECTED);
    await waitFor(() => expect(inputsOf(LIST).length).toBeGreaterThan(lists));
    if (answer === undefined) {
      expect(loadingText()).toBe('Loading tags');
    } else {
      await waitFor(() => expect(emptySlot()).toHaveTextContent(words));
    }
    submit(dialog, 'Add tag');
    expect(errorOf('Key')).toBe(USED);
    fireEvent.keyDown(field(dialog, 'Value'), { key: 'Enter', keyCode: 13 });
    expect(inputsOf(SAVE)).toEqual([]);

    // A newer read decides again: the key is gone, so it can be added.
    hold(INSTANCE, [['other', '1']]);
    if (answer === undefined) {
      await act(async () => next.give(tagsXml([['other', '1']])));
    } else {
      connect(NOT_STARTED);
      connect(CONNECTED);
    }
    await expectTags([['other', '1']]);
    submit(dialog, 'Add tag');
    await expectTags([
      ['other', '1'],
      ['team', 'mine'],
    ]);
    expect(inputsOf(SAVE)).toHaveLength(1);
  });

  it('an edit starts from the latest read', async () => {
    hold(INSTANCE, [['team', 'old']]);
    await openTags(INSTANCE);
    await expectTags([['team', 'old']]);
    await select('team');
    held.set(INSTANCE.arn, [['team', 'changed elsewhere']]);
    fireEvent.click(control('Refresh'));
    await expectTags([['team', 'changed elsewhere']]);
    expect(field(await press('Edit value'), 'Value')).toHaveValue('changed elsewhere');
  });
});

describe('a refused write', () => {
  it.each([
    ['an invalid tag', 'InvalidParameterValue', 400],
    ['too many tags', 'InvalidParameterValue', 400],
    ['a reserved key', 'InvalidParameterValue', 400],
    ['a missing resource', 'DBInstanceNotFound', 404],
  ])('of %s keeps what was entered and sends it once more on request', async (_, code, status) => {
    hold(INSTANCE, [['team', 'studio']]);
    handlers.set(SAVE, () => refused(code, 'Refused as asked.', status));
    await openTags(INSTANCE);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'aws:mine');
    enter(dialog, 'Value', 'v');
    submit(dialog, 'Add tag');
    await waitFor(() => expect(refusalText()).toContain(`${code}: Refused as asked.`));
    expect(field(dialog, 'Key')).toHaveValue('aws:mine');
    expect(field(dialog, 'Value')).toHaveValue('v');
    expect(flashes('success')).toEqual([]);
    submit(dialog, 'Add tag');
    await waitFor(() => expect(inputsOf(SAVE)).toHaveLength(2));
    await waitFor(() => expect(refusalText()).toContain(`${code}: Refused as asked.`));
    submit(dialog, 'Cancel');
    await expectTags([['team', 'studio']]);
  });

  it.each([
    ['access', refused('AccessDenied', 'not allowed', 403), 'RemoveTagsFromResource was refused: not allowed'],
    ['the emulator', refused('EmulatorUnavailable', 'no connection', 502), 'The emulator did not answer'],
    ['the service', refused('DBSnapshotNotFound', 'gone', 404), 'DBSnapshotNotFound: gone'],
  ])('of a removal by %s keeps the key, the resource and the reason', async (_, answer, words) => {
    hold(SNAPSHOT, [['team', 'studio']]);
    handlers.set(REMOVE, () => answer);
    await openTags(SNAPSHOT);
    await select('team');
    const dialog = await press('Remove tag');
    submit(dialog, 'Remove tag');
    await waitFor(() => expect(refusalText()).toContain(words));
    expect(modalText()).toContain('Remove tag team from DB snapshot Before-Upgrade?');
    expect(flashes('success')).toEqual([]);
  });

  it('by an engine that does not answer names the engine', async () => {
    hold(CLUSTER, []);
    handlers.set(SAVE, () => Promise.reject(new TypeError('Failed to fetch')));
    await openTags(CLUSTER);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'k');
    submit(dialog, 'Add tag');
    await waitFor(() => expect(refusalText()).toContain(`The EmuForge engine at ${ENGINE} did not answer`));
    expect(field(dialog, 'Key')).toHaveValue('k');
  });

  it.each([
    [SAVE, 'Add tag', ['Add tag', 'Edit value'], 'Remove tag'],
    [REMOVE, 'Remove tag', ['Remove tag'], 'Add tag'],
  ])('that is not implemented (%s) leaves its controls shown and unavailable', async (operation, name, off, on) => {
    hold(CLUSTER_SNAPSHOT, [['team', 'studio']]);
    handlers.set(operation, () => refused('NotImplemented', '', 501));
    await openTags(CLUSTER_SNAPSHOT);
    await select('team');
    const dialog = await press(name);
    if (operation === SAVE) enter(dialog, 'Key', 'k');
    submit(dialog, name);
    await expectClosed();
    expect(flashes('info')).toEqual([`The emulator answered 501 Not Implemented for ${operation}.`]);
    for (const each of off) {
      expect(isDisabled(control(each)), each).toBe(true);
      expect(reasonOf(control(each)), each).toBe(`The emulator does not implement ${operation}.`);
    }
    expect(isDisabled(control(on))).toBe(false);
  });

  it('is sent once while pending, and is a success only once accepted', async () => {
    hold(INSTANCE, []);
    const answer = later();
    handlers.set(SAVE, () => answer.answer);
    await openTags(INSTANCE);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'k');
    submit(dialog, 'Add tag');
    await waitFor(() => expect(inputsOf(SAVE)).toHaveLength(1));
    fireEvent.click(dialog.getByRole('button', { name: /Add tag|Saving tag/ }));
    fireEvent.keyDown(field(dialog, 'Value'), { key: 'Enter', keyCode: 13 });
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(PAGE.findModal()).not.toBeNull();
    expect(flashes('success')).toEqual([]);
    await act(async () => answer.give(''));
    await expectSuccess('Tag k saved on DB instance app-db.');
    await expectClosed();
    expect(inputsOf(SAVE)).toHaveLength(1);
  });
});

describe('the read of the tags', () => {
  it('that fails after an accepted write says the write succeeded, until a retry reads them', async () => {
    hold(CLUSTER, [['team', 'studio']]);
    await openTags(CLUSTER);
    await select('team');
    handlers.set(LIST, () => refused('InternalFailure', 'broke'));
    submit(await press('Remove tag'), 'Remove tag');
    const guidance = 'RemoveTagsFromResource succeeded. Could not refresh tags.';
    await waitFor(() => expect(emptySlot()).toHaveTextContent(guidance));
    expect(flashes('success')).toEqual(['Tag team removed from DB cluster app-aur.']);
    expect(reasonOf(control('Add tag'))).toBe('Read the tags before changing them.');
    hold(CLUSTER, [['other', '1']]);
    fireEvent.click(retry());
    await expectTags([['other', '1']]);
    handlers.set(LIST, () => refused('InternalFailure', 'broke'));
    fireEvent.click(control('Refresh tags'));
    await waitFor(() => expect(emptySlot()).toHaveTextContent('Could not load tags.'));
    expect(emptySlot()).not.toHaveTextContent('succeeded');
  });

  it.each([
    ['access', refused('AccessDenied', 'not allowed', 403), [`Access denied`, `${LIST} was refused: not allowed`]],
    ['the emulator', refused('EmulatorUnavailable', 'no answer', 502), ['The emulator did not answer', 'no answer']],
    [
      'an unsupported read',
      refused('NotImplemented', '', 501),
      ['Not implemented by the emulator', `501 Not Implemented for ${LIST}`],
    ],
    ['the service', refused('InternalFailure', 'broke'), ['Could not load tags.', 'InternalFailure: broke']],
  ])('loads, then names the failure of %s in the section alone', async (_, answer, words) => {
    hold(INSTANCE, [['team', 'studio']]);
    const first = later();
    handlers.set(LIST, () => first.answer);
    await openTags(INSTANCE);
    await waitFor(() => expect(loadingText()).toBe('Loading tags'));
    await act(async () => first.give(answer));
    await waitFor(() => expect(emptySlot()).toHaveTextContent(words[0] ?? ''));
    for (const each of words) expect(emptySlot()).toHaveTextContent(each);
    expect(screen.getByRole('heading', { name: 'DB instance details' })).toBeInTheDocument();
  });

  it.each([
    ['a DB instance', INSTANCE],
    ['a DB snapshot', SNAPSHOT],
  ])('of %s that is not implemented is not sent again, while the resource still is', async (_, surface) => {
    hold(surface, [['team', 'studio']]);
    handlers.set(LIST, () => refused('NotImplemented', '', 501));
    await openTags(surface);
    await waitFor(() => expect(emptySlot()).toHaveTextContent(`501 Not Implemented for ${LIST}`));
    const reason = `The emulator does not implement ${LIST}.`;
    const lists = inputsOf(LIST).length;
    const controls = () => [retry(), ...['Refresh tags', 'Add tag', 'Edit value', 'Remove tag'].map(control)];
    for (const each of controls()) {
      expect(isDisabled(each)).toBe(true);
      expect(reasonOf(each)).toBe(reason);
      await act(async () => fireEvent.click(each));
    }
    const reads = inputsOf(surface.read).length;
    expect(isDisabled(control('Refresh'))).toBe(false);
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(inputsOf(surface.read).length).toBeGreaterThan(reads));
    await waitFor(() => expect(isDisabled(control('Refresh'))).toBe(false));
    expect(emptySlot()).toHaveTextContent(`501 Not Implemented for ${LIST}`);
    expect(inputsOf(LIST)).toHaveLength(lists);

    // Another emulator may implement it, so a new connection asks once more.
    hold(surface, [['team', 'studio']]);
    connect(NOT_STARTED);
    connect(CONNECTED);
    await expectTags([['team', 'studio']]);
  });

  it('that is not implemented is not sent again after an accepted write, which keeps its result', async () => {
    hold(CLUSTER, [['team', 'studio']]);
    await openTags(CLUSTER);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'new');
    handlers.set(LIST, () => refused('NotImplemented', '', 501));
    connect(NOT_STARTED);
    connect(CONNECTED);
    await waitFor(() => expect(emptySlot()).toHaveTextContent(`501 Not Implemented for ${LIST}`));
    const lists = inputsOf(LIST).length;
    submit(dialog, 'Add tag');
    await expectSuccess('Tag new saved on DB cluster app-aur.');
    expect(emptySlot()).toHaveTextContent('AddTagsToResource succeeded. Could not refresh tags.');
    expect(inputsOf(LIST)).toHaveLength(lists);
  });

  it('names an engine that does not answer and an emulator that is not started, and reads again once connected', async () => {
    hold(INSTANCE, [['team', 'studio']]);
    handlers.set(LIST, () => Promise.reject(new TypeError('Failed to fetch')));
    await openTags(INSTANCE);
    await waitFor(() => expect(emptySlot()).toHaveTextContent(`The EmuForge engine at ${ENGINE} did not answer`));
    connect(NOT_STARTED);
    expect(emptySlot()).toHaveTextContent('Not started on port 9573');
    expect(within(emptySlot()).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
    hold(INSTANCE, [['team', 'studio']]);
    connect(CONNECTED);
    await expectTags([['team', 'studio']]);
  });

  it('that comes back keeps an open dialog and what was entered', async () => {
    hold(INSTANCE, [['team', 'studio']]);
    await openTags(INSTANCE);
    await expectTags([['team', 'studio']]);
    const dialog = await press('Add tag');
    enter(dialog, 'Key', 'half-typed');
    connect(NOT_STARTED);
    const reads = inputsOf(INSTANCE.read).length;
    connect(CONNECTED);
    await waitFor(() => expect(inputsOf(INSTANCE.read).length).toBeGreaterThan(reads));
    await expectTags([['team', 'studio']]);
    expect(field(dialog, 'Key')).toHaveValue('half-typed');
  });
});

describe.each([
  ['DB instance', INSTANCE, 'DBInstanceNotFound'],
  ['DB cluster', CLUSTER, 'DBClusterNotFoundFault'],
])('the tags of a %s that a read reports missing', (word, surface, code) => {
  it('stay closed through the next read and its failure, and are read afresh once it is returned', async () => {
    hold(surface, [['team', 'studio']]);
    await openTags(surface);
    await expectTags([['team', 'studio']]);
    handlers.set(surface.read, () => refused(code, 'gone', 404));
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(resourceProblem(surface)).toContain(`${word} not found`));
    expect(tagsTable()).toBeUndefined();

    const lists = inputsOf(LIST).length;
    const next = later();
    handlers.set(surface.read, () => next.answer);
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(resourceProblem(surface)).toContain(`Loading ${word}`));
    expect(tagsTable()).toBeUndefined();
    await act(async () => next.give(refused('InternalFailure', 'broke')));
    await waitFor(() => expect(resourceProblem(surface)).toContain('broke'));
    expect(tagsTable()).toBeUndefined();
    expect(inputsOf(LIST)).toHaveLength(lists);

    hold(surface, [['new', '1']]);
    fireEvent.click(control('Refresh'));
    await expectTags([['new', '1']]);
  });
});

describe.each([
  ['DB snapshots', SNAPSHOT, 'Select one DB snapshot.'],
  ['DB cluster snapshots', CLUSTER_SNAPSHOT, 'Select a DB cluster snapshot.'],
])('the selection of %s', (_, surface, reason) => {
  const other = { id: 'other', arn: arnOf('snapshot', 'other') };

  it('opens the tags where they take focus, and never shows the rows or the result of an earlier one', async () => {
    hold(surface, [['first', '1']], [other]);
    held.set(other.arn, [['second', '2']]);
    open(surface.path);
    await screen.findByRole('radio', { name: other.id });
    expect(isDisabled(control('Tags'))).toBe(true);
    expect(reasonOf(control('Tags'))).toBe(reason);
    await select(surface.id);
    expect(tagsTable()).toBeUndefined();
    expect(inputsOf(LIST)).toEqual([]);

    const late = later();
    handlers.set(LIST, ({ ResourceName = '' }) =>
      ResourceName === surface.arn ? late.answer : tagsXml(held.get(ResourceName) ?? []),
    );
    fireEvent.click(control('Tags'));
    expect(await screen.findByRole('region', { name: `Tags of ${surface.word} ${surface.id}` })).toHaveFocus();
    await waitFor(() => expect(inputsOf(LIST)).toHaveLength(1));
    await select(other.id);
    await expectTags([['second', '2']]);
    await act(async () => late.give(tagsXml([['first', '1']])));
    expect(tagRows()).toEqual([['second', '2']]);

    // A write of the first is answered once the second is selected.
    hold(surface, [['first', '1']], [other]);
    const write = later();
    handlers.set(REMOVE, () => write.answer);
    await select(surface.id);
    await select('first');
    submit(await press('Remove tag'), 'Remove tag');
    await waitFor(() => expect(inputsOf(REMOVE)).toHaveLength(1));
    await select(other.id);
    await expectClosed();
    await act(async () => write.give(''));
    await expectTags([['second', '2']]);
    expect(flashes('success')).toEqual([]);
  });

  it('closes the tags of a snapshot that a refresh no longer returns', async () => {
    hold(surface, [['first', '1']], [other]);
    await openTags(surface);
    await expectTags([['first', '1']]);
    handlers.set(surface.read, () => RESOURCES[surface.read]?.([other]) ?? '');
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(screen.queryByRole('radio', { name: surface.id })).toBeNull());
    await waitFor(() => expect(tagsTable()).toBeUndefined());

    // Neither the next read, its failure nor the snapshot's return opens them again.
    const lists = inputsOf(LIST).length;
    const next = later();
    handlers.set(surface.read, () => next.answer);
    fireEvent.click(control('Refresh'));
    await waitFor(() => expect(PAGE.findTable()?.findLoadingText()).not.toBeNull());
    expect(tagsTable()).toBeUndefined();
    await act(async () => next.give(refused('InternalFailure', 'broke')));
    await waitFor(() => expect(resourceProblem(surface)).toContain('broke'));
    expect(tagsTable()).toBeUndefined();
    hold(surface, [['first', '1']], [other]);
    fireEvent.click(control('Refresh'));
    await screen.findByRole('radio', { name: surface.id });
    expect(tagsTable()).toBeUndefined();
    expect(inputsOf(LIST)).toHaveLength(lists);
  });

  const nextPage = () => PAGE.findPagination()?.findNextPageButton().getElement() as HTMLElement;
  it.each([
    ['another snapshot is selected', () => select(other.id)],
    ['another page is shown', async () => fireEvent.click(nextPage())],
  ])('the result of a tag goes once %s', async (_, leave) => {
    hold(surface, [['first', '1']], [other]);
    held.set(other.arn, [['second', '2']]);
    handlers.set(surface.read, ({ Marker }) =>
      Marker === undefined
        ? `${RESOURCES[surface.read]?.([surface, other]) ?? ''}<Marker>page-2</Marker>`
        : (RESOURCES[surface.read]?.([{ id: 'later' }]) ?? ''),
    );
    await openTags(surface);
    await select('first');
    submit(await press('Remove tag'), 'Remove tag');
    await expectSuccess(`Tag first removed from ${surface.word} ${surface.id}.`);
    await waitFor(() => expect(isDisabled(nextPage())).toBe(false));
    await leave();
    await waitFor(() => expect(flashes('success')).toEqual([]));
  });

  it.each([
    ['another ARN', arnOf('snapshot', 'made-again')],
    ['no ARN', undefined],
  ])('the result of a tag stays while the list is read, and goes once its snapshot has %s', async (_, arn) => {
    hold(surface, [['first', '1']], [other]);
    await openTags(surface);
    await select('first');
    submit(await press('Remove tag'), 'Remove tag');
    const result = `Tag first removed from ${surface.word} ${surface.id}.`;
    await expectSuccess(result);
    const refreshList = async (answer: Promise<Answer>) => {
      await waitFor(() => expect(isDisabled(control('Refresh'))).toBe(false));
      handlers.set(surface.read, () => answer);
      const reads = inputsOf(surface.read).length;
      fireEvent.click(control('Refresh'));
      await waitFor(() => expect(inputsOf(surface.read).length).toBeGreaterThan(reads));
      await waitFor(() => expect(PAGE.findTable()?.findLoadingText()).not.toBeNull());
    };
    const listOf = (row: Row) => RESOURCES[surface.read]?.([row, other]) ?? '';

    // The same ARN again keeps it.
    const same = later();
    await refreshList(same.answer);
    expect(flashes('success')).toEqual([result]);
    await act(async () => same.give(listOf(surface)));
    await screen.findByRole('radio', { name: surface.id });
    expect(flashes('success')).toEqual([result]);

    if (arn !== undefined) held.set(arn, [['second', '2']]);
    const changed = later();
    await refreshList(changed.answer);
    expect(flashes('success')).toEqual([result]);
    await act(async () => changed.give(listOf(arn === undefined ? { id: surface.id } : { id: surface.id, arn })));
    await screen.findByRole('radio', { name: surface.id });
    await waitFor(() => expect(flashes('success')).toEqual([]));
    if (arn === undefined) {
      expect(emptySlot()).toHaveTextContent('No ARN was returned for this resource.');
    } else {
      await expectTags([['second', '2']]);
    }
  });

  it('the result of a tag outlasts the snapshot itself, until another one is selected', async () => {
    hold(surface, [['first', '1']], [other]);
    await openTags(surface);
    await select('first');
    handlers.set(REMOVE, () => {
      handlers.set(surface.read, () => RESOURCES[surface.read]?.([other]) ?? '');
      return '';
    });
    submit(await press('Remove tag'), 'Remove tag');
    await waitFor(() => expect(screen.queryByRole('radio', { name: surface.id })).toBeNull());
    await waitFor(() => expect(tagsTable()).toBeUndefined());
    await expectSuccess(`Tag first removed from ${surface.word} ${surface.id}.`);
    await select(other.id);
    await waitFor(() => expect(flashes('success')).toEqual([]));
  });
});

it('the actions of a DB cluster snapshot stay as they are while its tags are shown', async () => {
  hold(CLUSTER_SNAPSHOT, [['team', 'studio']]);
  handlers.set('DeleteDBClusterSnapshot', () => {
    handlers.set(CLUSTER_SNAPSHOT.read, () => '');
    return '';
  });
  await openTags(CLUSTER_SNAPSHOT);
  await expectTags([['team', 'studio']]);
  await select('team');
  submit(await press('Remove tag'), 'Remove tag');
  await expectSuccess('Tag team removed from DB cluster snapshot aur-nightly.');
  await waitFor(() => expect(isDisabled(control('Restore'))).toBe(false));
  fireEvent.click(control('Restore'));
  submit(await dialogOf(), 'Cancel');
  await expectClosed();
  fireEvent.click(control('Delete'));
  const dialog = await dialogOf();
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'delete' } });
  submit(dialog, 'Delete');
  await expectSuccess('DB cluster snapshot aur-nightly deleted');
  expect(inputsOf('DeleteDBClusterSnapshot')).toEqual([{ DBClusterSnapshotIdentifier: 'aur-nightly' }]);
  await waitFor(() => expect(tagsTable()).toBeUndefined());
  expect(flashes('success')).toEqual(['DB cluster snapshot aur-nightly deleted']);
});
