import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import { AreaRootContext } from '../../../area-root';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type FlashResult, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { deleteStateMachine, listStateMachines, type MachinePage } from '../machines-api';
import { useDeleteStateMachine } from '../queries';
import { StateMachineListPage } from './state-machine-list-page';

vi.mock('../machines-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../machines-api')>();
  return { ...real, listStateMachines: vi.fn(), deleteStateMachine: vi.fn() };
});

// The page's table, its header and pagination, its dialog and the empty state are Cloudscape components: what is inside
// them is found with Cloudscape's test utils. The page's flash is a shown item, drawn as the area draws it.

const ui = createWrapper();
const ENGINE = 'http://127.0.0.1:8610';
const EMULATOR = { port: 9610, endpoint: 'https://127.0.0.1:9610' };
const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const ORDERS = `${ACCOUNT}:stateMachine:orders`;
const SHIP = `${ACCOUNT}:stateMachine:ship`;
const CREATED = new Date('2026-11-29T10:00:00Z');
const CREATE_PATH = '/aws/states/state-machines/create';

const ROWS: MachinePage = {
  items: [
    { arn: ORDERS, name: 'orders', type: 'STANDARD', creationDate: CREATED },
    { arn: SHIP, name: 'ship', type: 'EXPRESS' },
  ],
};
/** `orders` made again after its delete: the same ARN with a newer creation date. */
const AGAIN: MachinePage = {
  items: [{ arn: ORDERS, name: 'orders', type: 'STANDARD', creationDate: new Date(CREATED.getTime() + 60_000) }],
};
/** The list once `orders` is deleted. */
const LATER: MachinePage = { items: [{ arn: SHIP, name: 'ship', type: 'EXPRESS' }] };

const CONNECTED: CheckResult = { kind: 'connected', checkedAt: 1, emulator: EMULATOR };
const NOT_STARTED: CheckResult = {
  kind: 'emulator-unreachable',
  checkedAt: 1,
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
};
const NOT_ANSWERING: CheckResult = {
  kind: 'emulator-unreachable',
  checkedAt: 1,
  emulator: EMULATOR,
  reason: 'connection_refused',
  message: 'Connection refused.',
};
const ENGINE_DOWN: CheckResult = { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: undefined };

function withResult(result: CheckResult): AreaConnection {
  return { engineOrigin: ENGINE, result };
}

function Harness({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <MemoryRouter>
      <AreaRootContext.Provider value={root}>
        <div ref={root}>{children}</div>
      </AreaRootContext.Provider>
    </MemoryRouter>
  );
}

/** The page under the area's flash: what it shows is kept in the page's "Flash" region, as the area keeps it. */
function renderPage(
  connection: AreaConnection = withResult(CONNECTED),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const show = vi.fn<(result: FlashResult) => void>();
  const resources = vi.fn();

  function Screen() {
    const [shown, setShown] = useState<FlashResult>();
    const flash: PageFlash = {
      show: (result) => {
        show(result);
        setShown(result);
      },
      handOver: () => undefined,
    };
    return (
      <Harness>
        <QueryClientProvider client={client}>
          <PageResourcesContext.Provider value={resources}>
            <PageFlashContext.Provider value={flash}>
              <StateMachineListPage connection={connection} />
            </PageFlashContext.Provider>
          </PageResourcesContext.Provider>
        </QueryClientProvider>
        <div aria-label="Flash">
          {shown?.map((item, index) => (
            <div key={index}>{item.content}</div>
          ))}
        </div>
      </Harness>
    );
  }
  render(<Screen />);
  return { show, resources };
}

function required<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Expected ${label}`);
  return value;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const table = () => required(ui.findTable(), 'the table');
const actions = () =>
  required(table().findHeaderSlot()?.findHeader()?.findActions(), 'the header actions').getElement();
const headerButton = (name: string) => within(actions()).getByRole('button', { name });
const pagination = () => required(table().findPagination(), 'the pagination');
const nextPage = () => pagination().findNextPageButton().getElement();
const previousPage = () => pagination().findPreviousPageButton().getElement();
const emptyState = () => required(table().findEmptySlot(), 'the empty state').getElement();
const flashText = () => screen.getByLabelText('Flash').textContent ?? '';
const lastToken = () => vi.mocked(listStateMachines).mock.calls.at(-1)?.[1];

/** The dialog of the page, open. */
function modal() {
  const found = ui.findModal();
  if (found === null || !found.isVisible()) throw new Error('Expected the delete dialog to be open');
  return found;
}

function contentText(): string {
  return modal().findContent().getElement().textContent ?? '';
}

function field() {
  return required(modal().findContent().findInput(), 'the name field').findNativeInput().getElement();
}

function footerButtons() {
  const [cancel, action] = required(modal().findFooter(), 'the dialog footer').findAllButtons();
  return { cancel: required(cancel, 'Cancel').getElement(), action: required(action, 'Delete').getElement() };
}

/** Selects `name` and opens the delete dialog for it; a machine already selected keeps its selection. */
async function openDelete(name: string) {
  const radio = screen.getByRole('radio', { name });
  if (!(radio as HTMLInputElement).checked) fireEvent.click(radio);
  fireEvent.click(headerButton('Delete'));
  return waitFor(() => modal());
}

function typeName(value: string) {
  fireEvent.change(field(), { target: { value } });
}

beforeEach(() => {
  vi.mocked(listStateMachines).mockReset();
  vi.mocked(deleteStateMachine).mockReset();
});

describe('the state machines page', () => {
  it('lists each machine with a link to its page, its type and its creation time, and names the resources', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    const { resources } = renderPage();

    const link = await screen.findByRole('link', { name: 'orders' });
    expect(link).toHaveAttribute('href', `/aws/states/state-machines/machine/${encodeURIComponent(ORDERS)}`);
    expect(screen.getByText('Standard')).toBeInTheDocument();
    expect(screen.getByText('Express')).toBeInTheDocument();
    const date = creationDateText(CREATED);
    const fixed = Array.from(document.querySelectorAll('.aws-area-value-fixed')).find((el) => el.textContent === date);
    expect(fixed).toBeDefined();
    expect(table().findHeaderSlot()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(/^State machines/);
    expect(resources).toHaveBeenCalledWith({ word: 'state machines' });
  });

  it('shows "Loading state machines" while the list is read', () => {
    vi.mocked(listStateMachines).mockReturnValue(new Promise<MachinePage>(() => undefined));
    renderPage();
    expect(screen.getByText('Loading state machines')).toBeInTheDocument();
  });

  it('with no machine says "No state machines", and "Create state machine" is still there', async () => {
    vi.mocked(listStateMachines).mockResolvedValue({ items: [] });
    renderPage();
    await screen.findByText('No state machines');
    const button = required(createWrapper(emptyState()).findButton(), 'the empty state button');
    expect(button.getElement()).toHaveTextContent('Create state machine');
    expect(button.getElement()).toHaveAttribute('href', CREATE_PATH);
  });

  it('"Create state machine" leads to its path, and "Delete" is disabled with no row selected', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    expect(within(actions()).getByRole('link', { name: 'Create state machine' })).toHaveAttribute('href', CREATE_PATH);
    expect(headerButton('Delete')).toHaveAttribute('aria-disabled', 'true');
  });

  it('goes to the next page with the token the page before gave, back with the earlier one, and "Refresh" on a later page reads it with its own token', async () => {
    vi.mocked(listStateMachines).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === 'page-2' ? LATER : { ...ROWS, next: 'page-2' }),
    );
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(nextPage());
    await screen.findByRole('link', { name: 'ship' });
    expect(lastToken()).toBe('page-2');

    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(3);
    });
    expect(lastToken()).toBe('page-2');
    await screen.findByRole('link', { name: 'ship' });

    fireEvent.click(previousPage());
    await screen.findByRole('link', { name: 'orders' });
    expect(lastToken()).toBeUndefined();
  });

  it('a later page that comes back empty says "No more state machines" and offers no create button; going back shows the rows', async () => {
    vi.mocked(listStateMachines).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === 'page-2' ? { items: [] } : { ...ROWS, next: 'page-2' }),
    );
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(nextPage());
    await screen.findByText('No more state machines');
    expect(screen.queryByText('No state machines')).not.toBeInTheDocument();
    expect(createWrapper(emptyState()).findButton()).toBeNull();

    fireEvent.click(previousPage());
    await screen.findByRole('link', { name: 'orders' });
  });

  it('deleting the last row of a later page goes to the first page and reads it', async () => {
    vi.mocked(listStateMachines).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === 'page-2' ? LATER : { ...ROWS, next: 'page-2' }),
    );
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    fireEvent.click(nextPage());
    await screen.findByRole('link', { name: 'ship' });

    await openDelete('ship');
    typeName('ship');
    fireEvent.click(footerButtons().action);

    await waitFor(() => {
      expect(flashText()).toBe('State machine ship deleted.');
    });
    await screen.findByRole('link', { name: 'orders' });
    expect(lastToken()).toBeUndefined();
  });

  it('a read that is started again keeps the selected machine, and "Delete" stays enabled', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole('radio', { name: 'orders' })).toBeChecked();
    expect(headerButton('Delete')).not.toHaveAttribute('aria-disabled', 'true');
  });

  // The read's failure states: each shown in the read's place, with "Retry" reading again.
  const READ_CASES: Array<{
    name: string;
    connection: CheckResult;
    failure: RequestFailure;
    shown: string[];
    hidden: string[];
  }> = [
    {
      name: 'answers 501',
      connection: CONNECTED,
      failure: { kind: 'not-implemented', operation: 'ListStateMachines' },
      shown: ['Not implemented by the emulator', 'for ListStateMachines'],
      hidden: [],
    },
    {
      name: 'is refused for access',
      connection: CONNECTED,
      failure: { kind: 'access-denied', operation: 'ListStateMachines', message: 'The role is not allowed.' },
      shown: ['Access denied', 'ListStateMachines was refused: The role is not allowed.'],
      hidden: [],
    },
    {
      name: 'finds the emulator not started',
      connection: NOT_STARTED,
      failure: { kind: 'emulator-did-not-answer', operation: 'ListStateMachines', message: '' },
      shown: ['Not started on port 9610'],
      hidden: ['Not answering at', 'did not answer'],
    },
    {
      name: 'finds the emulator not answering',
      connection: NOT_ANSWERING,
      failure: { kind: 'emulator-did-not-answer', operation: 'ListStateMachines', message: 'Timed out.' },
      shown: ['Not answering at https://127.0.0.1:9610'],
      hidden: ['Not started'],
    },
    {
      name: 'finds the engine not answering',
      connection: ENGINE_DOWN,
      failure: { kind: 'engine-did-not-answer', operation: 'ListStateMachines' },
      shown: ['The EmuForge engine at http://127.0.0.1:8610 is not answering'],
      hidden: ['Not started', 'Not answering at'],
    },
    {
      name: 'gets another refusal',
      connection: CONNECTED,
      failure: { kind: 'other', operation: 'ListStateMachines', code: 'Boom', message: 'Failed.' },
      shown: ['The state machine list could not be read', 'Boom: Failed.'],
      hidden: ['Not started', 'Not answering at'],
    },
  ];

  it.each(READ_CASES)(
    'a read that $name shows its state in its place, and "Retry" reads again',
    async ({ connection, failure, shown, hidden }) => {
      vi.mocked(listStateMachines).mockRejectedValueOnce(new RequestError(failure)).mockResolvedValue(ROWS);
      renderPage(withResult(connection));
      const empty = await waitFor(() => emptyState());
      for (const text of shown) {
        expect(empty.textContent).toContain(text);
      }
      for (const text of hidden) {
        expect(empty.textContent).not.toContain(text);
      }
      expect(screen.queryByRole('link', { name: 'orders' })).not.toBeInTheDocument();

      fireEvent.click(within(empty).getByRole('button', { name: 'Retry' }));
      await screen.findByRole('link', { name: 'orders' });
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    },
  );

  it('deletes the selected machine once its name is typed: the dialog closes, the flash says so, and the list reads its shown page again', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const { show } = renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);

    await waitFor(() => {
      expect(flashText()).toBe('State machine orders deleted.');
    });
    expect(show).toHaveBeenCalledOnce();
    expect(show.mock.calls[0]?.[0][0]).toMatchObject({ type: 'success' });
    expect(deleteStateMachine).toHaveBeenCalledWith(ENGINE, ORDERS, expect.any(AbortSignal));
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    expect(vi.mocked(listStateMachines).mock.calls[1]?.[1]).toBeUndefined();
  });

  it('the read after the delete still lists the machine: its row is not shown, until a read without it, after which a machine of the same ARN is shown again', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);

    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(flashText()).toBe('State machine orders deleted.');
    });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    expect(screen.getByRole('link', { name: 'ship' })).toBeInTheDocument();

    vi.mocked(listStateMachines).mockResolvedValue(LATER);
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(headerButton('Refresh')).not.toHaveAttribute('aria-disabled', 'true');
    });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();

    vi.mocked(listStateMachines).mockResolvedValue(AGAIN);
    fireEvent.click(headerButton('Refresh'));
    expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  });

  it('a machine deleted through the hook (from its own page) is not shown on a list whose first read still holds it, until a read without it, after which a machine of the same ARN is shown again', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const hook = renderHook(() => useDeleteStateMachine(ENGINE), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await hook.result.current(ORDERS, CREATED, new AbortController().signal);
    hook.unmount();

    renderPage(withResult(CONNECTED), client);
    await screen.findByRole('link', { name: 'ship' });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'orders' })).toBeNull();

    vi.mocked(listStateMachines).mockResolvedValue(LATER);
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(headerButton('Refresh')).not.toHaveAttribute('aria-disabled', 'true');
    });

    vi.mocked(listStateMachines).mockResolvedValue(AGAIN);
    fireEvent.click(headerButton('Refresh'));
    expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  });

  it('a machine made again under a deleted name, with a newer creation date, is shown at once and on every later read', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);
    await waitFor(() => {
      expect(flashText()).toBe('State machine orders deleted.');
    });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();

    // The read right after the delete is still stale: the same ARN and creation date stay hidden.
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(headerButton('Refresh')).not.toHaveAttribute('aria-disabled', 'true');
    });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();

    vi.mocked(listStateMachines).mockResolvedValue(AGAIN);
    fireEvent.click(headerButton('Refresh'));
    expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
    await waitFor(() => {
      expect(headerButton('Refresh')).not.toHaveAttribute('aria-disabled', 'true');
    });
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(5);
    });
    expect(await screen.findByRole('link', { name: 'orders' })).toBeInTheDocument();
  });

  it('a delete from its own page leaves its row out of S1 on a stale first read, on page 1 and on page 2', async () => {
    vi.mocked(listStateMachines).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === 'page-2' ? { items: [...ROWS.items] } : { ...ROWS, next: 'page-2' }),
    );
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const hook = renderHook(() => useDeleteStateMachine(ENGINE), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await hook.result.current(ORDERS, CREATED, new AbortController().signal);
    hook.unmount();

    renderPage(withResult(CONNECTED), client);
    await screen.findByRole('link', { name: 'ship' });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    fireEvent.click(nextPage());
    await waitFor(() => {
      expect(lastToken()).toBe('page-2');
    });
    await screen.findByRole('link', { name: 'ship' });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
  });

  it('a dialog dismissed after its row went clears the selection: "Delete" is disabled', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    await openDelete('orders');

    vi.mocked(listStateMachines).mockResolvedValue(LATER);
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    });
    fireEvent.click(footerButtons().cancel);
    await waitFor(() => {
      expect(headerButton('Delete')).toHaveAttribute('aria-disabled', 'true');
    });
  });

  it('a read without the selected machine clears the selection: "Delete" is disabled with its reason and no row is checked', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    expect(headerButton('Delete')).not.toHaveAttribute('aria-disabled', 'true');

    vi.mocked(listStateMachines).mockResolvedValue(LATER);
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    });
    expect(headerButton('Delete')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('radio', { name: 'ship' })).not.toBeChecked();
    const reason = headerButton('Delete').getAttribute('aria-describedby');
    expect(document.getElementById(reason ?? '')?.textContent).toBe('Select a state machine.');
  });

  it('a refusal of the delete keeps the dialog open with DeleteStateMachine and the reason, and shows no flash', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DeleteStateMachine', code: 'Busy', message: 'Still busy.' }),
    );
    const { show } = renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);

    await waitFor(() => {
      expect(contentText()).toContain('DeleteStateMachine failed');
    });
    expect(contentText()).toContain('Busy: Still busy.');
    expect(field()).toHaveValue('orders');
    expect(footerButtons().action).toBeEnabled();
    expect(show).not.toHaveBeenCalled();
    expect(flashText()).toBe('');
  });

  it('a 501 on the delete is shown in the dialog with DeleteStateMachine; reopened, the action stays disabled and Enter sends nothing', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DeleteStateMachine' }),
    );
    const { show } = renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);
    await waitFor(() => {
      expect(contentText()).toContain('Not implemented by the emulator');
    });
    expect(contentText()).toContain('The emulator answered 501 Not Implemented for DeleteStateMachine.');
    expect(field()).toHaveValue('orders');
    expect(footerButtons().action).toBeDisabled();

    fireEvent.click(footerButtons().cancel);
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    expect(headerButton('Delete')).toBeInTheDocument();

    fireEvent.click(headerButton('Delete'));
    await waitFor(() => {
      expect(contentText()).toContain('Not implemented by the emulator');
    });
    expect(contentText()).toContain('DeleteStateMachine');
    expect(footerButtons().action).toBeDisabled();
    typeName('orders');
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.click(footerButtons().action);

    expect(deleteStateMachine).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
    expect(flashText()).toBe('');
  });

  // (order): the list's read that the delete starts, answering before and after the dialog has closed, and an earlier
  // read of the list answering last. In each, the flash is shown and stays.
  it('the list read that the delete starts answers while the delete is being handled: the flash is shown and stays', async () => {
    const reread = deferred<MachinePage>();
    vi.mocked(listStateMachines)
      .mockResolvedValueOnce(ROWS)
      .mockReturnValueOnce(reread.promise)
      .mockResolvedValue(LATER);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    reread.resolve(LATER);

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    });
    expect(ui.findModal()).toBeNull();
    expect(flashText()).toBe('State machine orders deleted.');
    await screen.findByRole('link', { name: 'ship' });
    expect(flashText()).toBe('State machine orders deleted.');
  });

  it('the list read that the delete starts answers after the dialog has closed: the flash is shown while it is out, and stays', async () => {
    const reread = deferred<MachinePage>();
    vi.mocked(listStateMachines)
      .mockResolvedValueOnce(ROWS)
      .mockReturnValueOnce(reread.promise)
      .mockResolvedValue(LATER);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    await openDelete('orders');
    typeName('orders');
    fireEvent.click(footerButtons().action);
    await waitFor(() => {
      expect(ui.findModal()).toBeNull();
    });
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    expect(flashText()).toBe('State machine orders deleted.');

    reread.resolve(LATER);
    await screen.findByRole('link', { name: 'ship' });
    expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    expect(flashText()).toBe('State machine orders deleted.');
  });

  it('an earlier read of the list, out before the delete, answers last: the flash is shown and stays, and the list keeps the newer read', async () => {
    const earlier = deferred<MachinePage>();
    vi.mocked(listStateMachines)
      .mockResolvedValueOnce(ROWS)
      .mockReturnValueOnce(earlier.promise)
      .mockResolvedValue(LATER);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    // The machine is selected before the read goes out: the selection holds through it, so "Delete" opens the dialog
    // for it while the earlier read is still out.
    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    fireEvent.click(headerButton('Refresh'));
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(headerButton('Delete'));
    await waitFor(() => modal());
    typeName('orders');
    fireEvent.click(footerButtons().action);
    await waitFor(() => {
      expect(flashText()).toBe('State machine orders deleted.');
    });
    await screen.findByRole('link', { name: 'ship' });
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(3);
    });

    earlier.resolve(ROWS);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'orders' })).toBeNull();
    });
    expect(flashText()).toBe('State machine orders deleted.');
  });
});
