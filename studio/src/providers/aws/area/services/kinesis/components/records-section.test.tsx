import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { creationDateText } from '../../../components/format-date';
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
  vi.mocked(putRecord).mockReset();
});

function open(status = 'ACTIVE') {
  const client = new QueryClient();
  const tree = (nextStatus: string) => (
    <QueryClientProvider client={client}>
      <RecordsSection
        connection={connection}
        name="orders"
        status={nextStatus}
        putUnavailable={false}
        batchUnavailable={false}
        onOpenBatch={vi.fn()}
        onOpenPut={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(tree(status));
  return { status: (next: string) => rerender(tree(next)) };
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
const recordCell = (row: number, column: number) =>
  createWrapper().findTable()?.findBodyCell(row, column)?.getElement();

function expectVisibleRecordCell(row: number, column: number, text: string) {
  const cell = recordCell(row, column);
  expect(cell).toBeVisible();
  expect(cell?.textContent).toBe(text);
}

function fieldError(message: string) {
  return createWrapper()
    .findAllFormFields()
    .map((field) => field.findError()?.getElement())
    .find((error) => error?.textContent?.trim() === message);
}

it('offers all five described starts and reads only the first page of shards before a choice is opened', async () => {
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
    ['at-sequence', 'At sequence number', 'Start with the record at this sequence number.'],
    ['after-sequence', 'After sequence number', 'Start with the next record after this sequence number.'],
  ] as const) {
    const option = dropdown.findOptionByValue(value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(detail);
  }
  expect(shards).toHaveBeenCalledExactlyOnceWith(connection.engineOrigin, 'orders', undefined, expect.any(AbortSignal));
  expect(start).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  expect(putRecord).not.toHaveBeenCalled();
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
    expect(fieldError('Choose a shard.')).toBeVisible();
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
  const fields = createWrapper().findAllFormFields();
  const dateField = fields.find((field) => field.findLabel()?.getElement().textContent === 'Date');
  const timeField = fields.find((field) => field.findLabel()?.getElement().textContent === 'Time');
  const date = screen.getByRole('textbox', { name: 'Date' });
  const time = screen.getByRole('textbox', { name: 'Time' });
  click('Read records');
  expect(dateField?.findError()?.getElement()).toHaveTextContent('Enter a date and a time.');
  change(date, '2026-02-29');
  change(time, '03:04:05');
  click('Read records');
  expect(dateField?.findError()?.getElement()).toHaveTextContent('Enter a date and a time.');
  change(date, '2026-02-28');
  change(time, '');
  click('Read records');
  expect(timeField?.findError()?.getElement()).toHaveTextContent('Enter a date and a time.');
  change(time, '25:04:05');
  click('Read records');
  expect(timeField?.findError()?.getElement()).toHaveTextContent('Enter a date and a time.');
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
  await waitFor(() => expectVisibleRecordCell(1, 5, 'hello ✓'));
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
  const dataHeader = table?.findColumnHeaders()[4]?.getElement();
  expect(dataHeader).toHaveTextContent('Data');
  expect(dataHeader?.style.minWidth).toBe('32ch');
  for (const rowIndex of [1, 2]) {
    expect(table?.findBodyCell(rowIndex, 3)?.getElement()).toHaveTextContent(creationDateText(arrival));
  }
  expect(table?.findBodyCell(1, 4)?.getElement()).toHaveTextContent('9');
  expect(table?.findBodyCell(2, 4)?.getElement()).toHaveTextContent('0');
  expect(table?.findBodyCell(2, 5)?.getElement()).toHaveTextContent('-');
  expectVisibleRecordCell(1, 5, 'hello ✓');

  read.mockResolvedValueOnce(page([record('103')]));
  click('Read more');
  await waitFor(() => expectVisibleRecordCell(3, 1, '103'));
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
  await waitFor(() => expectVisibleRecordCell(1, 1, '101'));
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
  expectVisibleRecordCell(1, 1, '101');
  read.mockResolvedValueOnce(page([record('102')]));
  click('Retry');
  await waitFor(() => expectVisibleRecordCell(1, 1, '102'));
  expect(createWrapper().findTable()?.getElement()).not.toHaveTextContent('101');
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
    await waitFor(() => expectVisibleRecordCell(1, 1, '101'));
    if (field === 'time') change(screen.getByRole('textbox', { name: 'Time' }), '02:02:03');
    if (field === 'start') await choose(1, 'new');
    if (field === 'shard') {
      shards.mockResolvedValueOnce({ items: [shard('shard-2')] });
      await choose(0, 'shard-2');
    }
    expect(recordCell(1, 1)).toBeUndefined();
    expect(start).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  },
);

it.each(['CREATING', 'DELETING'])('keeps records unavailable and sends no shard read while %s', async (initial) => {
  const view = open(initial);
  expect(screen.getByText('Records are read once the stream is active.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Read records' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Put record' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Put records' })).toBeDisabled();
  expect(shards).not.toHaveBeenCalled();
  view.status('ACTIVE');
  await autoSelect();
  expect(shards).toHaveBeenCalledExactlyOnceWith(connection.engineOrigin, 'orders', undefined, expect.any(AbortSignal));
});

it('refreshes both open and closed choices on reopening the shard list', async () => {
  open();
  await autoSelect();
  await choose(0, 'shard-1');
  const oldCount = shards.mock.calls.length;
  shards.mockResolvedValueOnce({ items: [shard('shard-2'), shard('shard-1', true)] });
  select(0).openDropdown();
  const choices = select(0).findDropdown();
  expect(await within(choices.getElement()).findByText('Closed')).toBeVisible();
  expect(choices.findOptionByValue('shard-1')?.getElement()).toHaveTextContent('Closed');
  expect(choices.findOptionByValue('shard-2')?.getElement()).toHaveTextContent('Open');
  expect(shards).toHaveBeenCalledTimes(oldCount + 1);
});

const sequenceRule = 'Enter 1 to 129 digits without leading zeros.';

it.each([
  ['at-sequence', '0'],
  ['after-sequence', '9'.repeat(129)],
] as const)('requires decimal text for %s and sends only its position', async (kind, number) => {
  open();
  await autoSelect();
  await choose(1, kind);
  const sequence = screen.getByRole('textbox', { name: 'Sequence number' });
  expect(sequence).toHaveAccessibleDescription(sequenceRule);
  expect(screen.queryByRole('textbox', { name: 'Time' })).not.toBeInTheDocument();
  for (const invalid of ['', '00', '+1', '-1', ' 1', '1 ', '1e2', '1.1', '9'.repeat(130)]) {
    change(sequence, invalid);
    click('Read records');
    expect(fieldError(sequenceRule)).toBeVisible();
    expect(screen.getAllByText(sequenceRule)).toHaveLength(1);
    expect(sequence).toHaveAccessibleDescription(sequenceRule);
    expect(sequence).toHaveFocus();
  }
  expect(start).not.toHaveBeenCalled();
  change(sequence, number);
  expect(fieldError(sequenceRule)).toBeUndefined();
  expect(screen.getByText(sequenceRule)).toBeVisible();
  expect(sequence).toHaveAccessibleDescription(sequenceRule);
  click('Read records');
  await waitFor(() => expectVisibleRecordCell(1, 1, '101'));
  expect(start).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    'shard-1',
    { kind, sequenceNumber: number },
    expect.any(AbortSignal),
  );
  expect(read).toHaveBeenCalledExactlyOnceWith(connection.engineOrigin, 'initial', expect.any(AbortSignal));

  for (const next of ['oldest', 'new', 'time']) {
    await choose(1, next);
    expect(screen.queryByRole('textbox', { name: 'Sequence number' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Read more' })).not.toBeInTheDocument();
    const timestamp = new Date(2026, 1, 28, 3, 4, 5);
    if (next === 'time') {
      change(screen.getByRole('textbox', { name: 'Date' }), '2026-02-28');
      change(screen.getByRole('textbox', { name: 'Time' }), '03:04:05');
    }
    click('Read records');
    await waitFor(() => expectVisibleRecordCell(1, 1, '101'));
    expect(start).toHaveBeenLastCalledWith(
      connection.engineOrigin,
      'orders',
      'shard-1',
      next === 'time' ? { kind: next, timestamp } : { kind: next },
      expect.any(AbortSignal),
    );
  }
});

it.each([
  {
    kind: 'other',
    operation: 'GetShardIterator',
    code: 'InvalidArgumentException',
    message: 'Sequence belongs to another shard.',
  },
  {
    kind: 'other',
    operation: 'GetShardIterator',
    code: 'InvalidArgumentException',
    message: 'Sequence is unrelated to this stream.',
  },
  { kind: 'other', operation: 'GetShardIterator', code: 'ResourceNotFoundException', message: 'Shard not found.' },
  { kind: 'access-denied', operation: 'GetShardIterator', message: '<b>Iterator denied</b>' },
] as const)('shows $message without reading records, then starts with the corrected sequence', async (failure) => {
  start.mockRejectedValueOnce(new RequestError(failure));
  open();
  await autoSelect();
  await choose(1, 'at-sequence');
  const sequence = screen.getByRole('textbox', { name: 'Sequence number' });
  change(sequence, '1');
  click('Read records');
  await waitFor(() => {
    const alert = createWrapper().findAlert()?.findContent().getElement();
    expect(alert).toBeVisible();
    expect(alert).toHaveTextContent(failure.message);
    expect(alert?.querySelector('b')).toBeNull();
  });
  expect(read).not.toHaveBeenCalled();
  change(sequence, '2');
  expect(createWrapper().findAlert()).toBeNull();
  click('Read records');
  await waitFor(() => expectVisibleRecordCell(1, 1, '101'));
  expect(start).toHaveBeenLastCalledWith(
    connection.engineOrigin,
    'orders',
    'shard-1',
    { kind: 'at-sequence', sequenceNumber: '2' },
    expect.any(AbortSignal),
  );
});

it('shows an empty closed sequence read with child IDs and no continuation', async () => {
  read.mockResolvedValueOnce({ records: [], nextIterator: undefined, childShardIds: ['child-1', 'child-2'] });
  open();
  await autoSelect();
  await choose(1, 'after-sequence');
  change(screen.getByRole('textbox', { name: 'Sequence number' }), '101');
  click('Read records');
  expect(await screen.findByText(/This shard is closed/)).toHaveTextContent(
    'Its records continue in child-1, child-2.',
  );
  expect(screen.queryByRole('table', { name: 'Shard records' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Read more' })).not.toBeInTheDocument();
});
