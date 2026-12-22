import createWrapper, { type TableWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { usePageFlash } from '../../../components/page-flash';
import AwsArea from '../../../index';
import { deregisterConsumer, listConsumers } from '../consumer-api';
import { DESCRIBE_LIMITS, describeLimits, type AccountUsage } from '../limits-api';
import { KINESIS_KEY, READ_AGAIN_MS } from '../queries';
import { putRecord, putRecords, readRecords, startRead, type PutRecordResult } from '../records-api';
import { mergeShards, splitShard, type ReshardAction } from '../reshard-api';
import { RESHARD_LABELS } from '../shard-choices';
import { listShards, listStreamTags } from '../stream-api';
import { deleteStream, listStreams, readStream, type StreamRead } from '../streams-api';
import { updateShardCount, updateStreamMode } from '../update-api';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  deleteStream: vi.fn(),
  listStreams: vi.fn(),
  readStream: vi.fn(),
}));
vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  listConsumers: vi.fn(),
  deregisterConsumer: vi.fn(),
}));
vi.mock('../records-api', async (load) => ({
  ...(await load<typeof import('../records-api')>()),
  putRecord: vi.fn(),
  putRecords: vi.fn(),
  readRecords: vi.fn(),
  startRead: vi.fn(),
}));
vi.mock('../policy-api', async (load) => ({
  ...(await load<typeof import('../policy-api')>()),
  readResourcePolicy: async () => ({ kind: 'none' as const }),
}));
vi.mock('../reshard-api', async (load) => ({
  ...(await load<typeof import('../reshard-api')>()),
  splitShard: vi.fn(),
  mergeShards: vi.fn(),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
  listStreamTags: vi.fn(),
}));
vi.mock('../limits-api', async (load) => ({
  ...(await load<typeof import('../limits-api')>()),
  describeLimits: vi.fn(),
}));
vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  updateShardCount: vi.fn(),
  updateStreamMode: vi.fn(),
}));
vi.mock('../screens/create', () => ({
  CREATE_SCREENS: [
    {
      paths: ['/aws/kinesis/streams/create'],
      title: 'Create stream',
      crumbs: [{ text: 'Create stream' }],
      navigation: { header: { text: 'Kinesis', href: '/aws/kinesis' }, activeHref: '/aws/kinesis/streams' },
      Page: function Create() {
        const flash = usePageFlash();
        return (
          <button
            onClick={() =>
              flash.handOver('/aws/kinesis/streams/stream?name=orders', [
                { type: 'success', content: 'Stream orders is being created.' },
              ])
            }
          >
            Finish creating
          </button>
        );
      },
    },
    {
      paths: ['/aws/kinesis/streams/stream/consumer-result'],
      title: 'Consumer',
      crumbs: [{ text: 'Consumer' }],
      navigation: { header: { text: 'Kinesis', href: '/aws/kinesis' }, activeHref: '/aws/kinesis/streams' },
      Page: function ConsumerResult() {
        const flash = usePageFlash();
        return (
          <button
            onClick={() =>
              flash.handOver('/aws/kinesis/streams/stream?name=orders', [
                { type: 'success', content: 'Consumer report-worker deregistered.' },
              ])
            }
          >
            Finish deregistering
          </button>
        );
      },
    },
  ],
}));

const read = vi.mocked(readStream);
const limits = vi.mocked(describeLimits);
const accountUsage: AccountUsage = {
  shards: { used: 5, limit: 90 },
  onDemandStreams: { used: 2, limit: 40 },
  channels: { used: 3, limit: 50 },
};
const remove = vi.mocked(deleteStream);
const shards = vi.mocked(listShards);
const tags = vi.mocked(listStreamTags);
const shardListingRead = vi.fn();
const recordsFirstPageRead = vi.fn();
const engineOrigin = 'http://127.0.0.1:8310';
const emulator = { endpoint: 'https://127.0.0.1:9310', port: 9310 };
const connected = { kind: 'connected', emulator, checkedAt: 0 } as const;
const notStarted = {
  kind: 'emulator-unreachable',
  emulator,
  checkedAt: 0,
  reason: 'not_started',
  message: '',
} as const;
const operation = 'DescribeStreamSummary';
const listPath = '/aws/kinesis/streams';
const streamPath = `${listPath}/stream`;
const streamArn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const consumer = {
  name: 'report-worker',
  arn: `${streamArn}/consumer/report-worker:1234`,
  status: 'ACTIVE',
  registeredAt: undefined,
};

function found(status = 'ACTIVE', name = 'orders', consumerCount = 0): StreamRead {
  return {
    found: true,
    stream: {
      name,
      status,
      arn: streamArn,
      mode: 'PROVISIONED',
      createdAt: undefined,
      openShardCount: 1,
      retentionHours: 24,
      encryptionType: 'NONE',
      keyId: undefined,
      consumerCount,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  read.mockResolvedValue(found());
  vi.mocked(splitShard).mockResolvedValue(undefined);
  vi.mocked(mergeShards).mockResolvedValue(undefined);
  limits.mockResolvedValue(accountUsage);
  remove.mockResolvedValue(undefined);
  vi.mocked(listConsumers).mockResolvedValue({ items: [] });
  vi.mocked(deregisterConsumer).mockResolvedValue(undefined);
  vi.mocked(listStreams).mockResolvedValue({ items: [] });
  shards.mockResolvedValue({
    items: [{ id: 'orders-shard', startHashKey: '0', endHashKey: '99', parentId: undefined, closed: false }],
  });
  tags.mockResolvedValue([{ key: 'owner', value: 'orders-team' }]);
  vi.mocked(startRead).mockResolvedValue('iterator');
  vi.mocked(readRecords).mockResolvedValue({
    records: [{ sequenceNumber: '101', partitionKey: 'partition', arrival: undefined, data: new Uint8Array() }],
    nextIterator: 'next',
    childShardIds: [],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(path = `${streamPath}?name=orders`, result: AreaConnection['result'] = connected) {
  function Area() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 });
    return (
      <AwsArea
        headerSelector="#top-bar"
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
        routeChanges={visit.count}
        connection={{ result, engineOrigin }}
      />
    );
  }
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [path] });
  const client = new QueryClient();
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'fetch') return;
    const part = event.query.queryKey[KINESIS_KEY.length];
    if (part === 'shards') shardListingRead();
    if (part === 'records-first-shard-page') recordsFirstPageRead();
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  });
}

function table(firstColumn: string) {
  return createWrapper()
    .findAllTables()
    .find((wrapper) => wrapper.findColumnHeaders()[0]?.getElement().textContent?.trim() === firstColumn);
}

function expectVisibleCell(firstColumn: string, column: number, text: string) {
  const cell = table(firstColumn)?.findBodyCell(1, column)?.getElement();
  expect(cell).toBeVisible();
  expect(cell?.textContent).toBe(text);
}

const expectRecordNumber = () => expectVisibleCell('Sequence number', 1, '101');

const findShardRow = () => waitFor(() => expectVisibleCell('Shard ID', 1, 'orders-shard'));

const findTagValue = () => waitFor(() => expectVisibleCell('Key', 2, 'orders-team'));

function findFlash(message: string) {
  return waitFor(() => {
    const flashes = createWrapper().findFlashbar()?.findItems();
    const content = flashes
      ?.map((item) => item.findContent()?.getElement())
      .find((item) => item?.textContent === message);
    if (!content) throw new Error(`Missing flash: ${message}`);
    expect(content).toBeVisible();
    return content;
  });
}

async function showRecords() {
  const read = await screen.findByRole('button', { name: 'Read records' });
  const choice = createWrapper().findSelect();
  await waitFor(() => expect(choice?.findTrigger().getElement()).toHaveTextContent('orders-shard'));
  fireEvent.click(read);
  await waitFor(expectRecordNumber);
}

function expectNoParts() {
  expect(shards).not.toHaveBeenCalled();
  expect(tags).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', { name: 'Records' })).not.toBeInTheDocument();
  expect(startRead).not.toHaveBeenCalled();
  expect(readRecords).not.toHaveBeenCalled();
}

it.each([
  { label: 'Retention', value: '24 hours', action: 'Edit retention', input: '24' },
  { label: 'Open shards', value: '1', action: 'Change shard count', input: '1' },
  { label: 'Capacity mode', value: 'Provisioned', action: 'Change mode', input: undefined },
])('opens the existing $action dialog from the $label detail', async ({ label, value, action, input }) => {
  open();
  await screen.findByRole('heading', { name: 'Settings' });
  const item = createWrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((pair) => pair.findLabel()?.getElement().textContent === label);
  const setting = item?.findValue()?.getElement();
  if (setting === undefined) throw new Error(`Missing detail for ${label}`);
  expect(setting).toHaveTextContent(value);

  fireEvent.click(within(setting).getByRole('button', { name: action }));
  const dialog = await screen.findByRole('dialog', { name: action });
  if (input !== undefined) {
    expect(within(dialog).getByRole('textbox')).toHaveValue(input);
  } else {
    expect(createWrapper(dialog).findRadioGroup()?.findInputByValue('PROVISIONED')?.getElement()).toBeChecked();
  }
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
});

it('shares the Actions availability for retention, shards and mode while the stream is updating', async () => {
  read.mockResolvedValue(found('UPDATING'));
  open();
  for (const action of ['Edit retention', 'Change shard count', 'Change mode']) {
    const link = await screen.findByRole('button', { name: action });
    expect(link).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(link);
  }
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await findTagValue();

  const actions = createWrapper()
    .findAllButtonDropdowns()
    .find((menu) => menu.findNativeButton().getElement().textContent?.trim() === 'Actions');
  if (actions === undefined) throw new Error('Missing Actions menu');
  act(() => actions.openDropdown());
  for (const id of ['retention', 'shards', 'mode']) {
    expect(actions.findItemById(id, { disabled: true })?.getElement()).toBeVisible();
  }
  expect(actions.findItemById('tags', { disabled: false })?.getElement()).toBeVisible();
});

it('loads the named stream, shows Details, Shards, Tags, Records and the streams notice', async () => {
  const summary = deferred<StreamRead>();
  read.mockReturnValueOnce(summary.promise);
  open();
  expect(screen.getByText('Loading stream')).toBeVisible();
  expectNoParts();
  await act(() => summary.resolve(found()));
  expect(await screen.findByRole('heading', { name: 'orders', level: 1 })).toBeVisible();
  for (const title of ['Details', 'Shards', 'Tags', 'Records'])
    expect(await screen.findByRole('heading', { name: title })).toBeVisible();
  expect(screen.getByText(/These streams are in your local emulator/)).toBeVisible();
  await findShardRow();
  await findTagValue();
  expect(read).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', expect.any(AbortSignal));
  expect(shardListingRead).toHaveBeenCalledTimes(1);
  expect(recordsFirstPageRead).toHaveBeenCalledTimes(1);
  expect(shards).toHaveBeenCalledTimes(2);
  for (const call of shards.mock.calls) {
    expect(call).toEqual([engineOrigin, 'orders', undefined, expect.any(AbortSignal)]);
  }
  expect(tags).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', expect.any(AbortSignal));
});

it.each(['', '?name=', '?name=a+b'])('shows not found without a request for an invalid name %s', (query) => {
  open(`${streamPath}${query}`);
  expect(screen.getByText('Stream not found')).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  expectNoParts();
});

it('reads a stream literally named ".."', async () => {
  read.mockResolvedValueOnce(found('ACTIVE', '..'));
  open(`${streamPath}?name=..`);
  await findShardRow();
  expect(read).toHaveBeenCalledExactlyOnceWith(engineOrigin, '..', expect.any(AbortSignal));
});

it('shows a missing stream with a link to Streams and no further requests', async () => {
  read.mockResolvedValueOnce({ found: false });
  open();
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Streams' }).some((link) => link.getAttribute('href') === listPath)).toBe(
    true,
  );
  expectNoParts();
});

it.each<[RequestFailure, AreaConnection['result'], RegExp]>([
  [{ kind: 'engine-did-not-answer', operation }, connected, /engine at .* did not answer/],
  [{ kind: 'emulator-did-not-answer', operation, message: '' }, notStarted, /Not started on port 9310/],
  [
    { kind: 'emulator-did-not-answer', operation, message: 'Timed out' },
    connected,
    /The emulator did not answer.*Timed out/,
  ],
  [{ kind: 'not-implemented', operation }, connected, /Not implemented by the emulator.*DescribeStreamSummary/],
  [{ kind: 'access-denied', operation, message: 'No permission' }, connected, /Access denied.*No permission/],
  [
    { kind: 'other', operation, code: 'ValidationException', message: 'Invalid stream' },
    connected,
    /ValidationException: Invalid stream/,
  ],
])('replaces the page data with the summary failure and retries: %j', async (failure, result, message) => {
  read.mockRejectedValueOnce(new RequestError(failure));
  open(undefined, result);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByRole('heading', { name: 'Details' })).not.toBeInTheDocument();
  expectNoParts();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await findShardRow();
  expect(read).toHaveBeenCalledTimes(2);
});

it('polls a creating stream while reading tags and starts shards only when active', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const summary = deferred<StreamRead>();
  read.mockResolvedValueOnce(found('CREATING')).mockReturnValueOnce(summary.promise);
  open();
  expect(await screen.findByText('Creating')).toBeVisible();
  expect(table('Shard ID')?.findEmptySlot()?.getElement()).toHaveTextContent(
    'Shards are shown once the stream is active.',
  );
  await findTagValue();
  expect(shards).not.toHaveBeenCalled();
  await poll();
  expect(read).toHaveBeenCalledTimes(2);
  expect(shards).not.toHaveBeenCalled();
  expect(tags).toHaveBeenCalledTimes(1);
  await act(() => summary.resolve(found()));
  expect(await screen.findByText('Active')).toBeVisible();
  await findShardRow();
  expect(shardListingRead).toHaveBeenCalledTimes(1);
  expect(recordsFirstPageRead).toHaveBeenCalledTimes(1);
  expect(shards).toHaveBeenCalledTimes(2);
});

it('reads shards and tags again once after an updating stream settles', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  read.mockResolvedValueOnce(found('UPDATING'));
  open();
  expect(await screen.findByText('Updating')).toBeVisible();
  await findShardRow();
  await findTagValue();
  await showRecords();
  await poll();
  expect(await screen.findByText('Active')).toBeVisible();
  expectRecordNumber();
  expect(readRecords).toHaveBeenCalledTimes(1);
  await poll();
  expect(read).toHaveBeenCalledTimes(2);
  expect(shardListingRead).toHaveBeenCalledTimes(2);
  expect(recordsFirstPageRead).toHaveBeenCalledTimes(1);
  expect(shards).toHaveBeenCalledTimes(3);
  expect(tags).toHaveBeenCalledTimes(2);
});

it('shows Stream not found when a deleting stream disappears on its next read', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  read.mockResolvedValueOnce(found('DELETING')).mockResolvedValueOnce({ found: false });
  open();
  expect(await screen.findByText('Deleting')).toBeVisible();
  await poll();
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(shards).not.toHaveBeenCalled();
});

it.each(['shards', 'tags'])('shows details and the other part when the %s read fails', async (part) => {
  const shardFailure = part === 'shards';
  (shardFailure ? shards : tags).mockRejectedValue(
    new RequestError({
      kind: 'other',
      operation: shardFailure ? 'ListShards' : 'ListTagsForStream',
      code: 'ValidationException',
      message: 'Invalid read',
    }),
  );
  open();
  expect(await screen.findByRole('alert')).toHaveTextContent(`The ${part} could not be read`);
  expect(screen.getByRole('heading', { name: 'Details' })).toBeVisible();
  await (shardFailure ? findTagValue() : findShardRow());
});

it('reads the summary, shards and tags again when refreshed', async () => {
  open();
  await findShardRow();
  await findTagValue();
  await showRecords();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expectRecordNumber();
  await waitFor(() => {
    expect(read).toHaveBeenCalledTimes(2);
    expect(shardListingRead).toHaveBeenCalledTimes(2);
    expect(recordsFirstPageRead).toHaveBeenCalledTimes(1);
    expect(shards).toHaveBeenCalledTimes(3);
    expect(tags).toHaveBeenCalledTimes(2);
  });
  expectRecordNumber();
  expect(readRecords).toHaveBeenCalledTimes(1);
});

function expectUsage(label: string, value: string, scope = document.body) {
  const pair = createWrapper(scope)
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === label);
  expect(pair?.findValue()?.getElement()).toHaveTextContent(value);
}

const SHARD_USAGE = 'Open shards in the account';
const MODE_USAGE = 'On-demand streams in the account';

async function openCapacityDialog(title: 'Change shard count' | 'Change mode') {
  fireEvent.click(await screen.findByRole('button', { name: title }));
  return screen.findByRole('dialog', { name: title });
}

it('loads limits independently and shares the page refresh with the capacity dialogs', async () => {
  const summary = deferred<StreamRead>();
  read.mockReturnValueOnce(summary.promise);
  open();
  expect(screen.getByText('Loading stream')).toBeVisible();
  await waitFor(() => expectUsage(SHARD_USAGE, '5 of 90'));
  expect(limits).toHaveBeenCalledExactlyOnceWith(engineOrigin, expect.any(AbortSignal));
  await act(() => summary.resolve(found()));
  await screen.findByRole('heading', { name: 'Settings' });
  expectUsage('Open shards', '1');

  limits.mockResolvedValueOnce({ ...accountUsage, shards: { used: 6, limit: 90 } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => {
    expectUsage(SHARD_USAGE, '6 of 90');
    expectUsage('Open shards', '1');
  });
  expect(limits).toHaveBeenCalledTimes(2);
  for (const title of ['Change shard count', 'Change mode'] as const) {
    const dialog = await openCapacityDialog(title);
    expect(within(dialog).getByRole('heading', { name: 'Account limits' })).toBeVisible();
    expectUsage(SHARD_USAGE, '6 of 90', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  }
  expect(limits).toHaveBeenCalledTimes(2);
});

it('refreshes limits on a shard count write and again when the stream becomes active', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const acceptance = deferred<undefined>();
  const nextSummary = deferred<StreamRead>();
  vi.mocked(updateShardCount).mockReturnValueOnce(acceptance.promise);
  read.mockResolvedValueOnce(found()).mockReturnValueOnce(nextSummary.promise);
  limits
    .mockResolvedValueOnce(accountUsage)
    .mockResolvedValueOnce({ ...accountUsage, shards: { used: 6, limit: 90 } })
    .mockResolvedValueOnce({ ...accountUsage, shards: { used: 7, limit: 90 } });
  open();
  const dialog = await openCapacityDialog('Change shard count');
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Shard count' }), { target: { value: '2' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(updateShardCount).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', 2, expect.any(AbortSignal));
  expect(limits).toHaveBeenCalledTimes(1);

  await act(() => acceptance.resolve(undefined));
  await waitFor(() => expectUsage(SHARD_USAGE, '6 of 90'));
  expect(screen.getByText('Loading stream')).toBeVisible();
  await act(() => nextSummary.resolve(found('UPDATING')));
  expect(await screen.findByText('Updating')).toBeVisible();
  await poll();
  await waitFor(() => expectUsage(SHARD_USAGE, '7 of 90'));
  expect(limits).toHaveBeenCalledTimes(3);
  await findFlash('The shard count of orders is changing to 2.');
});

it.each(['UPDATING', 'ACTIVE'])('refreshes limits after a mode save with an immediate %s summary', async (status) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const previousLimits = deferred<AccountUsage>();
  const acceptedLimits = deferred<AccountUsage>();
  read.mockResolvedValueOnce(found()).mockResolvedValueOnce(found(status));
  limits
    .mockReturnValueOnce(previousLimits.promise)
    .mockReturnValueOnce(acceptedLimits.promise)
    .mockResolvedValueOnce({ ...accountUsage, onDemandStreams: { used: 4, limit: 40 } });
  open();

  const dialog = await openCapacityDialog('Change mode');
  expect(within(dialog).getByText('Loading account limits')).toBeVisible();
  const choice = createWrapper(dialog).findRadioGroup()?.findInputByValue('ON_DEMAND')?.getElement();
  if (choice === undefined) throw new Error('Missing On-demand mode');
  fireEvent.click(choice);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(updateStreamMode).toHaveBeenCalledExactlyOnceWith(
    engineOrigin,
    streamArn,
    'ON_DEMAND',
    expect.any(AbortSignal),
  );

  await waitFor(() => {
    expect(limits).toHaveBeenCalledTimes(2);
    expect(screen.getByText(status === 'UPDATING' ? 'Updating' : 'Active')).toBeVisible();
    expect(screen.getByText('Loading account limits')).toBeVisible();
  });
  await act(() => acceptedLimits.resolve({ ...accountUsage, onDemandStreams: { used: 3, limit: 40 } }));
  await waitFor(() => expectUsage(MODE_USAGE, '3 of 40'));
  if (status === 'UPDATING') {
    await poll();
    await waitFor(() => expectUsage(MODE_USAGE, '4 of 40'));
    expectUsage('Open shards', '1');
  }
  await act(() => previousLimits.resolve(accountUsage));
  expectUsage(MODE_USAGE, status === 'UPDATING' ? '4 of 40' : '3 of 40');
  expect(limits).toHaveBeenCalledTimes(status === 'UPDATING' ? 3 : 2);
  await findFlash('The mode of orders is changing to On-demand.');
});

it('keeps capacity editing usable after a limits refusal and keeps the missing stream outcome', async () => {
  limits.mockRejectedValue(
    new RequestError({
      kind: 'access-denied',
      operation: DESCRIBE_LIMITS,
      message: 'Limits permission denied.',
    }),
  );
  const router = open();
  expect(await screen.findByText(/Limits permission denied/)).toBeVisible();
  const dialog = await openCapacityDialog('Change shard count');
  expect(within(dialog).getByText(/Limits permission denied/)).toBeVisible();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Shard count' }), { target: { value: '2' } });
  expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await findShardRow();

  read.mockResolvedValueOnce({ found: false });
  await act(async () => router.navigate(`${streamPath}?name=missing`));
  expect(await screen.findByText('Stream not found')).toBeVisible();
});

async function confirmDelete() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const modal = await findModal('Delete stream orders?');
  const field = modal.findContent().findInput()?.findNativeInput().getElement();
  if (field === undefined) throw new Error('Confirmation input is missing');
  fireEvent.change(field, { target: { value: 'delete' } });
  const footer = modal.findFooter()?.getElement();
  if (footer === undefined) throw new Error('Delete dialog footer is missing');
  const confirm = within(footer).getByRole('button', { name: 'Delete' });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
}

it('hands the confirmed deletion result over to Streams', async () => {
  const router = open();
  await findShardRow();
  await confirmDelete();
  expect(await screen.findByRole('heading', { name: 'Streams', level: 1 })).toBeVisible();
  await findFlash('Stream orders is being deleted.');
  expect(router.state.location.pathname).toBe(listPath);
});

it('keeps the pending delete when polling finds the stream gone before the reply', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const deleted = deferred<undefined>();
  read.mockResolvedValueOnce(found('UPDATING')).mockResolvedValueOnce(found()).mockResolvedValueOnce({ found: false });
  remove.mockReturnValueOnce(deleted.promise);
  const router = open();
  await findShardRow();
  await confirmDelete();
  await poll();
  expect(await screen.findByText('Stream not found')).toBeInTheDocument();
  expect(remove).toHaveBeenCalledOnce();
  await act(() => deleted.resolve(undefined));
  await findFlash('Stream orders is being deleted.');
  expect(router.state.location.pathname).toBe(listPath);
  expect(screen.queryByText('Stream not found')).not.toBeInTheDocument();
});

it('shows a creation flash above the details', async () => {
  open(`${listPath}/create`);
  fireEvent.click(screen.getByRole('button', { name: 'Finish creating' }));
  const flash = await findFlash('Stream orders is being created.');
  const details = await screen.findByRole('heading', { name: 'Details' });
  expect(flash).toBeVisible();
  expect(flash.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

function findModal(title: string) {
  return waitFor(() => {
    const modal = createWrapper().findModal();
    if (!modal) throw new Error(`Missing dialog: ${title}`);
    expect(modal.findHeader().getElement()).toHaveTextContent(title);
    return modal;
  });
}

async function submitPut() {
  fireEvent.click(await screen.findByRole('button', { name: 'Put record' }));
  const modal = await findModal('Put record');
  const key = modal.findContent().findInput()?.findNativeInput().getElement();
  const footer = modal.findFooter()?.getElement();
  if (!key || !footer) throw new Error('Missing Put record controls');
  expect(key).toHaveAccessibleName('Partition key');
  fireEvent.change(key, { target: { value: 'partition' } });
  fireEvent.click(within(footer).getByRole('button', { name: 'Put record' }));
  return modal;
}

it('puts a record, shows the result in the page flash and leaves the read alone', async () => {
  vi.mocked(putRecord).mockResolvedValueOnce({ shardId: 'shard-7', sequenceNumber: '802' });
  open();
  await showRecords();
  const modal = await submitPut();
  await waitFor(() => expect(modal.getElement()).not.toBeInTheDocument());
  await findFlash('Record put in shard shard-7. Sequence number 802.');
  expect(createWrapper().findFlashbar()?.findItemsByType('success')).toHaveLength(1);
  expectRecordNumber();
  expect(readRecords).toHaveBeenCalledTimes(1);
  expect(startRead).toHaveBeenCalledTimes(1);
});

it.each(['not found', 'failed'])(
  'flashes the put result after the repeated stream read returns %s',
  async (outcome) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const put = deferred<PutRecordResult>();
    read.mockResolvedValueOnce(found('UPDATING'));
    if (outcome === 'not found') read.mockResolvedValueOnce({ found: false });
    else {
      read.mockRejectedValueOnce(
        new RequestError({
          kind: 'other',
          operation,
          code: 'ValidationException',
          message: 'Could not reread orders.',
        }),
      );
    }
    vi.mocked(putRecord).mockReturnValueOnce(put.promise);
    open();
    const modal = await submitPut();
    expect(putRecord).toHaveBeenCalledOnce();
    await poll();
    if (outcome === 'not found') expect(await screen.findByText('Stream not found')).toBeVisible();
    else expect(await screen.findByRole('alert')).toHaveTextContent('ValidationException: Could not reread orders.');
    expect(screen.queryByRole('heading', { name: 'Records' })).not.toBeInTheDocument();
    expect(modal.getElement()).toBeInTheDocument();
    await act(() => put.resolve({ shardId: 'shard-7', sequenceNumber: '802' }));
    await findFlash('Record put in shard shard-7. Sequence number 802.');
  },
);

it('keeps the stream page when PutRecord is refused with ResourceNotFoundException', async () => {
  vi.mocked(putRecord).mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'PutRecord',
      code: 'ResourceNotFoundException',
      message: 'Stream orders not ACTIVE, instead in state DELETING.',
    }),
  );
  open();
  const modal = await submitPut();
  await waitFor(() =>
    expect(modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent('PutRecord failed'),
  );
  expect(modal.findContent().findAlert()?.findContent().getElement()).toHaveTextContent(
    'ResourceNotFoundException: Stream orders not ACTIVE, instead in state DELETING.',
  );
  expect(screen.queryByText('Stream not found')).not.toBeInTheDocument();
  expect(screen.getByText('Active')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(1);
});

async function submitBatch(keys: string[]) {
  fireEvent.click(await screen.findByRole('button', { name: 'Put records' }));
  const modal = await findModal('Put records');
  const dialog = within(modal.getElement());
  for (let index = 1; index < keys.length; index++) {
    fireEvent.click(dialog.getByRole('button', { name: 'Add record' }));
  }
  for (const [index, key] of keys.entries()) {
    const row = within(dialog.getByRole('group', { name: `Record ${index + 1}` }));
    fireEvent.change(row.getByRole('textbox', { name: 'Partition key' }), { target: { value: key } });
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Put records' }));
  return modal;
}

function putResultsTable() {
  const table = createWrapper(screen.getByRole('table', { name: 'Put results' })).findClosestTable();
  if (!table) throw new Error('Missing Put results table.');
  return table;
}

function expectPutResultRow(table: TableWrapper, row: number, values: readonly [string, string, string, string]) {
  for (const [index, value] of values.entries()) {
    const cell = table.findBodyCell(row, index + 1)?.getElement();
    expect(cell).toBeVisible();
    expect(cell?.textContent).toBe(value);
  }
}

it.each(['ACTIVE', 'UPDATING'])('offers both writes while %s and sends their own stream and fields', async (status) => {
  read.mockResolvedValueOnce(found(status));
  vi.mocked(putRecord).mockResolvedValueOnce({ shardId: 'shard-1', sequenceNumber: '1' });
  vi.mocked(putRecords).mockResolvedValueOnce({
    failedCount: 0,
    entries: [{ record: 1, shardId: 'shard-2', sequenceNumber: '2' }],
  });
  open();
  expect(await screen.findByRole('button', { name: 'Put record' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Put records' })).toBeEnabled();
  await submitPut();
  await findFlash('Record put in shard shard-1. Sequence number 1.');
  expect(putRecord).toHaveBeenCalledExactlyOnceWith(
    engineOrigin,
    'orders',
    'partition',
    '',
    expect.any(AbortSignal),
    '',
  );
  await submitBatch([' batch key ']);
  await findFlash('1 record submitted. Failed records: 0.');
  expect(putRecords).toHaveBeenCalledExactlyOnceWith(
    engineOrigin,
    'orders',
    [{ partitionKey: ' batch key ', data: '', explicitHashKey: '' }],
    expect.any(AbortSignal),
  );
  const results = putResultsTable();
  expect(results.findRows()).toHaveLength(1);
  expectPutResultRow(results, 1, ['1', 'shard-2', '2', '-']);
});

it('preserves ordered full batch results after dismissing the success flash and while reading', async () => {
  const sequence = '9'.repeat(129);
  vi.mocked(putRecords).mockResolvedValueOnce({
    failedCount: 0,
    entries: [
      { record: 1, shardId: 'shard-8', sequenceNumber: sequence },
      { record: 2, shardId: 'shard-3', sequenceNumber: '882' },
    ],
  });
  open();
  await showRecords();
  const modal = await submitBatch(['first', 'second']);
  await waitFor(() => expect(modal.getElement()).not.toBeInTheDocument());
  const message = '2 records submitted. Failed records: 0.';
  await findFlash(message);
  const flash = createWrapper().findFlashbar()?.findItemsByType('success')[0];
  const dismiss = flash?.findDismissButton()?.getElement();
  if (dismiss === undefined) throw new Error('Missing success dismissal.');
  fireEvent.click(dismiss);
  expect(screen.queryByText(message)).not.toBeInTheDocument();
  const results = putResultsTable();
  expect(results.findRows()).toHaveLength(2);
  expectPutResultRow(results, 1, ['1', 'shard-8', sequence, '-']);
  expectPutResultRow(results, 2, ['2', 'shard-3', '882', '-']);
  expectRecordNumber();
  expect(readRecords).toHaveBeenCalledTimes(1);
});

it.each([
  [1, '2 records submitted. Failed records: 0. 1 record has no result. See Put results.'],
  [2, '3 records submitted. Failed records: 0. 2 records have no result. See Put results.'],
])('announces %i missing batch results while preserving the reported zero failures', async (missing, message) => {
  const missingEntries = Array.from({ length: missing }, (_, index) => ({ record: index + 2 }));
  vi.mocked(putRecords).mockResolvedValueOnce({
    failedCount: 0,
    entries: [{ record: 1, shardId: 'shard-5', sequenceNumber: '991' }, ...missingEntries],
  });
  open();
  await submitBatch(['first', ...missingEntries.map(({ record }) => `record-${record}`)]);
  await findFlash(message);
  const warnings = createWrapper().findFlashbar()?.findItemsByType('warning');
  expect(warnings).toHaveLength(1);
  expect(warnings?.[0]?.findContent()?.getElement()).toHaveTextContent(message);
  const results = putResultsTable();
  expect(results.findRows()).toHaveLength(missing + 1);
  expectPutResultRow(results, 1, ['1', 'shard-5', '991', '-']);
  for (const { record } of missingEntries) {
    expectPutResultRow(results, record, [`${record}No result returned`, '-', '-', '-']);
  }
  expect(putRecords).toHaveBeenCalledTimes(1);
});

it('keeps the base warning for a complete batch response with a failed entry', async () => {
  vi.mocked(putRecords).mockResolvedValueOnce({
    failedCount: 1,
    entries: [{ record: 1, errorCode: 'Throttled', errorMessage: 'Try later' }],
  });
  open();
  await submitBatch(['first']);
  await findFlash('1 record submitted. Failed records: 1.');
  expect(createWrapper().findFlashbar()?.findItemsByType('warning')).toHaveLength(1);
  const results = putResultsTable();
  expect(results.findRows()).toHaveLength(1);
  expectPutResultRow(results, 1, ['1', '-', '-', 'Throttled: Try later']);
});

it('keeps a mixed response and the missing position, uses the reported failure count, and clears on stream switch', async () => {
  vi.mocked(putRecords).mockResolvedValueOnce({
    failedCount: 2,
    entries: [
      { record: 1, shardId: 'shard-5', sequenceNumber: '991' },
      { record: 2, errorCode: 'Throttled', errorMessage: '<b>Try later</b>' },
      { record: 3 },
    ],
  });
  const router = open();
  await submitBatch(['first', 'second', 'third']);
  const message = '3 records submitted. Failed records: 2. 1 record has no result. See Put results.';
  await findFlash(message);
  expect(createWrapper().findFlashbar()?.findItemsByType('warning')).toHaveLength(1);
  const results = putResultsTable();
  const rows = results.findRows();
  expect(rows).toHaveLength(3);
  expectPutResultRow(results, 1, ['1', 'shard-5', '991', '-']);
  expectPutResultRow(results, 2, ['2', '-', '-', 'Throttled: <b>Try later</b>']);
  expect(rows[1]?.getElement().querySelector('b')).toBeNull();
  expectPutResultRow(results, 3, ['3No result returned', '-', '-', '-']);
  expect(putRecords).toHaveBeenCalledTimes(1);
  await act(() => router.navigate(`${streamPath}?name=payments`));
  expect(screen.queryByRole('table', { name: 'Put results' })).not.toBeInTheDocument();
  expect(screen.queryByText(message)).not.toBeInTheDocument();
});

it('keeps PutRecords visible after a 501 and leaves the single write available', async () => {
  vi.mocked(putRecords).mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutRecords' }));
  open();
  const modal = await submitBatch(['first']);
  expect(await within(modal.getElement()).findByText('Not implemented by the emulator')).toBeVisible();
  fireEvent.click(within(modal.getElement()).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByText('Not implemented by the emulator: PutRecords.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Put records' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Put record' })).toBeEnabled();
});

it('shows Consumers immediately after Shards with the rows of the stream ARN', async () => {
  vi.mocked(listConsumers).mockResolvedValueOnce({ items: [consumer] });
  open();
  expect(await screen.findByRole('link', { name: consumer.name })).toBeVisible();
  const sections = screen.getAllByRole('heading', { level: 2 });
  const shardsIndex = sections.findIndex((heading) => heading.textContent === 'Shards');
  expect(shardsIndex).toBeGreaterThanOrEqual(0);
  expect(sections[shardsIndex + 1]).toHaveTextContent('Consumers');
  expect(listConsumers).toHaveBeenCalledExactlyOnceWith(engineOrigin, streamArn, undefined, expect.any(AbortSignal));
  expect(screen.getByText('These streams are in your local emulator')).toBeVisible();
});

it('starts the first consumers read after the summary poll finds the stream active', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  read.mockResolvedValueOnce(found('CREATING'));
  vi.mocked(listConsumers).mockResolvedValueOnce({ items: [consumer] });
  open();
  expect(await screen.findByText('Consumers are read once the stream is active.')).toBeVisible();
  expect(listConsumers).not.toHaveBeenCalled();
  await poll();
  expect(await screen.findByRole('link', { name: consumer.name })).toBeVisible();
  expect(listConsumers).toHaveBeenCalledExactlyOnceWith(engineOrigin, streamArn, undefined, expect.any(AbortSignal));
});

it('reads the summary, shards, tags and consumers together on Refresh', async () => {
  vi.mocked(listConsumers).mockResolvedValueOnce({ items: [consumer] });
  open();
  await findShardRow();
  await findTagValue();
  expect(await screen.findByRole('link', { name: consumer.name })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('No consumers')).toBeVisible();
  await waitFor(() => {
    expect(read).toHaveBeenCalledTimes(2);
    expect(shardListingRead).toHaveBeenCalledTimes(2);
    expect(tags).toHaveBeenCalledTimes(2);
    expect(listConsumers).toHaveBeenCalledTimes(2);
  });
});

it('updates the stream details count after a consumer is deregistered', async () => {
  read.mockResolvedValueOnce(found('ACTIVE', 'orders', 1));
  vi.mocked(listConsumers).mockResolvedValueOnce({ items: [consumer] });
  open();
  await screen.findByRole('link', { name: consumer.name });
  const details = createWrapper()
    .findAllKeyValuePairs()
    .flatMap((group) => group.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === 'Consumers');
  expect(details?.findValue()?.getElement()).toHaveTextContent(/^1$/);

  fireEvent.click(screen.getByRole('radio', { name: `Select ${consumer.name}` }));
  fireEvent.click(screen.getByRole('button', { name: 'Deregister' }));
  const dialog = await screen.findByRole('dialog', { name: `Deregister consumer ${consumer.name}?` });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deregister' }));
  await findFlash(`Consumer ${consumer.name} deregistered.`);
  await waitFor(() => expect(details?.findValue()?.getElement()).toHaveTextContent(/^0$/));
});

it('shows the handed-over consumer deregistration flash on the stream page', async () => {
  open(`${streamPath}/consumer-result`);
  fireEvent.click(screen.getByRole('button', { name: 'Finish deregistering' }));
  await findFlash('Consumer report-worker deregistered.');
  expect(await screen.findByRole('heading', { name: 'orders', level: 1 })).toBeVisible();
});

it('jumps from the consumer count to the Consumers section on keyboard activation', async () => {
  const user = userEvent.setup();
  read.mockResolvedValueOnce(found('ACTIVE', 'orders', 2));
  open();
  const count = await screen.findByRole('link', { name: 'View Consumers section (2)' });
  expect(count).toHaveTextContent(/^2$/);

  const heading = screen.getByRole('heading', { level: 2, name: /^Consumers/ });
  expect(heading).toBeVisible();
  expect(count).toHaveAttribute('href', `#${heading.id}`);
  const scroll = vi.fn();
  Object.defineProperty(heading, 'scrollIntoView', { value: scroll });

  count.focus();
  await user.keyboard('{Enter}');

  expect(heading).toHaveFocus();
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: 'center', behavior: 'instant' });
});

const parentShard = { id: 'orders-shard', startHashKey: '0', endHashKey: '99', parentId: undefined, closed: false };
const adjacentShard = { ...parentShard, id: 'adjacent-shard', startHashKey: '100', endHashKey: '199' };
const childShard = { ...parentShard, id: 'child-shard', endHashKey: '49', parentId: parentShard.id };
const updatedUsage = { ...accountUsage, shards: { used: 6, limit: 90 } };

async function reshardForm(action: ReshardAction) {
  const title = RESHARD_LABELS[action];
  fireEvent.click(await screen.findByRole('button', { name: title }));
  const modal = await screen.findByRole('dialog', { name: title });
  const scope = within(modal);
  const selects = createWrapper(modal).findAllSelects();
  async function pick(index: number, value: string) {
    const select = selects[index];
    if (!select) throw new Error('Missing reshard select.');
    select.openDropdown();
    await waitFor(() => expect(select.findDropdown().findOptionByValue(value)).not.toBeNull());
    select.selectOptionByValue(value);
  }
  await pick(0, parentShard.id);
  if (action === 'merge') await pick(1, adjacentShard.id);
  else fireEvent.change(scope.getByRole('textbox', { name: 'New starting hash key' }), { target: { value: '50' } });
  return { modal, scope, confirm: () => fireEvent.click(scope.getByRole('button', { name: title })) };
}

it.each(['split', 'merge'] as const)(
  'refreshes summary, limits, and shards immediately after %s even when active',
  async (action) => {
    shards.mockResolvedValue({ items: [parentShard, adjacentShard] });
    open();
    const dialog = await reshardForm(action);
    const summary = deferred<StreamRead>();
    read.mockReturnValueOnce(summary.promise);
    limits.mockResolvedValue(updatedUsage);
    shards.mockResolvedValue({ items: [childShard] });

    dialog.confirm();
    if (action === 'split') {
      expect(splitShard).toHaveBeenCalledExactlyOnceWith(
        engineOrigin,
        'orders',
        parentShard.id,
        '50',
        expect.any(AbortSignal),
      );
    } else {
      expect(mergeShards).toHaveBeenCalledExactlyOnceWith(
        engineOrigin,
        'orders',
        parentShard.id,
        adjacentShard.id,
        expect.any(AbortSignal),
      );
    }
    const notice =
      action === 'split' ? 'Split requested for orders-shard.' : 'Merge requested for orders-shard and adjacent-shard.';
    await findFlash(notice);
    await waitFor(() => expectVisibleCell('Shard ID', 1, childShard.id));
    await waitFor(() => expectUsage(SHARD_USAGE, '6 of 90'));
    expect(shardListingRead).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(2);
    expect(limits).toHaveBeenCalledTimes(2);

    await act(() => summary.resolve(found('ACTIVE')));
    await findFlash(notice);
    expectVisibleCell('Shard ID', 1, childShard.id);
    expect(read).toHaveBeenCalledTimes(2);
    expect(shardListingRead).toHaveBeenCalledTimes(2);
  },
);

it('refreshes once more on settlement with the same count and drops late previous pages', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const old = deferred<Awaited<ReturnType<typeof listShards>>>();
  let refreshing = false;
  shards.mockImplementation(async (_endpoint, _name, token) => {
    if (token === 'old-token') return old.promise;
    return refreshing ? { items: [childShard] } : { items: [parentShard], next: 'old-token' };
  });
  read.mockResolvedValueOnce(found()).mockResolvedValueOnce(found('UPDATING'));
  open();
  await findShardRow();
  const dialog = await reshardForm('split');
  table('Shard ID')?.findPagination()?.findNextPageButton().click();
  await waitFor(() =>
    expect(shards).toHaveBeenLastCalledWith(engineOrigin, 'orders', 'old-token', expect.any(AbortSignal)),
  );

  refreshing = true;
  const usage = deferred<AccountUsage>();
  limits.mockReturnValueOnce(usage.promise);
  dialog.confirm();
  expect(await screen.findByText('Updating')).toBeVisible();
  await waitFor(() => expectVisibleCell('Shard ID', 1, childShard.id));
  expect(shardListingRead).toHaveBeenCalledTimes(3);
  expect(recordsFirstPageRead).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Loading account limits')).toBeVisible();

  const finalChild = { ...childShard, id: 'final-child' };
  shards.mockResolvedValue({ items: [finalChild] });
  limits.mockResolvedValue(updatedUsage);
  await poll();
  await waitFor(() => expectVisibleCell('Shard ID', 1, finalChild.id));
  await waitFor(() => expectUsage(SHARD_USAGE, '6 of 90'));
  expect(shardListingRead).toHaveBeenCalledTimes(4);
  expect(recordsFirstPageRead).toHaveBeenCalledTimes(3);
  expect(limits).toHaveBeenCalledTimes(3);

  await act(() => {
    old.resolve({ items: [{ ...parentShard, id: 'stale-shard' }], next: 'stale-token' });
    usage.resolve(accountUsage);
  });
  await findFlash('Split requested for orders-shard.');
  expectVisibleCell('Shard ID', 1, finalChild.id);
  expectUsage(SHARD_USAGE, '6 of 90');
});

it('refreshes Records choices with a closed parent and children while continuing the same read', async () => {
  open();
  await findShardRow();
  await showRecords();
  const dialog = await reshardForm('split');
  shards.mockImplementation(async (_at, _name, token) =>
    token === undefined ? { items: [{ ...parentShard, closed: true }], next: 'child' } : { items: [childShard] },
  );
  dialog.confirm();
  await findFlash('Split requested for orders-shard.');
  await waitFor(() => expectVisibleCell('Shard ID', 2, 'Closed'));

  const select = createWrapper().findSelect();
  if (!select) throw new Error('Missing Records shard select.');
  expect(select.findTrigger().getElement()).toHaveTextContent(parentShard.id);
  select.openDropdown();
  const dropdown = select.findDropdown();
  await waitFor(() => expect(dropdown.findOptionByValue(parentShard.id)?.getElement()).toHaveTextContent('Closed'));
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(dropdown.findOptionByValue(childShard.id)?.getElement()).toHaveTextContent('Open'));
  act(() => select.closeDropdown());

  fireEvent.click(screen.getByRole('button', { name: 'Read more' }));
  expect(startRead).toHaveBeenCalledTimes(1);
  expect(readRecords).toHaveBeenLastCalledWith(engineOrigin, 'next', expect.any(AbortSignal));
  expect(select.findTrigger().getElement()).toHaveTextContent(parentShard.id);
});

it('keeps resharding available when the limits read has failed and when usage is at the ceiling', async () => {
  limits.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: DESCRIBE_LIMITS, code: 'Unavailable' }));
  open();
  const dialog = await reshardForm('split');
  expect(await dialog.scope.findByText('DescribeLimits failed')).toBeVisible();
  limits.mockResolvedValueOnce({ ...accountUsage, shards: { used: 90, limit: 90 } });
  fireEvent.click(dialog.scope.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expectUsage(SHARD_USAGE, '90 of 90', dialog.modal));
  dialog.confirm();
  await findFlash('Split requested for orders-shard.');
});

it('leaves an unsupported reshard action visible and unavailable after dismissing its refusal', async () => {
  vi.mocked(splitShard).mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'SplitShard' }));
  open();
  const dialog = await reshardForm('split');
  dialog.confirm();
  expect(await dialog.scope.findByText('Not implemented by the emulator')).toBeVisible();
  fireEvent.click(dialog.scope.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Split shard' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Merge shards' })).toBeEnabled();
});

it('drops an in-flight reshard refresh when switching streams', async () => {
  const summary = deferred<StreamRead>();
  const staleShards = deferred<Awaited<ReturnType<typeof listShards>>>();
  const staleUsage = deferred<AccountUsage>();
  const router = open();
  const dialog = await reshardForm('split');
  read.mockReturnValueOnce(summary.promise);
  limits.mockReturnValueOnce(staleUsage.promise);
  shards.mockImplementation(async (_at, name) =>
    name === 'orders' ? staleShards.promise : { items: [{ ...parentShard, id: 'payments-shard' }] },
  );
  dialog.confirm();
  await findFlash('Split requested for orders-shard.');
  expect(await screen.findByText('Loading account limits')).toBeVisible();
  read.mockResolvedValue(found('ACTIVE', 'payments'));
  limits.mockResolvedValue(updatedUsage);
  await act(() => router.navigate(`${streamPath}?name=payments`));
  await waitFor(() => expectVisibleCell('Shard ID', 1, 'payments-shard'));
  await waitFor(() => expectUsage(SHARD_USAGE, '6 of 90'));
  await act(() => {
    summary.resolve(found());
    staleShards.resolve({ items: [childShard] });
    staleUsage.resolve(accountUsage);
  });
  expectVisibleCell('Shard ID', 1, 'payments-shard');
  expect(screen.queryByText('Split requested for orders-shard.')).not.toBeInTheDocument();
  expectUsage(SHARD_USAGE, '6 of 90');
  const recordShard = createWrapper().findSelect()?.findTrigger().getElement();
  await waitFor(() => expect(recordShard).toHaveTextContent('payments-shard'));
});
