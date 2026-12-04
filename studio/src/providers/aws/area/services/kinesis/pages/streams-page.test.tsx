import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import type { TokenPage } from '../../../components/use-token-listing';
import AwsArea from '../../../index';
import { READ_AGAIN_MS } from '../queries';
import { deleteStream, listStreams, readStream, type StreamRow } from '../streams-api';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  deleteStream: vi.fn(),
  listStreams: vi.fn(),
  readStream: vi.fn(),
}));

const list = vi.mocked(listStreams);
const read = vi.mocked(readStream);
const remove = vi.mocked(deleteStream);
const engineOrigin = 'http://127.0.0.1:8308';
const emulator = { endpoint: 'https://127.0.0.1:9308', port: 9308 };
const connected = { kind: 'connected', emulator, checkedAt: 0 } as const;
const notStarted = {
  kind: 'emulator-unreachable',
  emulator,
  checkedAt: 0,
  reason: 'not_started',
  message: '',
} as const;
const createdAt = new Date('2026-11-20T01:02:03Z');
const createPath = '/aws/kinesis/streams/create';

function row(name: string, status = 'ACTIVE', mode = 'PROVISIONED'): StreamRow {
  return { name, status, mode, createdAt, arn: undefined };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  read.mockResolvedValue({
    found: true,
    stream: {
      ...row('orders'),
      consumerCount: 0,
      encryptionType: undefined,
      keyId: undefined,
      maxRecordSizeInKiB: undefined,
      openShardCount: undefined,
      retentionHours: undefined,
      shardLevelMetrics: undefined,
    },
  });
  remove.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(result: AreaConnection['result'] = connected) {
  const connection = { result, engineOrigin };
  const router = createMemoryRouter(
    [
      {
        path: '/aws/*',
        element: (
          <AwsArea
            headerSelector="#top-bar"
            onPageTitle={() => undefined}
            onContentTarget={() => undefined}
            routeChanges={0}
            connection={connection}
          />
        ),
      },
    ],
    { initialEntries: ['/aws/kinesis/streams'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function table() {
  const found = createWrapper().findTable();
  if (found === null) throw new Error('Stream table is missing');
  return found;
}

function action(name: string) {
  return within(table().getElement()).getByRole('button', { name });
}

async function select(name: string) {
  fireEvent.click(await screen.findByRole('radio', { name: new RegExp(`Select ${name}$`) }));
}

function heldPage() {
  let resolve!: (value: TokenPage<StreamRow>) => void;
  const pending = new Promise<TokenPage<StreamRow>>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  });
}

it('loads streams and shows their names, statuses, modes and dates in the order returned', async () => {
  const { pending, resolve } = heldPage();
  list.mockReturnValueOnce(pending);
  open();
  expect(screen.getByText('Loading streams')).toBeVisible();
  await act(() => resolve({ items: [row('z-stream', 'ACTIVE', 'ON_DEMAND'), row('a-stream', 'UPDATING')] }));
  const link = await screen.findByRole('link', { name: 'z-stream' });
  expect(link).toHaveAttribute('href', '/aws/kinesis/streams/stream?name=z-stream');
  const rows = table().findRows() ?? [];
  expect(rows.map((entry) => within(entry.getElement()).getByRole('link').textContent)).toEqual([
    'z-stream',
    'a-stream',
  ]);
  expect(rows[0]?.getElement()).toHaveTextContent('Active');
  expect(rows[0]?.getElement()).toHaveTextContent('On-demand');
  expect(rows[1]?.getElement()).toHaveTextContent('Updating');
  expect(rows[1]?.getElement()).toHaveTextContent('Provisioned');
  for (const entry of rows) expect(entry.getElement()).toHaveTextContent(creationDateText(createdAt));
  expect(screen.getByText(/These streams are in your local emulator/)).toBeVisible();
});

it('renders status indicator words whole and reserves space for their icons', async () => {
  list.mockResolvedValue({ items: [row('orders'), row('events', 'UPDATING')] });
  open();
  for (const status of ['Active', 'Updating']) {
    const word = await screen.findByText(status);
    const cell = word.closest('td');
    if (cell === null) throw new Error('Stream status cell is missing');
    expect(cell).toHaveStyle({ minWidth: '128px' });
    const indicator = createWrapper(cell).findStatusIndicator()?.getElement();
    expect(indicator).toContainElement(word);
    expect(word).toHaveClass('aws-area-value-whole');
  }
});

it('keeps ".." and "create" as the name parameter of each link', async () => {
  list.mockResolvedValueOnce({ items: [row('..'), row('create')] });
  open();
  for (const name of ['..', 'create']) {
    expect(await screen.findByRole('link', { name })).toHaveAttribute(
      'href',
      `/aws/kinesis/streams/stream?name=${name}`,
    );
  }
});

it('shows No streams on an empty first page and the create action leads to the create route', async () => {
  list.mockResolvedValueOnce({ items: [] });
  const router = open();
  expect(await screen.findByText('No streams')).toBeVisible();
  const empty = table().findEmptySlot()?.getElement();
  if (empty === undefined) throw new Error('Empty stream table is missing');
  fireEvent.click(within(empty).getByRole('link', { name: 'Create stream' }));
  expect(router.state.location.pathname).toBe(createPath);
});

it('leads from the header to Create stream', async () => {
  list.mockResolvedValueOnce({ items: [row('orders')] });
  const router = open();
  await screen.findByRole('link', { name: 'orders' });
  fireEvent.click(within(table().getElement()).getByRole('link', { name: 'Create stream' }));
  expect(router.state.location.pathname).toBe(createPath);
});

type ReadFailureCase = [string, RequestFailure, AreaConnection['result'], RegExp];
it.each<ReadFailureCase>([
  [
    'the engine does not answer',
    { kind: 'engine-did-not-answer', operation: 'ListStreams' },
    connected,
    /engine at .* did not answer/,
  ],
  [
    'the emulator is not started',
    { kind: 'emulator-did-not-answer', operation: 'ListStreams', message: '' },
    notStarted,
    /Not started on port 9308/,
  ],
  [
    'the emulator does not answer',
    { kind: 'emulator-did-not-answer', operation: 'ListStreams', message: 'Timed out' },
    connected,
    /The emulator did not answer/,
  ],
  [
    '501',
    { kind: 'not-implemented', operation: 'ListStreams' },
    connected,
    /Not implemented by the emulator.*ListStreams/,
  ],
  [
    'access is denied',
    { kind: 'access-denied', operation: 'ListStreams', message: 'No permission' },
    connected,
    /Access denied.*No permission/,
  ],
  [
    'another refusal',
    { kind: 'other', operation: 'ListStreams', code: 'ValidationException', message: 'Bad token' },
    connected,
    /ValidationException: Bad token/,
  ],
])('shows a retry when %s', async (_case, failure, connection, message) => {
  list.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [row('recovered')] });
  open(connection);
  await waitFor(() => expect(within(table().getElement()).getByRole('alert')).toHaveTextContent(message));
  fireEvent.click(action('Try again'));
  expect(await screen.findByRole('link', { name: 'recovered' })).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it('loads the next page with its token and shows the first page on Previous', async () => {
  list.mockResolvedValueOnce({ items: [row('first')], next: 'next' }).mockResolvedValueOnce({ items: [row('second')] });
  open();
  await screen.findByRole('link', { name: 'first' });
  const pagination = table().findPagination();
  expect(pagination?.findNextPageButton().getElement()).toBeEnabled();
  pagination?.findNextPageButton().click();
  expect(await screen.findByRole('link', { name: 'second' })).toBeVisible();
  expect(list).toHaveBeenNthCalledWith(2, engineOrigin, 'next', expect.any(AbortSignal));
  pagination?.findPreviousPageButton().click();
  expect(await screen.findByRole('link', { name: 'first' })).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it('updates a creating stream and removes a deleted stream on the next read', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  list
    .mockResolvedValueOnce({ items: [row('new', 'CREATING'), row('old', 'DELETING')] })
    .mockResolvedValueOnce({ items: [row('new')] });
  open();
  expect(await screen.findByText('Creating')).toBeVisible();
  expect(screen.getByText('Deleting')).toBeVisible();
  await poll();
  expect(await screen.findByText('Active')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'old' })).not.toBeInTheDocument();
});

it.each([true, false])(
  'clears selection and reads the first page on Refresh, row still exists: %s',
  async (stillExists) => {
    list.mockResolvedValueOnce({ items: [row('orders')] });
    list.mockResolvedValueOnce({ items: stillExists ? [row('orders')] : [] });
    open();
    expect(action('Delete')).toBeDisabled();
    await select('orders');
    expect(action('Delete')).toBeEnabled();
    fireEvent.click(action('Refresh'));
    if (stillExists) expect(await screen.findByRole('radio', { name: /Select orders$/ })).not.toBeChecked();
    else expect(await screen.findByText('No streams')).toBeVisible();
    expect(action('Delete')).toBeDisabled();
    expect(list).toHaveBeenNthCalledWith(2, engineOrigin, undefined, expect.any(AbortSignal));
  },
);

async function confirmSelected() {
  fireEvent.click(action('Delete'));
  const dialog = await screen.findByRole('dialog', { name: 'Delete stream orders?' });
  const modal = createWrapper(dialog).findInput();
  if (modal === null) throw new Error('Confirmation input is missing');
  fireEvent.change(modal.findNativeInput().getElement(), { target: { value: 'delete' } });
  const confirm = within(dialog).getByRole('button', { name: 'Delete' });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
}

it('closes the delete dialog, flashes the result, and resets to the first page and no selection', async () => {
  list
    .mockResolvedValueOnce({ items: [row('first')], next: 'next' })
    .mockResolvedValueOnce({ items: [row('orders')] })
    .mockResolvedValueOnce({ items: [row('new-first')] });
  open();
  await screen.findByRole('link', { name: 'first' });
  table().findPagination()?.findNextPageButton().click();
  await select('orders');
  await confirmSelected();
  expect(await screen.findByText('Stream orders is being deleted.')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'new-first' })).toBeVisible();
  expect(list).toHaveBeenNthCalledWith(3, engineOrigin, undefined, expect.any(AbortSignal));
  expect(action('Delete')).toBeDisabled();
});

it('keeps the delete flash and newer rows when an older page read arrives late', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const earlier = heldPage();
  list
    .mockResolvedValueOnce({ items: [row('orders', 'UPDATING')] })
    .mockReturnValueOnce(earlier.pending)
    .mockResolvedValueOnce({ items: [row('orders', 'DELETING')] })
    .mockResolvedValueOnce({ items: [row('newer')] });
  open();
  await select('orders');
  await poll();
  expect(list).toHaveBeenCalledTimes(2);
  await confirmSelected();
  expect(await screen.findByText('Deleting')).toBeVisible();
  expect(list.mock.calls[1]?.[2].aborted).toBe(true);
  await poll();
  expect(await screen.findByRole('link', { name: 'newer' })).toBeVisible();
  await act(() => earlier.resolve({ items: [row('orders')] }));
  expect(screen.getByText('Stream orders is being deleted.')).toBeVisible();
  expect(screen.getByRole('link', { name: 'newer' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'orders' })).not.toBeInTheDocument();
});
