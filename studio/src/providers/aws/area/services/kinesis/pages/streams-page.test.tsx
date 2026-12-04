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

function streamLink(rowIndex: number) {
  return table().findBodyCell(rowIndex, 2)?.findLink()?.getElement();
}

async function waitForStreamLink(rowIndex: number, name: string) {
  return waitFor(() => {
    const link = streamLink(rowIndex);
    expect(link).toHaveAccessibleName(name);
    return link;
  });
}

function statusCell(rowIndex: number) {
  return table().findBodyCell(rowIndex, 3);
}

function expectStatus(rowIndex: number, status: string) {
  const indicator = statusCell(rowIndex)?.findStatusIndicator()?.getElement();
  expect(indicator).toHaveTextContent(status);
  expect(indicator).toBeVisible();
}

function expectNoStreams() {
  const empty = table().findEmptySlot()?.getElement();
  if (empty === undefined) throw new Error('Empty stream table is missing');
  expect(within(empty).getByText('No streams')).toBeVisible();
}

function deleteFlash() {
  return createWrapper().findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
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
  const link = await waitForStreamLink(1, 'z-stream');
  expect(link).toHaveAttribute('href', '/aws/kinesis/streams/stream?name=z-stream');
  const rows = table().findRows() ?? [];
  expect(rows.map((_, index) => streamLink(index + 1)?.textContent)).toEqual(['z-stream', 'a-stream']);
  expect(statusCell(1)?.getElement()).toHaveTextContent('Active');
  expect(table().findBodyCell(1, 4)?.getElement()).toHaveTextContent('On-demand');
  expect(statusCell(2)?.getElement()).toHaveTextContent('Updating');
  expect(table().findBodyCell(2, 4)?.getElement()).toHaveTextContent('Provisioned');
  for (const [index] of rows.entries()) {
    expect(
      table()
        .findBodyCell(index + 1, 5)
        ?.getElement(),
    ).toHaveTextContent(creationDateText(createdAt));
  }
  expect(screen.getByText(/These streams are in your local emulator/)).toBeVisible();
});

it('renders status indicator words whole and reserves space for their icons', async () => {
  list.mockResolvedValue({ items: [row('orders'), row('events', 'UPDATING')] });
  open();
  for (const [index, status] of ['Active', 'Updating'].entries()) {
    await waitFor(() => {
      const cell = statusCell(index + 1);
      expect(cell?.getElement()).toHaveStyle({ minWidth: '128px' });
      const word = cell?.findStatusIndicator()?.findByClassName('aws-area-value-whole')?.getElement();
      expect(word).toHaveTextContent(status);
    });
  }
});

it('keeps ".." and "create" as the name parameter of each link', async () => {
  list.mockResolvedValueOnce({ items: [row('..'), row('create')] });
  open();
  for (const [index, name] of ['..', 'create'].entries()) {
    expect(await waitForStreamLink(index + 1, name)).toHaveAttribute(
      'href',
      `/aws/kinesis/streams/stream?name=${name}`,
    );
  }
});

it('shows No streams on an empty first page and the create action leads to the create route', async () => {
  list.mockResolvedValueOnce({ items: [] });
  const router = open();
  await waitFor(expectNoStreams);
  const empty = table().findEmptySlot()?.getElement();
  if (empty === undefined) throw new Error('Empty stream table is missing');
  fireEvent.click(within(empty).getByRole('link', { name: 'Create stream' }));
  expect(router.state.location.pathname).toBe(createPath);
});

it('leads from the header to Create stream', async () => {
  list.mockResolvedValueOnce({ items: [row('orders')] });
  const router = open();
  await waitForStreamLink(1, 'orders');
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
  expect(await waitForStreamLink(1, 'recovered')).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it('loads the next page with its token and shows the first page on Previous', async () => {
  list.mockResolvedValueOnce({ items: [row('first')], next: 'next' }).mockResolvedValueOnce({ items: [row('second')] });
  open();
  await waitForStreamLink(1, 'first');
  const pagination = table().findPagination();
  expect(pagination?.findNextPageButton().getElement()).toBeEnabled();
  pagination?.findNextPageButton().click();
  expect(await waitForStreamLink(1, 'second')).toBeVisible();
  expect(list).toHaveBeenNthCalledWith(2, engineOrigin, 'next', expect.any(AbortSignal));
  pagination?.findPreviousPageButton().click();
  expect(await waitForStreamLink(1, 'first')).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it('updates a creating stream and removes a deleted stream on the next read', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  list
    .mockResolvedValueOnce({ items: [row('new', 'CREATING'), row('old', 'DELETING')] })
    .mockResolvedValueOnce({ items: [row('new')] });
  open();
  await waitFor(() => expectStatus(1, 'Creating'));
  expectStatus(2, 'Deleting');
  await poll();
  await waitFor(() => expectStatus(1, 'Active'));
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
    else await waitFor(expectNoStreams);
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
  await waitForStreamLink(1, 'first');
  table().findPagination()?.findNextPageButton().click();
  await select('orders');
  await confirmSelected();
  await waitFor(() => {
    const flash = deleteFlash();
    expect(flash).toHaveTextContent('Stream orders is being deleted.');
    expect(flash).toBeVisible();
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(await waitForStreamLink(1, 'new-first')).toBeVisible();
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
  await waitFor(() => expectStatus(1, 'Deleting'));
  expect(list.mock.calls[1]?.[2].aborted).toBe(true);
  await poll();
  expect(await waitForStreamLink(1, 'newer')).toBeVisible();
  await act(() => earlier.resolve({ items: [row('orders')] }));
  const flash = deleteFlash();
  expect(flash).toHaveTextContent('Stream orders is being deleted.');
  expect(flash).toBeVisible();
  expect(streamLink(1)).toHaveAccessibleName('newer');
  expect(streamLink(1)).toBeVisible();
  expect(
    table()
      .findRows()
      .map((_, index) => streamLink(index + 1)?.textContent),
  ).not.toContain('orders');
});
