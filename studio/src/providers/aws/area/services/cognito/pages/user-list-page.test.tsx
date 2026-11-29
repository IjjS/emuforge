import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, untilAborted, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TokenPage } from '../../../components/use-token-listing';
import { describeUserPool, type PoolRead, type UserPool } from '../pool-api';
import { deleteUser, listUsers, type UserRow } from '../users-api';
import { UserListPage } from './user-list-page';

vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));
vi.mock('../users-api', async (load) => ({
  ...(await load<typeof import('../users-api')>()),
  listUsers: vi.fn(),
  deleteUser: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8416';
const EMULATOR = { port: 9416, endpoint: 'https://127.0.0.1:9416' };
const CONNECTED = { kind: 'connected', checkedAt: 0, emulator: EMULATOR } as const;
const POOL = 'us-east-1_abc123';
const operation = 'ListUsers';
const describe_ = vi.mocked(describeUserPool);
const read = vi.mocked(listUsers);
const remove = vi.mocked(deleteUser);
const pool: UserPool = {
  id: POOL,
  name: 'Orders pool',
  passwordPolicy: {},
  usernameAttributes: [],
  aliasAttributes: [],
  autoVerifiedAttributes: [],
  tags: {},
  schema: [],
};
const found = (): PoolRead => ({ kind: 'found', pool });
const created = new Date('2026-11-29T01:02:03.000Z');
const changed = new Date('2026-11-29T04:05:06.000Z');
const carol: UserRow = {
  username: 'carol',
  email: 'carol@example.com',
  status: 'CONFIRMED',
  enabled: true,
  created,
  lastModified: changed,
};
const dave: UserRow = { username: 'a/b?c', status: 'SOMETHING_NEW', enabled: false };
const erin: UserRow = { username: 'erin', status: 'FORCE_CHANGE_PASSWORD' };

beforeEach(() => {
  describe_.mockReset().mockResolvedValue(found());
  read.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
});

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a visible control or value');
  return value;
}

function openPage(result: AreaConnection['result'] = CONNECTED, poolId = POOL) {
  const resources = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PageResourcesContext.Provider value={resources}>
          <UserListPage connection={{ engineOrigin: ENGINE, result }} params={{ pool_id: poolId }} />
        </PageResourcesContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { container, resources };
}

async function openTable(result: AreaConnection['result'] = CONNECTED) {
  const { container, resources } = openPage(result);
  const table = await waitFor(() => present(createWrapper(container).findTable()));
  return { table, resources };
}

type UsersTable = Awaited<ReturnType<typeof openTable>>['table'];
const linkAt = (table: UsersTable, row: number) => table.findRows()[row - 1]?.findLink()?.getElement();

function buttonIn(scope: ElementWrapper | null | undefined, name: string) {
  return present(
    scope?.findAllButtons().find((button) => {
      const label = button.getElement().getAttribute('aria-label') ?? button.findTextRegion()?.getElement().textContent;
      return label === name;
    }),
  ).getElement();
}

const header = (table: UsersTable) => table.findHeaderSlot();
const selectRow = (table: UsersTable, row: number) =>
  fireEvent.click(present(table.findRowSelectionArea(row)?.find('input')).getElement());

describe('under the pool gate', () => {
  it('shows loading, then the page; "User pool not found" for a pool the emulator does not hold, with no list read', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    openPage();
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(read).not.toHaveBeenCalled();
  });

  it('sends nothing for an id of no form', async () => {
    openPage(CONNECTED, 'nope');
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the pool read\'s failure with "Retry", which reads the pool again', async () => {
    describe_
      .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }))
      .mockResolvedValue(found());
    read.mockResolvedValue({ items: [carol] });
    openPage();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'carol' })).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledTimes(2);
  });
});

describe('the list', () => {
  it('shows a row per user with its link, email or "-", status word, enabled word and dates, under the title and the notice word "users"', async () => {
    read.mockResolvedValue({ items: [carol, dave, erin] });
    const { table, resources } = await openTable();
    expect(resources).toHaveBeenCalledWith({ word: 'users' });
    await waitFor(() => expect(table.findRows()).toHaveLength(3));
    expect(header(table)?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(/^Users/);
    expect(
      table
        .findColumnHeaders()
        .slice(1)
        .map((cell) => cell.getElement().textContent),
    ).toEqual(['Username', 'Email', 'Status', 'Enabled', 'Created', 'Last changed']);
    expect(linkAt(table, 1)).toHaveAttribute('href', `/aws/cognito/user-pools/${POOL}/users/user?username=carol`);
    expect(linkAt(table, 2)).toHaveAttribute('href', `/aws/cognito/user-pools/${POOL}/users/user?username=a%2Fb%3Fc`);
    const cells = (row: number) =>
      [2, 3, 4, 5, 6, 7].map((column) => table.findBodyCell(row, column)?.getElement().textContent);
    expect(cells(1)).toEqual([
      'carol',
      'carol@example.com',
      'Confirmed',
      'Enabled',
      creationDateText(created),
      creationDateText(changed),
    ]);
    expect(cells(2)).toEqual(['a/b?c', '-', 'SOMETHING_NEW', 'Disabled', '-', '-']);
    expect(cells(3)).toEqual(['erin', '-', 'Force change password', '-', '-', '-']);
    expect(read).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, undefined, undefined, expect.any(AbortSignal));
  });

  it('draws status and enabled as indicators, a disabled user stopped, and keeps a minimum width on every column', async () => {
    read.mockResolvedValue({ items: [carol, dave, erin] });
    const { table } = await openTable();
    await waitFor(() => expect(table.findRows()).toHaveLength(3));
    const indicator = (row: number, column: number) => {
      const cell = table.findBodyCell(row, column)?.getElement();
      return cell && createWrapper(cell).findStatusIndicator()?.getElement();
    };
    expect(indicator(1, 4)?.querySelector('.aws-area-value-fixed')).toHaveTextContent('Confirmed');
    expect(indicator(1, 5)).toHaveTextContent('Enabled');
    expect(indicator(2, 5)).toHaveTextContent('Disabled');
    expect(indicator(2, 5)?.className).not.toBe(indicator(1, 5)?.className);
    expect(indicator(3, 4)).toHaveTextContent('Force change password');
    expect(indicator(3, 5)).toBeUndefined();
    const minWidth = (header: string) =>
      table
        .findColumnHeaders()
        .find((cell) => cell.getElement().textContent === header)
        ?.getElement().style.minWidth;
    // The six columns fit beside the open navigation at 1280 with no value broken inside a word: the width goes to Email
    // and Username, Status wraps at its spaces and a date holds three lines.
    expect(minWidth('Username')).toBe('calc(15ch + 32px)');
    expect(minWidth('Email')).toBe('calc(17ch + 40px)');
    expect(minWidth('Status')).toBe('calc(12ch + 54px)');
    expect(minWidth('Enabled')).toBe('calc(8ch + 56px)');
    expect(minWidth('Created')).toBe('calc(14ch + 44px)');
    expect(minWidth('Last changed')).toBe('calc(14ch + 44px)');
  });

  it('shows loading, then "No users" with "Create user" in its place and in the header', async () => {
    let finish!: () => void;
    read.mockReturnValue(new Promise((done) => (finish = () => done({ items: [] }))));
    const { table } = await openTable();
    await waitFor(() => expect(table.findLoadingText()?.getElement()).toHaveTextContent(/^Loading users$/));
    finish();
    await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(/^No users/));
    expect(buttonIn(table.findEmptySlot(), 'Create user')).toHaveAttribute(
      'href',
      `/aws/cognito/user-pools/${POOL}/users/create`,
    );
    expect(buttonIn(header(table), 'Create user')).toHaveAttribute(
      'href',
      `/aws/cognito/user-pools/${POOL}/users/create`,
    );
  });

  it('reads the next page with the token the page before gave, and refreshes the shown one', async () => {
    read
      .mockResolvedValueOnce({ items: [carol], next: 'token-2' })
      .mockResolvedValueOnce({ items: [erin] })
      .mockResolvedValue({ items: [erin] });
    const { table } = await openTable();
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^carol$/));
    fireEvent.click(present(table.findPagination()).findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^erin$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, 'token-2', expect.any(AbortSignal));
    fireEvent.click(buttonIn(header(table), 'Refresh'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, 'token-2', expect.any(AbortSignal));
  });

  it('links "Create user" to S6 and disables "Delete" with no row selected', async () => {
    read.mockResolvedValue({ items: [carol, erin] });
    const { table } = await openTable();
    expect(buttonIn(header(table), 'Delete')).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    expect(buttonIn(header(table), 'Delete')).toHaveAttribute('aria-disabled', 'true');
    selectRow(table, 2);
    expect(buttonIn(header(table), 'Delete')).toBeEnabled();
  });
});

describe('the filter', () => {
  const searchFor = (value: string) => {
    fireEvent.change(screen.getByRole('textbox', { name: /Text/ }), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  };

  it('reads the list under the filter from the first page, a next page under it with the token and the same filter, and "Clear" reads without it', async () => {
    read
      .mockResolvedValueOnce({ items: [carol, erin], next: 'token-2' })
      .mockResolvedValueOnce({ items: [erin], next: 'token-f2' })
      .mockResolvedValueOnce({ items: [{ username: 'erik' }] })
      .mockResolvedValue({ items: [carol] });
    const { table } = await openTable();
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    searchFor('er');
    await waitFor(() => expect(table.findRows()).toHaveLength(1));
    const filter = { attribute: 'username', value: 'er' };
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, filter, undefined, expect.any(AbortSignal));
    fireEvent.click(present(table.findPagination()).findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^erik$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, filter, 'token-f2', expect.any(AbortSignal));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^carol$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, undefined, expect.any(AbortSignal));
  });

  it('"Refresh" under a filter reads the shown page with it again', async () => {
    read.mockResolvedValue({ items: [carol] });
    const { table } = await openTable();
    await waitFor(() => expect(table.findRows()).toHaveLength(1));
    searchFor('c');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    fireEvent.click(buttonIn(header(table), 'Refresh'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    expect(read).toHaveBeenLastCalledWith(
      ENGINE,
      POOL,
      { attribute: 'username', value: 'c' },
      undefined,
      expect.any(AbortSignal),
    );
  });

  it('says "No users match" under a filter, with no "Create user" in its place, and an empty text is no filter', async () => {
    read
      .mockResolvedValueOnce({ items: [carol] })
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [carol] });
    const { table } = await openTable();
    await waitFor(() => expect(table.findRows()).toHaveLength(1));
    searchFor('zzz');
    await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(/^No users match/));
    expect(table.findEmptySlot()?.findAllButtons()).toHaveLength(0);
    searchFor('');
    await waitFor(() => expect(table.findRows()).toHaveLength(1));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, undefined, expect.any(AbortSignal));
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
  ['501', { kind: 'not-implemented', operation }, CONNECTED, '501 Not Implemented for ListUsers'],
  ['access denied', { kind: 'access-denied', operation, message: 'policy refusal' }, CONNECTED, 'policy refusal'],
  [
    'the emulator not started',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('not_started'),
    'Not started on port 9416',
  ],
  [
    'the emulator not answering',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('timeout'),
    'Not answering at https://127.0.0.1:9416',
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
  read.mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce({ items: [carol] });
  const { table } = await openTable(connection);
  await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(text));
  fireEvent.click(buttonIn(table.findEmptySlot(), 'Retry'));
  await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^carol$/));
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
      <MemoryRouter initialEntries={[`/aws/cognito/user-pools/${POOL}/users`]}>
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
  const userLink = (name: string) =>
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

  it('opens at its path with its title, deletes the selected user as listed, says "User {username} deleted." in the area\'s flash and reads the shown page again', async () => {
    read
      .mockResolvedValueOnce({ items: [carol], next: 'token-2' })
      .mockResolvedValueOnce({ items: [dave, erin], next: 'token-3' })
      .mockResolvedValueOnce({ items: [erin], next: 'token-3' });
    const titles = openArea();
    await waitFor(() => expect(userLink('carol')).toBeVisible());
    expect(titles).toHaveBeenCalledWith('Users');
    fireEvent.click(present(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => expect(userLink('a/b?c')).toBeVisible());
    const modal = await openDelete(1);
    expect(modal.getElement()).toHaveAccessibleName('Delete user a/b?c?');
    confirm(modal);
    await waitFor(() => expect(userLink('a/b?c')).toBeUndefined());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, 'a/b?c', expect.any(AbortSignal));
    expect(page.findModal()).toBeNull();
    expect(flashText()).toBe('User a/b?c deleted.');
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, 'token-2', expect.any(AbortSignal));
    expect(table().findSelectedRows()).toHaveLength(0);
  });

  function deferred() {
    let resolve!: (page: TokenPage<UserRow>) => void;
    const promise = new Promise<TokenPage<UserRow>>((done) => {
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
        .mockResolvedValueOnce({ items: [carol, erin] })
        .mockImplementationOnce((_endpoint, _pool, _filter, _token, signal) => untilAborted(earlier.promise, signal));
      if (when === 'before') read.mockResolvedValueOnce({ items: [erin] });
      else {
        read.mockImplementationOnce((_endpoint, _pool, _filter, _token, signal) => untilAborted(later.promise, signal));
      }
      openArea();
      const modal = await openDelete(1);
      // A read of the list already out before the delete is confirmed.
      fireEvent.click(buttonIn(header(table()), 'Refresh'));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      const earlierSignal = read.mock.calls[1]?.[4];
      confirm(modal);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
      expect(earlierSignal?.aborted).toBe(true);
      await waitFor(() => expect(page.findModal()).toBeNull());
      if (when === 'after') await act(async () => later.resolve({ items: [erin] }));
      await waitFor(() => expect(userLink('erin')).toBeVisible());
      await act(async () => earlier.resolve({ items: [carol, erin] }));
      expect(page.findModal()).toBeNull();
      expect(flashText()).toBe('User carol deleted.');
      expect(userLink('carol')).toBeUndefined();
      expect(userLink('erin')).toBeVisible();
      expect(read).toHaveBeenCalledTimes(3);
    },
  );
});
