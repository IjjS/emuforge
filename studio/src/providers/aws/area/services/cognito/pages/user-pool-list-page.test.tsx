import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, untilAborted, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TokenPage } from '../../../components/use-token-listing';
import { deleteUserPool, listUserPools, type PoolRow } from '../pools-api';
import { UserPoolListPage } from './user-pool-list-page';

vi.mock('../pools-api', async (load) => ({
  ...(await load<typeof import('../pools-api')>()),
  listUserPools: vi.fn(),
  deleteUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8413';
const EMULATOR = { port: 9413, endpoint: 'https://127.0.0.1:9413' };
const CONNECTED = { kind: 'connected', checkedAt: 0, emulator: EMULATOR } as const;
const read = vi.mocked(listUserPools);
const remove = vi.mocked(deleteUserPool);
const operation = 'ListUserPools';
const created = new Date('2026-11-29T01:02:03.000Z');
const changed = new Date('2026-11-29T04:05:06.000Z');
const first: PoolRow = { id: 'us-east-1_aaa111', name: 'shared', created, lastModified: changed };
const second: PoolRow = { id: 'us-east-1_bbb222', name: 'shared' };
const third: PoolRow = { id: 'us-east-1_ccc333', name: 'third' };

beforeEach(() => {
  read.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
});

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a visible control or value');
  return value;
}

function openPage(result: AreaConnection['result'] = CONNECTED) {
  const resources = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PageResourcesContext.Provider value={resources}>
          <UserPoolListPage connection={{ engineOrigin: ENGINE, result }} />
        </PageResourcesContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { table: present(createWrapper(container).findTable()), resources };
}

type PoolsTable = ReturnType<typeof openPage>['table'];
const linkAt = (table: PoolsTable, row: number) => table.findRows()[row - 1]?.findLink()?.getElement();

function buttonIn(scope: ElementWrapper | null | undefined, name: string) {
  return present(
    scope?.findAllButtons().find((button) => {
      const label = button.getElement().getAttribute('aria-label') ?? button.findTextRegion()?.getElement().textContent;
      return label === name;
    }),
  ).getElement();
}

const header = (table: PoolsTable) => table.findHeaderSlot();
const selectRow = (table: PoolsTable, row: number) =>
  fireEvent.click(present(table.findRowSelectionArea(row)?.find('input')).getElement());

describe('the list', () => {
  it('shows a row per pool with its link, id and dates, two pools of one name as two rows', async () => {
    read.mockResolvedValue({ items: [first, second] });
    const { table, resources } = openPage();
    expect(resources).toHaveBeenCalledWith({ word: 'user pools' });
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    expect(header(table)?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(/^User pools/);
    expect(
      table
        .findColumnHeaders()
        .slice(1)
        .map((cell) => cell.getElement().textContent),
    ).toEqual(['Name', 'User pool ID', 'Created', 'Last changed']);
    expect(linkAt(table, 1)).toHaveAttribute('href', `/aws/cognito/user-pools/${first.id}`);
    expect(linkAt(table, 2)).toHaveAttribute('href', `/aws/cognito/user-pools/${second.id}`);
    const cells = (row: number) =>
      [2, 3, 4, 5].map((column) => table.findBodyCell(row, column)?.getElement().textContent);
    expect(cells(1)).toEqual(['shared', first.id, creationDateText(created), creationDateText(changed)]);
    expect(cells(2)).toEqual(['shared', second.id, '-', '-']);
    expect(read).toHaveBeenCalledExactlyOnceWith(ENGINE, undefined, expect.any(AbortSignal));
  });

  it('keeps the user pool ID column wide enough for a whole id, broken only past that width', async () => {
    read.mockResolvedValue({ items: [first] });
    const { table } = openPage();
    await waitFor(() => expect(table.findRows()).toHaveLength(1));
    expect(table.findColumnHeaders()[2]?.getElement().style.minWidth).toBe('calc(24ch + 40px)');
    expect(table.findBodyCell(1, 3)?.find('.aws-area-value-name')?.getElement()).toHaveTextContent(first.id);
  });

  it('shows loading, then "No user pools" with "Create user pool" still there', async () => {
    read.mockResolvedValue({ items: [] });
    const { table } = openPage();
    expect(table.findLoadingText()?.getElement()).toHaveTextContent(/^Loading user pools$/);
    await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(/^No user pools/));
    expect(buttonIn(table.findEmptySlot(), 'Create user pool')).toHaveAttribute(
      'href',
      '/aws/cognito/user-pools/create',
    );
    expect(buttonIn(header(table), 'Create user pool')).toHaveAttribute('href', '/aws/cognito/user-pools/create');
  });

  it('reads the next page with the token the page before gave, the previous one again, and refreshes the shown one', async () => {
    read
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValueOnce({ items: [third], next: 'token-3' })
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValue({ items: [third], next: 'token-3' });
    const { table } = openPage();
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^shared$/));
    const pagination = present(table.findPagination());
    fireEvent.click(pagination.findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^third$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, 'token-2', expect.any(AbortSignal));
    fireEvent.click(pagination.findPreviousPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^shared$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, undefined, expect.any(AbortSignal));
    fireEvent.click(pagination.findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^third$/));
    fireEvent.click(buttonIn(header(table), 'Refresh'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(5));
    expect(read).toHaveBeenLastCalledWith(ENGINE, 'token-2', expect.any(AbortSignal));
    expect(table.findPagination()?.findPageNumberByIndex(2)?.getElement()).toHaveAttribute('aria-current', 'true');
  });

  it('links "Create user pool" to S2, disables "Edit" and "Delete" with no row, and links "Edit" to the selected pool\'s S4', async () => {
    read.mockResolvedValue({ items: [first, second] });
    const { table } = openPage();
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('aria-disabled', 'true');
    expect(buttonIn(header(table), 'Delete')).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('aria-disabled', 'true');
    expect(buttonIn(header(table), 'Delete')).toHaveAttribute('aria-disabled', 'true');
    selectRow(table, 2);
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('href', `/aws/cognito/user-pools/${second.id}/edit`);
    expect(buttonIn(header(table), 'Delete')).toBeEnabled();
    expect(buttonIn(header(table), 'Create user pool')).toHaveAttribute('href', '/aws/cognito/user-pools/create');
  });
});

const unreachable = (reason: string): AreaConnection['result'] => ({
  kind: 'emulator-unreachable',
  checkedAt: 0,
  emulator: EMULATOR,
  reason,
  message: '',
});

const failures: [string, RequestFailure, AreaConnection['result'], string][] = [
  ['501', { kind: 'not-implemented', operation }, CONNECTED, '501 Not Implemented for ListUserPools'],
  ['access denied', { kind: 'access-denied', operation, message: 'policy refusal' }, CONNECTED, 'policy refusal'],
  [
    'the emulator not started',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('not_started'),
    'Not started on port 9413',
  ],
  [
    'the emulator not answering',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('timeout'),
    'Not answering at https://127.0.0.1:9413',
  ],
  [
    'the engine not answering',
    { kind: 'engine-did-not-answer', operation },
    { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: EMULATOR.port },
    `The EmuForge engine at ${ENGINE} is not answering`,
  ],
  [
    'another refusal',
    { kind: 'other', operation, code: 'InternalErrorException', message: 'could not list' },
    CONNECTED,
    'InternalErrorException: could not list',
  ],
];

it.each(failures)('shows %s in the list\'s place and "Retry" reads again', async (_, failure, connection, text) => {
  read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [first] });
  const { table } = openPage(connection);
  await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(text));
  if (failure.kind === 'not-implemented') {
    expect(table.findEmptySlot()?.findStatusIndicator()?.getElement().textContent).toBe(
      'Not implemented by the emulator',
    );
  }
  fireEvent.click(buttonIn(table.findEmptySlot(), 'Retry'));
  await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^shared$/));
  expect(read).toHaveBeenCalledTimes(2);
});

describe('a delete from the list', () => {
  const page = createWrapper();

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: false,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  function openArea() {
    const titles = vi.fn();
    render(
      <MemoryRouter initialEntries={['/aws/cognito/user-pools']}>
        <QueryClientProvider client={new QueryClient()}>
          <AreaLayout
            connection={{ engineOrigin: ENGINE, result: CONNECTED }}
            headerSelector="#studio-header"
            onContentTarget={vi.fn()}
            onPageTitle={titles}
            routeChanges={0}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    return titles;
  }

  const table = () => present(page.findTable());
  const poolLink = (name: string) =>
    table()
      .findRows()
      .map((row) => row.findLink())
      .find((link) => link?.getElement().textContent === name)
      ?.getElement();

  async function openDelete(row = 1) {
    await waitFor(() => expect(table().findRows().length).toBeGreaterThanOrEqual(row));
    selectRow(table(), row);
    fireEvent.click(buttonIn(header(table()), 'Delete'));
    return waitFor(() => {
      const modal = page.findModal();
      if (!modal?.isVisible()) throw new Error('Delete confirmation is missing');
      return modal;
    });
  }

  function confirm(modal: Awaited<ReturnType<typeof openDelete>>) {
    const field = present(modal.findContent().findInput()?.findNativeInput().getElement());
    fireEvent.change(field, { target: { value: 'delete' } });
    const action = present(
      modal
        .findFooter()
        ?.findAllButtons()
        .find((button) => button.findTextRegion()?.getElement().textContent === 'Delete'),
    );
    fireEvent.click(action.getElement());
  }

  const flashText = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;

  it('closes the dialog, says "User pool {name} deleted." in the area\'s flash and reads the shown page again', async () => {
    read
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValueOnce({ items: [third, second], next: 'token-3' })
      .mockResolvedValueOnce({ items: [second], next: 'token-3' });
    const titles = openArea();
    await waitFor(() => expect(poolLink('shared')).toBeVisible());
    expect(titles).toHaveBeenCalledWith('User pools');
    fireEvent.click(present(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => expect(poolLink('third')).toBeVisible());
    confirm(await openDelete(1));
    await waitFor(() => expect(poolLink('third')).toBeUndefined());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, third.id, expect.any(AbortSignal));
    expect(page.findModal()).toBeNull();
    expect(flashText()).toBe('User pool third deleted.');
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenLastCalledWith(ENGINE, 'token-2', expect.any(AbortSignal));
    expect(table().findSelectedRows()).toHaveLength(0);
  });

  function deferred() {
    let resolve!: (page: TokenPage<PoolRow>) => void;
    const promise = new Promise<TokenPage<PoolRow>>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  it.each(['before', 'after'] as const)(
    '(order) keeps the flash when the read after the delete answers %s the dialog has closed, and a read out before the delete answers last',
    async (when) => {
      const earlier = deferred();
      const later = deferred();
      read
        .mockResolvedValueOnce({ items: [third, second] })
        .mockImplementationOnce((_endpoint, _token, signal) => untilAborted(earlier.promise, signal));
      if (when === 'before') read.mockResolvedValueOnce({ items: [second] });
      else read.mockImplementationOnce((_endpoint, _token, signal) => untilAborted(later.promise, signal));
      openArea();
      const modal = await openDelete(1);
      // A read of the list already out before the delete is confirmed.
      fireEvent.click(buttonIn(header(table()), 'Refresh'));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      const earlierSignal = read.mock.calls[1]?.[2];
      confirm(modal);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
      expect(earlierSignal?.aborted).toBe(true);
      await waitFor(() => expect(page.findModal()).toBeNull());
      if (when === 'after') await act(async () => later.resolve({ items: [second] }));
      await waitFor(() => expect(poolLink('shared')).toBeVisible());
      await act(async () => earlier.resolve({ items: [third, second] }));
      expect(page.findModal()).toBeNull();
      expect(flashText()).toBe('User pool third deleted.');
      expect(poolLink('third')).toBeUndefined();
      expect(poolLink('shared')).toBeVisible();
      expect(read).toHaveBeenCalledTimes(3);
    },
  );
});
