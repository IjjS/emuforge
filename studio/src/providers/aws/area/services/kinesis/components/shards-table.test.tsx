import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { isReady } from '../format';
import { listShards } from '../stream-api';
import { useShardListing } from '../stream-queries';
import type { StreamRead } from '../streams-api';
import { ShardsTable } from './shards-table';

vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
}));

const list = vi.mocked(listShards);
const endpoint = 'http://127.0.0.1:8310';
const emulator = { endpoint: 'https://127.0.0.1:9310', port: 9310 };
const notStarted = {
  kind: 'emulator-unreachable',
  emulator,
  checkedAt: 0,
  reason: 'not_started',
  message: '',
} as const;
const operation = 'ListShards';
const first = {
  id: 'z-shard',
  startHashKey: '10',
  endHashKey: '99',
  parentId: 'parent',
  adjacentParentId: 'other-parent',
  closed: true,
};
const second = { id: 'a-shard', startHashKey: '0', endHashKey: '9', parentId: undefined, closed: false };

function open(
  status: string | undefined = 'ACTIVE',
  result?: AreaConnection['result'],
  mode: string | undefined = 'PROVISIONED',
) {
  const connection = { engineOrigin: endpoint, result };
  const stream: StreamRead = {
    found: true,
    stream: {
      name: 'orders',
      status,
      arn: undefined,
      mode,
      createdAt: undefined,
      openShardCount: undefined,
      retentionHours: undefined,
      encryptionType: undefined,
      keyId: undefined,
      consumerCount: undefined,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
  function Harness() {
    const listing = useShardListing(endpoint, 'orders', stream, 0);
    return (
      <>
        <div>Stream details</div>
        <ShardsTable
          connection={connection}
          ready={isReady(status)}
          listing={listing}
          status={status}
          mode={mode}
          unavailable={{}}
          onOpen={() => undefined}
        />
      </>
    );
  }
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Harness />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

function table() {
  const table = createWrapper().findTable();
  if (table === null) throw new Error('Shards table is missing');
  return table;
}

beforeEach(() => list.mockReset().mockResolvedValue({ items: [] }));

it('loads and shows shards in the emulator order, with status, range and parent', async () => {
  list.mockResolvedValueOnce({ items: [first, second] });
  open();
  expect(screen.getByText('Loading shards')).toBeVisible();
  await waitFor(() => expect(table().findBodyCell(1, 1)?.getElement().textContent).toBe(first.id));
  const shards = table();
  const rows = shards.findRows();
  expect(rows).toHaveLength(2);
  expect(
    rows.map((_, row) =>
      shards.findColumnHeaders().map((_, column) => shards.findBodyCell(row + 1, column + 1)?.getElement().textContent),
    ),
  ).toEqual([
    ['z-shard', 'Closed', '10 to 99', 'parent, other-parent'],
    ['a-shard', 'Open', '0 to 9', '-'],
  ]);
});

it('shows No shards for an empty first page', async () => {
  open();
  await waitFor(() => {
    const empty = table().findEmptySlot()?.getElement();
    expect(empty).toHaveTextContent(/^No shards$/);
    expect(empty).toBeVisible();
  });
});

it.each(['CREATING', 'DELETING'])('shows the waiting message and sends no request while %s', (status) => {
  open(status);
  expect(screen.getByText('Shards are shown once the stream is active.')).toBeVisible();
  expect(list).not.toHaveBeenCalled();
});

it('uses the token from the previous answer when Next is pressed', async () => {
  list.mockResolvedValueOnce({ items: [first], next: 'more' }).mockResolvedValueOnce({ items: [second] });
  open();
  await waitFor(() => expect(table().findBodyCell(1, 1)?.getElement().textContent).toBe(first.id));
  table().findPagination()?.findNextPageButton().click();
  await waitFor(() => {
    const shard = table().findBodyCell(1, 1)?.getElement();
    expect(shard?.textContent).toBe(second.id);
    expect(shard).toBeVisible();
  });
  expect(list).toHaveBeenNthCalledWith(2, endpoint, 'orders', 'more', expect.any(AbortSignal));
});

it.each<[RequestFailure, AreaConnection['result'], RegExp]>([
  [{ kind: 'engine-did-not-answer', operation }, undefined, /engine at .* did not answer/],
  [{ kind: 'emulator-did-not-answer', operation, message: '' }, notStarted, /Not started on port 9310/],
  [
    { kind: 'emulator-did-not-answer', operation, message: 'Timed out' },
    undefined,
    /The emulator did not answer.*Timed out/,
  ],
  [{ kind: 'not-implemented', operation }, undefined, /Not implemented by the emulator.*ListShards/],
  [{ kind: 'access-denied', operation, message: 'No permission' }, undefined, /Access denied.*No permission/],
  [
    { kind: 'other', operation, code: 'InvalidArgumentException', message: 'Bad token' },
    undefined,
    /InvalidArgumentException: Bad token/,
  ],
])('shows the read failure in the shards part and retries it: %j', async (failure, result, message) => {
  list.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [first] });
  open('ACTIVE', result);
  const part = within(table().getElement());
  expect(await part.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByText('Stream details')).toBeVisible();
  fireEvent.click(part.getByRole('button', { name: 'Retry' }));
  expect(await part.findByText(first.id)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
});

it.each([
  ['ACTIVE', 'PROVISIONED', undefined],
  ['UPDATING', 'PROVISIONED', 'Available once the stream is active.'],
  ['FUTURE_STATUS', 'PROVISIONED', 'Available once the stream is active.'],
  ['ACTIVE', 'FUTURE_MODE', 'Available on provisioned streams.'],
  ['ACTIVE', 'ON_DEMAND', 'An on-demand stream manages its own shards.'],
])('requires an active provisioned stream for both actions (%s %s)', (status, mode, reason) => {
  open(status, undefined, mode);
  for (const name of ['Split shard', 'Merge shards']) {
    const action = screen.getByRole('button', { name });
    if (reason === undefined) expect(action).toBeEnabled();
    else {
      expect(action).toHaveAttribute('aria-disabled', 'true');
      expect(action).toHaveAccessibleDescription(reason);
    }
  }
  if (reason !== undefined) {
    expect(screen.getByText(reason, { selector: ':not([hidden])' })).toBeVisible();
  }
});
