import createWrapper, { type ElementWrapper } from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, untilAborted, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaLayout } from '../../../area-layout';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageResourcesContext } from '../../../components/page-resources';
import type { TokenPage } from '../../../components/use-token-listing';
import { deleteUserPoolClient, listUserPoolClients, type ClientRow } from '../clients-api';
import { describeUserPool, type PoolRead } from '../pool-api';
import { ClientListPage } from './client-list-page';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  listUserPoolClients: vi.fn(),
  deleteUserPoolClient: vi.fn(),
}));
vi.mock('../pool-api', async (load) => ({
  ...(await load<typeof import('../pool-api')>()),
  describeUserPool: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8435';
const EMULATOR = { port: 9435, endpoint: 'https://127.0.0.1:9435' };
const CONNECTED = { kind: 'connected', checkedAt: 0, emulator: EMULATOR } as const;
const POOL = 'us-east-1_abc123';
const CLIENTS_PATH = `/aws/cognito/user-pools/${POOL}/clients`;
const read = vi.mocked(listUserPoolClients);
const remove = vi.mocked(deleteUserPoolClient);
const describe_ = vi.mocked(describeUserPool);
const operation = 'ListUserPoolClients';
const first: ClientRow = { id: 'aaa111', name: 'shared' };
const second: ClientRow = { id: 'bbb222', name: 'shared' };
const third: ClientRow = { id: 'ccc333', name: 'third' };
const found: PoolRead = {
  kind: 'found',
  pool: {
    id: POOL,
    name: 'Orders pool',
    passwordPolicy: {},
    usernameAttributes: [],
    aliasAttributes: [],
    autoVerifiedAttributes: [],
    tags: {},
    schema: [],
  },
};

beforeEach(() => {
  read.mockReset();
  remove.mockReset().mockResolvedValue(undefined);
  describe_.mockReset().mockResolvedValue(found);
});

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a visible control or value');
  return value;
}

async function openPage(result: AreaConnection['result'] = CONNECTED, poolId = POOL) {
  const resources = vi.fn();
  const { container } = render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <PageResourcesContext.Provider value={resources}>
          <ClientListPage connection={{ engineOrigin: ENGINE, result }} params={{ pool_id: poolId }} />
        </PageResourcesContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const table = await waitFor(() => present(createWrapper(container).findTable()));
  return { table, resources };
}

type ClientsTable = Awaited<ReturnType<typeof openPage>>['table'];
const linkAt = (table: ClientsTable, row: number) => table.findRows()[row - 1]?.findLink()?.getElement();

function buttonIn(scope: ElementWrapper | null | undefined, name: string) {
  return present(
    scope?.findAllButtons().find((button) => {
      const label = button.getElement().getAttribute('aria-label') ?? button.findTextRegion()?.getElement().textContent;
      return label === name;
    }),
  ).getElement();
}

const header = (table: ClientsTable) => table.findHeaderSlot();
const selectRow = (table: ClientsTable, row: number) =>
  fireEvent.click(present(table.findRowSelectionArea(row)?.find('input')).getElement());

describe('under the pool gate', () => {
  it('shows loading, then the clients, with the pool read once', async () => {
    read.mockResolvedValue({ items: [first] });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ClientListPage connection={{ engineOrigin: ENGINE, result: CONNECTED }} params={{ pool_id: POOL }} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('Loading user pool')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'shared' })).toBeInTheDocument();
    expect(describe_).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, expect.any(AbortSignal));
  });

  it('shows "User pool not found" for a pool the emulator does not hold, reading no clients', async () => {
    describe_.mockResolvedValue({ kind: 'not-found' });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ClientListPage connection={{ engineOrigin: ENGINE, result: CONNECTED }} params={{ pool_id: POOL }} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });

  it('shows "User pool not found" for a pool id of no form, reading nothing', async () => {
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ClientListPage connection={{ engineOrigin: ENGINE, result: CONNECTED }} params={{ pool_id: 'not-an-id' }} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect((await screen.findAllByText('User pool not found')).length).toBeGreaterThan(0);
    expect(describe_).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the pool\'s read failure with "Retry"', async () => {
    describe_.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DescribeUserPool' }));
    read.mockResolvedValue({ items: [first] });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <ClientListPage connection={{ engineOrigin: ENGINE, result: CONNECTED }} params={{ pool_id: POOL }} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'shared' })).toBeInTheDocument();
  });
});

describe('the list', () => {
  it('shows a row per client with its link to S10 and its client id, two clients of one name as two rows, the title and the notice word', async () => {
    read.mockResolvedValue({ items: [first, second] });
    const { table, resources } = await openPage();
    expect(resources).toHaveBeenCalledWith({ word: 'user pool clients' });
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    expect(header(table)?.findHeader()?.findHeadingText().getElement().textContent).toBe('User pool clients');
    expect(
      table
        .findColumnHeaders()
        .slice(1)
        .map((cell) => cell.getElement().textContent),
    ).toEqual(['Name', 'Client ID']);
    expect(linkAt(table, 1)).toHaveAttribute('href', `${CLIENTS_PATH}/${first.id}`);
    expect(linkAt(table, 2)).toHaveAttribute('href', `${CLIENTS_PATH}/${second.id}`);
    expect([2, 3].map((column) => table.findBodyCell(1, column)?.getElement().textContent)).toEqual([
      'shared',
      first.id,
    ]);
    expect([2, 3].map((column) => table.findBodyCell(2, column)?.getElement().textContent)).toEqual([
      'shared',
      second.id,
    ]);
    expect(read).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, undefined, expect.any(AbortSignal));
  });

  it('shows loading, then "No user pool clients" with "Create user pool client" still there', async () => {
    read.mockResolvedValue({ items: [] });
    const { table } = await openPage();
    await waitFor(() => expect(table.findEmptySlot()?.getElement()).toHaveTextContent(/^No user pool clients/));
    expect(buttonIn(table.findEmptySlot(), 'Create user pool client')).toHaveAttribute(
      'href',
      `${CLIENTS_PATH}/create`,
    );
    expect(buttonIn(header(table), 'Create user pool client')).toHaveAttribute('href', `${CLIENTS_PATH}/create`);
  });

  it('shows "Loading user pool clients" while the page is read', async () => {
    read.mockReturnValue(new Promise(() => undefined));
    const { table } = await openPage();
    expect(table.findLoadingText()?.getElement()).toHaveTextContent(/^Loading user pool clients$/);
  });

  it('reads the next page with the token the page before gave, the previous one again, and refreshes the shown one', async () => {
    read
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValueOnce({ items: [third], next: 'token-3' })
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValue({ items: [third], next: 'token-3' });
    const { table } = await openPage();
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^shared$/));
    const pagination = present(table.findPagination());
    fireEvent.click(pagination.findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^third$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, 'token-2', expect.any(AbortSignal));
    fireEvent.click(pagination.findPreviousPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^shared$/));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, undefined, expect.any(AbortSignal));
    fireEvent.click(pagination.findNextPageButton().getElement());
    await waitFor(() => expect(linkAt(table, 1)).toHaveTextContent(/^third$/));
    fireEvent.click(buttonIn(header(table), 'Refresh'));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(5));
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, 'token-2', expect.any(AbortSignal));
  });

  it('disables "Edit" and "Delete" with no row, and links "Edit" to the selected client\'s S11', async () => {
    read.mockResolvedValue({ items: [first, second] });
    const { table } = await openPage();
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('aria-disabled', 'true');
    expect(buttonIn(header(table), 'Delete')).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(table.findRows()).toHaveLength(2));
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('aria-disabled', 'true');
    selectRow(table, 2);
    expect(buttonIn(header(table), 'Edit')).toHaveAttribute('href', `${CLIENTS_PATH}/${second.id}/edit`);
    expect(buttonIn(header(table), 'Delete')).toBeEnabled();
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
  ['501', { kind: 'not-implemented', operation }, CONNECTED, '501 Not Implemented for ListUserPoolClients'],
  ['access denied', { kind: 'access-denied', operation, message: 'policy refusal' }, CONNECTED, 'policy refusal'],
  [
    'the emulator not started',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('not_started'),
    'Not started on port 9435',
  ],
  [
    'the emulator not answering',
    { kind: 'emulator-did-not-answer', operation, message: '' },
    unreachable('timeout'),
    'Not answering at https://127.0.0.1:9435',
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
  const { table } = await openPage(connection);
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
      <MemoryRouter initialEntries={[CLIENTS_PATH]}>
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
  const clientLink = (name: string) =>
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

  it("shows the area's crumbs, names the client and its id in the dialog, and for a refusal keeps the dialog", async () => {
    read.mockResolvedValue({ items: [third] });
    remove.mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'DeleteUserPoolClient', code: 'X', message: 'nope' }),
    );
    const titles = openArea();
    await waitFor(() => expect(clientLink('third')).toBeVisible());
    expect(titles).toHaveBeenCalledWith('User pool clients');
    const modal = await openDelete(1);
    expect(modal.getElement()).toHaveAccessibleName('Delete user pool client third?');
    expect(modal.findContent().getElement()).toHaveTextContent(`Client ID ${third.id}`);
    confirm(modal);
    await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent('nope'));
    expect(page.findModal()?.isVisible()).toBe(true);
    expect(flashText()).toBeUndefined();
  });

  it('closes the dialog, says "User pool client {name} deleted." in the area\'s flash and reads the shown page again', async () => {
    read
      .mockResolvedValueOnce({ items: [first], next: 'token-2' })
      .mockResolvedValueOnce({ items: [third, second], next: 'token-3' })
      .mockResolvedValueOnce({ items: [second], next: 'token-3' });
    openArea();
    await waitFor(() => expect(clientLink('shared')).toBeVisible());
    fireEvent.click(present(table().findPagination()).findNextPageButton().getElement());
    await waitFor(() => expect(clientLink('third')).toBeVisible());
    confirm(await openDelete(1));
    await waitFor(() => expect(clientLink('third')).toBeUndefined());
    expect(remove).toHaveBeenCalledExactlyOnceWith(ENGINE, POOL, third.id, expect.any(AbortSignal));
    expect(page.findModal()).toBeNull();
    expect(flashText()).toBe('User pool client third deleted.');
    expect(read).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenLastCalledWith(ENGINE, POOL, 'token-2', expect.any(AbortSignal));
    expect(table().findSelectedRows()).toHaveLength(0);
  });

  function deferred() {
    let resolve!: (page: TokenPage<ClientRow>) => void;
    const promise = new Promise<TokenPage<ClientRow>>((done) => {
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
        .mockImplementationOnce((_endpoint, _pool, _token, signal) => untilAborted(earlier.promise, signal));
      if (when === 'before') read.mockResolvedValueOnce({ items: [second] });
      else read.mockImplementationOnce((_endpoint, _pool, _token, signal) => untilAborted(later.promise, signal));
      openArea();
      const modal = await openDelete(1);
      // A read of the list already out before the delete is confirmed.
      fireEvent.click(buttonIn(header(table()), 'Refresh'));
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      const earlierSignal = read.mock.calls[1]?.[3];
      confirm(modal);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
      expect(earlierSignal?.aborted).toBe(true);
      await waitFor(() => expect(page.findModal()).toBeNull());
      if (when === 'after') await act(async () => later.resolve({ items: [second] }));
      await waitFor(() => expect(clientLink('shared')).toBeVisible());
      await act(async () => earlier.resolve({ items: [third, second] }));
      expect(page.findModal()).toBeNull();
      expect(flashText()).toBe('User pool client third deleted.');
      expect(clientLink('third')).toBeUndefined();
      expect(clientLink('shared')).toBeVisible();
      expect(read).toHaveBeenCalledTimes(3);
    },
  );
});
