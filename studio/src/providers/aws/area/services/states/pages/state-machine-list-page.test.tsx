import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import { creationDateText } from '../../../components/format-date';
import { PageFlashContext, type PageFlash } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { AreaRootContext } from '../../../area-root';
import { deleteStateMachine, listStateMachines, type MachinePage } from '../machines-api';
import { StateMachineListPage } from './state-machine-list-page';

vi.mock('../machines-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../machines-api')>();
  return { ...real, listStateMachines: vi.fn(), deleteStateMachine: vi.fn() };
});

const ENGINE = 'http://127.0.0.1:8610';
const EMULATOR = { port: 9610, endpoint: 'https://127.0.0.1:9610' };
const ACCOUNT = 'arn:aws:states:us-east-1:000000000000';
const ORDERS = `${ACCOUNT}:stateMachine:orders`;
const SHIP = `${ACCOUNT}:stateMachine:ship`;
const CREATED = new Date('2026-11-29T10:00:00Z');

const connected = (): AreaConnection => ({
  engineOrigin: ENGINE,
  result: { kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR } as CheckResult,
});

const ROWS: MachinePage = {
  items: [
    { arn: ORDERS, name: 'orders', type: 'STANDARD', creationDate: CREATED },
    { arn: SHIP, name: 'ship', type: 'EXPRESS' },
  ],
};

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

function renderPage(connection: AreaConnection = connected()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const show = vi.fn();
  const flash: PageFlash = { show, handOver: vi.fn() };
  const resources = vi.fn();
  const view = render(
    <Harness>
      <QueryClientProvider client={client}>
        <PageResourcesContext.Provider value={resources}>
          <PageFlashContext.Provider value={flash}>
            <StateMachineListPage connection={connection} />
          </PageFlashContext.Provider>
        </PageResourcesContext.Provider>
      </QueryClientProvider>
    </Harness>,
  );
  return { ...view, show, resources };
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
    expect(screen.getByText(creationDateText(CREATED))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^State machines/ })).toBeInTheDocument();
    expect(resources).toHaveBeenCalledWith({ word: 'state machines' });
  });

  it('shows loading until the answer, and with no machine says so with Create state machine still there', async () => {
    vi.mocked(listStateMachines).mockResolvedValue({ items: [] });
    renderPage();
    await screen.findByText('No state machines');
    expect(screen.getAllByRole('link', { name: 'Create state machine' })[0]).toHaveAttribute(
      'href',
      '/aws/states/state-machines/create',
    );
  });

  it('shows loading while the list is read', () => {
    vi.mocked(listStateMachines).mockReturnValue(new Promise<MachinePage>(() => undefined));
    renderPage();
    expect(screen.getByText('Loading state machines')).toBeInTheDocument();
  });

  it('goes to the next page with the token the page before gave, back with the earlier one, and refreshes the shown page', async () => {
    vi.mocked(listStateMachines).mockResolvedValueOnce({ ...ROWS, next: 'page-2' });
    vi.mocked(listStateMachines).mockResolvedValue({ items: [{ arn: SHIP, name: 'ship' }] });
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(vi.mocked(listStateMachines).mock.calls.at(-1)?.[1]).toBe('page-2');
    });
    await screen.findByRole('link', { name: 'ship' });

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => {
      expect(vi.mocked(listStateMachines).mock.calls.at(-1)?.[1]).toBeUndefined();
    });

    const before = vi.mocked(listStateMachines).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(vi.mocked(listStateMachines).mock.calls.length).toBeGreaterThan(before);
    });
    expect(vi.mocked(listStateMachines).mock.calls.at(-1)?.[1]).toBeUndefined();
  });

  it.each<[string, RequestFailure, string]>([
    ['501', { kind: 'not-implemented', operation: 'ListStateMachines' }, 'Not implemented by the emulator'],
    [
      'access denied',
      { kind: 'access-denied', operation: 'ListStateMachines', message: 'The role is not allowed.' },
      'Access denied',
    ],
    [
      'an emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'ListStateMachines', message: 'Timed out.' },
      'The emulator did not answer',
    ],
    [
      'another refusal',
      { kind: 'other', operation: 'ListStateMachines', code: 'Boom', message: 'Failed.' },
      'The state machine list could not be read',
    ],
  ])('a read answering %s shows its state with Retry, and no machine', async (_, failure, text) => {
    vi.mocked(listStateMachines).mockRejectedValue(new RequestError(failure));
    renderPage();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'orders' })).not.toBeInTheDocument();
  });

  it('Delete is disabled with no row selected', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    renderPage();
    await screen.findByRole('link', { name: 'orders' });
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('deletes the selected machine once its name is typed: the dialog closes, the flash says so, and the list reads again', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockResolvedValue(undefined);
    const { show } = renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete state machine orders?' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'orders' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(show).toHaveBeenCalledWith([{ type: 'success', content: 'State machine orders deleted.' }]);
    });
    expect(deleteStateMachine).toHaveBeenCalledWith(ENGINE, ORDERS, expect.any(AbortSignal));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(listStateMachines).toHaveBeenCalledTimes(2);
    });
  });

  it('a refusal of the delete keeps the dialog open with the emulator reason and shows no flash', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DeleteStateMachine', code: 'Busy', message: 'Still busy.' }),
    );
    const { show } = renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete state machine orders?' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'orders' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/Still busy\./)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Delete state machine orders?' })).toBeInTheDocument();
    expect(show).not.toHaveBeenCalled();
  });

  it('a 501 on the delete is shown in the dialog, and opening the dialog again keeps the action disabled', async () => {
    vi.mocked(listStateMachines).mockResolvedValue(ROWS);
    vi.mocked(deleteStateMachine).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DeleteStateMachine' }),
    );
    renderPage();
    await screen.findByRole('link', { name: 'orders' });

    fireEvent.click(screen.getByRole('radio', { name: 'orders' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    let dialog = await screen.findByRole('dialog', { name: 'Delete state machine orders?' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'orders' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    dialog = await screen.findByRole('dialog', { name: 'Delete state machine orders?' });
    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(deleteStateMachine).toHaveBeenCalledTimes(1);
  });
});
