import createWrapper, { type ButtonWrapper, type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AreaConnection } from '../../components/emulator-line';
import { creationDateText } from '../../components/format-date';
import AwsArea from '../../index';

// The events of issue 585 on the pages of a DB instance and a DB cluster, inside the area's layout. The test plays the
// engine behind the page's `fetch`, so each case reads the whole request a screen sends.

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

const EVENTS = 'DescribeEvents';
const TAGS = 'ListTagsForResource';
const EMPTY = 'No events returned for this identifier.';

interface Surface {
  type: 'db-instance' | 'db-cluster';
  route: string;
  read: string;
  notice: string;
  details: string;
}

const INSTANCE: Surface = {
  type: 'db-instance',
  route: '/aws/rds/instances/instance/',
  read: 'DescribeDBInstances',
  notice: 'DB instances',
  details: 'DB instance details',
};
const CLUSTER: Surface = {
  type: 'db-cluster',
  route: '/aws/rds/clusters/cluster/',
  read: 'DescribeDBClusters',
  notice: 'DB clusters',
  details: 'DB cluster details',
};
const SURFACES: readonly [string, Surface][] = [
  ['a DB instance', INSTANCE],
  ['a DB cluster', CLUSTER],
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

let handlers: Map<string, Handler>;
let sent: { action: string; input: Input }[];

const refused = (code: string, message: string, status = 400): Refusal => ({ status, code, message });
const inputsOf = (action: string) => sent.filter((request) => request.action === action).map(({ input }) => input);
const escaped = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const element = (name: string, value: string | undefined) =>
  value === undefined ? '' : `<${name}>${escaped(value)}</${name}>`;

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
    return new Response(JSON.stringify({ token: 'emuforge-test-token-585' }));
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

interface HeldEvent {
  date?: string;
  message?: string;
  categories?: string[];
}

const eventsXml = (events: readonly HeldEvent[], marker?: string) =>
  `<Events>${events
    .map(
      ({ date, message, categories = [] }) =>
        `<Event>${element('Date', date)}${element('Message', message)}<EventCategories>${categories
          .map((category) => element('EventCategory', category))
          .join('')}</EventCategories></Event>`,
    )
    .join('')}</Events>${element('Marker', marker)}`;

/** `count` events a second apart, oldest first, named by `word` and their place. */
const series = (word: string, count: number, from = 0): HeldEvent[] =>
  Array.from({ length: count }, (_, index) => ({
    date: new Date(Date.UTC(2026, 11, 27, 14, 0, from + index)).toISOString(),
    message: `${word} ${String(from + index)}`,
    categories: ['availability'],
  }));
const messagesOf = (events: readonly HeldEvent[]) => events.map(({ message }) => message).reverse();

/** Answers the pages of each source by its marker: none, then `<source> 1`, `<source> 2`, … */
function holdEvents(pages: Readonly<Record<string, readonly HeldEvent[][]>>) {
  handlers.set(EVENTS, ({ SourceType, SourceIdentifier, Marker }) => {
    const source = `${String(SourceType)}/${String(SourceIdentifier)}`;
    const held = pages[source] ?? [];
    const at = Marker === undefined ? 0 : Number(Marker.split(' ')[1]);
    return eventsXml(held[at] ?? [], at + 1 < held.length ? `${source} ${String(at + 1)}` : undefined);
  });
}

const FIRST = (type: string, id: string) => ({ SourceType: type, SourceIdentifier: id, MaxRecords: '20' });

/** The emulator holds a DB instance and a DB cluster of each identifier, which it answers in lower case. */
function holdDatabases() {
  handlers.set('DescribeDBInstances', ({ DBInstanceIdentifier: id }) =>
    id === undefined
      ? '<DBInstances></DBInstances>'
      : `<DBInstances><DBInstance>${element('DBInstanceIdentifier', id.toLowerCase())}<DBInstanceArn>arn:aws:rds:us-east-1:000000000000:db:x</DBInstanceArn><DBInstanceStatus>available</DBInstanceStatus><Engine>postgres</Engine></DBInstance></DBInstances>`,
  );
  handlers.set(
    'DescribeDBClusters',
    ({ DBClusterIdentifier: id = '' }) =>
      `<DBClusters><DBCluster>${element('DBClusterIdentifier', id.toLowerCase())}<DBClusterArn>arn:aws:rds:us-east-1:000000000000:cluster:x</DBClusterArn><Status>available</Status><Engine>aurora-postgresql</Engine></DBCluster></DBClusters>`,
  );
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

const PAGE = createWrapper(document.body);
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

function open(path: string) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <AreaWithStudioProps /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const eventsTable = () =>
  PAGE.findAllTables().find(
    (table) => text(table.findHeaderSlot()?.findHeader()?.findHeadingText().getElement()) === 'Events',
  );

function rows(): string[][] {
  const table = eventsTable();
  return (table?.findRows() ?? []).map((_, row) =>
    [1, 2, 3].map((column) => text(table?.findBodyCell(row + 1, column)?.getElement())),
  );
}

const messages = () => rows().map(([, message]) => message);
const expectMessages = (expected: (string | undefined)[]) => waitFor(() => expect(messages()).toEqual(expected));
const emptySlot = () => eventsTable()?.findEmptySlot()?.getElement() as HTMLElement;
const expectEmpty = (words: string) => waitFor(() => expect(emptySlot()).toHaveTextContent(words));
const loadingText = () => text(eventsTable()?.findLoadingText()?.getElement());
const expectLoading = () => waitFor(() => expect(loadingText()).toBe('Loading events'));

/** The button of `part` that is called `name`, by its text or its label. */
function button(part: ElementWrapper | null | undefined, name: string): ButtonWrapper {
  const found = part
    ?.findAllButtons()
    .find(
      (each) => (each.getElement().getAttribute('aria-label') ?? text(each.findTextRegion()?.getElement())) === name,
    );
  if (found === undefined) throw new Error(`No button "${name}" is shown there.`);
  return found;
}
const refreshEvents = () => button(eventsTable()?.findHeaderSlot(), 'Refresh events');
const refreshPage = () => button(PAGE.findContentLayout()?.findHeader(), 'Refresh');
const retry = () => button(eventsTable()?.findEmptySlot(), 'Retry');

/** The headings of the page's containers, which say what of the resource itself is shown. */
const sections = () =>
  PAGE.findAllContainers().map((each) => text(each.findHeader()?.findHeader()?.findHeadingText().getElement()));
const expectRequests = (count: number) => waitFor(() => expect(inputsOf(EVENTS)).toHaveLength(count));

beforeEach(() => {
  handlers = new Map();
  sent = [];
  connection = CONNECTED;
  holdDatabases();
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

describe.each(SURFACES)('the events of %s', (_, surface) => {
  const { type, route, read, notice, details } = surface;
  const other = type === 'db-instance' ? 'db-cluster' : 'db-instance';
  const source = `${type}/shared-db`;

  it('are read by its kind and returned identifier, repeated with every marker, and shown as returned', async () => {
    const markup = '<img src=x onerror=alert(1)>&amp;';
    const second = [
      { date: '2026-12-27T15:00:00.5Z', message: markup, categories: ['configuration change', '<b>new</b>'] },
      { date: '2026-12-27T15:00:01Z' },
    ];
    holdEvents({
      [source]: [series('own', 20), second],
      [`${other}/shared-db`]: [series('other kind', 1)],
    });
    open(`${route}Shared-DB`);
    await waitFor(() => expect(rows()).toHaveLength(22));
    expect(inputsOf(EVENTS)).toEqual([
      FIRST(type, 'shared-db'),
      { ...FIRST(type, 'shared-db'), Marker: `${source} 1` },
    ]);
    expect(rows().slice(0, 3)).toEqual([
      [creationDateText(new Date('2026-12-27T15:00:01Z')), '-', '-'],
      [creationDateText(new Date('2026-12-27T15:00:00Z')), markup, 'configuration change, <b>new</b>'],
      [creationDateText(new Date('2026-12-27T14:00:19Z')), 'own 19', 'availability'],
    ]);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    const header = eventsTable()?.findHeaderSlot()?.findHeader();
    expect(text(header?.findDescription()?.getElement())).toBe('Events for this identifier, newest first.');
    expect(text(header?.findCounter()?.getElement())).toBe('(22)');
    expect(text(PAGE.findAlert()?.findHeader()?.getElement())).toBe(`These ${notice} are in your local emulator`);
  });

  it('load, are empty only once an empty answer came, and are read again apart from the page', async () => {
    const first = later();
    handlers.set(EVENTS, () => first.answer);
    open(`${route}shared-db`);
    await expectLoading();
    expect(eventsTable()?.findEmptySlot()).toBeNull();
    await act(async () => first.give(eventsXml([])));
    await expectEmpty(EMPTY);
    expect(inputsOf(EVENTS)).toHaveLength(1);

    const reads = inputsOf(read).length;
    holdEvents({ [source]: [series('new', 2)] });
    act(() => refreshEvents().click());
    expect(sections()).toContain(details);
    await expectMessages(['new 1', 'new 0']);
    expect(inputsOf(read)).toHaveLength(reads);

    // The page's own "Refresh" reads them too.
    holdEvents({ [source]: [series('newer', 1)] });
    act(() => refreshPage().click());
    await expectMessages(['newer 0']);
  });

  it('show no part of a history whose later page fails, and a retry starts from the first page', async () => {
    const next = later();
    handlers.set(EVENTS, ({ Marker }) => (Marker === undefined ? eventsXml(series('old', 20), 'more') : next.answer));
    open(`${route}shared-db`);
    await expectRequests(2);
    expect(rows()).toEqual([]);
    expect(loadingText()).toBe('Loading events');
    await act(async () => next.give(refused('InternalFailure', 'page broke', 500)));
    await expectEmpty('Could not load events.');
    expect(emptySlot()).toHaveTextContent('InternalFailure: page broke');
    expect(emptySlot()).not.toHaveTextContent(EMPTY);
    expect(rows()).toEqual([]);
    expect(eventsTable()?.findHeaderSlot()?.findHeader()?.findCounter()).toBeNull();
    expect(sections()).toContain(details);

    sent = [];
    const pages = [series('own', 20), series('own', 3, 20)];
    holdEvents({ [source]: pages });
    act(() => retry().click());
    await expectMessages(messagesOf(pages.flat()));
    expect(inputsOf(EVENTS)).toEqual([
      FIRST(type, 'shared-db'),
      { ...FIRST(type, 'shared-db'), Marker: `${source} 1` },
    ]);
  });

  it('that are not implemented are not asked for again by any refresh, while the page still is', async () => {
    handlers.set(EVENTS, () => refused('NotImplemented', '', 501));
    open(`${route}shared-db`);
    await expectEmpty('Not implemented by the emulator');
    expect(emptySlot()).toHaveTextContent('501 Not Implemented for DescribeEvents');
    for (const control of [refreshEvents, retry]) {
      expect(control().isDisabled()).toBe(true);
      act(() => control().focus());
      expect(text(control().findDisabledReason()?.getElement())).toBe(
        'The emulator does not implement DescribeEvents.',
      );
      act(() => control().click());
    }

    // The page's own "Refresh" stays available for its other reads.
    const [reads, tags] = [inputsOf(read).length, inputsOf(TAGS).length];
    expect(refreshPage().isDisabled()).toBe(false);
    act(() => refreshPage().click());
    await waitFor(() => expect(inputsOf(read).length).toBeGreaterThan(reads));
    await waitFor(() => expect(inputsOf(TAGS).length).toBeGreaterThan(tags));
    await waitFor(() => expect(sections()).toContain(details));
    expect(emptySlot()).toHaveTextContent('501 Not Implemented for DescribeEvents');
    expect(inputsOf(EVENTS)).toHaveLength(1);

    // Another emulator may implement it, so a new connection asks once more.
    holdEvents({ [source]: [series('back', 1)] });
    connect(NOT_STARTED);
    connect(CONNECTED);
    await expectMessages(['back 0']);
    expect(inputsOf(EVENTS)).toHaveLength(2);
    expect(refreshEvents().isDisabled()).toBe(false);
  });

  it('that failed otherwise are asked for again by the refresh of the page and of the section', async () => {
    handlers.set(EVENTS, () => refused('InternalFailure', 'broke'));
    open(`${route}shared-db`);
    await expectEmpty('InternalFailure: broke');
    expect(refreshEvents().isDisabled()).toBe(false);
    act(() => refreshEvents().click());
    await expectRequests(2);
    await expectEmpty('InternalFailure: broke');
    holdEvents({ [source]: [series('back', 1)] });
    act(() => refreshPage().click());
    await expectMessages(['back 0']);
  });

  it.each([
    ['access', refused('AccessDenied', 'not allowed', 403), ['Access denied', `${EVENTS} was refused: not allowed`]],
    ['the emulator', refused('EmulatorUnavailable', 'no answer', 502), ['The emulator did not answer', 'no answer']],
    ['the service', refused('InternalFailure', 'broke'), ['Could not load events.', 'InternalFailure: broke']],
  ])('name a failure of %s in the section alone, with a retry', async (_kind, answer, words) => {
    handlers.set(EVENTS, () => answer);
    open(`${route}shared-db`);
    for (const each of words) await expectEmpty(each);
    expect(sections()).toContain(details);
    holdEvents({ [source]: [series('back', 1)] });
    act(() => retry().click());
    await expectMessages(['back 0']);
  });

  it('name an engine that does not answer and an emulator not started, and are read again once connected', async () => {
    handlers.set(EVENTS, () => Promise.reject(new TypeError('Failed to fetch')));
    open(`${route}shared-db`);
    await expectEmpty(`The EmuForge engine at ${ENGINE} did not answer`);
    connect(NOT_STARTED);
    expect(emptySlot()).toHaveTextContent('Not started on port 9573');
    const status = eventsTable()?.findEmptySlot()?.findLink()?.getElement();
    expect(text(status)).toBe('Connection status');
    expect(status).toHaveAttribute('href', '/');
    holdEvents({ [source]: [series('back', 1)] });
    connect(CONNECTED);
    await expectMessages(['back 0']);
  });
});

it('one history joins its pages by their instants, newest first, with equal ones in the returned order', async () => {
  holdEvents({
    'db-instance/shared-db': [
      [
        { date: '2026-12-27T14:00:00Z', message: 'whole second' },
        { date: '2026-12-27T14:00:00.77Z', message: 'two digits' },
        { date: '2026-12-27T14:00:02.5Z', message: 'tie a' },
        { date: '2026-12-27T14:00:02.500Z', message: 'tie b' },
        { message: 'no date' },
      ],
      [
        { date: '2026-12-27T14:00:00.8Z', message: 'one digit' },
        { date: '2026-12-27T14:00:00.123Z', message: 'three digits' },
        { date: '2026-12-27T14:00:02.50Z', message: 'tie a' },
        { date: '2026-12-27T14:00:02.5Z', message: 'tie a' },
        { date: '2026-12-27T13:59:59.999Z', message: 'earliest' },
      ],
      [{ date: '2026-12-27T14:00:01.294Z', message: 'last page' }],
    ],
  });
  open(`${INSTANCE.route}shared-db`);
  await expectMessages([
    'tie a',
    'tie b',
    'tie a',
    'tie a',
    'last page',
    'one digit',
    'two digits',
    'three digits',
    'whole second',
    'earliest',
    'no date',
  ]);
});

describe('a history that is still being read', () => {
  /** The first page of the instance answers; its next one waits. */
  function holdWaiting() {
    const late = later();
    handlers.set(EVENTS, ({ Marker }) => (Marker === undefined ? eventsXml(series('late', 2), 'more') : late.answer));
    return late;
  }

  it('gives way to a refresh of the same source', async () => {
    const late = holdWaiting();
    open(`${INSTANCE.route}shared-db`);
    await expectRequests(2);
    // The refresh is asked of the page, whose control stays pressable while the events load.
    holdEvents({ 'db-instance/shared-db': [series('latest', 20), series('latest', 1, 20)] });
    act(() => refreshPage().click());
    const latest = messagesOf(series('latest', 21));
    await expectMessages(latest);
    await act(async () => late.give(eventsXml(series('late', 1, 30))));
    expect(messages()).toEqual(latest);
  });

  it.each([
    ['the cluster of the same name', `${CLUSTER.route}shared-db`, 'db-cluster/shared-db', CLUSTER.details],
    ['another instance', `${INSTANCE.route}other-db`, 'db-instance/other-db', INSTANCE.details],
  ])('never reaches %s', async (_, path, source, details) => {
    const late = holdWaiting();
    const router = open(`${INSTANCE.route}shared-db`);
    await expectRequests(2);
    holdEvents({ [source]: [series('shown', 2)] });
    await act(() => router.navigate(path));
    await expectMessages(['shown 1', 'shown 0']);
    await act(async () => late.give(eventsXml(series('late', 1, 30), 'yet more')));
    expect(messages()).toEqual(['shown 1', 'shown 0']);
    expect(sections()).toContain(details);
    const [type = '', id = ''] = source.split('/');
    expect(inputsOf(EVENTS).slice(2)).toEqual([FIRST(type, id)]);
  });
});
