import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext } from '../../../components/page-flash';
import { putRecord, readRecords, startRead, type RecordsPage } from '../records-api';
import { listShards } from '../stream-api';
import { RecordsSection } from './records-section';

vi.mock('../records-api', async (load) => ({
  ...(await load<typeof import('../records-api')>()),
  readRecords: vi.fn(),
  startRead: vi.fn(),
  putRecord: vi.fn(),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
}));

const shards = vi.mocked(listShards);
const start = vi.mocked(startRead);
const read = vi.mocked(readRecords);
const put = vi.mocked(putRecord);
const connection = { engineOrigin: 'http://127.0.0.1:8300', result: undefined };
const shard = (id: string, closed = false) => ({
  id,
  closed,
  startHashKey: undefined,
  endHashKey: undefined,
  parentId: undefined,
});
const arrival = new Date('2026-12-04T17:05:06Z');
const partitionKey = '<b>partition</b>\nnext';
const record = (sequenceNumber: string, text = 'hello ✓') => ({
  sequenceNumber,
  partitionKey,
  arrival,
  data: new TextEncoder().encode(text),
});
const page = (records = [record('101')], nextIterator: string | undefined = 'next'): RecordsPage => ({
  records,
  nextIterator,
  childShardIds: [],
});

beforeEach(() => {
  shards.mockReset().mockResolvedValue({ items: [shard('shard-1')] });
  start.mockReset().mockResolvedValue('initial');
  read.mockReset().mockResolvedValue(page());
  put.mockReset().mockResolvedValue({ shardId: 'shard-7', sequenceNumber: '802' });
});

function open(status = 'ACTIVE') {
  const flash = { show: vi.fn(), handOver: vi.fn() };
  const client = new QueryClient();
  function Area({ status }: { status: string }) {
    const root = useRef<HTMLDivElement>(null);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <PageFlashContext value={flash}>
            <RecordsSection connection={connection} name="orders" status={status} />
          </PageFlashContext>
        </AreaRootContext>
      </div>
    );
  }
  const tree = (nextStatus: string) => (
    <QueryClientProvider client={client}>
      <Area status={nextStatus} />
    </QueryClientProvider>
  );
  const { rerender } = render(tree(status));
  return { flash, status: (next: string) => rerender(tree(next)) };
}

function select(index: 0 | 1) {
  const control = createWrapper().findAllSelects()[index];
  if (!control) throw new Error('Missing record selection.');
  return control;
}

function selection(index: 0 | 1) {
  return select(index).findTrigger().getElement();
}

async function choose(index: 0 | 1, value: string) {
  select(index).openDropdown();
  await waitFor(() => expect(select(index).findDropdown().findOptionByValue(value)).not.toBeNull());
  select(index).selectOptionByValue(value);
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const autoSelect = () => waitFor(() => expect(selection(0)).toHaveTextContent('shard-1'));

it('offers all three described starts and reads only the first page of shards before a choice is opened', async () => {
  open();
  await autoSelect();
  expect(selection(1)).toHaveTextContent('Oldest record');
  expect(screen.getByRole('button', { name: 'Read records' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Put record' })).toBeEnabled();
  select(1).openDropdown();
  const dropdown = select(1).findDropdown();
  for (const [value, label, detail] of [
    ['oldest', 'Oldest record', 'Reads from the first record the shard holds.'],
    ['new', 'New records only', 'Reads records put after this read starts.'],
    ['time', 'From a time', 'Reads records that arrived at or after the time.'],
  ] as const) {
    const option = dropdown.findOptionByValue(value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(detail);
  }
  expect(shards).toHaveBeenCalledExactlyOnceWith(connection.engineOrigin, 'orders', undefined, expect.any(AbortSignal));
  expect(start).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();
});

it('reads the shard choices on open and follows the token to additional open and closed shards', async () => {
  shards.mockImplementation(async (_at, _name, token) =>
    token === undefined ? { items: [shard('shard-1')], next: 'shard-token' } : { items: [shard('shard-2', true)] },
  );
  open();
  select(0).openDropdown();
  const dropdown = select(0).findDropdown();
  expect(await within(dropdown.getElement()).findByText('Open')).toBeVisible();
  const more = select(0).findDropdownFooter()?.getElement();
  if (!more) throw new Error('Missing shard pagination footer.');
  fireEvent.click(within(more).getByRole('button', { name: 'Load more' }));
  expect(await within(dropdown.getElement()).findByText('Closed')).toBeVisible();
  expect(dropdown.findOptionByValue('shard-1')?.getElement()).toHaveTextContent('Open');
  expect(dropdown.findOptionByValue('shard-2')?.getElement()).toHaveTextContent('Closed');
  expect(shards).toHaveBeenCalledTimes(3);
  expect(shards).toHaveBeenLastCalledWith(connection.engineOrigin, 'orders', 'shard-token', expect.any(AbortSignal));
});

it.each(['two shards', 'one with a token', 'pending', 'failed'])(
  'leaves the shard blank when its first page has %s',
  async (mode) => {
    if (mode === 'two shards') shards.mockResolvedValueOnce({ items: [shard('shard-1'), shard('shard-2')] });
    if (mode === 'one with a token') shards.mockResolvedValueOnce({ items: [shard('shard-1')], next: 'token' });
    if (mode === 'pending') shards.mockReturnValueOnce(new Promise(() => undefined));
    if (mode === 'failed') shards.mockRejectedValueOnce(new Error('Unexpected'));
    await act(async () => {
      open();
    });
    expect(selection(0)).toHaveTextContent('Choose a shard');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    click('Read records');
    expect(screen.getByText('Choose a shard.')).toBeVisible();
    expect(start).not.toHaveBeenCalled();
  },
);

it('returns focus to the Shard choice with its error on every invalid keyboard submission', async () => {
  shards.mockResolvedValueOnce({ items: [shard('shard-1'), shard('shard-2')] });
  const user = userEvent.setup();
  open();
  const readButton = screen.getByRole('button', { name: 'Read records' });
  const shardTrigger = selection(0);

  for (let attempt = 0; attempt < 2; attempt++) {
    readButton.focus();
    await user.keyboard('{Enter}');
    expect(shardTrigger).toHaveFocus();
    expect(shardTrigger).toHaveAccessibleDescription('Choose a shard.');
  }
  expect(start).not.toHaveBeenCalled();
});

it('requires a real local date and time before sending a timestamp start', async () => {
  open();
  await autoSelect();
  await choose(1, 'time');
  const date = screen.getByRole('textbox', { name: 'Date' });
  const time = screen.getByRole('textbox', { name: 'Time' });
  click('Read records');
  expect(screen.getByText('Enter a date and a time.')).toBeVisible();
  change(date, '2026-02-29');
  change(time, '03:04:05');
  click('Read records');
  expect(screen.getByText('Enter a date and a time.')).toBeVisible();
  change(date, '2026-02-28');
  change(time, '');
  click('Read records');
  expect(screen.getByText('Enter a date and a time.')).toBeVisible();
  change(time, '25:04:05');
  click('Read records');
  expect(screen.getByText('Enter a date and a time.')).toBeVisible();
  expect(start).not.toHaveBeenCalled();
  change(time, '03:04:05');
  click('Read records');
  expect(start).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    'shard-1',
    { kind: 'time', timestamp: new Date(2026, 1, 28, 3, 4, 5) },
    expect.any(AbortSignal),
  );
  expect(await screen.findByText('hello ✓')).toBeVisible();
});

it('shows loading, renders record fields literally and appends a continuation in order', async () => {
  let resolve!: (result: RecordsPage) => void;
  read.mockReturnValueOnce(
    new Promise((settle) => {
      resolve = settle;
    }),
  );
  open();
  await autoSelect();
  click('Read records');
  expect(screen.getByText('Loading records')).toBeVisible();
  await act(() => resolve(page([record('101'), record('102', '')])));
  const table = createWrapper().findTable();
  const row = table?.findRows()[0]?.getElement();
  expect(row).toHaveTextContent('101');
  expect(row).toHaveTextContent(partitionKey, { normalizeWhitespace: false });
  expect(row?.querySelector('b')).toBeNull();
  expect(screen.getByRole('table', { name: 'Shard records' })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Data' })).toHaveStyle({ minWidth: '32ch' });
  for (const rowIndex of [1, 2]) {
    expect(table?.findBodyCell(rowIndex, 3)?.getElement()).toHaveTextContent(creationDateText(arrival));
  }
  expect(table?.findBodyCell(1, 4)?.getElement()).toHaveTextContent('9');
  expect(table?.findBodyCell(2, 4)?.getElement()).toHaveTextContent('0');
  expect(table?.findBodyCell(2, 5)?.getElement()).toHaveTextContent('-');
  expect(screen.getByText('hello ✓')).toBeVisible();

  read.mockResolvedValueOnce(page([record('103')]));
  click('Read more');
  expect(await screen.findByText('103')).toBeVisible();
  expect(table?.findRows()).toHaveLength(3);
  for (const [index, sequence] of ['101', '102', '103'].entries()) {
    expect(table?.findBodyCell(index + 1, 1)?.getElement()).toHaveTextContent(sequence);
  }
  expect(read).toHaveBeenLastCalledWith(connection.engineOrigin, 'next', expect.any(AbortSignal));
});

it.each([
  ['oldest', 'No records'],
  ['new', 'No records yet'],
])('shows the empty states for a %s start and retains Read more', async (mode, message) => {
  read.mockResolvedValue(page([]));
  open();
  await autoSelect();
  if (mode !== 'oldest') await choose(1, mode);
  click('Read records');
  expect(await screen.findByText(message)).toBeVisible();
  click('Read more');
  expect(await screen.findByText('No more records yet')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Read more' })).toBeEnabled();
});

it.each([[], ['child-1', 'child-2']].map((childShardIds) => ({ childShardIds })))(
  'reports closed with children $childShardIds and no continuation',
  async ({ childShardIds }) => {
    read.mockResolvedValueOnce({ records: [record('101')], nextIterator: undefined, childShardIds });
    open();
    await autoSelect();
    click('Read records');
    expect(await screen.findByText(/This shard is closed/)).toHaveTextContent(
      childShardIds.length
        ? 'This shard is closed. Its records continue in child-1, child-2.'
        : /^This shard is closed\.$/,
    );
    expect(screen.queryByRole('button', { name: 'Read more' })).not.toBeInTheDocument();
  },
);

it('keeps rows on a refusal and restarts at the same choice', async () => {
  open();
  await autoSelect();
  click('Read records');
  expect(await screen.findByText('101')).toBeVisible();
  read.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'GetRecords',
      code: 'InvalidArgumentException',
      message: 'Invalid ShardIterator.',
    }),
  );
  click('Read more');
  expect(await screen.findByText('GetRecords failed')).toBeVisible();
  expect(createWrapper().findAlert()?.findContent().getElement()).toHaveTextContent(
    'InvalidArgumentException: Invalid ShardIterator.',
  );
  expect(screen.getByText('101')).toBeVisible();
  read.mockResolvedValueOnce(page([record('102')]));
  click('Start again');
  expect(await screen.findByText('102')).toBeVisible();
  expect(screen.queryByText('101')).not.toBeInTheDocument();
  expect(start).toHaveBeenLastCalledWith(
    connection.engineOrigin,
    'orders',
    'shard-1',
    { kind: 'oldest' },
    expect.any(AbortSignal),
  );
});

it.each(['GetShardIterator', 'GetRecords'])('reports a 501 and names %s', async (operation) => {
  (operation === 'GetRecords' ? read : start).mockRejectedValueOnce(
    new RequestError({ kind: 'not-implemented', operation }),
  );
  open();
  await autoSelect();
  click('Read records');
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByText(`The emulator answered 501 Not Implemented for ${operation}.`)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Read records' })).toBeDisabled();
});

it.each(['shard', 'start', 'time'])(
  'clears a read when the %s changes without asking for records again',
  async (field) => {
    open();
    await autoSelect();
    if (field === 'time') {
      await choose(1, 'time');
      change(screen.getByRole('textbox', { name: 'Date' }), '2026-12-04');
      change(screen.getByRole('textbox', { name: 'Time' }), '01:02:03');
    }
    click('Read records');
    expect(await screen.findByText('101')).toBeVisible();
    if (field === 'time') change(screen.getByRole('textbox', { name: 'Time' }), '02:02:03');
    if (field === 'start') await choose(1, 'new');
    if (field === 'shard') {
      shards.mockResolvedValueOnce({ items: [shard('shard-2')] });
      await choose(0, 'shard-2');
    }
    expect(screen.queryByText('101')).not.toBeInTheDocument();
    expect(start).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it('puts a record, shows the result in the page flash and leaves the read alone', async () => {
  const { flash } = open();
  await autoSelect();
  click('Read records');
  expect(await screen.findByText('101')).toBeVisible();
  click('Put record');
  const dialog = await screen.findByRole('dialog', { name: 'Put record' });
  change(within(dialog).getByRole('textbox', { name: 'Partition key' }), 'partition');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Put record' }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(flash.show).toHaveBeenCalledExactlyOnceWith([
    { type: 'success', content: 'Record put in shard shard-7. Sequence number 802.' },
  ]);
  expect(screen.getByText('101')).toBeVisible();
  expect(read).toHaveBeenCalledTimes(1);
  expect(start).toHaveBeenCalledTimes(1);
});

it.each(['CREATING', 'DELETING'])('keeps records unavailable and sends no shard read while %s', async (initial) => {
  const view = open(initial);
  expect(screen.getByText('Records are read once the stream is active.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Read records' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Put record' })).toBeDisabled();
  expect(shards).not.toHaveBeenCalled();
  view.status('ACTIVE');
  await autoSelect();
  expect(shards).toHaveBeenCalledExactlyOnceWith(connection.engineOrigin, 'orders', undefined, expect.any(AbortSignal));
});
