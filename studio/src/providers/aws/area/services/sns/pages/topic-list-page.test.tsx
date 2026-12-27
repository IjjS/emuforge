import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

// S1 rendered inside the area's layout, as Studio's frame renders the area, with the calls of `api.ts` answered by
// the case (`api.test.ts` proves the calls against a fake engine).

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return { ...real, listTopics: vi.fn(), deleteTopic: vi.fn(), getTopic: vi.fn(), listSubscriptions: vi.fn() };
});

const ACCOUNT = 'arn:aws:sns:us-east-1:000000000000';
const arnOf = (name: string) => `${ACCOUNT}:${name}`;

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

  set(result: CheckResult | undefined) {
    this.value = { ...this.value, result };
    act(() => {
      for (const listener of this.listeners) {
        listener();
      }
    });
  }
}

const EMULATOR = { port: 9309, endpoint: 'https://127.0.0.1:9309' };
const connectedResult = (): CheckResult => ({ kind: 'connected', checkedAt: Date.now(), emulator: EMULATOR });
const notStartedResult = (): CheckResult => ({
  kind: 'emulator-unreachable',
  checkedAt: Date.now(),
  emulator: EMULATOR,
  reason: 'not_started',
  message: '',
});

let connection: Connection;
const ENGINE = 'http://127.0.0.1:8309';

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

function open(path = '/aws/sns/topics') {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** `listTopics` answers each page from `pages`, by token. */
function holdTopics(pages: Record<string, api.TopicPage>) {
  vi.mocked(api.listTopics).mockImplementation((_, token) => Promise.resolve(pages[token ?? ''] ?? { arns: [] }));
}

// ---------------------------------------------------------------------------------------------------------------
// Readers.

const PAGE = createWrapper(document.body);

function table() {
  const found = PAGE.findTable();
  expect(found).not.toBeNull();
  return found as NonNullable<typeof found>;
}

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

function rows(): string[][] {
  return (table().findRows() ?? []).map((row) =>
    [...row.getElement().querySelectorAll('td, th')]
      .filter((cell) => !/selection-control/.test(cell.className) && cell.querySelector('input') === null)
      .map(text),
  );
}

function action(name: 'Refresh' | 'Copy ARN' | 'Delete'): HTMLElement {
  const index = { Refresh: 0, 'Copy ARN': 1, Delete: 2 }[name];
  const control = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[index]?.getElement();
  if (!control) {
    throw new Error(`Topic list action ${name} is missing`);
  }
  expect(control).toHaveAccessibleName(name);
  return control;
}

/** A disabled button's reason, as Cloudscape names it to assistive technology. */
function disabledReason(element: HTMLElement): string {
  const ids = (element.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '');
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

function select(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
}

async function expectRows(expected: string[][]) {
  await waitFor(() => {
    expect(rows()).toEqual(expected);
  });
}

// ---------------------------------------------------------------------------------------------------------------

describe('the topics list', () => {
  it('a row per topic with name, type and ARN; the name links to the topic’s page; the notice names "topics"', async () => {
    holdTopics({ '': { arns: [arnOf('orders'), arnOf('jobs.fifo')] } });
    const router = open('/aws/sns/topics');
    await expectRows([
      ['orders', 'Standard', arnOf('orders')],
      ['jobs.fifo', 'FIFO', arnOf('jobs.fifo')],
    ]);
    expect(screen.getByRole('heading', { level: 1, name: /Topics/ })).toBeInTheDocument();
    expect(
      screen.getByText("A topic's page shows who is subscribed and whether a notification can reach them."),
    ).toBeInTheDocument();
    expect(screen.getByText('These topics are in your local emulator')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'orders' });
    expect(link).toHaveAttribute('href', `/aws/sns/topics/topic/${encodeURIComponent(arnOf('orders'))}`);
    fireEvent.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/aws/sns/topics/topic/${encodeURIComponent(arnOf('orders'))}`);
    });
  });

  it('no topics → "No topics" with "Create topic", which leads to the create address', async () => {
    holdTopics({});
    const router = open();
    await waitFor(() => {
      expect(screen.getByText('No topics')).toBeInTheDocument();
    });
    expect(screen.getByText('The emulator holds no topic yet.')).toBeInTheDocument();
    const create = within(table().findEmptySlot()?.getElement() as HTMLElement).getByRole('link', {
      name: 'Create topic',
    });
    fireEvent.click(create);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sns/topics/create');
    });
  });

  it('the next page asks with the token', async () => {
    holdTopics({ '': { arns: [arnOf('a')], nextToken: '100' }, '100': { arns: [arnOf('b')] } });
    open();
    await expectRows([['a', 'Standard', arnOf('a')]]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([['b', 'Standard', arnOf('b')]]);
    expect(vi.mocked(api.listTopics).mock.calls.at(-1)?.[1]).toBe('100');
  });

  it('while loading → "Loading topics"', async () => {
    vi.mocked(api.listTopics).mockImplementation(() => new Promise(() => undefined));
    open();
    await waitFor(() => {
      expect(screen.getByText('Loading topics')).toBeInTheDocument();
    });
  });

  const failures: [string, RequestFailure, RegExp, boolean?][] = [
    ['access denied', { kind: 'access-denied', operation: 'ListTopics', message: 'no' }, /Access denied/],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'ListTopics', message: 'timed out' },
      /The emulator did not answer/,
    ],
    ['the engine not answering', { kind: 'engine-did-not-answer', operation: 'ListTopics' }, /did not answer/],
    [
      'another code and message',
      { kind: 'other', operation: 'ListTopics', code: 'InternalError', message: 'broke' },
      /InternalError/,
    ],
    ['not connected', { kind: 'other', operation: 'ListTopics', code: 'X' }, /Not started on port/, true],
  ];
  for (const [kind, failure, shown, down] of failures) {
    it(`a failed read, ${kind} → its state with "Retry", which reads again`, async () => {
      if (down === true) {
        connection.value = { result: notStartedResult(), engineOrigin: ENGINE };
      }
      vi.mocked(api.listTopics).mockRejectedValue(new RequestError(failure));
      open();
      const slot = () => table().findEmptySlot()?.getElement() as HTMLElement;
      await waitFor(() => {
        expect(slot().textContent).toMatch(shown);
      });
      const calls = vi.mocked(api.listTopics).mock.calls.length;
      holdTopics({ '': { arns: [arnOf('back')] } });
      fireEvent.click(within(slot()).getByRole('button', { name: 'Retry' }));
      await expectRows([['back', 'Standard', arnOf('back')]]);
      expect(vi.mocked(api.listTopics).mock.calls.length).toBe(calls + 1);
    });
  }

  it('a failed read is read again once the connection comes back', async () => {
    vi.mocked(api.listTopics).mockRejectedValue(
      new RequestError({ kind: 'engine-did-not-answer', operation: 'ListTopics' }),
    );
    open();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
    holdTopics({});
    connection.set(notStartedResult());
    connection.set(connectedResult());
    await waitFor(() => {
      expect(screen.getByText('No topics')).toBeInTheDocument();
    });
  });

  it('no row selected → "Copy ARN" and "Delete" unavailable; selected, "Copy ARN" → the clipboard and "ARN copied"', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    holdTopics({ '': { arns: [arnOf('orders')] } });
    open();
    await expectRows([['orders', 'Standard', arnOf('orders')]]);
    expect(isDisabled(action('Copy ARN'))).toBe(true);
    expect(isDisabled(action('Delete'))).toBe(true);
    select('orders');
    expect(isDisabled(action('Delete'))).toBe(false);
    fireEvent.click(action('Copy ARN'));
    await waitFor(() => {
      expect(within(table().getElement()).getByText('ARN copied')).toBeInTheDocument();
    });
    expect(writeText).toHaveBeenCalledWith(arnOf('orders'));
    expect(api.deleteTopic).not.toHaveBeenCalled();
  });

  it('"Delete", the word typed, "Delete" → deleted and "Deleted topic {name}"', async () => {
    let arns = [arnOf('orders'), arnOf('keep')];
    vi.mocked(api.listTopics).mockImplementation(() => Promise.resolve({ arns }));
    vi.mocked(api.deleteTopic).mockImplementation((_, arn) => {
      arns = arns.filter((item) => item !== arn);
      return Promise.resolve();
    });
    open();
    await expectRows([
      ['orders', 'Standard', arnOf('orders')],
      ['keep', 'Standard', arnOf('keep')],
    ]);
    select('orders');
    fireEvent.click(action('Delete'));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Delete' });
    expect(isDisabled(confirm)).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(screen.getByText('Deleted topic orders')).toBeInTheDocument();
    });
    expect(vi.mocked(api.deleteTopic).mock.calls[0]?.[1]).toBe(arnOf('orders'));
    await expectRows([['keep', 'Standard', arnOf('keep')]]);
  });

  it('the last row of page 2 deleted → the first page is read and shown, never "No topics"', async () => {
    let second = [arnOf('b')];
    vi.mocked(api.listTopics).mockImplementation((_, token) =>
      Promise.resolve(token === '100' ? { arns: second } : { arns: [arnOf('a')], nextToken: '100' }),
    );
    vi.mocked(api.deleteTopic).mockImplementation(() => {
      second = [];
      return Promise.resolve();
    });
    open();
    await expectRows([['a', 'Standard', arnOf('a')]]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([['b', 'Standard', arnOf('b')]]);
    select('b');
    fireEvent.click(action('Delete'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByText('Deleted topic b')).toBeInTheDocument();
    });
    await expectRows([['a', 'Standard', arnOf('a')]]);
    expect(vi.mocked(api.listTopics).mock.calls.at(-1)?.[1]).toBeUndefined();
    expect(table().findPagination()?.findCurrentPage().getElement().textContent).toBe('1');
    expect(screen.queryByText('No topics')).not.toBeInTheDocument();
  });

  it('"Refresh" of a page 2 now empty → the first page is read and shown, never "No topics"', async () => {
    let second = [arnOf('b')];
    vi.mocked(api.listTopics).mockImplementation((_, token) =>
      Promise.resolve(token === '100' ? { arns: second } : { arns: [arnOf('a')], nextToken: '100' }),
    );
    open();
    await expectRows([['a', 'Standard', arnOf('a')]]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([['b', 'Standard', arnOf('b')]]);
    second = [];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await expectRows([['a', 'Standard', arnOf('a')]]);
    expect(vi.mocked(api.listTopics).mock.calls.at(-1)?.[1]).toBeUndefined();
    expect(table().findPagination()?.findCurrentPage().getElement().textContent).toBe('1');
    expect(screen.queryByText('No topics')).not.toBeInTheDocument();
  });

  it('a failed delete → the failure in the Flashbar and the row stays', async () => {
    holdTopics({ '': { arns: [arnOf('orders')] } });
    vi.mocked(api.deleteTopic).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'DeleteTopic', code: 'InternalError', message: 'it broke' }),
    );
    open();
    await expectRows([['orders', 'Standard', arnOf('orders')]]);
    select('orders');
    fireEvent.click(action('Delete'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(screen.getByText('Delete topic orders failed')).toBeInTheDocument();
    });
    expect(screen.getByText('InternalError')).toBeInTheDocument();
    expect(rows()).toEqual([['orders', 'Standard', arnOf('orders')]]);
  });

  // Issue 546, R4.

  /** Page 1 holds `a` and `b` and continues; page 2 answers what `second` answers. */
  function holdTwoPages(second: () => Promise<api.TopicPage>) {
    vi.mocked(api.listTopics).mockImplementation((_, token) =>
      token === '100' ? second() : Promise.resolve({ arns: [arnOf('a'), arnOf('b')], nextToken: '100' }),
    );
  }

  const row = (name: string) => [name, 'Standard', arnOf(name)];
  const tokens = () => vi.mocked(api.listTopics).mock.calls.map((call) => call[1]);
  const selectedNames = () =>
    (table().findSelectedRows() ?? []).map((each) => text(each.findAll('a')[0]?.getElement() as Element));
  const note = () => text(table().find('[data-testid="topic-list-note"]')?.getElement() as Element);

  async function goToSecondPage(expected: string[][]) {
    await expectRows([row('a'), row('b')]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows(expected);
  }

  async function confirmDelete() {
    fireEvent.click(action('Delete'));
    const dialog = await waitFor(() => {
      const modal = PAGE.findModal();
      expect(modal?.getElement()).toBeVisible();
      return modal;
    });
    fireEvent.change(dialog?.findContent().findInput()?.findNativeInput().getElement() as HTMLElement, {
      target: { value: 'delete' },
    });
    const confirm = dialog?.findFooter()?.findAllButtons()[1];
    expect(confirm?.getElement()).toHaveTextContent('Delete');
    confirm?.click();
  }

  const flashes = (type: 'success' | 'error' | 'info') =>
    (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.getElement()));
  /** What stands in place of the rows: "No topics", or why they could not be read. */
  const emptyText = () => text(table().findEmptySlot()?.getElement() ?? document.createElement('div'));
  const notes = () =>
    (table().findFilterSlot()?.findAllStatusIndicators() ?? []).map((each) => text(each.getElement()));

  function hold<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((complete, refuse) => {
      resolve = complete;
      reject = refuse;
    });
    return { promise, resolve, reject };
  }

  const broke = (operation: string) =>
    new RequestError({ kind: 'other', operation, code: 'InternalError', message: 'it broke' });

  it('a single page → its count; a page of several, the last one included → "{n} on this page"', async () => {
    const counter = () => text(table().findHeaderSlot()?.findHeader()?.findCounter()?.getElement() as Element);
    holdTopics({ '': { arns: [arnOf('a')] } });
    open();
    await expectRows([row('a')]);
    expect(counter()).toBe('(1)');
    holdTwoPages(() => Promise.resolve({ arns: [arnOf('c')] }));
    fireEvent.click(action('Refresh'));
    await expectRows([row('a'), row('b')]);
    expect(counter()).toBe('2 on this page');
    await goToSecondPage([row('c')]);
    expect(counter()).toBe('1 on this page');
  });

  it('"Refresh" of a selected later page → its token, its rows and selection stay while it is read; the ARN stays selected in another order and goes when absent', async () => {
    let second: Promise<api.TopicPage> = Promise.resolve({ arns: [arnOf('c'), arnOf('d')] });
    holdTwoPages(() => second);
    open();
    await goToSecondPage([row('c'), row('d')]);
    select('d');
    const reordered = hold<api.TopicPage>();
    second = reordered.promise;
    fireEvent.click(action('Refresh'));
    await waitFor(() => {
      expect(tokens()).toEqual([undefined, '100', '100']);
    });
    expect(rows()).toEqual([row('c'), row('d')]);
    expect(selectedNames()).toEqual(['d']);
    expect(isDisabled(action('Refresh'))).toBe(true);
    reordered.resolve({ arns: [arnOf('d'), arnOf('c')] });
    await expectRows([row('d'), row('c')]);
    expect(selectedNames()).toEqual(['d']);
    await waitFor(() => {
      expect(isDisabled(action('Refresh'))).toBe(false);
    });
    second = Promise.resolve({ arns: [arnOf('c')] });
    fireEvent.click(action('Refresh'));
    await expectRows([row('c')]);
    expect(selectedNames()).toEqual([]);
    expect(isDisabled(action('Delete'))).toBe(true);
  });

  it('a refused "Refresh" of a later page → the reason in place of the rows, never "No topics"; "Retry" reads that page', async () => {
    let second: () => Promise<api.TopicPage> = () => Promise.resolve({ arns: [arnOf('c')] });
    holdTwoPages(() => second());
    open();
    await goToSecondPage([row('c')]);
    select('c');
    second = () => Promise.reject(broke('ListTopics'));
    fireEvent.click(action('Refresh'));
    await waitFor(() => {
      expect(emptyText()).toContain('InternalError: it broke');
    });
    expect(rows()).toEqual([]);
    expect(emptyText()).not.toContain('No topics');
    second = () => Promise.resolve({ arns: [arnOf('c')] });
    const retry = table().findEmptySlot()?.findButton();
    expect(retry?.getElement()).toHaveTextContent('Retry');
    retry?.click();
    await expectRows([row('c')]);
    expect(tokens().at(-1)).toBe('100');
    expect(selectedNames()).toEqual(['c']);
  });

  it.each([
    ['taken', () => Promise.resolve(), 'ARN copied'],
    ['refused', () => Promise.reject(new Error('denied')), 'ARN could not be copied'],
  ])('"Copy ARN", the clipboard %s → said once in the table, outside the actions', async (_, answer, said) => {
    const writeText = vi.fn(answer);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    holdTopics({ '': { arns: [arnOf('orders')] } });
    open();
    await expectRows([row('orders')]);
    select('orders');
    const actions = () => table().findHeaderSlot()?.findHeader()?.findActions()?.getElement() as HTMLElement;
    const before = text(actions());
    fireEvent.click(action('Copy ARN'));
    await waitFor(() => {
      expect(note()).toBe(said);
    });
    expect(writeText).toHaveBeenCalledExactlyOnceWith(arnOf('orders'));
    expect(notes()).toEqual([said]);
    expect(table().find('[data-testid="topic-list-note"]')?.getElement()).toHaveAttribute('role', 'status');
    expect(text(actions())).toBe(before);
    expect(isDisabled(action('Copy ARN'))).toBe(false);
    expect(isDisabled(action('Delete'))).toBe(false);
  });

  it('"Delete" confirmed → the selected ARN is sent and focus goes to an enabled control of the list', async () => {
    let arns = [arnOf('orders'), arnOf('keep')];
    vi.mocked(api.listTopics).mockImplementation(() => Promise.resolve({ arns }));
    vi.mocked(api.deleteTopic).mockImplementation(() => {
      arns = [arnOf('keep')];
      return Promise.resolve();
    });
    open();
    await expectRows([row('orders'), row('keep')]);
    select('orders');
    action('Delete').focus();
    await confirmDelete();
    await expectRows([row('keep')]);
    expect(vi.mocked(api.deleteTopic).mock.calls.map((call) => call[1])).toEqual([arnOf('orders')]);
    const focused = document.activeElement as HTMLElement;
    expect(table().getElement()).toContainElement(focused);
    expect(isDisabled(focused)).toBe(false);
    expect(focused).toHaveTextContent('Create topic');
  });

  it.each(['the last row deleted', 'a read that finds it empty'])(
    'a later page emptied by %s → "This page is empty. Showing page 1." once, page 1 read, never "No topics" meanwhile',
    async (how) => {
      let second = [arnOf('c')];
      const first = hold<api.TopicPage>();
      let firstPages = 0;
      vi.mocked(api.listTopics).mockImplementation((_, token) => {
        if (token === '100') {
          return Promise.resolve({ arns: second });
        }
        firstPages += 1;
        return firstPages === 1 ? Promise.resolve({ arns: [arnOf('a'), arnOf('b')], nextToken: '100' }) : first.promise;
      });
      vi.mocked(api.deleteTopic).mockImplementation(() => {
        second = [];
        return Promise.resolve();
      });
      open();
      await goToSecondPage([row('c')]);
      if (how === 'the last row deleted') {
        select('c');
        await confirmDelete();
        await waitFor(() => {
          expect(flashes('success')).toEqual([expect.stringContaining('Deleted topic c')]);
        });
      } else {
        second = [];
        fireEvent.click(action('Refresh'));
      }
      await waitFor(() => {
        expect(note()).toBe('This page is empty. Showing page 1.');
      });
      expect(text(table().findLoadingText()?.getElement() as Element)).toBe('Loading topics');
      expect(table().findEmptySlot()).toBeNull();
      const said = table().find('[data-testid="topic-list-note"]')?.getElement().firstElementChild;
      first.resolve({ arns: [arnOf('a'), arnOf('b')], nextToken: '100' });
      await expectRows([row('a'), row('b')]);
      expect(firstPages).toBe(2);
      expect(notes()).toEqual(['This page is empty. Showing page 1.']);
      // The same element: nothing said it a second time.
      expect(table().find('[data-testid="topic-list-note"]')?.getElement().firstElementChild).toBe(said);
    },
  );

  it.each(['answers', 'fails'])('the first page %s after a deletion → the success stays beside it', async (how) => {
    let deleted = false;
    vi.mocked(api.listTopics).mockImplementation((_, token) => {
      if (token === '100') {
        return Promise.resolve({ arns: deleted ? [] : [arnOf('c')] });
      }
      return deleted && how === 'fails'
        ? Promise.reject(broke('ListTopics'))
        : Promise.resolve({ arns: [arnOf('a'), arnOf('b')], nextToken: '100' });
    });
    vi.mocked(api.deleteTopic).mockImplementation(() => {
      deleted = true;
      return Promise.resolve();
    });
    open();
    await goToSecondPage([row('c')]);
    select('c');
    await confirmDelete();
    if (how === 'fails') {
      await waitFor(() => {
        expect(emptyText()).toContain('InternalError: it broke');
      });
      expect(emptyText()).not.toContain('No topics');
    } else {
      await expectRows([row('a'), row('b')]);
    }
    expect(flashes('success')).toEqual([expect.stringContaining('Deleted topic c')]);
  });

  it('a refused deletion → its reason and no success', async () => {
    holdTopics({ '': { arns: [arnOf('orders')] } });
    vi.mocked(api.deleteTopic).mockRejectedValue(broke('DeleteTopic'));
    open();
    await expectRows([row('orders')]);
    select('orders');
    await confirmDelete();
    await waitFor(() => {
      expect(flashes('error')).toEqual([expect.stringContaining('InternalError: it broke')]);
    });
    expect(flashes('success')).toEqual([]);
    expect(selectedNames()).toEqual(['orders']);
    expect(isDisabled(action('Delete'))).toBe(false);
  });

  const notImplemented = (operation: string) => new RequestError({ kind: 'not-implemented', operation });

  it.each(['the first read', 'a refresh'])(
    '%s answered 501 → the operation named, "Refresh" and "Retry" shown and unavailable, nothing read again',
    async (when) => {
      if (when === 'a refresh') {
        vi.mocked(api.listTopics).mockResolvedValueOnce({ arns: [arnOf('orders')] });
      }
      vi.mocked(api.listTopics).mockRejectedValue(notImplemented('ListTopics'));
      const router = open();
      if (when === 'a refresh') {
        await expectRows([row('orders')]);
        fireEvent.click(action('Refresh'));
      }
      const retry = () => table().findEmptySlot()?.findButton()?.getElement() as HTMLElement;
      const expectUnavailable = async () => {
        await waitFor(() => {
          expect(emptyText()).toContain('Not implemented by the emulator');
        });
        expect(emptyText()).toContain('The emulator answered 501 Not Implemented for ListTopics');
        expect(rows()).toEqual([]);
        expect(retry()).toHaveTextContent('Retry');
        for (const control of [action('Refresh'), retry()]) {
          expect(isDisabled(control)).toBe(true);
          expect(disabledReason(control)).toBe('Not implemented by the emulator: ListTopics.');
          fireEvent.click(control);
        }
      };
      const calls = when === 'a refresh' ? 2 : 1;
      await expectUnavailable();
      connection.set(notStartedResult());
      connection.set(connectedResult());
      await expectUnavailable();
      expect(api.listTopics).toHaveBeenCalledTimes(calls);
      // "Create topic" is another operation.
      const create = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[3];
      expect(create?.getElement()).toHaveTextContent('Create topic');
      expect(isDisabled(create?.getElement() as Element)).toBe(false);
      create?.click();
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/aws/sns/topics/create');
      });
    },
  );

  it('a deletion answered 501 → "Delete" shown and unavailable for every topic, here and on a topic’s page; the list still refreshes', async () => {
    holdTopics({ '': { arns: [arnOf('orders'), arnOf('keep')] } });
    vi.mocked(api.deleteTopic).mockRejectedValue(notImplemented('DeleteTopic'));
    const topic = { arn: arnOf('keep'), fifo: false, contentBasedDeduplication: false, confirmed: 0, pending: 0 };
    vi.mocked(api.getTopic).mockResolvedValue({ found: true, topic });
    vi.mocked(api.listSubscriptions).mockResolvedValue({ subscriptions: [] });
    const router = open();
    await expectRows([row('orders'), row('keep')]);
    select('orders');
    await confirmDelete();
    await waitFor(() => {
      expect(flashes('info')).toEqual([
        expect.stringContaining('The emulator answered 501 Not Implemented for DeleteTopic.'),
      ]);
    });
    const reason = 'Not implemented by the emulator: DeleteTopic.';
    for (const name of ['orders', 'keep']) {
      select(name);
      expect(isDisabled(action('Delete'))).toBe(true);
      expect(disabledReason(action('Delete'))).toBe(reason);
      fireEvent.click(action('Delete'));
      expect(PAGE.findModal()).toBeNull();
    }
    expect(isDisabled(action('Copy ARN'))).toBe(false);
    fireEvent.click(action('Refresh'));
    await waitFor(() => {
      expect(tokens()).toHaveLength(2);
    });
    await expectRows([row('orders'), row('keep')]);

    act(() => {
      void router.navigate(`/aws/sns/topics/topic/${encodeURIComponent(arnOf('keep'))}`);
    });
    const topicActions = () =>
      PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findAllButtons() ?? [];
    await waitFor(() => {
      expect(topicActions()).toHaveLength(2);
    });
    const [refresh, remove] = topicActions().map((each) => each.getElement());
    expect(remove).toHaveTextContent('Delete');
    expect(isDisabled(remove as Element)).toBe(true);
    expect(disabledReason(remove as HTMLElement)).toBe(reason);
    expect(isDisabled(refresh as Element)).toBe(false);
    fireEvent.click(remove as HTMLElement);
    expect(PAGE.findModal()).toBeNull();
    expect(api.deleteTopic).toHaveBeenCalledTimes(1);
  });
});
