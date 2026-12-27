import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContext, useContext, useRef, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CheckResult } from '../../../../../../../lib/engine/engine-client';
import { present } from '../../../../../../../test/home-test-kit';
import { AreaRootContext } from '../../../../area-root';
import { AreaFlash } from '../../../../components/area-flash';
import type { AreaConnection } from '../../../../components/emulator-line';
import { creationDateText } from '../../../../components/format-date';
import { HandOverNoteContext, PageFlashContext, usePageFlash } from '../../../../components/page-flash';
import { useAreaFlash } from '../../../../components/use-area-flash';
import { matchesPattern, patternParams, type ScreenParams } from '../../../../screen-paths';
import { STREAMS_PATH } from '../../entries';
import {
  CREATE_STREAM_PATH,
  destinationIdFrom,
  EDIT_DESTINATION_PATH,
  editDestinationPath,
  STREAM_PATH,
  streamNameFrom,
  streamPath,
} from '../../paths';
import { useStreamTags } from '../../queries';
import { DeliveryStreamsPage } from '../list/list-page';
import { creationRequested, deletionRequested } from '../list/outcomes';
import { StreamPage } from '../stream-page';
import { StreamDetailPage, type StreamSlotProps } from './detail-page';
import { destinationUpdateAccepted } from './outcomes';

// The pages are mounted in a frame of the area's own parts, since the service registers them in a unit of its own.
// The test plays the engine behind the page's `fetch`, and every request waits until the case answers it.

const LIST = 'ListDeliveryStreams';
const DESCRIBE = 'DescribeDeliveryStream';
const TAGS = 'ListTagsForDeliveryStream';
const ROLE = 'arn:aws:iam::000000000000:role/firehose';
const BUCKET = 'arn:aws:s3:::orders';
const ID = 'destinationId-000000000001';
const CREATED_AT = 1798348705;
const UPDATED_AT = 1798349211;
const dateText = (seconds: number) => creationDateText(new Date(seconds * 1000));

interface Sent {
  operation: string;
  body: Record<string, unknown>;
  aborted: () => boolean;
  answer: (json: object, status?: number) => Promise<void>;
  drop: () => Promise<void>;
}

let port = 9860;
let endpoint: string;
let sent: Sent[];

beforeEach(() => {
  port += 1;
  endpoint = `http://127.0.0.1:${String(port)}`;
  sent = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return Response.json({ token: 'session' });
    const body = JSON.parse(await request.clone().text()) as Record<string, unknown>;
    return new Promise<Response>((resolve, reject) => {
      sent.push({
        operation: request.headers.get('x-amz-target')?.replace('Firehose_20150804.', '') ?? '',
        body,
        aborted: () => request.signal.aborted,
        answer: (json, status = 200) => act(async () => resolve(Response.json(json, { status }))),
        drop: () => act(async () => reject(new TypeError('Failed to fetch'))),
      });
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const refusal = (code: string, message = `${code} from the emulator`) => ({ __type: code, message });
const MISSING = refusal('ResourceNotFoundException');

const requests = (operation: string) => sent.filter((request) => request.operation === operation);

/** The `count`th request of `operation`, once it is sent. */
async function request(operation: string, count = 1): Promise<Sent> {
  await waitFor(() => expect(requests(operation).length).toBeGreaterThanOrEqual(count));
  return requests(operation)[count - 1] as Sent;
}

/** The latest description asked for `name`, the `count`th of that name. */
async function describeOf(name: string, count = 1): Promise<Sent> {
  const named = () => requests(DESCRIBE).filter(({ body }) => body.DeliveryStreamName === name);
  await waitFor(() => expect(named().length).toBeGreaterThanOrEqual(count));
  return named()[count - 1] as Sent;
}

const names = (all: string[], more = false) => ({ DeliveryStreamNames: all, HasMoreDeliveryStreams: more });

const S3 = {
  RoleARN: ROLE,
  BucketARN: BUCKET,
  BufferingHints: { SizeInMBs: 5, IntervalInSeconds: 300 },
  CompressionFormat: 'UNCOMPRESSED',
  EncryptionConfiguration: { NoEncryptionConfig: 'NoEncryption' },
  CloudWatchLoggingOptions: { Enabled: false },
};

function description(name: string, members: object = {}) {
  return {
    DeliveryStreamDescription: {
      DeliveryStreamName: name,
      DeliveryStreamARN: `arn:aws:firehose:us-east-1:000000000000:deliverystream/${name}`,
      DeliveryStreamStatus: 'ACTIVE',
      DeliveryStreamType: 'DirectPut',
      VersionId: '1',
      CreateTimestamp: CREATED_AT,
      Destinations: [{ DestinationId: ID, ExtendedS3DestinationDescription: S3 }],
      HasMoreDestinations: false,
      ...members,
    },
  };
}

const connected = (target: string): CheckResult => ({
  kind: 'connected',
  checkedAt: 0,
  emulator: { port: 9297, endpoint: 'https://127.0.0.1:9297' },
  target,
});

/** A page that hands an accepted write to the page it leads to, as the create, edit and delete flows do. */
function Writer() {
  const flash = usePageFlash();
  return (
    <>
      <button onClick={() => flash.handOver(...creationRequested('new'))}>Accept create</button>
      <button onClick={() => flash.handOver(...deletionRequested('old'))}>Accept delete</button>
      <button onClick={() => flash.handOver(...destinationUpdateAccepted('orders'))}>Accept update</button>
    </>
  );
}

// Stand-ins for the actions and the tags. As those do, they offer nothing while the stream is missing.

function Tags({ connection, name, stream, missing }: StreamSlotProps) {
  const tags = useStreamTags(connection, name);
  if (missing) return null;
  return (
    <section aria-label="Tags">
      {tags.failure !== undefined && 'The tags failed.'}
      {tags.items?.map(({ key, value }) => `${key}=${value}`).join()}
      {stream === undefined ? ' No current stream.' : ` Version ${String(stream.VersionId)}.`}
    </section>
  );
}

function Actions({ onAccepted, refreshes, missing }: StreamSlotProps) {
  const [result, setResult] = useState('');
  return (
    <>
      {!missing && (
        <button
          onClick={() => {
            onAccepted();
            setResult('Kept result');
          }}
        >
          Accept here
        </button>
      )}
      <div role="group" aria-label="Action">{`${result} ${String(refreshes)}`}</div>
    </>
  );
}

interface PageOptions {
  /** The page as it is registered, with the service's own actions and tags. */
  composed?: boolean;
}

function Page({
  connection,
  pathname,
  composed = false,
}: PageOptions & { connection: AreaConnection; pathname: string }) {
  const at = (pattern: string): ScreenParams | undefined =>
    matchesPattern(pattern, pathname) ? patternParams(pattern, pathname) : undefined;
  if (at(STREAMS_PATH)) return <DeliveryStreamsPage connection={connection} />;
  const detail = at(STREAM_PATH);
  if (detail !== undefined) {
    if (composed) return <StreamPage connection={connection} params={detail} />;
    return <StreamDetailPage connection={connection} params={detail} Actions={Actions} Tags={Tags} />;
  }
  const edit = at(EDIT_DESTINATION_PATH);
  if (edit !== undefined) return <p>{`Editing ${destinationIdFrom(edit)} of [${streamNameFrom(edit)}]`}</p>;
  return at(CREATE_STREAM_PATH) ? <p>Creating</p> : <Writer />;
}

const ConnectionContext = createContext<AreaConnection>({ engineOrigin: undefined, result: undefined });

function Frame(options: PageOptions) {
  const connection = useContext(ConnectionContext);
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 });
  const flash = useAreaFlash(pathname, visit.count, true);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>
        {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
        <PageFlashContext value={flash.pageFlash}>
          <HandOverNoteContext value={flash.note}>
            <Page key={visit.count} connection={connection} pathname={pathname} {...options} />
          </HandOverNoteContext>
        </PageFlashContext>
      </div>
    </AreaRootContext>
  );
}

function open(path: string, options: PageOptions = {}) {
  const client = new QueryClient();
  const router = createMemoryRouter([{ path: '*', element: <Frame {...options} /> }], { initialEntries: [path] });
  const tree = (result: CheckResult | undefined) => (
    <QueryClientProvider client={client}>
      <ConnectionContext value={{ engineOrigin: endpoint, result }}>
        <RouterProvider router={router} />
      </ConnectionContext>
    </QueryClientProvider>
  );
  const view = render(tree(undefined));
  return {
    address: () => router.state.location.pathname,
    go: (to: string) => act(() => router.navigate(to)),
    connect: (result: CheckResult) => view.rerender(tree(result)),
  };
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function table() {
  const found = createWrapper().findTable();
  if (found === null) throw new Error('No table is shown.');
  return found;
}

/** Whether the page's Refresh shows that a read is pending. An open dialog hides it, and it is found all the same. */
function refreshing(): boolean {
  const refresh = screen.getByRole('button', { name: 'Refresh', hidden: true });
  const pending = createWrapper(present(refresh.parentElement, 'parent')).findButton()?.findLoadingIndicator() != null;
  expect(refresh.getAttribute('aria-disabled')).toBe(pending ? 'true' : null);
  return pending;
}

/** The text of each shown row's cells. */
function shownRows(): string[][] {
  return table()
    .findRows()
    .map((_, row) =>
      ['name', 'status', 'source', 'destination', 'created'].map(
        (_column, column) =>
          table()
            .findBodyCell(row + 1, column + 1)
            ?.getElement().textContent ?? '',
      ),
    );
}

/** Wait for the tags `expected`, each a key and a value, in the rows of the tags table. */
async function tagsShown(expected: [string, string][]) {
  await waitFor(() => {
    const tags = table();
    // The first cell of a row holds its selection control.
    const cell = (row: number, column: number) =>
      present(tags.findBodyCell(row, column), 'tag cell').getElement().textContent;
    expect(tags.findRows().map((_, row) => [cell(row + 1, 2), cell(row + 1, 3)])).toEqual(expected);
  });
}

function chooseSource(value: string) {
  const select = createWrapper().findSelect();
  select?.openDropdown();
  select?.selectOptionByValue(value);
}

/** Every label and value under `element`, in order. */
function pairsIn(element: HTMLElement): [string, string][] {
  return createWrapper(element)
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .map((item) => [
      present(item.findLabel(), 'label').getElement().textContent,
      present(item.findValue(), 'value').getElement().textContent,
    ]);
}

/** The section of the page under the heading `title`. */
function section(title: string): HTMLElement {
  const found = createWrapper()
    .findAllContainers()
    .find((container) => container.findHeader()?.find('h2')?.getElement().textContent === title);
  if (found === undefined) throw new Error(`No section ${title} is shown.`);
  return found.getElement();
}

const group = (name: string, inside: HTMLElement = document.body) => within(inside).getByRole('group', { name });

describe('the list', () => {
  it('reads one page and each visible name, and keeps their order when the rows answer in reverse or fail', async () => {
    open(STREAMS_PATH);
    const list = await request(LIST);
    expect(list.body).toEqual({ Limit: 25 });
    expect(screen.getAllByText('Loading delivery streams…').length).toBeGreaterThan(0);
    await list.answer(names(['zebra', 'alpha', 'gone', 'mid']));

    expect(await screen.findByRole('link', { name: 'zebra' })).toHaveAttribute('href', streamPath('zebra'));
    expect(screen.getByRole('link', { name: 'mid' })).toHaveAttribute('href', streamPath('mid'));
    const rows = await Promise.all(['zebra', 'alpha', 'gone', 'mid'].map((name) => describeOf(name)));
    expect(requests(DESCRIBE).map(({ body }) => body)).toEqual(
      ['zebra', 'alpha', 'gone', 'mid'].map((name) => ({ DeliveryStreamName: name })),
    );

    await rows[3]?.answer(
      description('mid', {
        DeliveryStreamStatus: 'CREATING',
        DeliveryStreamType: 'MSKAsSource',
        Destinations: [{ DestinationId: ID, SplunkDestinationDescription: {} }],
      }),
    );
    await rows[2]?.answer(MISSING, 400);
    await rows[1]?.answer(refusal('InternalFailure', '<b>broken</b>'), 400);
    await rows[0]?.answer(description('zebra'));

    const date = dateText(CREATED_AT);
    await waitFor(() =>
      expect(shownRows()).toEqual([
        ['zebra', 'ACTIVE', 'Direct PUT', 'Amazon S3', date],
        ['alpha', 'Could not load delivery stream.InternalFailure: <b>broken</b>Retry', '-', '-', '-'],
        ['gone', 'Delivery stream gone was not found.', '-', '-', '-'],
        ['mid', 'CREATING', 'MSK topic', 'Splunk', date],
      ]),
    );

    press('Retry alpha');
    await (await describeOf('alpha', 2)).answer(description('alpha'));
    await waitFor(() => expect(shownRows()[1]).toEqual(['alpha', 'ACTIVE', 'Direct PUT', 'Amazon S3', date]));
    expect(requests(LIST)).toHaveLength(1);
    expect(requests(DESCRIBE)).toHaveLength(5);
  });

  it('rereads the page and its rows on Refresh and shows what changed outside', async () => {
    open(STREAMS_PATH);
    await (await request(LIST)).answer(names(['orders', 'old']));
    await (await describeOf('orders')).answer(description('orders'));
    await waitFor(() => expect(shownRows()[0]?.[1]).toBe('ACTIVE'));

    press('Refresh');
    const again = await request(LIST, 2);
    expect(again.body).toEqual({ Limit: 25 });
    await again.answer(names(['orders', 'outside']));
    await (await describeOf('outside')).answer(description('outside'));
    await (await describeOf('orders', 2)).answer(description('orders', { DeliveryStreamStatus: 'DELETING' }));
    await waitFor(() =>
      expect(shownRows().map(([name, status]) => [name, status])).toEqual([
        ['orders', 'DELETING'],
        ['outside', 'ACTIVE'],
      ]),
    );
  });

  it('tells an empty account from an empty filter, and clears the filter', async () => {
    const { address, go } = open(STREAMS_PATH);
    await (await request(LIST)).answer(names([]));
    expect(await screen.findByText('No delivery streams')).toBeInTheDocument();
    expect(screen.getByText('Create a delivery stream to get started.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filter' })).not.toBeInTheDocument();

    chooseSource('MSKAsSource');
    const filtered = await request(LIST, 2);
    expect(filtered.body).toEqual({ Limit: 25, DeliveryStreamType: 'MSKAsSource' });
    await filtered.answer(names([]));
    expect(await screen.findByText('No delivery streams match this source type.')).toBeInTheDocument();
    expect(screen.queryByText('No delivery streams')).not.toBeInTheDocument();

    press('Clear filter');
    expect((await request(LIST, 3)).body).toEqual({ Limit: 25 });
    expect(createWrapper().findSelect()?.findTrigger().getElement()).toHaveFocus();
    expect(requests(DESCRIBE)).toHaveLength(0);

    await go(STREAMS_PATH);
    fireEvent.click(screen.getByRole('link', { name: 'Create delivery stream' }));
    expect(address()).toBe(CREATE_STREAM_PATH);
  });

  it('shows a refusal with its reason and recovers with Retry', async () => {
    open(STREAMS_PATH);
    await (await request(LIST)).answer(refusal('InvalidArgumentException', 'Bad <i>limit</i>'), 400);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load delivery streams.');
    expect(alert).toHaveTextContent('InvalidArgumentException: Bad <i>limit</i>');
    expect(screen.queryByText('No delivery streams')).not.toBeInTheDocument();

    press('Retry');
    await (await request(LIST, 2)).answer(refusal('AccessDeniedException', 'No policy allows it'), 400);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('ListDeliveryStreams was refused.'));
    expect(screen.getByRole('alert')).toHaveTextContent('No policy allows it');

    press('Retry');
    await (await request(LIST, 3)).answer(names(['orders']));
    expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  });

  it.each([
    { width: 390, streams: ['orders'], cue: true },
    { width: 1280, streams: ['orders'], cue: false },
    { width: 390, streams: [], cue: false },
  ])('says that columns are out of sight only when rows overflow: %j', async ({ width, streams, cue }) => {
    // jsdom does not measure the table's scroll pane.
    const measured = (size: number) =>
      function (this: Element) {
        return this.querySelector(':scope > table') ? size : 0;
      };
    const scroll = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(measured(850));
    const client = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(measured(width));
    try {
      open(STREAMS_PATH);
      await (await request(LIST)).answer(names(streams));
      await waitFor(() => expect(shownRows()).toHaveLength(streams.length));
      const said = 'Scroll sideways to see all columns.';
      expect(screen.getByRole('table')).toHaveAccessibleName(cue ? `Delivery streams. ${said}` : 'Delivery streams');
      expect(screen.queryAllByText(said)).toHaveLength(cue ? 1 : 0);
    } finally {
      scroll.mockRestore();
      client.mockRestore();
    }
  });

  it('names an operation the emulator lacks and offers neither Retry nor Refresh', async () => {
    open(STREAMS_PATH);
    await (await request(LIST)).answer(refusal('NotImplemented'), 501);
    expect(await screen.findByText('ListDeliveryStreams — Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Create delivery stream' })).toBeInTheDocument();
  });

  it('tells an engine that is gone from an emulator that is gone', async () => {
    const { connect } = open(STREAMS_PATH);
    await (await request(LIST)).drop();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(`The EmuForge engine at ${endpoint}`));
    expect(screen.getByRole('alert')).toHaveTextContent('Start the EmuForge engine, then retry.');

    connect({
      kind: 'emulator-unreachable',
      checkedAt: 0,
      reason: 'not_started',
      message: 'the engine says why',
      emulator: { port: 9297, endpoint: 'https://127.0.0.1:9297' },
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Not started on port 9297'));
    expect(screen.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  });

  it('pages by the last name in the chosen filter and size, and starts again when either changes', async () => {
    open(STREAMS_PATH);
    await (await request(LIST)).answer(names(['a', 'b'], true));
    await screen.findByRole('link', { name: 'b' });

    press('Next page');
    const next = await request(LIST, 2);
    expect(next.body).toEqual({ Limit: 25, ExclusiveStartDeliveryStreamName: 'b' });
    await next.answer(names(['c']));
    await screen.findByRole('link', { name: 'c' });
    expect(screen.queryByRole('link', { name: 'a' })).not.toBeInTheDocument();

    press('Previous page');
    await (await request(LIST, 3)).answer(names(['a', 'b'], true));
    await screen.findByRole('link', { name: 'a' });
    press('Next page');
    await (await request(LIST, 4)).answer(names(['c']));
    await screen.findByRole('link', { name: 'c' });

    chooseSource('KinesisStreamAsSource');
    const filtered = await request(LIST, 5);
    expect(filtered.body).toEqual({ Limit: 25, DeliveryStreamType: 'KinesisStreamAsSource' });
    await filtered.answer(names(['k'], true));
    await screen.findByRole('link', { name: 'k' });

    const preferences = table().findCollectionPreferences();
    preferences?.findTriggerButton().click();
    const modal = await waitFor(() => present(preferences?.findModal() ?? null, 'preferences'));
    const sizes = present(modal.findPageSizePreference(), 'page sizes').findOptions();
    const five = present(
      sizes.find((each) => each.findNativeInput().getElement().value === '5'),
      'page size 5',
    );
    expect(five.findLabel().getElement()).toHaveTextContent('5 delivery streams');
    act(() => five.findNativeInput().click());
    expect(five.findNativeInput().getElement()).toBeChecked();
    press('Confirm');
    expect((await request(LIST, 6)).body).toEqual({ Limit: 5, DeliveryStreamType: 'KinesisStreamAsSource' });
    expect(requests(LIST).map(({ body }) => body.ExclusiveStartDeliveryStreamName)).toEqual([
      undefined,
      'b',
      undefined,
      'b',
      undefined,
      undefined,
    ]);
  });

  it('never lets an earlier filter answer replace the current rows', async () => {
    open(STREAMS_PATH);
    const all = await request(LIST);
    chooseSource('DirectPut');
    const direct = await request(LIST, 2);
    await direct.answer(names(['direct']));
    await screen.findByRole('link', { name: 'direct' });
    await all.answer(names(['stale']));
    expect(screen.queryByRole('link', { name: 'stale' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'direct' })).toBeInTheDocument();
  });
});

describe('the addresses', () => {
  it.each(['create', '.', '..', 'orders.v2'])('follows %j through its page to its edit page', async (name) => {
    const { address } = open(STREAMS_PATH);
    await (await request(LIST)).answer(names([name]));
    fireEvent.click(await screen.findByRole('link', { name }));
    expect(address()).toBe(streamPath(name));

    const detail = await describeOf(name, 2);
    expect(detail.body).toEqual({ DeliveryStreamName: name });
    expect((await request(TAGS)).body).toMatchObject({ DeliveryStreamName: name });
    await detail.answer(description(name));
    expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('link', { name: 'Edit destination' }));
    expect(address()).toBe(editDestinationPath(name, ID));
    expect(screen.getByText(`Editing ${ID} of [${name}]`)).toBeInTheDocument();
  });

  it('reads afresh for another name or target and ignores the earlier answers', async () => {
    const { go, connect } = open(streamPath('first'));
    connect(connected('one'));
    const first = await describeOf('first', requests(DESCRIBE).length || 1);
    await go(streamPath('second'));
    const second = await describeOf('second');
    await first.answer(description('first', { VersionId: '71' }));
    await second.answer(description('second', { VersionId: '72' }));
    await waitFor(() => expect(pairsIn(document.body)).toContainEqual(['Version', '72']));

    const before = requests(DESCRIBE).length;
    connect(connected('two'));
    expect(screen.queryByText('72')).not.toBeInTheDocument();
    const other = await request(DESCRIBE, before + 1);
    expect(other.body).toEqual({ DeliveryStreamName: 'second' });
    await other.answer(description('second', { VersionId: '73' }));
    await waitFor(() => expect(pairsIn(document.body)).toContainEqual(['Version', '73']));
  });
});

/** Open the page of `orders` with this answer. */
async function openStream(members: object) {
  const page = open(streamPath('orders'));
  await (await describeOf('orders')).answer(description('orders', members));
  await screen.findByRole('heading', { level: 2, name: 'Overview' });
  return page;
}

const S3_PAIRS = [
  ['Role ARN', ROLE],
  ['Bucket ARN', BUCKET],
  ['Compression format', 'UNCOMPRESSED'],
  ['Size (MB)', '5'],
  ['Interval (seconds)', '300'],
  ['Encryption setting', 'No encryption (NoEncryption)'],
  ['Enabled', 'Off (false)'],
];

const SECRETS = { Enabled: true, SecretARN: 'arn:aws:secretsmanager:us-east-1:0:secret:s', RoleARN: ROLE };
const SECRET_PAIRS = [
  ['Enabled', 'On (true)'],
  ['Secret ARN', SECRETS.SecretARN],
  ['Role ARN', ROLE],
];

describe('a source', () => {
  it.each([
    [
      'DirectPut',
      'Direct PUT',
      { DirectPutSourceDescription: { ThroughputHintInMBs: 7 } },
      [['Throughput hint (MB per second)', '7']],
    ],
    [
      'KinesisStreamAsSource',
      'Kinesis data stream',
      {
        KinesisStreamSourceDescription: {
          KinesisStreamARN: 'arn:aws:kinesis:us-east-1:0:stream/in',
          RoleARN: ROLE,
          DeliveryStartTimestamp: CREATED_AT,
        },
      },
      [
        ['Kinesis stream ARN', 'arn:aws:kinesis:us-east-1:0:stream/in'],
        ['Role ARN', ROLE],
        ['Delivery started', dateText(CREATED_AT)],
      ],
    ],
    [
      'MSKAsSource',
      'MSK topic',
      {
        MSKSourceDescription: {
          MSKClusterARN: 'arn:aws:kafka:us-east-1:0:cluster/c/1',
          TopicName: 'orders',
          AuthenticationConfiguration: { RoleARN: ROLE, Connectivity: 'PRIVATE' },
          ReadFromTimestamp: UPDATED_AT,
        },
      },
      [
        ['MSK cluster ARN', 'arn:aws:kafka:us-east-1:0:cluster/c/1'],
        ['Topic name', 'orders'],
        ['Read from', dateText(UPDATED_AT)],
        ['Role ARN', ROLE],
        ['Connectivity', 'PRIVATE'],
      ],
    ],
    [
      'DatabaseAsSource',
      'Database',
      {
        DatabaseSourceDescription: {
          Type: 'MySQL',
          Endpoint: 'db.invalid',
          Port: 3306,
          SSLMode: 'Enabled',
          Databases: { Include: ['app'], Exclude: ['sys'] },
          Tables: { Include: ['app.orders', 'app.lines'] },
          SurrogateKeys: ['id'],
          SnapshotWatermarkTable: 'app.watermark',
          SnapshotInfo: [],
          DatabaseSourceAuthenticationConfiguration: { SecretsManagerConfiguration: SECRETS },
          DatabaseSourceVPCConfiguration: { VpcEndpointServiceName: 'com.amazonaws.vpce.svc' },
        },
      },
      [
        ['Type', 'MySQL'],
        ['Endpoint', 'db.invalid'],
        ['Port', '3306'],
        ['SSL mode', 'Enabled'],
        ['Surrogate keys', 'id'],
        ['Snapshot watermark table', 'app.watermark'],
        ['Snapshots', 'None'],
        ['Include', 'app'],
        ['Exclude', 'sys'],
        ['Include', 'app.ordersapp.lines'],
        ...SECRET_PAIRS,
        ['VPC endpoint service name', 'com.amazonaws.vpce.svc'],
      ],
    ],
  ])('shows everything returned of %s', async (type, words, source, expected) => {
    await openStream({ DeliveryStreamType: type, Source: source });
    expect(pairsIn(section('Source'))).toEqual(
      expect.arrayContaining([['Source type', `${words} (${type})`], ...expected]),
    );
    expect(pairsIn(section('Source'))).toHaveLength(expected.length + 1);
  });
});

const COMMON = {
  RoleARN: ROLE,
  RetryOptions: { DurationInSeconds: 0 },
  S3BackupMode: 'AllDocuments',
  S3DestinationDescription: S3,
};
const COMMON_PAIRS = [['Role ARN', ROLE], ['Duration (seconds)', '0'], ['S3 backup mode', 'AllDocuments'], ...S3_PAIRS];
const SEARCH = {
  ...COMMON,
  DomainARN: 'arn:aws:es:us-east-1:0:domain/d',
  ClusterEndpoint: 'https://d.invalid',
  IndexName: 'orders',
  TypeName: '',
  IndexRotationPeriod: 'OneDay',
  DocumentIdOptions: { DefaultDocumentIdFormat: 'FIREHOSE_DEFAULT' },
  VpcConfigurationDescription: {
    SubnetIds: ['subnet-1', 'subnet-2'],
    RoleARN: ROLE,
    SecurityGroupIds: ['sg-1'],
    VpcId: 'vpc-1',
  },
};
const SEARCH_PAIRS = [
  ...COMMON_PAIRS,
  ['Domain ARN', SEARCH.DomainARN],
  ['Cluster endpoint', 'https://d.invalid'],
  ['Index name', 'orders'],
  ['Type name', 'Empty'],
  ['Index rotation period', 'OneDay'],
  ['Default document ID format', 'FIREHOSE_DEFAULT'],
  ['Subnet IDs', 'subnet-1subnet-2'],
  ['Role ARN', ROLE],
  ['Security group IDs', 'sg-1'],
  ['VPC ID', 'vpc-1'],
];

describe('a destination', () => {
  it.each<[string, string, object, string[][]]>([
    [
      'Amazon S3',
      'ExtendedS3DestinationDescription',
      {
        ...S3,
        Prefix: '',
        FileExtension: '.json',
        CustomTimeZone: 'UTC',
        S3BackupMode: 'Enabled',
        S3BackupDescription: { ...S3, Prefix: ' raw/' },
        DynamicPartitioningConfiguration: { Enabled: true, RetryOptions: { DurationInSeconds: 10 } },
        ProcessingConfiguration: {
          Enabled: true,
          Processors: [
            { Type: 'Lambda', Parameters: [{ ParameterName: 'LambdaArn', ParameterValue: 'arn:aws:lambda:f' }] },
            {
              Type: 'AppendDelimiterToRecord',
              Parameters: [{ ParameterName: 'Delimiter', ParameterValue: String.raw`\n` }],
            },
          ],
        },
        DataFormatConversionConfiguration: {
          Enabled: false,
          SchemaConfiguration: { CatalogId: '0', DatabaseName: 'db', TableName: 't', Region: 'us-east-1' },
          InputFormatConfiguration: {
            Deserializer: {
              OpenXJsonSerDe: { CaseInsensitive: false, ColumnToJsonKeyMappings: { created_at: 'createdAt' } },
            },
          },
          OutputFormatConfiguration: {
            Serializer: { OrcSerDe: { EnablePadding: false, PaddingTolerance: 0, BloomFilterColumns: ['a', 'b'] } },
          },
        },
      },
      [
        ...S3_PAIRS,
        ...S3_PAIRS,
        ['Prefix', 'Empty'],
        ['Prefix', ' raw/'],
        ['File extension', '.json'],
        ['Custom time zone', 'UTC'],
        ['S3 backup mode', 'Enabled'],
        ['Enabled', 'On (true)'],
        ['Duration (seconds)', '10'],
        ['Enabled', 'On (true)'],
        ['Type', 'Lambda'],
        ['LambdaArn', 'arn:aws:lambda:f'],
        ['Type', 'AppendDelimiterToRecord'],
        ['Delimiter', String.raw`\n`],
        ['Enabled', 'Off (false)'],
        ['Catalog ID', '0'],
        ['Database name', 'db'],
        ['Table name', 't'],
        ['Region', 'us-east-1'],
        ['Case insensitive', 'Off (false)'],
        ['created_at', 'createdAt'],
        ['Enable padding', 'Off (false)'],
        ['Padding tolerance', '0'],
        ['Bloom filter columns', 'ab'],
      ],
    ],
    [
      'Amazon Redshift',
      'RedshiftDestinationDescription',
      {
        ...COMMON,
        ClusterJDBCURL: 'jdbc:redshift://c.invalid:5439/dev',
        CopyCommand: { DataTableName: 'orders', DataTableColumns: 'a,b', CopyOptions: "JSON 'auto'" },
        Username: 'loader',
        S3BackupDescription: S3,
        SecretsManagerConfiguration: SECRETS,
      },
      [
        ...COMMON_PAIRS,
        ...S3_PAIRS,
        ['Cluster JDBC URL', 'jdbc:redshift://c.invalid:5439/dev'],
        ['Data table name', 'orders'],
        ['Data table columns', 'a,b'],
        ['COPY options', "JSON 'auto'"],
        ['Username', 'loader'],
        ...SECRET_PAIRS,
      ],
    ],
    ['Elasticsearch', 'ElasticsearchDestinationDescription', SEARCH, SEARCH_PAIRS],
    ['OpenSearch Service', 'AmazonopensearchserviceDestinationDescription', SEARCH, SEARCH_PAIRS],
    [
      'OpenSearch Serverless',
      'AmazonOpenSearchServerlessDestinationDescription',
      { ...COMMON, CollectionEndpoint: 'https://c.invalid', IndexName: 'orders' },
      [...COMMON_PAIRS, ['Collection endpoint', 'https://c.invalid'], ['Index name', 'orders']],
    ],
    [
      'Splunk',
      'SplunkDestinationDescription',
      {
        ...COMMON,
        // Splunk alone has no role of its own.
        RoleARN: undefined,
        HECEndpoint: 'https://s.invalid:8088',
        HECEndpointType: 'Raw',
        HECToken: 'synthetic-token',
        HECAcknowledgmentTimeoutInSeconds: 180,
      },
      [
        ...COMMON_PAIRS.slice(1),
        ['HEC endpoint', 'https://s.invalid:8088'],
        ['HEC endpoint type', 'Raw'],
        ['HEC token', 'HiddenShow token'],
        ['HEC acknowledgment timeout (seconds)', '180'],
      ],
    ],
    [
      'HTTP endpoint',
      'HttpEndpointDestinationDescription',
      {
        ...COMMON,
        EndpointConfiguration: { Url: 'https://h.invalid/in?a=1', Name: '<b>hook</b>' },
        RequestConfiguration: {
          ContentEncoding: 'GZIP',
          CommonAttributes: [
            { AttributeName: 'z', AttributeValue: '<script>1</script>' },
            { AttributeName: 'a', AttributeValue: '' },
          ],
        },
      },
      [
        ...COMMON_PAIRS,
        ['URL', 'https://h.invalid/in?a=1'],
        ['Name', '<b>hook</b>'],
        ['Content encoding', 'GZIP'],
        ['z', '<script>1</script>'],
        ['a', 'Empty'],
      ],
    ],
    [
      'Snowflake',
      'SnowflakeDestinationDescription',
      {
        ...COMMON,
        AccountUrl: 'https://a.invalid',
        User: 'u',
        Database: 'd',
        Schema: 's',
        Table: 't',
        SnowflakeRoleConfiguration: { Enabled: false, SnowflakeRole: 'r' },
        DataLoadingOption: 'JSON_MAPPING',
        MetaDataColumnName: 'm',
        ContentColumnName: 'c',
        SnowflakeVpcConfiguration: { PrivateLinkVpceId: 'vpce-1' },
      },
      [
        ...COMMON_PAIRS,
        ['Account URL', 'https://a.invalid'],
        ['User', 'u'],
        ['Database', 'd'],
        ['Schema', 's'],
        ['Table', 't'],
        ['Enabled', 'Off (false)'],
        ['Snowflake role', 'r'],
        ['Data loading option', 'JSON_MAPPING'],
        ['Metadata column name', 'm'],
        ['Content column name', 'c'],
        ['Private link vpce ID', 'vpce-1'],
      ],
    ],
    [
      'Apache Iceberg',
      'IcebergDestinationDescription',
      {
        ...COMMON,
        AppendOnly: false,
        CatalogConfiguration: { CatalogARN: 'arn:aws:glue:us-east-1:0:catalog', WarehouseLocation: 's3://b/wh' },
        SchemaEvolutionConfiguration: { Enabled: true },
        TableCreationConfiguration: { Enabled: false },
        DestinationTableConfigurationList: [
          {
            DestinationDatabaseName: 'db',
            DestinationTableName: 'one',
            UniqueKeys: ['id'],
            PartitionSpec: { Identity: [{ SourceName: 'day' }] },
            S3ErrorOutputPrefix: 'errors/',
          },
          { DestinationDatabaseName: 'db', DestinationTableName: 'two' },
        ],
      },
      [
        ...COMMON_PAIRS,
        ['Append only', 'Off (false)'],
        ['Catalog ARN', 'arn:aws:glue:us-east-1:0:catalog'],
        ['Warehouse location', 's3://b/wh'],
        ['Enabled', 'On (true)'],
        ['Enabled', 'Off (false)'],
        ['Destination database name', 'db'],
        ['Destination table name', 'one'],
        ['Unique keys', 'id'],
        ['Source name', 'day'],
        ['S3 error output prefix', 'errors/'],
        ['Destination database name', 'db'],
        ['Destination table name', 'two'],
      ],
    ],
  ])('shows everything returned of %s and nothing else', async (label, member, settings, expected) => {
    await openStream({
      Destinations: [{ DestinationId: ID, [member]: settings }],
      LastUpdateTimestamp: UPDATED_AT,
      VersionId: '4',
      DeliveryStreamEncryptionConfiguration: { Status: 'DISABLED', KeyType: 'AWS_OWNED_CMK' },
    });
    const all = [
      ['Status', 'ACTIVE'],
      ['Source and destination', `Direct PUT → ${label}`],
      ['Version', '4'],
      ['Delivery stream ARN', 'arn:aws:firehose:us-east-1:000000000000:deliverystream/orders'],
      ['Created', dateText(CREATED_AT)],
      ['Last updated', dateText(UPDATED_AT)],
      ['Source type', 'Direct PUT (DirectPut)'],
      ['Destination ID', ID],
      ['Encryption status', 'DISABLED'],
      ['Key type', 'AWS_OWNED_CMK'],
      ...expected,
    ];
    const inOrder = (pairs: string[][]) => pairs.map((pair) => pair.join(': ')).sort();
    expect(inOrder(pairsIn(document.body))).toEqual(inOrder(all));
    expect(screen.getAllByRole('heading', { level: 2, name: `Destination: ${label}` })).toHaveLength(1);
    expect(document.querySelector('script, dd b')).toBeNull();
    expect(document.body).not.toHaveTextContent('synthetic-token');
  });

  it('keeps processors and their parameters in order and nested settings with their own group', async () => {
    const processors = ['Decompression', 'Lambda', 'MetadataExtraction'].map((Type, at) => ({
      Type,
      Parameters: [
        { ParameterName: 'Second', ParameterValue: `z${String(at)}` },
        { ParameterName: 'First', ParameterValue: `a${String(at)}` },
      ],
    }));
    await openStream({
      Destinations: [
        {
          DestinationId: ID,
          ExtendedS3DestinationDescription: {
            ...S3,
            ProcessingConfiguration: { Enabled: true, Processors: processors },
            S3BackupDescription: { ...S3, BucketARN: 'arn:aws:s3:::backup' },
          },
        },
      ],
    });
    expect(pairsIn(group('Processors'))).toEqual(
      processors.flatMap(({ Type, Parameters }) => [
        ['Type', Type],
        ...Parameters.map(({ ParameterName, ParameterValue }) => [ParameterName, ParameterValue]),
      ]),
    );
    expect(pairsIn(group('Processor 2'))[0]).toEqual(['Type', 'Lambda']);
    expect(pairsIn(group('S3 backup location'))).toContainEqual(['Bucket ARN', 'arn:aws:s3:::backup']);
    expect(pairsIn(group('Target'))).toContainEqual(['Bucket ARN', BUCKET]);
  });

  it('shows one S3 destination for its two descriptions, with only the basic values that differ', async () => {
    await openStream({
      Destinations: [
        {
          DestinationId: ID,
          S3DestinationDescription: { ...S3, Prefix: 'basic/', CompressionFormat: 'GZIP' },
          ExtendedS3DestinationDescription: { ...S3, Prefix: 'extended/' },
        },
      ],
    });
    expect(screen.getAllByRole('heading', { level: 2, name: /^Destination:/ })).toHaveLength(1);
    expect(pairsIn(group('Different values in the basic S3 description'))).toEqual([
      ['Compression format', 'GZIP'],
      ['Prefix', 'basic/'],
    ]);
    expect(pairsIn(group('Target'))).toContainEqual(['Prefix', 'extended/']);
  });

  it('keeps a word Studio does not know, and a text the user gave, as they are', async () => {
    const parameters = [
      { ParameterName: 'NoEncryptionConfig', ParameterValue: 'NoEncryption' },
      { ParameterName: 'DeliveryStreamType', ParameterValue: 'DirectPut' },
      { ParameterName: 'RoleArn', ParameterValue: ROLE },
      { ParameterName: 'Kept', ParameterValue: 'false' },
    ];
    await openStream({
      DeliveryStreamType: 'LaterAsSource',
      Destinations: [
        {
          DestinationId: ID,
          ExtendedS3DestinationDescription: {
            ...S3,
            ProcessingConfiguration: { Processors: [{ Type: 'Lambda', Parameters: parameters }] },
          },
        },
      ],
    });
    expect(pairsIn(section('Source'))).toEqual([['Source type', 'LaterAsSource']]);
    expect(pairsIn(group('Parameters'))).toEqual(
      parameters.map(({ ParameterName, ParameterValue }) => [ParameterName, ParameterValue]),
    );
  });

  it('leaves out what was not returned', async () => {
    await openStream({ CreateTimestamp: undefined, Destinations: [] });
    const labels = pairsIn(document.body).map(([label]) => label);
    expect(labels).toEqual(['Status', 'Source and destination', 'Version', 'Delivery stream ARN', 'Source type']);
    expect(screen.queryByRole('heading', { name: 'Stream encryption' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit destination' })).not.toBeInTheDocument();
  });

  it.each([
    ['DISABLED', { KeyType: 'AWS_OWNED_CMK' }, true],
    ['DISABLED', { KeyARN: 'arn:aws:kms:us-east-1:0:key/k', KeyType: 'CUSTOMER_MANAGED_CMK' }, true],
    ['DISABLED', {}, false],
    ['DISABLED', { FailureDescription: { Type: 'UNKNOWN_ERROR', Details: 'No key.' } }, false],
    ['ENABLED', { KeyType: 'AWS_OWNED_CMK' }, false],
    ['DISABLING', { KeyType: 'AWS_OWNED_CMK' }, false],
  ])('says that a returned key is the last one only when encryption is off: %s %j', async (Status, key, last) => {
    await openStream({ DeliveryStreamEncryptionConfiguration: { Status, ...key } });
    expect(pairsIn(section('Stream encryption'))[0]).toEqual(['Encryption status', Status]);
    const said = 'Encryption is off. The key settings are the last ones the stream had.';
    expect(screen.queryAllByText(said)).toHaveLength(last ? 1 : 0);
  });

  it('masks the Splunk token until asked, and again when hidden, changed or visited anew', async () => {
    const splunk = (token: string) => ({
      Destinations: [{ DestinationId: ID, SplunkDestinationDescription: { HECToken: token } }],
    });
    const { go } = await openStream(splunk('synthetic-one'));
    expect(document.body).not.toHaveTextContent('synthetic-one');
    press('Show token');
    expect(screen.getByText('synthetic-one')).toBeInTheDocument();
    press('Hide token');
    expect(screen.queryByText('synthetic-one')).not.toBeInTheDocument();

    press('Show token');
    press('Refresh');
    await (await describeOf('orders', 2)).answer(description('orders', splunk('synthetic-two')));
    await waitFor(() => expect(screen.queryByText('synthetic-one')).not.toBeInTheDocument());
    expect(document.body).not.toHaveTextContent('synthetic-two');

    // The first token is back, and nobody has asked to see it again.
    press('Refresh');
    await (await describeOf('orders', 3)).answer(description('orders', { ...splunk('synthetic-one'), VersionId: '3' }));
    await waitFor(() => expect(pairsIn(document.body)).toContainEqual(['Version', '3']));
    expect(document.body).not.toHaveTextContent('synthetic-one');
    expect(pairsIn(document.body)).toContainEqual(['HEC token', 'HiddenShow token']);

    press('Show token');
    expect(screen.getByText('synthetic-one')).toBeInTheDocument();
    await go(streamPath('other'));
    await (await describeOf('other')).answer(description('other', splunk('synthetic-two')));
    expect(await screen.findByRole('button', { name: 'Show token' })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('synthetic-two');
  });

  it('copies IDs and addresses exactly', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }) as Navigator);
    await openStream({});
    for (const label of ['Delivery stream ARN', 'Destination ID', 'Bucket ARN']) press(`Copy ${label}`);
    await waitFor(() =>
      expect(writeText.mock.calls.map(([text]) => text)).toEqual([
        'arn:aws:firehose:us-east-1:000000000000:deliverystream/orders',
        ID,
        BUCKET,
      ]),
    );
  });
});

describe('the states of a stream', () => {
  it('says that a stream is missing, without its actions and tags', async () => {
    open(streamPath('orders'));
    expect(await screen.findByText('Loading delivery stream…')).toBeInTheDocument();
    await (await describeOf('orders')).answer(MISSING, 400);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Delivery stream orders was not found.'));
    expect(screen.getByRole('link', { name: 'Delivery streams' })).toHaveAttribute('href', STREAMS_PATH);
    expect(screen.queryByRole('region', { name: 'Tags' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept here' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('keeps the actions mounted while the stream is missing, and offers them again when it is back', async () => {
    await openStream({});
    press('Accept here');
    press('Refresh');
    await (await describeOf('orders', 2)).answer(MISSING, 400);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Delivery stream orders was not found.'));
    expect(screen.queryByRole('button', { name: 'Accept here' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tags' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Action')).toHaveTextContent('Kept result 1');

    press('Refresh');
    await (await describeOf('orders', 3)).answer(description('orders'));
    expect(await screen.findByRole('button', { name: 'Accept here' })).toBeInTheDocument();
    expect(screen.getByLabelText('Action')).toHaveTextContent('Kept result 2');
    expect(screen.getByRole('region', { name: 'Tags' })).toBeInTheDocument();
  });

  function expectStream() {
    expect(screen.getByRole('heading', { level: 2, name: 'Overview' })).toBeVisible();
    expect(pairsIn(document.body)).toEqual(
      expect.arrayContaining([
        ['Delivery stream ARN', 'arn:aws:firehose:us-east-1:000000000000:deliverystream/orders'],
        ['Version', '1'],
        ['Destination ID', ID],
        ['Bucket ARN', BUCKET],
      ]),
    );
  }

  function expectMissing() {
    const said = 'Delivery stream orders was not found.';
    expect(screen.getByText((_, element) => element?.role === 'status' && element.textContent === said)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument();
  }

  it.each([
    ['a stream', description('orders'), 200, expectStream],
    ['a missing stream', MISSING, 400, expectMissing],
  ])('shows that %s is being read again until the same answer is back', async (_, answer, status, expectShown) => {
    open(streamPath('orders'));
    const first = await describeOf('orders');
    expect(refreshing()).toBe(true);
    await first.answer(answer, status);
    await waitFor(() => expect(refreshing()).toBe(false));
    expectShown();
    expect(screen.getByLabelText('Action')).toHaveTextContent(/^0$/);

    press('Refresh');
    const again = await describeOf('orders', 2);
    await waitFor(() => expect(refreshing()).toBe(true));
    expectShown();
    expect(screen.queryByText('Loading delivery stream…')).not.toBeInTheDocument();
    press('Refresh');
    expect(requests(DESCRIBE)).toHaveLength(2);
    expectShown();

    await again.answer(answer, status);
    await waitFor(() => expect(refreshing()).toBe(false));
    expectShown();
    expect(requests(DESCRIBE)).toHaveLength(2);
    // The press while the read was pending did not count as another Refresh.
    expect(screen.getByLabelText('Action')).toHaveTextContent(/^1$/);
    press('Refresh');
    await (await describeOf('orders', 3)).answer(refusal('InternalFailure', 'broken'), 400);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load delivery stream.');
    expect(refreshing()).toBe(false);
  });

  it('names a refusal and an operation the emulator lacks', async () => {
    open(streamPath('orders'));
    await (await describeOf('orders')).answer(refusal('AccessDeniedException', 'No policy allows it'), 400);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('DescribeDeliveryStream was refused.');
    expect(alert).toHaveTextContent('No policy allows it');
    press('Retry');
    await (await describeOf('orders', 2)).answer(refusal('NotImplemented'), 501);
    expect(await screen.findByText('DescribeDeliveryStream — Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  });

  it('replaces the settings after a failed refresh, keeps an open action, and recovers', async () => {
    await openStream({ VersionId: '1' });
    press('Accept here');
    press('Refresh');
    await (await describeOf('orders', 2)).answer(refusal('InternalFailure', 'broken'), 400);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load delivery stream.');
    expect(screen.getByRole('alert')).toHaveTextContent('The request was accepted. Refresh to see the latest state.');
    expect(screen.queryByRole('heading', { name: 'Overview' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Action')).toHaveTextContent('Kept result 1');
    expect(screen.getByRole('region', { name: 'Tags' })).toHaveTextContent('No current stream.');

    press('Retry');
    await (await describeOf('orders', 3)).answer(description('orders', { VersionId: '2' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Tags' })).toHaveTextContent('Version 2.'));

    // Read back once, the acceptance no longer explains a later failure.
    press('Refresh');
    await (await describeOf('orders', 4)).answer(refusal('InternalFailure', 'broken'), 400);
    expect(await screen.findByRole('alert')).not.toHaveTextContent('The request was accepted.');
  });

  it('keeps the stream when its tags fail', async () => {
    await openStream({});
    await (await request(TAGS)).answer(refusal('AccessDeniedException'), 400);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Tags' })).toHaveTextContent('The tags failed.'));
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('an accepted write', () => {
  function notifications(): HTMLElement {
    const flash = createWrapper().findFlashbar();
    if (flash === null) throw new Error('No result is shown.');
    return flash.getElement();
  }

  it('stays visible with a link to a created stream that the page does not hold', async () => {
    const { address } = open('/elsewhere');
    press('Accept create');
    expect(address()).toBe(STREAMS_PATH);
    expect(notifications()).toHaveTextContent('Creation requested for new.');
    expect(requests(DESCRIBE)).toHaveLength(0);
    await (await request(LIST)).answer(names(['a', 'b'], true));
    const created = await describeOf('new');
    await (await describeOf('b')).answer(description('b'));
    await (await describeOf('a')).answer(description('a'));
    await created.answer(description('new', { DeliveryStreamStatus: 'CREATING' }));

    expect(await screen.findByText('CREATING')).toBeInTheDocument();
    expect(shownRows().map(([name]) => name)).toEqual(['a', 'b']);
    fireEvent.click(within(notifications()).getByRole('link', { name: 'new' }));
    expect(address()).toBe(streamPath('new'));
  });

  it('shows a created stream in its own row once the list holds it', async () => {
    open('/elsewhere');
    press('Accept create');
    await (await request(LIST)).answer(names(['new']));
    await (await describeOf('new')).answer(description('new', { DeliveryStreamStatus: 'CREATING' }));
    await waitFor(() => expect(shownRows()[0]?.[1]).toBe('CREATING'));
    expect(requests(DESCRIBE)).toHaveLength(1);
    expect(screen.queryByText(/Not on this page/)).not.toBeInTheDocument();
  });

  it('keeps the row of a stream being deleted', async () => {
    open('/elsewhere');
    press('Accept delete');
    await (await request(LIST)).answer(names(['old', 'orders']));
    await (await describeOf('orders')).answer(description('orders'));
    await (await describeOf('old')).answer(description('old', { DeliveryStreamStatus: 'DELETING' }));
    await waitFor(() => expect(shownRows()[0]?.slice(0, 2)).toEqual(['old', 'DELETING']));
    expect(notifications()).toHaveTextContent('Deletion requested for old.');
  });

  it.each([
    ['Accept create', LIST, 'Creation requested for new.', names(['new'])],
    ['Accept update', DESCRIBE, 'Destination update accepted for orders.', description('orders')],
  ])('is told apart from a failed read after %s, which can be tried again', async (accept, operation, said, answer) => {
    open('/elsewhere');
    press(accept);
    await (await request(operation)).answer(refusal('InternalFailure', 'broken'), 400);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The request was accepted. Refresh to see the latest state.',
    );
    expect(notifications()).toHaveTextContent(said);
    press('Retry');
    await (await request(operation, 2)).answer(answer);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(notifications()).toHaveTextContent(said);
  });
});

describe('the page with its own actions and tags', () => {
  const NOT_FOUND = 'Delivery stream orders was not found.';
  const dialog = () => present(createWrapper().findModal(), 'dialog').getElement();
  const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());
  const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
  const enter = (name: string, value: string) =>
    fireEvent.change(within(dialog()).getByRole('textbox', { name }), { target: { value } });
  const shownFlash = () => createWrapper().findFlashbar()?.getElement().textContent ?? '';

  async function openFrom(name: string) {
    press(name);
    await waitFor(() => dialog());
  }

  function expectNothingOffered() {
    for (const name of ['Send test records', 'Stream encryption', 'Delete', 'Edit tags', 'Remove tags']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(createWrapper().findTable()).toBeNull();
  }

  function expectMissing() {
    expect(
      screen.getByText((_, element) => element?.role === 'status' && element.textContent === NOT_FOUND),
    ).toBeVisible();
    expectNothingOffered();
  }

  const missed = () => waitFor(() => expectMissing());

  interface Write {
    operation: string;
    accepted: object;
    /** Opens the dialog and fills it. The button that sends it is named `submit`. */
    fill: () => Promise<void>;
    submit: string;
    /** What the page then says: beside the missing stream, in the dialog that stays, or on the list. */
    flash?: string;
    result?: string;
    listed?: string;
  }

  const WRITES: Write[] = [
    {
      operation: 'PutRecord',
      accepted: { RecordId: 'record-1' },
      fill: async () => {
        await openFrom('Send test records');
        enter('Record', 'x');
      },
      submit: 'Send record',
      result: 'record-1',
    },
    {
      operation: 'StartDeliveryStreamEncryption',
      accepted: {},
      fill: async () => {
        const menu = present(createWrapper().findButtonDropdown(), 'encryption menu');
        menu.openDropdown();
        present(menu.findItemById('start'), 'start').click();
        await waitFor(() => dialog());
        const keys = present(createWrapper(dialog()).findRadioGroup(), 'key types');
        act(() => present(keys.findInputByValue('AWS_OWNED_CMK'), 'owned key').click());
      },
      submit: 'Enable encryption',
      flash: 'Encryption change requested for orders.',
    },
    {
      operation: 'TagDeliveryStream',
      accepted: {},
      fill: async () => {
        await openFrom('Edit tags');
        enter('Value of env', 'new');
      },
      submit: 'Save tags',
      flash: 'Tags saved for orders.',
    },
    {
      operation: 'DeleteDeliveryStream',
      accepted: {},
      fill: async () => {
        await openFrom('Delete');
        enter('Delivery stream name', 'orders');
      },
      submit: 'Delete',
      listed: 'Deletion requested for orders.',
    },
  ];

  /** Press the page's own `name`, which an open dialog hides, and return the description read it starts. */
  async function readAgain(name: 'Refresh' | 'Retry'): Promise<Sent> {
    const reads = requests(DESCRIBE).length;
    fireEvent.click(screen.getByRole('button', { name, hidden: true }));
    return request(DESCRIBE, reads + 1);
  }

  /** Refresh in vain: the failure takes the place of the missing stream, and still nothing is offered. */
  async function failToRefresh() {
    await (await readAgain('Refresh')).answer(refusal('InternalFailure', 'broken'), 400);
    const alert = await screen.findByRole('alert', { hidden: true });
    expect(alert).toHaveTextContent('Could not load delivery stream.');
    expect(alert).toHaveTextContent('InternalFailure: broken');
    expect(document.body).not.toHaveTextContent(NOT_FOUND);
    expectNothingOffered();
  }

  async function openWithTag() {
    const page = open(streamPath('orders'), { composed: true });
    page.connect(connected('one'));
    await waitFor(() => expect(requests(DESCRIBE).some((each) => !each.aborted())).toBe(true));
    await present(requests(DESCRIBE).at(-1), DESCRIBE).answer(description('orders'));
    await waitFor(() => expect(requests(TAGS).some((each) => !each.aborted())).toBe(true));
    await present(requests(TAGS).at(-1), TAGS).answer({ Tags: [{ Key: 'env', Value: 'test' }], HasMoreTags: false });
    await tagsShown([['env', 'test']]);
    return page;
  }

  /** Send the write, and let the read that says the stream is missing be answered before it. */
  async function sendThenMiss({ operation, fill, submit }: Write) {
    const page = await openWithTag();
    await fill();
    fireEvent.click(inDialog(submit));
    const write = await request(operation);
    await (await readAgain('Refresh')).answer(MISSING, 400);
    await missed();
    return { ...page, write };
  }

  it('shows a pending Refresh until the read of an accepted write, which replaces it, is answered', async () => {
    await openWithTag();
    const { operation, fill, submit } = present(
      WRITES.find((each) => each.operation === 'StartDeliveryStreamEncryption'),
      'encryption',
    );
    await fill();
    fireEvent.click(inDialog(submit));
    const write = await request(operation);
    const replaced = await readAgain('Refresh');
    const reads = requests(DESCRIBE).length;
    await write.answer({});
    const current = await request(DESCRIBE, reads + 1);
    await replaced.answer(description('orders', { VersionId: '8' }));
    expect(refreshing()).toBe(true);
    expect(pairsIn(document.body)).toContainEqual(['Version', '1']);

    await current.answer(description('orders', { VersionId: '9' }));
    await waitFor(() => expect(pairsIn(document.body)).toContainEqual(['Version', '9']));
    expect(refreshing()).toBe(false);
  });

  it('says only that a stream is missing when the first read says so', async () => {
    open(streamPath('orders'), { composed: true });
    await (await describeOf('orders')).answer(MISSING, 400);
    await missed();
    expect(createWrapper().findModal()).toBeNull();
    expect(screen.getByRole('link', { name: 'Delivery streams' })).toHaveAttribute('href', STREAMS_PATH);
  });

  it('shows the tags when the first read of the stream fails', async () => {
    open(streamPath('orders'), { composed: true });
    await (await describeOf('orders')).answer(refusal('InternalFailure', 'broken'), 400);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load delivery stream.');
    await (await request(TAGS)).answer({ Tags: [{ Key: 'env', Value: 'test' }], HasMoreTags: false });
    await tagsShown([['env', 'test']]);
    expect(screen.getByRole('button', { name: 'Edit tags' })).toBeEnabled();
  });

  it('holds a tag draft back from a missing stream through a failed refresh until it is found', async () => {
    await openWithTag();
    await openFrom('Edit tags');
    enter('Value of env', 'draft');
    const expectHeld = () => {
      expectNothingOffered();
      expect(within(dialog()).getByRole('textbox', { name: 'Value of env' })).toHaveValue('draft');
      expect(inDialog('Save tags')).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(inDialog('Save tags'));
      fireEvent.submit(present(dialog().querySelector('form'), 'form'));
      expect(requests('TagDeliveryStream')).toHaveLength(0);
    };

    await (await readAgain('Refresh')).answer(MISSING, 400);
    await missed();
    expectHeld();
    await failToRefresh();
    expectHeld();
    const found = await readAgain('Retry');
    expect(await screen.findByText('Loading delivery stream…')).toBeInTheDocument();
    expectHeld();

    await found.answer(description('orders'));
    await waitFor(() => expect(inDialog('Save tags')).not.toHaveAttribute('aria-disabled'));
    expect(within(dialog()).getByRole('textbox', { name: 'Value of env' })).toHaveValue('draft');
    expect(createWrapper().findTable()).not.toBeNull();
    fireEvent.click(inDialog('Save tags'));
    const save = await request('TagDeliveryStream');
    expect(save.body).toEqual({ DeliveryStreamName: 'orders', Tags: [{ Key: 'env', Value: 'draft' }] });
    await save.answer({});
    await closed();
    expect(shownFlash()).toContain('Tags saved for orders.');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it.each(WRITES)('shows how $operation ended after a missing stream could not be read again', async (sending) => {
    const { address, write } = await sendThenMiss(sending);
    await failToRefresh();
    await write.answer(sending.accepted);
    expect(requests(sending.operation)).toHaveLength(1);
    if (sending.listed !== undefined) {
      await waitFor(() => expect(address()).toBe(STREAMS_PATH));
      expect(shownFlash()).toContain(sending.listed);
      return;
    }
    if (sending.result !== undefined) {
      await waitFor(() => expect(dialog()).toHaveTextContent(String(sending.result)));
      fireEvent.click(inDialog('Close'));
    }
    await closed();
    expect(shownFlash()).toContain(sending.flash ?? '');
    expectNothingOffered();
  });

  it.each(WRITES)('shows how $operation ended when the stream went missing first', async (sending) => {
    const { address, write } = await sendThenMiss(sending);
    await write.answer(sending.accepted);
    expect(requests(sending.operation)).toHaveLength(1);
    if (sending.listed !== undefined) {
      await waitFor(() => expect(address()).toBe(STREAMS_PATH));
      expect(shownFlash()).toContain(sending.listed);
      return;
    }
    expect(address()).toBe(streamPath('orders'));
    if (sending.result !== undefined) {
      await waitFor(() => expect(dialog()).toHaveTextContent(String(sending.result)));
      fireEvent.click(inDialog('Close'));
    }
    await closed();
    expect(shownFlash()).toContain(sending.flash ?? '');
    expectMissing();
  });

  it.each(WRITES)('shows why $operation was refused when the stream went missing first', async (sending) => {
    const { address, write } = await sendThenMiss(sending);
    await write.answer(refusal('InvalidArgumentException', 'Not now.'), 400);
    await waitFor(() => expect(dialog()).toHaveTextContent('Not now.'));
    fireEvent.click(inDialog(sending.submit));
    expect(requests(sending.operation)).toHaveLength(1);
    expect(address()).toBe(streamPath('orders'));
    expect(shownFlash()).toBe('');
  });

  it.each(WRITES)('drops the answer to $operation once the missing stream was left', async (sending) => {
    const { address, go, write } = await sendThenMiss(sending);
    await go(streamPath('other'));
    await (await describeOf('other')).answer(description('other'));
    await screen.findByRole('heading', { level: 2, name: 'Overview' });
    await write.answer(sending.accepted);
    expect(address()).toBe(streamPath('other'));
    expect(createWrapper().findModal()).toBeNull();
    expect(shownFlash()).toBe('');
  });

  it.each(WRITES)('drops the answer to $operation once the target changed', async (sending) => {
    const { address, connect, write } = await sendThenMiss(sending);
    const reads = requests(DESCRIBE).length;
    connect(connected('two'));
    await (await request(DESCRIBE, reads + 1)).answer(MISSING, 400);
    await missed();
    await write.answer(sending.accepted);
    expect(address()).toBe(streamPath('orders'));
    expect(createWrapper().findModal()).toBeNull();
    expect(shownFlash()).toBe('');
    expectMissing();
  });
});
