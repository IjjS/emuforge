import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation, type InitialEntry } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../definition-api';
import * as changes from '../definition-change-api';
import { ECS_KEYS } from '../queries';

// S8 rendered inside the area's layout, with the calls of `definition-api.ts` answered by the case
// (`definition-api.test.ts` proves the calls against a fake engine).

vi.mock('../definition-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../definition-api')>();
  return { ...real, listFamilies: vi.fn(), listRevisions: vi.fn(), getRevision: vi.fn() };
});
vi.mock('../definition-change-api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../definition-change-api')>();
  return { ...real, deregisterRevision: vi.fn(), deleteRevisions: vi.fn() };
});

// TanStack Query hands its notifications to React on a 0 ms timer; here it notifies in a microtask, so `settled()`
// below comes after every notification by order alone.
notifyManager.setScheduler((callback) => queueMicrotask(callback));

// ---------------------------------------------------------------------------------------------------------------
// The area as Studio's frame renders it.

class Connection {
  value: AreaConnection = { result: undefined, engineOrigin: undefined };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = () => this.value;
}

const EMULATOR = { port: 9312, endpoint: 'https://127.0.0.1:9312' };
const connectedResult = (): CheckResult => ({ kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR });

let connection: Connection;
const ENGINE = 'http://127.0.0.1:8312';

function AreaWithStudioProps() {
  const { pathname } = useLocation();
  const [seen, setSeen] = useState({ pathname, changes: 0 });
  const current = useSyncExternalStore(connection.subscribe, connection.get);
  let changes = seen.changes;
  if (seen.pathname !== pathname) {
    changes += 1;
    setSeen({ pathname, changes });
  }
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={changes}
      connection={current}
    />
  );
}

function matchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  } as unknown as MediaQueryList;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('matchMedia', matchMedia);
  connection = new Connection();
  connection.value = { result: connectedResult(), engineOrigin: ENGINE };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(entry: InitialEntry, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
// Revisions and readers.

const row = (revision: number, family = 'web'): api.RevisionRow => ({
  value: `${family}:${String(revision)}`,
  family,
  revision,
});

/**
 * `listRevisions` answering each request from `pages`, by its status and its token (`ACTIVE|` for the first page);
 * a read of `maxResults` 1 answers the first row of that status's first page.
 */
function answer(pages: Record<string, api.DefinitionPage<api.RevisionRow>>) {
  vi.mocked(api.listRevisions).mockImplementation((_endpoint, _family, status, token, _signal, maxResults) => {
    const page = pages[`${status}|${token ?? ''}`] ?? { items: [] };
    return Promise.resolve(maxResults === 1 ? { items: page.items.slice(0, 1) } : page);
  });
}

const calls = () => vi.mocked(api.listRevisions).mock.calls;
const pageCalls = () => calls().filter((call) => call[5] === undefined);
const newestCalls = () => calls().filter((call) => call[5] === 1);

const PAGE = createWrapper(document.body);

function table() {
  const found = PAGE.findTable();
  expect(found).not.toBeNull();
  return found as NonNullable<typeof found>;
}

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

function rows(): string[] {
  return (table().findRows() ?? []).map((tableRow) => text(tableRow.getElement()));
}

async function expectRows(expected: string[]) {
  await waitFor(() => {
    expect(rows()).toEqual(expected);
  });
}

const PATH = '/aws/ecs/task-definitions/family/web';

function register(): HTMLElement {
  const found = [...document.querySelectorAll('a, button')].filter((element) =>
    text(element).startsWith('Register new revision'),
  );
  expect(found).toHaveLength(1);
  return found[0] as HTMLElement;
}

function chooseStatus(value: string) {
  const select = table().findFilterSlot()?.findSelect();
  expect(select).not.toBeNull();
  select?.openDropdown();
  select?.selectOptionByValue(value);
}

function checkbox(index: number) {
  const input = table().findRowSelectionArea(index)?.findCheckbox()?.findNativeInput().getElement();
  if (input === undefined) throw new Error(`No checkbox for revision row ${index}`);
  return input;
}

function action(name: 'Deregister' | 'Delete') {
  return within(table().getElement()).getByRole('button', { name });
}

async function confirmDeregister() {
  fireEvent.click(action('Deregister'));
  const dialog = await screen.findByRole('dialog', { name: 'Deregister 2 revisions?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deregister' }));
}

async function confirmDelete() {
  fireEvent.click(action('Delete'));
  const dialog = await screen.findByRole('dialog', { name: 'Delete 2 revisions?' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'To confirm, type “delete” in the field.' }), {
    target: { value: 'delete' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  return dialog;
}

function expectFlash(type: 'success' | 'error', ...messages: string[]) {
  const items = PAGE.findFlashbar()?.findItemsByType(type) ?? [];
  expect(items).toHaveLength(1);
  for (const message of messages) {
    expect(items[0]?.getElement()).toHaveTextContent(message);
  }
}

// ---------------------------------------------------------------------------------------------------------------

describe("a family's page", () => {
  it('revisions read → newest first, each a link to its page', async () => {
    answer({ 'ACTIVE|': { items: [row(3), row(2)] } });
    const router = open(PATH);
    await expectRows(['web:3', 'web:2']);
    expect(pageCalls()[0]?.slice(1, 4)).toEqual(['web', 'ACTIVE', undefined]);
    expect(screen.getByRole('heading', { level: 1, name: 'web' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'web:3' });
    expect(link).toHaveAttribute('href', '/aws/ecs/task-definitions/family/web/revision/3');
    fireEvent.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ecs/task-definitions/family/web/revision/3');
    });
  });

  it('starts with inactive revisions when opened from the inactive families list', async () => {
    answer({ 'INACTIVE|': { items: [row(1)] } });
    open({ pathname: PATH, state: { revisionStatus: 'INACTIVE' } });
    await expectRows(['web:1']);
    expect(pageCalls().map((call) => call.slice(1, 4))).toEqual([['web', 'INACTIVE', undefined]]);
    const select = table().findFilterSlot()?.findSelect();
    expect(select?.findTrigger().getElement()).toHaveTextContent('Inactive');
    expect(action('Delete')).toBeInTheDocument();
  });

  it('"Inactive" chosen by value → read with status INACTIVE; empty → "No inactive revisions"', async () => {
    answer({ 'ACTIVE|': { items: [row(2)] } });
    open(PATH);
    await expectRows(['web:2']);
    chooseStatus('INACTIVE');
    await waitFor(() => {
      expect(pageCalls().at(-1)?.slice(1, 4)).toEqual(['web', 'INACTIVE', undefined]);
    });
    expect(await screen.findByText('No inactive revisions')).toBeInTheDocument();
  });

  it('"Active" empty while an inactive revision exists → "No active revisions"', async () => {
    answer({ 'INACTIVE|': { items: [row(1)] } });
    open(PATH);
    expect(await screen.findByText('No active revisions')).toBeInTheDocument();
    expect(newestCalls().map((call) => call[2])).toContain('INACTIVE');
    expect(screen.queryByRole('heading', { name: 'No revisions of web' })).not.toBeInTheDocument();
  });

  it('"Refresh" → the current page is read again, with its token', async () => {
    answer({ 'ACTIVE|': { items: [row(3)], nextToken: 'tok-2' }, 'ACTIVE|tok-2': { items: [row(2)] } });
    open(PATH);
    await expectRows(['web:3']);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows(['web:2']);
    const before = pageCalls().length;
    answer({ 'ACTIVE|': { items: [row(3)], nextToken: 'tok-2' }, 'ACTIVE|tok-2': { items: [row(2), row(1)] } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await expectRows(['web:2', 'web:1']);
    expect(pageCalls().length).toBe(before + 1);
    expect(pageCalls().at(-1)?.slice(1, 4)).toEqual(['web', 'ACTIVE', 'tok-2']);
  });

  it('"Register new revision" → the register address with from the newest active revision; none → unavailable with its reason', async () => {
    answer({ 'ACTIVE|': { items: [row(3), row(2)] } });
    const router = open(PATH);
    await expectRows(['web:3', 'web:2']);
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A3');
    });
    fireEvent.click(register());
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ecs/task-definitions/register');
    });
    expect(router.state.location.search).toBe('?from=web%3A3');
  });

  it('no active revision → "Register new revision" unavailable with "The family has no active revision."', async () => {
    answer({ 'INACTIVE|': { items: [row(1)] } });
    open(PATH);
    expect(await screen.findByText('No active revisions')).toBeInTheDocument();
    const button = register();
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toHaveAttribute('href');
    // The reason is the button's own description, which its tooltip shows.
    expect(text(button)).toContain('The family has no active revision.');
  });

  it('no revision of either status → "No revisions of {family}" with a link to the list', async () => {
    answer({});
    const router = open(PATH);
    const heading = await screen.findByRole('heading', { name: 'No revisions of web' });
    expect(
      screen.getByText('The local emulator lists no active or inactive revision of this family.'),
    ).toBeInTheDocument();
    const state = heading.parentElement?.parentElement as HTMLElement;
    fireEvent.click(within(state).getByRole('link', { name: 'Task definitions' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/ecs/task-definitions');
    });
  });

  it('"Inactive" shown, and a later page of "Active" shown → from the newest active revision, read by itself with maxResults 1', async () => {
    answer({
      'ACTIVE|': { items: [row(5), row(4)], nextToken: 'tok-2' },
      'ACTIVE|tok-2': { items: [row(3)] },
      'INACTIVE|': { items: [row(1)] },
    });
    open(PATH);
    await expectRows(['web:5', 'web:4']);
    expect(newestCalls()).toHaveLength(0);

    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows(['web:3']);
    await waitFor(() => {
      expect(newestCalls().at(-1)?.slice(1, 4)).toEqual(['web', 'ACTIVE', undefined]);
    });
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A5');
    });

    chooseStatus('INACTIVE');
    await expectRows(['web:1']);
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A5');
    });
    expect(newestCalls().every((call) => call[2] === 'ACTIVE')).toBe(true);
  });

  it('the Status select keeps its own width, in a horizontal row, not stretched across the container', async () => {
    answer({ 'ACTIVE|': { items: [row(1)] } });
    open(PATH);
    await expectRows(['web:1']);
    const filterRow = table().findFilterSlot()?.findSpaceBetween();
    expect(filterRow).not.toBeNull();
    expect(createWrapper(filterRow?.getElement()).findSelect()).not.toBeNull();
  });

  it('the page names "task definitions" to the frame', async () => {
    answer({ 'ACTIVE|': { items: [row(1)] } });
    open(PATH);
    expect(await screen.findByText('These task definitions are in your local emulator')).toBeInTheDocument();
  });

  it("a failed read → the area's failure state with a retry", async () => {
    vi.mocked(api.listRevisions).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'ListTaskDefinitions', code: 'InternalError', message: 'broke' }),
    );
    open(PATH);
    const slot = () => table().findEmptySlot()?.getElement() as HTMLElement;
    await waitFor(() => {
      expect(slot().textContent).toMatch(/InternalError.*broke/);
    });
    answer({ 'ACTIVE|': { items: [row(1)] } });
    fireEvent.click(within(slot()).getByRole('button', { name: 'Retry' }));
    await expectRows(['web:1']);
  });
});

describe('revision selection and actions', () => {
  it('allows selection of each active revision and enables Deregister with one chosen', async () => {
    answer({ 'ACTIVE|': { items: [row(5), row(3)] } });
    open(PATH);
    await expectRows(['web:5', 'web:3']);
    const button = action('Deregister');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Choose one or more revisions.');
    fireEvent.click(checkbox(1));
    expect(checkbox(1)).toBeChecked();
    expect(button).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(checkbox(2));
    expect(checkbox(2)).toBeChecked();
  });

  it('offers Delete for one through ten inactive revisions and gives the reason at eleven', async () => {
    const inactive = Array.from({ length: 11 }, (_, index) => row(11 - index));
    answer({ 'ACTIVE|': { items: [row(12)] }, 'INACTIVE|': { items: inactive } });
    open(PATH);
    await expectRows(['web:12']);
    chooseStatus('INACTIVE');
    await expectRows(inactive.map(({ value }) => value));
    expect(screen.queryByRole('button', { name: 'Deregister' })).not.toBeInTheDocument();
    const button = action('Delete');
    expect(button).toHaveAccessibleDescription('Choose one or more revisions.');
    for (let index = 1; index <= 10; index += 1) {
      fireEvent.click(checkbox(index));
      expect(button).not.toHaveAttribute('aria-disabled', 'true');
    }
    fireEvent.click(checkbox(11));
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Choose at most 10 revisions to delete at once.');
  });

  it('clears the selection on a page change, a refresh and a status change', async () => {
    answer({
      'ACTIVE|': { items: [row(5)], nextToken: 'next' },
      'ACTIVE|next': { items: [row(3)] },
      'INACTIVE|': { items: [row(2)] },
    });
    open(PATH);
    await expectRows(['web:5']);
    fireEvent.click(checkbox(1));
    fireEvent.click(screen.getByRole('button', { name: 'Next page of revisions' }));
    await expectRows(['web:3']);
    expect(checkbox(1)).not.toBeChecked();
    fireEvent.click(checkbox(1));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await expectRows(['web:3']);
    expect(checkbox(1)).not.toBeChecked();
    fireEvent.click(checkbox(1));
    chooseStatus('INACTIVE');
    await expectRows(['web:2']);
    expect(checkbox(1)).not.toBeChecked();
    chooseStatus('ACTIVE');
    await expectRows(['web:5']);
    expect(checkbox(1)).not.toBeChecked();
  });

  it('deregisters in table order and rereads the current page and the newest active revision', async () => {
    answer({
      'ACTIVE|': { items: [row(6)], nextToken: 'next' },
      'ACTIVE|next': { items: [row(5), row(3), row(2)] },
    });
    vi.mocked(changes.deregisterRevision)
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => {
        answer({
          'ACTIVE|': { items: [row(7)], nextToken: 'next' },
          'ACTIVE|next': { items: [row(2)] },
        });
        return Promise.resolve();
      });
    open(PATH);
    await expectRows(['web:6']);
    fireEvent.click(screen.getByRole('button', { name: 'Next page of revisions' }));
    await expectRows(['web:5', 'web:3', 'web:2']);
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A6');
    });
    fireEvent.click(checkbox(2));
    fireEvent.click(checkbox(1));
    await confirmDeregister();

    await expectRows(['web:2']);
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A7');
    });
    expect(vi.mocked(changes.deregisterRevision).mock.calls.map((call) => call.slice(0, 3))).toEqual([
      [ENGINE, 'web', 5],
      [ENGINE, 'web', 3],
    ]);
    expect(checkbox(1)).not.toBeChecked();
    expect(action('Deregister')).toHaveAttribute('aria-disabled', 'true');
    expectFlash('success', '2 revisions deregistered.');
  });

  it('shows both outcomes when one deregister request is refused', async () => {
    answer({ 'ACTIVE|': { items: [row(5), row(3)] } });
    vi.mocked(changes.deregisterRevision)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new RequestError({
          kind: 'other',
          operation: 'DeregisterTaskDefinition',
          code: 'ClientException',
          message: 'Unable to describe task definition.',
        }),
      );
    open(PATH);
    await expectRows(['web:5', 'web:3']);
    fireEvent.click(checkbox(1));
    fireEvent.click(checkbox(2));
    await confirmDeregister();
    await waitFor(() => {
      expectFlash('success', 'Revision web:5 deregistered.');
      expectFlash(
        'error',
        'Revision web:3 could not be deregistered.',
        'ClientException',
        'Unable to describe task definition.',
      );
    });
  });

  async function chooseInactiveRows() {
    chooseStatus('INACTIVE');
    await expectRows(['web:2', 'web:1']);
    fireEvent.click(checkbox(1));
    fireEvent.click(checkbox(2));
  }

  it('deletes both chosen revisions in one request and shows the per-entry failure reason', async () => {
    answer({ 'ACTIVE|': { items: [row(3)] }, 'INACTIVE|': { items: [row(2), row(1)] } });
    const reason =
      'The specified task definition is still in ACTIVE status. Please deregister the target and try again.';
    vi.mocked(changes.deleteRevisions).mockImplementationOnce(() => {
      answer({ 'ACTIVE|': { items: [row(3)] }, 'INACTIVE|': { items: [row(1)] } });
      return Promise.resolve({ deleted: ['web:2'], failures: [{ value: 'web:1', reason }] });
    });
    open(PATH);
    await expectRows(['web:3']);
    await chooseInactiveRows();
    await confirmDelete();
    await expectRows(['web:1']);
    expect(changes.deleteRevisions).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      ['web:2', 'web:1'],
      expect.any(AbortSignal),
    );
    expectFlash('success', 'Deletion of revision web:2 requested.');
    expectFlash('error', 'Revision web:1 could not be deleted.', reason);
    expect(checkbox(1)).not.toBeChecked();
  });

  it('clears the selection and rereads both lists even when the delete request is refused', async () => {
    answer({ 'ACTIVE|': { items: [row(3)] }, 'INACTIVE|': { items: [row(2), row(1)] } });
    vi.mocked(changes.deleteRevisions).mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'DeleteTaskDefinitions',
        code: 'ClientException',
        message: 'Refused.',
      }),
    );
    open(PATH);
    await expectRows(['web:3']);
    await chooseInactiveRows();
    await waitFor(() => {
      expect(register()).toHaveAttribute('href', '/aws/ecs/task-definitions/register?from=web%3A3');
    });
    const before = calls().length;
    await confirmDelete();
    await waitFor(() => {
      expectFlash(
        'error',
        '2 revisions could not be deleted.',
        'web:2: ClientException: Refused.',
        'web:1: ClientException: Refused.',
      );
      expect(
        calls()
          .slice(before)
          .map((call) => [call[2], call[5]]),
      ).toEqual(
        expect.arrayContaining([
          ['INACTIVE', undefined],
          ['ACTIVE', 1],
        ]),
      );
    });
    await expectRows(['web:2', 'web:1']);
    expect(checkbox(1)).not.toBeChecked();
    expect(checkbox(2)).not.toBeChecked();
  });

  it('shows the delete flash above not found when the lists update before the delete answer', async () => {
    answer({ 'INACTIVE|': { items: [row(2), row(1)] } });
    let finishDelete: (outcome: changes.DeleteOutcome) => void = () => {};
    vi.mocked(changes.deleteRevisions).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishDelete = resolve;
        }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    open(PATH, client);
    await screen.findByText('No active revisions');
    await chooseInactiveRows();
    const dialog = await confirmDelete();
    expect(changes.deleteRevisions).toHaveBeenCalledOnce();

    answer({});
    await act(async () => {
      await client.invalidateQueries({ queryKey: ECS_KEYS.familyRevisions('web') });
    });
    await screen.findByRole('heading', { name: 'No revisions of web' });
    expect(screen.queryByRole('heading', { name: 'Revisions' })).not.toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    await act(async () => {
      finishDelete({ deleted: ['web:2', 'web:1'], failures: [] });
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expectFlash('success', 'Deletion of 2 revisions requested.');
      const state = screen.getByRole('heading', { name: 'No revisions of web' });
      const bar = PAGE.findFlashbar()?.getElement();
      expect(bar?.compareDocumentPosition(state)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });
});
