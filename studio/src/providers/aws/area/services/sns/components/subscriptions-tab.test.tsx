import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, useSyncExternalStore } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as api from '../api';

// S3's "Subscriptions" tab rendered on the topic's page inside the area's layout, as Studio's frame renders it, with
// the calls of `api.ts` answered by the case (`api.test.ts` proves the calls against a fake engine).

function hold<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    getTopic: vi.fn(),
    getSubscriptionSettings: vi.fn(),
    setSubscriptionSetting: vi.fn(),
    listSubscriptions: vi.fn(),
    readDelivery: vi.fn(),
    allowDelivery: vi.fn(),
    unsubscribe: vi.fn(),
    confirmSubscription: vi.fn(),
  };
});

const TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:orders';
const queueArn = (name: string) => `arn:aws:sqs:us-east-1:000000000000:${name}`;
const functionArn = (name: string) => `arn:aws:lambda:us-east-1:000000000000:function:${name}`;
const subscriptionArn = (id: string) => `${TOPIC_ARN}:${id}`;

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
  vi.mocked(api.getTopic).mockResolvedValue({
    found: true,
    topic: { arn: TOPIC_ARN, fifo: false, contentBasedDeduplication: false, confirmed: 1, pending: 0 },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function open() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Studio&apos;s Home</p> },
      { path: '/aws/*', element: <AreaWithStudioProps /> },
    ],
    { initialEntries: [`/aws/sns/topics/topic/${encodeURIComponent(TOPIC_ARN)}`] },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const sqs = (name: string, id = name): api.Subscription => ({
  arn: subscriptionArn(id),
  protocol: 'sqs',
  endpoint: queueArn(name),
  pending: false,
});
const lambda = (name: string): api.Subscription => ({
  arn: subscriptionArn(name),
  protocol: 'lambda',
  endpoint: functionArn(name),
  pending: false,
});
const email = (address: string): api.Subscription => ({
  arn: api.PENDING_CONFIRMATION,
  protocol: 'email',
  endpoint: address,
  pending: true,
});

/** `listSubscriptions` answers each page from `pages`, by token. */
function holdSubscriptions(pages: Record<string, api.SubscriptionPage>) {
  vi.mocked(api.listSubscriptions).mockImplementation((_, __, token) =>
    Promise.resolve(pages[token ?? ''] ?? { subscriptions: [] }),
  );
}

/** `readDelivery` answers by the endpoint, from `deliveries` (by the endpoint's ARN). */
function holdDeliveries(deliveries: Record<string, api.Delivery>) {
  vi.mocked(api.readDelivery).mockImplementation((_, target) =>
    Promise.resolve(deliveries[target.endpoint] ?? { kind: 'none' }),
  );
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

function action(name: 'Subscription settings' | 'Allow delivery' | 'Delete') {
  const index = { 'Subscription settings': 0, 'Allow delivery': 1, Delete: 2 }[name];
  const control = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[index]?.getElement();
  if (!control) {
    throw new Error(`Subscription action ${index} is missing`);
  }
  expect(control).toHaveTextContent(name);
  return control;
}

function isDisabled(element: Element): boolean {
  return (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';
}

/** A disabled button's reason, as Cloudscape names it to assistive technology. */
function disabledReason(element: HTMLElement): string {
  const ids = (element.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '');
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
}

function rowSelection(index: number) {
  return table().findRowSelectionArea(index)?.find('input[type="radio"]');
}

function select(index: number) {
  const radio = rowSelection(index);
  if (!radio) {
    throw new Error(`Subscription row ${index} is missing`);
  }
  radio.click();
}

async function confirmDelete() {
  const dialog = await waitFor(() => {
    const modal = PAGE.findModal();
    expect(modal?.getElement()).toBeVisible();
    return modal;
  });
  const input = dialog?.findContent().findInput()?.findNativeInput().getElement();
  if (!input) {
    throw new Error('Delete confirmation input is missing');
  }
  fireEvent.change(input, { target: { value: 'delete' } });
  const confirm = dialog?.findFooter()?.findAllButtons()[1];
  expect(confirm?.getElement()).toHaveTextContent('Delete');
  confirm?.click();
}

async function expectRows(expected: string[][]) {
  await waitFor(() => {
    expect(rows()).toEqual(expected);
  });
}

function hasText(content: string) {
  return screen.queryAllByText((_, element) => element !== null && text(element) === content).length > 0;
}

async function expectText(content: string) {
  await waitFor(() => {
    expect(hasText(content)).toBe(true);
  });
}

// ---------------------------------------------------------------------------------------------------------------

describe('the "Subscriptions" tab', () => {
  it('a row per subscription with protocol, endpoint, status and delivery; sqs and lambda endpoints link to their pages', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), lambda('printer'), email('dev@example.com')] } });
    holdDeliveries({ [queueArn('jobs')]: { kind: 'allowed' }, [functionArn('printer')]: { kind: 'none' } });
    const router = open();
    await expectRows([
      ['sqs', queueArn('jobs'), 'Confirmed', 'Allowed'],
      ['lambda', functionArn('printer'), 'Confirmed', 'No permission'],
      ['email', 'dev@example.com', 'Pending confirmation', '-'],
    ]);
    expect(screen.getByRole('heading', { level: 2, name: /Subscriptions/ })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Delivery says what the policy of the subscribed queue or function allows. The emulator delivers a notification only where that policy lets this topic deliver.',
      ),
    ).toBeInTheDocument();
    const queueLink = table().findBodyCell(1, 3)?.findLink();
    const functionLink = table().findBodyCell(2, 3)?.findLink();
    expect(queueLink?.getElement()).toHaveTextContent(queueArn('jobs'));
    expect(queueLink?.getElement()).toHaveAttribute('href', '/aws/sqs/queues/queue/jobs');
    expect(functionLink?.getElement()).toHaveTextContent(functionArn('printer'));
    expect(functionLink?.getElement()).toHaveAttribute('href', '/aws/lambda/functions/function/printer');
    expect(table().findBodyCell(3, 3)?.findLink()).toBeNull();
    expect(vi.mocked(api.readDelivery).mock.calls.map((call) => call[1])).toEqual(
      expect.arrayContaining([
        { topicArn: TOPIC_ARN, protocol: 'sqs', endpoint: queueArn('jobs') },
        { topicArn: TOPIC_ARN, protocol: 'lambda', endpoint: functionArn('printer') },
      ]),
    );
    expect(vi.mocked(api.readDelivery).mock.calls.some((call) => call[1].endpoint === 'dev@example.com')).toBe(false);
    queueLink?.click();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/aws/sqs/queues/queue/jobs');
    });
  });

  it('none → "No subscriptions" with "Create subscription", which leads to the subscribe address', async () => {
    holdSubscriptions({});
    const router = open();
    await waitFor(() => {
      expect(screen.getByText('No subscriptions')).toBeInTheDocument();
    });
    expect(screen.getByText('Nothing published to this topic is delivered anywhere yet.')).toBeInTheDocument();
    const create = table().findEmptySlot()?.findButton();
    expect(create?.getElement()).toHaveTextContent('Create subscription');
    create?.click();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/aws/sns/topics/topic/${encodeURIComponent(TOPIC_ARN)}/subscribe`);
    });
  });

  it('while loading → "Loading subscriptions"', async () => {
    vi.mocked(api.listSubscriptions).mockImplementation(() => new Promise(() => undefined));
    open();
    await waitFor(() => {
      expect(screen.getByText('Loading subscriptions')).toBeInTheDocument();
    });
  });

  it('a delivery still read → "Checking"', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    vi.mocked(api.readDelivery).mockImplementation(() => new Promise(() => undefined));
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Checking']]);
  });

  const failures: [string, RequestFailure, RegExp, boolean?][] = [
    [
      'not implemented',
      { kind: 'not-implemented', operation: 'ListSubscriptionsByTopic' },
      /501 Not Implemented for ListSubscriptionsByTopic/,
    ],
    ['access denied', { kind: 'access-denied', operation: 'ListSubscriptionsByTopic', message: 'no' }, /Access denied/],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation: 'ListSubscriptionsByTopic', message: 'timed out' },
      /The emulator did not answer/,
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation: 'ListSubscriptionsByTopic' },
      /did not answer/,
    ],
    [
      'another code and message',
      { kind: 'other', operation: 'ListSubscriptionsByTopic', code: 'InternalError', message: 'broke' },
      /The subscription list could not be read.*InternalError/,
    ],
  ];
  for (const [kind, failure, shown] of failures) {
    it(`a failed read, ${kind} → its state with "Retry", which reads again`, async () => {
      vi.mocked(api.listSubscriptions).mockRejectedValue(new RequestError(failure));
      holdDeliveries({});
      open();
      await waitFor(() => {
        expect(table().findEmptySlot()?.getElement().textContent).toMatch(shown);
      });
      const calls = vi.mocked(api.listSubscriptions).mock.calls.length;
      holdSubscriptions({ '': { subscriptions: [sqs('back')] } });
      const retry = table().findEmptySlot()?.findButton();
      expect(retry?.getElement()).toHaveTextContent('Retry');
      retry?.click();
      await expectRows([['sqs', queueArn('back'), 'Confirmed', 'No permission']]);
      expect(vi.mocked(api.listSubscriptions).mock.calls.length).toBe(calls + 1);
    });
  }

  it('a failed read while not connected → the connection’s state; read again once connected', async () => {
    vi.mocked(api.listSubscriptions).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'ListSubscriptionsByTopic', code: 'X' }),
    );
    open();
    await waitFor(() => {
      expect(table().findEmptySlot()?.findButton()?.getElement()).toHaveTextContent('Retry');
    });
    connection.set(notStartedResult());
    await waitFor(() => {
      expect(table().findEmptySlot()?.getElement().textContent).toMatch(/Not started on port/);
    });
    holdSubscriptions({});
    connection.set(connectedResult());
    await waitFor(() => {
      expect(screen.getByText('No subscriptions')).toBeInTheDocument();
    });
  });

  it('a row whose delivery read failed shows the failure and the table stays', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), sqs('mail')] } });
    vi.mocked(api.readDelivery).mockImplementation((_, target) =>
      target.endpoint === queueArn('jobs')
        ? Promise.reject(
            new RequestError({ kind: 'other', operation: 'GetQueueAttributes', code: 'InternalError', message: 'x' }),
          )
        : Promise.resolve({ kind: 'allowed' }),
    );
    open();
    await expectRows([
      ['sqs', queueArn('jobs'), 'Confirmed', 'The delivery could not be read'],
      ['sqs', queueArn('mail'), 'Confirmed', 'Allowed'],
    ]);
  });

  it('"Allow delivery" only for a selected row that reads "No permission", with its reason otherwise', async () => {
    holdSubscriptions({
      '': {
        subscriptions: [sqs('allowed'), sqs('denied'), sqs('open'), sqs('gone'), email('dev@example.com')],
      },
    });
    holdDeliveries({
      [queueArn('allowed')]: { kind: 'allowed' },
      [queueArn('denied')]: { kind: 'unknown', reason: 'it has a Deny statement, which Studio does not evaluate' },
      [queueArn('open')]: { kind: 'none' },
      [queueArn('gone')]: { kind: 'queue-not-found' },
    });
    open();
    await waitFor(() => {
      expect(rows().map((row) => row[3])).toEqual(['Allowed', 'Cannot tell', 'No permission', 'Queue not found', '-']);
    });
    const allow = action('Allow delivery');
    expect(isDisabled(allow)).toBe(true);
    for (const index of [1, 2, 4, 5]) {
      select(index);
      expect(isDisabled(action('Allow delivery'))).toBe(true);
    }
    expect(disabledReason(action('Allow delivery'))).toContain(
      'Select a subscription whose delivery says No permission.',
    );
    select(3);
    expect(isDisabled(action('Allow delivery'))).toBe(false);
    expect(api.allowDelivery).not.toHaveBeenCalled();
  });

  it('"Allow delivery" chosen → the permission is added, the result is shown and the row is read again', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    let delivery: api.Delivery = { kind: 'none' };
    vi.mocked(api.readDelivery).mockImplementation(() => Promise.resolve(delivery));
    vi.mocked(api.allowDelivery).mockImplementation(() => {
      delivery = { kind: 'allowed' };
      return Promise.resolve({ outcome: 'added' });
    });
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    const reads = vi.mocked(api.readDelivery).mock.calls.length;
    select(1);
    fireEvent.click(action('Allow delivery'));
    await expectText('jobs may now receive from orders.');
    expect(vi.mocked(api.allowDelivery).mock.calls[0]?.[1]).toEqual({
      topicArn: TOPIC_ARN,
      protocol: 'sqs',
      endpoint: queueArn('jobs'),
    });
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed']]);
    expect(vi.mocked(api.readDelivery).mock.calls.length).toBeGreaterThan(reads);
  });

  const outcomes: [string, api.AllowOutcome, string][] = [
    ['already allowed', { outcome: 'already-allowed' }, 'printer already receives from orders. Nothing was changed.'],
    [
      'not changed',
      { outcome: 'not-changed', reason: 'it has a Deny statement, which Studio does not evaluate' },
      'The policy of printer was not changed: it has a Deny statement, which Studio does not evaluate.',
    ],
  ];
  for (const [what, outcome, shown] of outcomes) {
    it(`"Allow delivery" ending ${what} → "${shown}" and the row is read again`, async () => {
      holdSubscriptions({ '': { subscriptions: [lambda('printer')] } });
      holdDeliveries({});
      vi.mocked(api.allowDelivery).mockResolvedValue(outcome);
      open();
      await expectRows([['lambda', functionArn('printer'), 'Confirmed', 'No permission']]);
      const reads = vi.mocked(api.readDelivery).mock.calls.length;
      select(1);
      fireEvent.click(action('Allow delivery'));
      await expectText(shown);
      await waitFor(() => {
        expect(vi.mocked(api.readDelivery).mock.calls.length).toBeGreaterThan(reads);
      });
    });
  }

  it('"Allow delivery" failing → the failure in the Flashbar', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    holdDeliveries({});
    vi.mocked(api.allowDelivery).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'SetQueueAttributes', code: 'InternalError', message: 'broke' }),
    );
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    select(1);
    fireEvent.click(action('Allow delivery'));
    await expectText('Allow delivery to jobs failed');
    expect(screen.getByText('InternalError')).toBeInTheDocument();
  });

  it('"Delete" is unavailable for a pending row, with its reason', async () => {
    holdSubscriptions({ '': { subscriptions: [email('dev@example.com')] } });
    open();
    await expectRows([['email', 'dev@example.com', 'Pending confirmation', '-']]);
    expect(isDisabled(action('Delete'))).toBe(true);
    select(1);
    expect(isDisabled(action('Delete'))).toBe(true);
    expect(disabledReason(action('Delete'))).toContain(
      'A subscription that is pending confirmation has no ARN to delete it by.',
    );
  });

  it('"Delete" confirmed → the subscription is deleted and "Deleted the subscription of {endpoint}"', async () => {
    let subscriptions = [sqs('jobs'), sqs('keep')];
    vi.mocked(api.listSubscriptions).mockImplementation(() => Promise.resolve({ subscriptions }));
    vi.mocked(api.unsubscribe).mockImplementation((_, arn) => {
      subscriptions = subscriptions.filter((item) => item.arn !== arn);
      return Promise.resolve();
    });
    holdDeliveries({});
    open();
    await expectRows([
      ['sqs', queueArn('jobs'), 'Confirmed', 'No permission'],
      ['sqs', queueArn('keep'), 'Confirmed', 'No permission'],
    ]);
    select(1);
    fireEvent.click(action('Delete'));
    await confirmDelete();
    await expectText('Deleted the subscription of jobs');
    expect(vi.mocked(api.unsubscribe).mock.calls[0]?.[1]).toBe(subscriptionArn('jobs'));
    await expectRows([['sqs', queueArn('keep'), 'Confirmed', 'No permission']]);
  });

  it('a failed delete → the failure in the Flashbar and the row stays', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    holdDeliveries({});
    vi.mocked(api.unsubscribe).mockRejectedValue(
      new RequestError({ kind: 'other', operation: 'Unsubscribe', code: 'InternalError', message: 'it broke' }),
    );
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    select(1);
    fireEvent.click(action('Delete'));
    await confirmDelete();
    await expectText('Delete the subscription of jobs failed');
    expect(rows()).toEqual([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
  });

  it('the Status and Delivery columns keep room for their longest label with its icon', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), email('dev@example.com')] } });
    holdDeliveries({ [queueArn('jobs')]: { kind: 'function-not-found' } });
    open();
    await expectRows([
      ['sqs', queueArn('jobs'), 'Confirmed', 'Function not found'],
      ['email', 'dev@example.com', 'Pending confirmation', '-'],
    ]);
    const headers = [...table().getElement().querySelectorAll('th')];
    const minWidthOf = (label: string) => {
      const header = headers.find((cell) => text(cell) === label);
      return Number.parseFloat(/^([\d.]+)ch$/.exec(header?.style.minWidth ?? '')?.[1] ?? '0');
    };
    // The label's characters, the indicator's icon with its gap and the cell's padding (eight characters at the least).
    expect(minWidthOf('Status')).toBeGreaterThanOrEqual('Pending confirmation'.length + 8);
    for (const label of [
      'Allowed',
      'No permission',
      'Cannot tell',
      'Queue not found',
      'Function not found',
      'Checking',
    ]) {
      expect(minWidthOf('Delivery')).toBeGreaterThanOrEqual(label.length + 8);
    }
  });

  it('"Cannot tell" lets its reason be reached; "Allow delivery" on it is disabled with a reason of its own', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('denied')] } });
    holdDeliveries({
      [queueArn('denied')]: { kind: 'unknown', reason: 'it has a Deny statement, which Studio does not evaluate' },
    });
    open();
    await expectRows([['sqs', queueArn('denied'), 'Confirmed', 'Cannot tell']]);
    select(1);
    expect(isDisabled(action('Allow delivery'))).toBe(true);
    expect(disabledReason(action('Allow delivery'))).toContain(
      'The policy of denied is not one Studio evaluates: it has a Deny statement, which Studio does not evaluate.',
    );
    const popover = table().findBodyCell(1, 5)?.findPopover();
    expect(popover).not.toBeUndefined();
    popover?.findTrigger().click();
    await waitFor(() => {
      expect(text(popover?.findContent()?.getElement() as HTMLElement)).toBe(
        'Studio cannot tell whether this topic may deliver: it has a Deny statement, which Studio does not evaluate.',
      );
    });
  });

  it('the next page asks with the token', async () => {
    holdSubscriptions({
      '': { subscriptions: [sqs('a')], nextToken: 'next-1' },
      'next-1': { subscriptions: [sqs('b')] },
    });
    holdDeliveries({});
    open();
    await expectRows([['sqs', queueArn('a'), 'Confirmed', 'No permission']]);
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await expectRows([['sqs', queueArn('b'), 'Confirmed', 'No permission']]);
    const last = vi.mocked(api.listSubscriptions).mock.calls.at(-1);
    expect(last?.[1]).toBe(TOPIC_ARN);
    expect(last?.[2]).toBe('next-1');
  });
});

describe('delivery and deletion from the "Subscriptions" tab (issue 546, R4)', () => {
  const broke = (operation: string) =>
    new RequestError({ kind: 'other', operation, code: 'InternalError', message: 'it broke' });

  /** The row's own "Allow delivery", or `null`. */
  function rowAllow(index: number) {
    return table().findBodyCell(index, 5)?.findButton()?.getElement() ?? null;
  }

  const summary = () => text(table().find('[data-testid="selected-delivery"]')?.getElement() as Element);
  const flashes = (type: 'success' | 'error' | 'info') =>
    (PAGE.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.getElement()));
  const emptyText = () => text(table().findEmptySlot()?.getElement() ?? document.createElement('div'));
  /** "Subscriptions" of "Topic details". */
  const countsText = () =>
    text(PAGE.findKeyValuePairs()?.findItems().at(-1)?.findValue()?.getElement() ?? document.createElement('div'));
  const headers = () => (table().findColumnHeaders() ?? []).map((cell) => text(cell.getElement())).slice(1);

  it('a narrow view, a subscription selected → its delivery is said with its endpoint; the cells, the actions and the columns stay', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ ...matchMedia(query), matches: /width </.test(query) }));
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), lambda('printer'), email('dev@example.com')] } });
    holdDeliveries({ [queueArn('jobs')]: { kind: 'none' }, [functionArn('printer')]: { kind: 'allowed' } });
    open();
    const expected = [
      ['sqs', queueArn('jobs'), 'Confirmed', 'No permission'],
      ['lambda', functionArn('printer'), 'Confirmed', 'Allowed'],
      ['email', 'dev@example.com', 'Pending confirmation', '-'],
    ];
    await expectRows(expected);
    expect(summary()).toBe('Select a subscription to see its delivery here.');
    select(1);
    expect(summary()).toBe('jobsNo permission');
    select(2);
    expect(summary()).toBe('printerAllowed');
    select(3);
    expect(summary()).toBe('dev@example.comStudio does not check delivery for email.');
    expect(rows()).toEqual(expected);
    expect(headers()).toEqual(['Protocol', 'Endpoint', 'Status', 'Delivery']);
    for (const name of ['Subscription settings', 'Allow delivery', 'Delete'] as const) {
      expect(action(name)).toBeInTheDocument();
    }
  });

  it('the description names Amazon SQS and AWS Lambda for the policy, and says other protocols are not checked', async () => {
    holdSubscriptions({ '': { subscriptions: [email('dev@example.com')] } });
    open();
    await expectRows([['email', 'dev@example.com', 'Pending confirmation', '-']]);
    const description = text(table().findHeaderSlot()?.findHeader()?.findDescription()?.getElement() as Element);
    expect(description).toMatch(
      /^Amazon SQS and AWS Lambda subscriptions ?Delivery says what the policy .* lets this topic deliver\. ?Other protocols ?Studio does not check their delivery and shows "-"\.$/,
    );
  });

  it('a single page → its count; a page of several, the last one included → "{n} on this page"', async () => {
    const counter = () => text(table().findHeaderSlot()?.findHeader()?.findCounter()?.getElement() as Element);
    holdSubscriptions({ '': { subscriptions: [sqs('a'), sqs('b')] } });
    holdDeliveries({});
    open();
    await waitFor(() => expect(counter()).toBe('(2)'));
    cleanup();
    holdSubscriptions({
      '': { subscriptions: [sqs('a'), sqs('b')], nextToken: 'next-1' },
      'next-1': { subscriptions: [sqs('c')] },
    });
    open();
    await waitFor(() => expect(counter()).toBe('2 on this page'));
    fireEvent.click(table().findPagination()?.findNextPageButton().getElement() as HTMLElement);
    await waitFor(() => expect(counter()).toBe('1 on this page'));
  });

  it('a narrow view → the selected subscription’s delivery and status under their labels, "Allow delivery" beside "No permission" alone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ ...matchMedia(query), matches: /width </.test(query) }));
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), lambda('printer'), email('dev@example.com')] } });
    let jobs: api.Delivery = { kind: 'none' };
    vi.mocked(api.readDelivery).mockImplementation((_, target) =>
      Promise.resolve(target.endpoint === queueArn('jobs') ? jobs : { kind: 'allowed' }),
    );
    vi.mocked(api.allowDelivery).mockImplementation(() => {
      jobs = { kind: 'allowed' };
      return Promise.resolve({ outcome: 'added' });
    });
    open();
    await waitFor(() => expect(rows().map((row) => row[3])).toEqual(['No permission', 'Allowed', '-']));
    const block = () => screen.getByRole('group', { name: 'Delivery of the selected subscription' });
    const allow = () => createWrapper(block()).findButton()?.getElement() ?? null;
    expect(allow()).toBeNull();
    select(2);
    expect(text(block())).toBe('Delivery of the selected subscriptionprinterAllowedStatusConfirmed');
    expect(allow()).toBeNull();
    select(3);
    expect(text(block())).toContain('StatusPending confirmation');
    expect(allow()).toBeNull();
    select(1);
    expect(allow()).toHaveAccessibleName('Allow delivery to jobs, the selected subscription');
    allow()?.focus();
    fireEvent.click(allow() as HTMLElement);
    await waitFor(() => {
      expect(flashes('success')).toEqual([expect.stringContaining('jobs may now receive from orders.')]);
    });
    expect(vi.mocked(api.allowDelivery).mock.calls.map((call) => call[1])).toEqual([
      { topicArn: TOPIC_ARN, protocol: 'sqs', endpoint: queueArn('jobs') },
    ]);
    await waitFor(() => expect(summary()).toBe('jobsAllowed'));
    expect(allow()).toBeNull();
    expect(block()).toHaveFocus();
  });

  it.each([
    ['sqs', queueArn('jobs'), true],
    ['lambda', functionArn('printer'), true],
    ['https', 'https://127.0.0.1:9/hook', false],
  ])('"Delete" of a confirmed %s subscription → the policy is spoken of: %s, %s', async (protocol, endpoint, said) => {
    holdSubscriptions({ '': { subscriptions: [{ arn: subscriptionArn('one'), protocol, endpoint, pending: false }] } });
    holdDeliveries({});
    open();
    await waitFor(() => expect(rows()).toHaveLength(1));
    select(1);
    fireEvent.click(action('Delete'));
    await waitFor(() => expect(PAGE.findModal()?.getElement()).toBeVisible());
    const body = text(PAGE.findModal()?.findContent().getElement() as Element);
    expect(body).toContain('to orders is deleted.');
    expect(body.includes('The policy of the queue or the function is left as it is.')).toBe(said);
  });

  it.each([
    ['https', 'https://127.0.0.1:18443/integrations/order-events?tenant=europe&version=2'],
    ['https', 'https://hooks.example.com/integrations/order-events'],
    ['http', 'http://127.0.0.1:9/hook'],
    ['http', 'http://hooks.example.com/hook'],
  ])(
    'a confirmed %s subscription of %s → whole, as an address, when selected, deleted and refused; never fetched',
    async (protocol, endpoint) => {
      const fetched = vi.fn();
      vi.stubGlobal('fetch', fetched);
      vi.stubGlobal('matchMedia', (query: string) => ({ ...matchMedia(query), matches: /width </.test(query) }));
      holdSubscriptions({
        '': { subscriptions: [{ arn: subscriptionArn('one'), protocol, endpoint, pending: false }] },
      });
      vi.mocked(api.unsubscribe).mockRejectedValueOnce(broke('Unsubscribe')).mockResolvedValue(undefined);
      const address = (within: Element | undefined) => within?.querySelector('.aws-area-value-address')?.textContent;
      const flash = (type: 'success' | 'error') => PAGE.findFlashbar()?.findItemsByType(type)[0];
      open();
      await waitFor(() => expect(rows()).toHaveLength(1));
      select(1);
      expect(summary()).toBe(`${endpoint}Studio does not check delivery for ${protocol}.`);
      expect(address(table().find('[data-testid="selected-delivery"]')?.getElement())).toBe(endpoint);

      fireEvent.click(action('Delete'));
      await waitFor(() => expect(PAGE.findModal()?.getElement()).toBeVisible());
      const body = PAGE.findModal()?.findContent().getElement() as Element;
      expect(text(body)).toContain(`The subscription of ${endpoint} to orders is deleted.`);
      expect(address(body)).toBe(endpoint);
      await confirmDelete();
      await waitFor(() => {
        expect(flashes('error')).toEqual([expect.stringContaining(`Delete the subscription of ${endpoint} failed`)]);
      });
      expect(address(flash('error')?.getElement())).toBe(endpoint);

      fireEvent.click(action('Delete'));
      await confirmDelete();
      await waitFor(() => {
        expect(flashes('success')).toEqual([expect.stringContaining(`Deleted the subscription of ${endpoint}`)]);
      });
      expect(address(flash('success')?.getElement())).toBe(endpoint);
      expect(fetched).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['a queue', sqs('jobs'), 'sqs'],
    ['a function', lambda('printer'), 'lambda'],
  ] as const)(
    'another row selected, "Allow delivery" on the row of %s → only that target is sent and its permission read again',
    async (_, target, protocol) => {
      holdSubscriptions({ '': { subscriptions: [sqs('other'), target] } });
      let granted = false;
      vi.mocked(api.readDelivery).mockImplementation((_endpoint, asked) =>
        Promise.resolve({ kind: granted && asked.endpoint === target.endpoint ? 'allowed' : 'none' }),
      );
      const write = hold<api.AllowOutcome>();
      vi.mocked(api.allowDelivery).mockReturnValue(write.promise);
      open();
      await expectRows([
        ['sqs', queueArn('other'), 'Confirmed', 'No permission'],
        [protocol, target.endpoint, 'Confirmed', 'No permission'],
      ]);
      select(1);
      const allow = rowAllow(2);
      expect(allow).toHaveAccessibleName(`Allow delivery to ${target.endpoint}`);
      allow?.focus();
      fireEvent.click(allow as HTMLElement);
      await waitFor(() => {
        expect(isDisabled(rowAllow(2) as HTMLElement)).toBe(true);
      });
      fireEvent.click(rowAllow(2) as HTMLElement);
      expect(vi.mocked(api.allowDelivery).mock.calls.map((call) => call[1])).toEqual([
        { topicArn: TOPIC_ARN, protocol, endpoint: target.endpoint },
      ]);
      // The other row's own permission stays available from the toolbar.
      expect(isDisabled(action('Allow delivery'))).toBe(false);
      granted = true;
      write.resolve({ outcome: 'added' });
      await expectRows([
        ['sqs', queueArn('other'), 'Confirmed', 'No permission'],
        [protocol, target.endpoint, 'Confirmed', 'Allowed'],
      ]);
      expect(rowAllow(2)).toBeNull();
      expect(rowSelection(1)?.getElement()).toBeChecked();
      expect(table().findBodyCell(2, 5)?.getElement()).toContainElement(document.activeElement as HTMLElement);
    },
  );

  it('no "Allow delivery" on a row that cannot be told, is allowed, is missing, is unchecked or is being read', async () => {
    holdSubscriptions({
      '': {
        subscriptions: [
          sqs('denied'),
          sqs('allowed'),
          sqs('gone'),
          lambda('gone'),
          email('dev@example.com'),
          sqs('slow'),
        ],
      },
    });
    const answers: Record<string, api.Delivery> = {
      [queueArn('denied')]: { kind: 'unknown', reason: 'it has a Deny statement' },
      [queueArn('allowed')]: { kind: 'allowed' },
      [queueArn('gone')]: { kind: 'queue-not-found' },
      [functionArn('gone')]: { kind: 'function-not-found' },
    };
    vi.mocked(api.readDelivery).mockImplementation((_, target) => {
      const answer = answers[target.endpoint];
      return answer === undefined ? new Promise(() => undefined) : Promise.resolve(answer);
    });
    open();
    await waitFor(() => {
      expect(rows().map((each) => each[3])).toEqual([
        'Cannot tell',
        'Allowed',
        'Queue not found',
        'Function not found',
        '-',
        'Checking',
      ]);
    });
    expect([1, 2, 3, 4, 5, 6].map(rowAllow)).toEqual([null, null, null, null, null, null]);
  });

  it('a refused "Allow delivery" of a row → its reason, no success, and the row still reads "No permission"', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    holdDeliveries({});
    vi.mocked(api.allowDelivery).mockRejectedValue(broke('SetQueueAttributes'));
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    fireEvent.click(rowAllow(1) as HTMLElement);
    await waitFor(() => {
      expect(flashes('error')).toEqual([expect.stringContaining('InternalError: it broke')]);
    });
    expect(flashes('success')).toEqual([]);
    expect(rows()[0]?.[3]).toBe('No permission');
    expect(isDisabled(rowAllow(1) as HTMLElement)).toBe(false);
  });

  it('"Allow delivery" added, then its permission cannot be read → the success and the failed read apart, the reason and "Retry" at the row', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    let answer = (): Promise<api.Delivery> => Promise.resolve({ kind: 'none' });
    vi.mocked(api.readDelivery).mockImplementation(() => answer());
    vi.mocked(api.allowDelivery).mockImplementation(() => {
      answer = () => Promise.reject(broke('GetQueueAttributes'));
      return Promise.resolve({ outcome: 'added' });
    });
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    fireEvent.click(rowAllow(1) as HTMLElement);
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'The delivery could not be read']]);
    expect(flashes('success')).toEqual([expect.stringContaining('jobs may now receive from orders.')]);
    expect(rowAllow(1)).toBeNull();
    const popover = table().findBodyCell(1, 5)?.findPopover();
    popover?.findTrigger().click();
    await waitFor(() => {
      expect(text(popover?.findContent()?.getElement() as HTMLElement)).toContain('InternalError: it broke');
    });
    answer = () => Promise.resolve({ kind: 'allowed' });
    popover?.findContent()?.findButton()?.focus();
    popover?.findContent()?.findButton()?.click();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed']]);
    expect(table().findBodyCell(1, 5)?.getElement()).toContainElement(document.activeElement as HTMLElement);
  });

  async function deleteFirst() {
    select(1);
    action('Delete').focus();
    fireEvent.click(action('Delete'));
    await confirmDelete();
  }

  it.each(['list first', 'counts first', 'list refused'] as const)(
    'a subscription deleted, %s → its ARN sent, focus on an enabled control, the success kept',
    async (order) => {
      const list = hold<api.SubscriptionPage>();
      const counts = hold<api.TopicRead>();
      const topicRead = (confirmed: number): api.TopicRead => ({
        found: true,
        topic: { arn: TOPIC_ARN, fifo: false, contentBasedDeduplication: false, confirmed, pending: 0 },
      });
      vi.mocked(api.getTopic).mockResolvedValueOnce(topicRead(1)).mockReturnValue(counts.promise);
      const refused = order === 'list refused' ? Promise.reject(broke('ListSubscriptionsByTopic')) : undefined;
      refused?.catch(() => undefined);
      vi.mocked(api.listSubscriptions)
        .mockResolvedValueOnce({ subscriptions: [sqs('jobs')] })
        .mockReturnValue(refused ?? list.promise);
      vi.mocked(api.unsubscribe).mockResolvedValue(undefined);
      holdDeliveries({});
      open();
      await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
      await deleteFirst();
      const success = [expect.stringContaining('Deleted the subscription of jobs')];
      await waitFor(() => {
        expect(flashes('success')).toEqual(success);
      });
      expect(vi.mocked(api.unsubscribe).mock.calls.map((call) => call[1])).toEqual([subscriptionArn('jobs')]);
      if (order === 'list refused') {
        await waitFor(() => {
          expect(emptyText()).toContain('InternalError: it broke');
        });
        expect(emptyText()).not.toContain('No subscriptions');
      } else {
        const answerList = async () => {
          list.resolve({ subscriptions: [] });
          await waitFor(() => {
            expect(emptyText()).toContain('No subscriptions');
          });
        };
        const answerCounts = async () => {
          counts.resolve(topicRead(0));
          await waitFor(() => {
            expect(countsText()).toBe('0 confirmed, 0 pending');
          });
        };
        await (order === 'list first' ? answerList() : answerCounts());
        expect(flashes('success')).toEqual(success);
        await (order === 'list first' ? answerCounts() : answerList());
      }
      expect(flashes('success')).toEqual(success);
      const focused = document.activeElement as HTMLElement;
      expect(table().getElement()).toContainElement(focused);
      expect(focused).toHaveTextContent('Create subscription');
      expect(isDisabled(focused)).toBe(false);
    },
  );

  it('a refused deletion → the row and its selection stay, the reason is shown, no success', async () => {
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    holdDeliveries({});
    vi.mocked(api.unsubscribe).mockRejectedValue(broke('Unsubscribe'));
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    await deleteFirst();
    await waitFor(() => {
      expect(flashes('error')).toEqual([expect.stringContaining('InternalError: it broke')]);
    });
    expect(flashes('success')).toEqual([]);
    expect(rows()).toEqual([['sqs', queueArn('jobs'), 'Confirmed', 'No permission']]);
    expect(rowSelection(1)?.getElement()).toBeChecked();
    expect(isDisabled(action('Delete'))).toBe(false);
  });

  const notImplemented = (operation: string) => new RequestError({ kind: 'not-implemented', operation });

  function expectUnavailable(control: HTMLElement | null | undefined, operation: string) {
    expect(control).toBeVisible();
    expect(isDisabled(control as HTMLElement)).toBe(true);
    expect(disabledReason(control as HTMLElement)).toBe(`Not implemented by the emulator: ${operation}.`);
  }

  const queues = [sqs('jobs'), sqs('mail')] as const;
  const functions = [lambda('printer'), lambda('mailer')] as const;

  it.each([
    ['SetQueueAttributes', 'row', queues, functions],
    ['GetQueueUrl', 'toolbar', queues, functions],
    ['AddPermission', 'summary', functions, queues],
  ] as const)(
    '%s answered 501 to the %s’s "Allow delivery" → every one of that protocol shown and unavailable, none sent again; the other protocol’s works',
    async (operation, entry, refused, others) => {
      vi.stubGlobal('matchMedia', (query: string) => ({ ...matchMedia(query), matches: /width </.test(query) }));
      holdSubscriptions({ '': { subscriptions: [...refused, ...others] } });
      holdDeliveries({});
      vi.mocked(api.allowDelivery).mockImplementation((_, target) =>
        target.protocol === refused[0].protocol
          ? Promise.reject(notImplemented(operation))
          : Promise.resolve({ outcome: 'added' }),
      );
      const summaryAllow = () =>
        createWrapper(screen.getByRole('group', { name: 'Delivery of the selected subscription' }))
          .findButton()
          ?.getElement();
      open();
      await waitFor(() => expect(rows().map((row) => row[3])).toEqual(Array(4).fill('No permission')));
      select(1);
      const chosen = { row: rowAllow(1), toolbar: action('Allow delivery'), summary: summaryAllow() }[entry];
      chosen?.focus();
      fireEvent.click(chosen as HTMLElement);
      await waitFor(() => {
        expect(flashes('info')).toEqual([
          expect.stringContaining(`The emulator answered 501 Not Implemented for ${operation}.`),
        ]);
      });
      for (const index of [1, 2]) {
        select(index);
        for (const control of [rowAllow(index), action('Allow delivery'), summaryAllow()]) {
          expectUnavailable(control, operation);
          fireEvent.click(control as HTMLElement);
        }
      }
      expect(api.allowDelivery).toHaveBeenCalledTimes(1);
      expect(isDisabled(action('Delete'))).toBe(false);

      select(3);
      for (const control of [rowAllow(3), rowAllow(4), action('Allow delivery'), summaryAllow()]) {
        expect(isDisabled(control as HTMLElement)).toBe(false);
      }
      fireEvent.click(action('Allow delivery'));
      await waitFor(() => {
        expect(vi.mocked(api.allowDelivery).mock.calls.map((call) => call[1].endpoint)).toEqual([
          refused[0].endpoint,
          others[0].endpoint,
        ]);
      });
    },
  );

  it('a deletion answered 501 → "Delete" shown and unavailable for every subscription, also after another tab; "Allow delivery" works', async () => {
    holdSubscriptions({ '': { subscriptions: [...queues] } });
    holdDeliveries({});
    vi.mocked(api.unsubscribe).mockRejectedValue(notImplemented('Unsubscribe'));
    open();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await deleteFirst();
    await waitFor(() => {
      expect(flashes('info')).toEqual([
        expect.stringContaining('The emulator answered 501 Not Implemented for Unsubscribe.'),
      ]);
    });
    const expectDeleteUnavailable = () => {
      for (const index of [1, 2]) {
        select(index);
        expectUnavailable(action('Delete'), 'Unsubscribe');
        fireEvent.click(action('Delete'));
        expect(PAGE.findModal()).toBeNull();
        expect(isDisabled(action('Allow delivery'))).toBe(false);
      }
    };
    expectDeleteUnavailable();
    PAGE.findTabs()?.findTabLinkByIndex(2)?.click();
    await waitFor(() => expect(PAGE.findTable()).toBeNull());
    PAGE.findTabs()?.findTabLinkByIndex(1)?.click();
    await waitFor(() => expect(PAGE.findTable()).not.toBeNull());
    await waitFor(() => expect(rows().map((row) => row[3])).toEqual(['No permission', 'No permission']));
    expectDeleteUnavailable();
    expect(api.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('confirming a pending subscription (issue 546, R2)', () => {
  const WAITING = 'Waiting for a confirmation token';
  const topicRead = (confirmed: number, pending: number): api.TopicRead => ({
    found: true,
    topic: { arn: TOPIC_ARN, fifo: false, contentBasedDeduplication: false, confirmed, pending },
  });
  const pendingRow = ['email', 'dev@example.com', 'Pending confirmation', '-'];

  function waiting() {
    return PAGE.findAllAlerts().find((alert) => text(alert.findHeader()?.getElement() as Element) === WAITING);
  }

  /** The alert's body, a sentence of its own for the count and for the deletion. */
  function waitingBody(): string[] {
    const body = waiting()?.findContent()?.getElement() as Element;
    const sentences = [...body.querySelectorAll('div')].filter((element) => element.childElementCount === 0).map(text);
    expect(text(body)).toBe(sentences.join(''));
    return sentences;
  }

  function opener(): HTMLElement {
    const button = waiting()?.findActionSlot()?.findButton()?.getElement();
    expect(button).toHaveTextContent('Confirm subscription');
    return button as HTMLElement;
  }

  function dialog() {
    const modal = PAGE.findModal();
    expect(modal).not.toBeNull();
    return modal as NonNullable<typeof modal>;
  }
  const field = () => dialog().findContent().findFormField();
  const token = () => field()?.findControl()?.findInput()?.findNativeInput().getElement() as HTMLInputElement;
  const authenticate = () => dialog().findContent().findCheckbox();
  const button = (index: 0 | 1) => dialog().findFooter()?.findAllButtons()[index]?.getElement() as HTMLElement;
  const cancel = () => button(0);
  const submit = () => button(1);
  const enter = (value: string) => fireEvent.change(token(), { target: { value } });
  const refusalAlert = () => dialog().findContent().findAlert();
  const successes = () =>
    (PAGE.findFlashbar()?.findItemsByType('success') ?? []).map((item) =>
      text(item.findContent()?.getElement() as Element),
    );

  async function openDialog() {
    await waitFor(() => expect(waiting()).toBeDefined());
    opener().focus();
    fireEvent.click(opener());
    await waitFor(() => expect(token()).toBeVisible());
  }

  beforeEach(() => {
    vi.mocked(api.getTopic).mockResolvedValue(topicRead(1, 1));
    holdSubscriptions({ '': { subscriptions: [sqs('jobs'), email('dev@example.com')] } });
    holdDeliveries({ [queueArn('jobs')]: { kind: 'allowed' } });
  });

  it('a pending row → its guidance and unchecked marker, settings and deletion disabled, "Confirm subscription" whatever row is selected', async () => {
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed'], pendingRow]);
    expect(waitingBody()).toEqual([
      '1 subscription of this topic is pending confirmation.',
      'It cannot be deleted while pending.',
    ]);
    expect(isDisabled(opener())).toBe(false);
    select(1);
    expect(isDisabled(opener())).toBe(false);
    select(2);
    expect(isDisabled(opener())).toBe(false);
    expect(isDisabled(action('Subscription settings'))).toBe(true);
    expect(isDisabled(action('Delete'))).toBe(true);
  });

  it.each([
    [1, 'It cannot be deleted while pending.'],
    [2, 'They cannot be deleted while pending.'],
  ])('%i pending → the waiting alert says "%s"; none pending says neither', async (pending, said) => {
    vi.mocked(api.getTopic).mockResolvedValueOnce(topicRead(1, pending)).mockResolvedValue(topicRead(1, 0));
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')] } });
    open();
    await waitFor(() => expect(waiting()).toBeDefined());
    expect(text(waiting()?.getElement() as Element)).toContain(said);
    PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton()?.click();
    await expectText('1 confirmed, 0 pending');
    expect(screen.queryByText(/cannot be deleted while pending/)).toBeNull();
  });

  it('pending subscriptions counted beyond the page shown → the count and the action; none pending → neither', async () => {
    vi.mocked(api.getTopic).mockResolvedValueOnce(topicRead(1, 2)).mockResolvedValue(topicRead(1, 0));
    holdSubscriptions({ '': { subscriptions: [sqs('jobs')], nextToken: 't2' } });
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed']]);
    expect(waitingBody()).toEqual([
      '2 subscriptions of this topic are pending confirmation. Each has its own token.',
      'They cannot be deleted while pending.',
    ]);
    expect(isDisabled(opener())).toBe(false);
    PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton()?.click();
    await expectText('1 confirmed, 0 pending');
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed']]);
    expect(waiting()).toBeUndefined();
  });

  it('opened → the token guidance, authentication off; an empty token is refused; "Cancel" sends nothing and focus returns', async () => {
    open();
    await openDialog();
    expect(text(field()?.findLabel()?.getElement() as Element)).toBe('Token');
    expect(text(field()?.findDescription()?.getElement() as Element)).toBe(
      'Enter the token from the subscription confirmation. The token identifies the subscription.',
    );
    expect(authenticate()?.findNativeInput().getElement()).not.toBeChecked();
    expect(authenticate()?.findNativeInput().getElement()).toHaveAccessibleName('Authenticate on unsubscribe');
    expect(authenticate()?.findNativeInput().getElement()).toHaveAccessibleDescription(
      'Send an authenticated confirmation.',
    );
    fireEvent.click(submit());
    await waitFor(() => {
      expect(text(field()?.findError()?.getElement() as Element)).toContain('Enter a token.');
    });
    expect(token()).toHaveFocus();
    enter('unsent');
    fireEvent.click(cancel());
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(opener()).toHaveFocus();
    expect(api.confirmSubscription).not.toHaveBeenCalled();
    await openDialog();
    expect(token()).toHaveValue('');
  });

  it.each([
    ['off', {}],
    ['on', { authenticateOnUnsubscribe: true }],
  ])(
    'submitted with authentication %s → the current topic and the token sent once, however often it is pressed',
    async (choice, flag) => {
      const write = hold<string | undefined>();
      vi.mocked(api.confirmSubscription).mockReturnValue(write.promise);
      open();
      await openDialog();
      enter('the-token');
      if (choice === 'on') {
        authenticate()?.findNativeInput().click();
      }
      fireEvent.click(submit());
      fireEvent.click(submit());
      fireEvent.submit(token().form as HTMLFormElement);
      await waitFor(() => expect(isDisabled(submit())).toBe(true));
      fireEvent.submit(token().form as HTMLFormElement);
      fireEvent.click(cancel());
      expect(token()).toHaveValue('the-token');
      expect(vi.mocked(api.confirmSubscription).mock.calls.map((call) => call.slice(0, 2))).toEqual([
        [ENGINE, { topicArn: TOPIC_ARN, token: 'the-token', ...flag }],
      ]);
      expect(successes()).toEqual([]);
      write.resolve(subscriptionArn('confirmed'));
      await waitFor(() => {
        expect(successes()).toEqual([`Confirmed subscription ${subscriptionArn('confirmed')}`]);
      });
      expect(PAGE.findModal()).toBeNull();
      expect(api.confirmSubscription).toHaveBeenCalledTimes(1);
    },
  );

  const operation = 'ConfirmSubscription';
  const refusals: [string, RequestFailure, string[]][] = [
    [
      'an invalid token',
      { kind: 'other', operation, code: 'InvalidParameter', message: 'Invalid parameter: <b>Token</b>' },
      ['Confirm subscription failed', 'InvalidParameter: Invalid parameter: <b>Token</b>'],
    ],
    [
      'access denied',
      { kind: 'access-denied', operation, message: 'not for you' },
      ['Access denied', 'ConfirmSubscription was refused: not for you'],
    ],
    [
      'the emulator not answering',
      { kind: 'emulator-did-not-answer', operation, message: 'too slow' },
      ['The emulator did not answer', 'too slow', 'Check that the emulator is running, then confirm again.'],
    ],
    [
      'the engine not answering',
      { kind: 'engine-did-not-answer', operation },
      [
        `The EmuForge engine at ${ENGINE} did not answer`,
        'Check that the EmuForge engine is running, then confirm again.',
      ],
    ],
  ];
  it.each(refusals)(
    'refused by %s → its reason as text, the token editable, no success; corrected → sent again',
    async (_, failure, shown) => {
      vi.mocked(api.confirmSubscription)
        .mockRejectedValueOnce(new RequestError(failure))
        .mockResolvedValueOnce(subscriptionArn('confirmed'));
      open();
      await openDialog();
      enter('first');
      fireEvent.click(submit());
      await waitFor(() => expect(refusalAlert()).not.toBeNull());
      for (const line of shown) {
        expect(text(refusalAlert()?.getElement() as Element)).toContain(line);
      }
      expect(successes()).toEqual([]);
      expect(token()).toHaveValue('first');
      expect(token().readOnly).toBe(false);
      expect(api.listSubscriptions).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(isDisabled(submit())).toBe(false));
      enter('second');
      fireEvent.click(submit());
      await waitFor(() => {
        expect(successes()).toEqual([`Confirmed subscription ${subscriptionArn('confirmed')}`]);
      });
      expect(vi.mocked(api.confirmSubscription).mock.calls.map((call) => call[1].token)).toEqual(['first', 'second']);
    },
  );

  it('501 → "Not implemented by the emulator" with the operation, and the action stays shown, unavailable', async () => {
    vi.mocked(api.confirmSubscription).mockRejectedValue(new RequestError({ kind: 'not-implemented', operation }));
    open();
    await openDialog();
    enter('first');
    fireEvent.click(submit());
    await waitFor(() => expect(refusalAlert()).not.toBeNull());
    expect(text(refusalAlert()?.getElement() as Element)).toContain('Not implemented by the emulator');
    expect(text(refusalAlert()?.getElement() as Element)).toContain('501 Not Implemented for ConfirmSubscription.');
    expect(isDisabled(submit())).toBe(true);
    expect(token()).toHaveValue('first');
    fireEvent.click(cancel());
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(isDisabled(opener())).toBe(true);
    expect(disabledReason(opener())).toContain('Not implemented by the emulator: ConfirmSubscription.');
    expect(successes()).toEqual([]);
    expect(api.confirmSubscription).toHaveBeenCalledTimes(1);
  });

  it('the ARN returned is another subscription’s → that ARN is shown and the selected row stays pending', async () => {
    const other = 'arn:aws:sns:us-east-1:000000000000:invoices:9';
    vi.mocked(api.confirmSubscription).mockResolvedValue(other);
    open();
    await expectRows([['sqs', queueArn('jobs'), 'Confirmed', 'Allowed'], pendingRow]);
    select(2);
    const reads = [api.getTopic, api.listSubscriptions].map((read) => vi.mocked(read).mock.calls.length);
    await openDialog();
    enter('the-token');
    fireEvent.click(submit());
    await waitFor(() => {
      expect(successes()).toEqual([`Confirmed subscription ${other}`]);
    });
    await waitFor(() => {
      expect([api.getTopic, api.listSubscriptions].map((read) => vi.mocked(read).mock.calls.length)).toEqual(
        reads.map((count) => count + 1),
      );
    });
    expect(rows()[1]).toEqual(pendingRow);
    expect(rowSelection(2)?.getElement()).toBeChecked();
    expect(isDisabled(opener())).toBe(false);
  });

  it('the last pending one confirmed → the counts and the list are read again, the action goes and focus is on "Refresh"', async () => {
    vi.mocked(api.confirmSubscription).mockImplementation(() => {
      vi.mocked(api.getTopic).mockResolvedValue(topicRead(2, 0));
      const confirmed = { ...email('dev@example.com'), arn: subscriptionArn('mail'), pending: false };
      holdSubscriptions({ '': { subscriptions: [sqs('jobs'), confirmed] } });
      return Promise.resolve(subscriptionArn('mail'));
    });
    open();
    await openDialog();
    enter('the-token');
    fireEvent.click(submit());
    await expectText('2 confirmed, 0 pending');
    await expectRows([
      ['sqs', queueArn('jobs'), 'Confirmed', 'Allowed'],
      ['email', 'dev@example.com', 'Confirmed', '-'],
    ]);
    expect(waiting()).toBeUndefined();
    expect(successes()).toEqual([`Confirmed subscription ${subscriptionArn('mail')}`]);
    expect(document.activeElement).toHaveAccessibleName('Refresh');
  });
});

describe('the selected subscription settings', () => {
  const first = sqs('jobs');
  const second = sqs('archive');
  const policy = '{"color":["red"]}';
  const replacement = '{"color":["blue"]}';

  function editor() {
    return PAGE.findContainer('[data-testid="subscription-settings"]');
  }

  function expectOpenEditor() {
    const settings = editor();
    expect(settings?.getElement()).toBeVisible();
    expect(settings?.findHeader()?.findHeader()?.findHeadingText().getElement()).toHaveTextContent(
      'Subscription settings',
    );
  }

  function policyTextarea() {
    return editor()?.findContent().findTextarea()?.findNativeTextarea().getElement();
  }

  function expectPolicy(value: string) {
    const textarea = policyTextarea();
    expect(textarea).toBeVisible();
    expect(textarea).toHaveValue(value);
  }

  function expectSettingsFlash() {
    const item = PAGE.findFlashbar()?.findItemsByType('success')[0];
    expect(item?.getElement()).toBeVisible();
    expect(item?.findHeader()?.getElement()).toHaveTextContent('Subscription settings updated');
    expect(item?.findContent()?.getElement()).toHaveTextContent(first.arn);
  }

  function openSettings(index: number) {
    select(index);
    fireEvent.click(action('Subscription settings'));
  }

  it('gives the disabled reasons and identifies the confirmed subscription when opened', async () => {
    const pending = email('dev@example.com');
    holdSubscriptions({ '': { subscriptions: [first, pending] } });
    holdDeliveries({});
    vi.mocked(api.getSubscriptionSettings).mockResolvedValue({});
    open();
    await waitFor(() => expect(rowSelection(2)?.getElement()).toBeVisible());
    const button = action('Subscription settings');
    expect(isDisabled(button)).toBe(true);
    expect(disabledReason(button)).toBe('Select a subscription.');
    select(2);
    expect(isDisabled(button)).toBe(true);
    expect(disabledReason(button)).toBe('A pending subscription has no ARN.');
    expect(api.getSubscriptionSettings).not.toHaveBeenCalled();
    openSettings(1);
    expectOpenEditor();
    const details = editor()?.findContent().findKeyValuePairs()?.findItems();
    const arn = details?.[0]?.findValue()?.find('.aws-area-value-address')?.getElement();
    const endpoint = details?.[1]?.findValue()?.find('.aws-area-value-address')?.getElement();
    expect(arn).toBeVisible();
    expect(arn?.textContent).toBe(first.arn);
    expect(endpoint).toBeVisible();
    expect(endpoint?.textContent).toBe(first.endpoint);
    expect(table().findSelectedRows()[0]?.find('.aws-area-value-address')?.getElement().textContent).toBe(
      first.endpoint,
    );
  });

  it('keeps the second subscription when the first subscription answers late', async () => {
    const readFirst = hold<api.SubscriptionSettingsAttributes>();
    const readSecond = hold<api.SubscriptionSettingsAttributes>();
    holdSubscriptions({ '': { subscriptions: [first, second] } });
    holdDeliveries({});
    vi.mocked(api.getSubscriptionSettings)
      .mockReturnValueOnce(readFirst.promise)
      .mockReturnValueOnce(readSecond.promise);
    open();
    await waitFor(() => expect(rowSelection(1)?.getElement()).toBeVisible());
    openSettings(1);
    await waitFor(() => {
      const loading = editor()
        ?.findContent()
        .find('[data-testid="subscription-settings-read-status"]')
        ?.findStatusIndicator()
        ?.getElement();
      expect(loading).toHaveTextContent('Loading subscription settings');
    });
    select(2);
    expect(editor()).toBeNull();
    fireEvent.click(action('Subscription settings'));
    readSecond.resolve({ FilterPolicy: replacement });
    await waitFor(() => expectPolicy(replacement));
    await act(async () => {
      readFirst.resolve({ FilterPolicy: policy });
    });
    expectPolicy(replacement);
    expect(policyTextarea()).not.toHaveValue(policy);
    expect(editor()?.findContent().getElement()).not.toHaveTextContent(first.arn);
  });

  it.each(['detail first', 'list first'] as const)(
    'keeps the write result when the follow-up reads resolve %s',
    async (order) => {
      const refreshedDetails = hold<api.SubscriptionSettingsAttributes>();
      const refreshedList = hold<api.SubscriptionPage>();
      vi.mocked(api.listSubscriptions)
        .mockResolvedValueOnce({ subscriptions: [first] })
        .mockReturnValueOnce(refreshedList.promise);
      vi.mocked(api.getSubscriptionSettings)
        .mockResolvedValueOnce({ FilterPolicy: policy })
        .mockReturnValueOnce(refreshedDetails.promise);
      vi.mocked(api.setSubscriptionSetting).mockResolvedValue(undefined);
      holdDeliveries({});
      open();
      await waitFor(() => expect(rowSelection(1)?.getElement()).toBeVisible());
      openSettings(1);
      await waitFor(() => expectPolicy(policy));
      const policyInput = policyTextarea();
      if (!policyInput) {
        throw new Error('Filter policy textarea is missing');
      }
      fireEvent.change(policyInput, { target: { value: replacement } });
      const save = editor()?.findContent().findButton('[data-testid="subscription-settings-save-policy"]');
      expect(save?.getElement()).toHaveTextContent('Save filter policy');
      save?.click();
      await waitFor(expectSettingsFlash);
      await waitFor(() => {
        expect(api.getSubscriptionSettings).toHaveBeenCalledTimes(2);
        expect(api.listSubscriptions).toHaveBeenCalledTimes(2);
      });
      expectOpenEditor();
      if (order === 'detail first') {
        refreshedDetails.resolve({ FilterPolicy: replacement, RawMessageDelivery: 'true' });
        await waitFor(() => {
          const rawDelivery = editor()
            ?.findContent()
            .findFormField('[data-testid="subscription-raw-message-delivery"]');
          expect(rawDelivery?.findControl()?.findSelect()?.findTrigger().getElement()).toHaveTextContent('On');
        });
        expectPolicy(replacement);
        refreshedList.resolve({ subscriptions: [first] });
        await waitFor(() => {
          expect(isDisabled(action('Subscription settings'))).toBe(false);
        });
        expectOpenEditor();
        expect(editor()?.findContent().find('.aws-area-value-address')?.getElement().textContent).toBe(first.arn);
        expectSettingsFlash();
      } else {
        refreshedList.resolve({ subscriptions: [] });
        await waitFor(() => {
          expect(editor()).toBeNull();
        });
        await act(async () => {
          refreshedDetails.resolve({ FilterPolicy: replacement });
        });
        expectSettingsFlash();
      }
    },
  );

  describe('while the same topic is read again', () => {
    const OTHER_ARN = 'arn:aws:sns:us-east-1:000000000000:invoices';
    const pathOf = (arn: string) => `/aws/sns/topics/topic/${encodeURIComponent(arn)}`;
    const topicRead = (confirmed: number, arn = TOPIC_ARN): api.TopicRead => ({
      found: true,
      topic: { arn, fifo: false, contentBasedDeduplication: false, confirmed, pending: 0 },
    });
    const refused = (operation: string) =>
      new RequestError({ kind: 'other', operation, code: 'InternalError', message: 'it broke' });
    const reads = [api.getTopic, api.listSubscriptions, api.readDelivery, api.getSubscriptionSettings];
    const readCounts = () => reads.map((read) => vi.mocked(read).mock.calls.length);

    function topicRefresh() {
      const button = PAGE.findContentLayout()?.findHeader()?.findHeader()?.findActions()?.findButton();
      if (!button) {
        throw new Error('Missing the topic Refresh button');
      }
      expect(button.getElement()).toHaveAccessibleName('Refresh');
      return button;
    }

    function topicStatus() {
      return PAGE.findContentLayout()
        ?.findContent()
        ?.findAllStatusIndicators()
        .map((indicator) => text(indicator.getElement()));
    }

    function trigger(how: 'Refresh' | 'reconnect') {
      if (how === 'Refresh') {
        topicRefresh().click();
      } else {
        connection.set(notStartedResult());
        connection.set(connectedResult());
      }
    }

    function expectKept() {
      expect(PAGE.findTabs()).not.toBeNull();
      expect(rowSelection(2)?.getElement()).toBeChecked();
      expectOpenEditor();
      expect(editor()?.findContent().find('.aws-area-value-address')?.getElement().textContent).toBe(second.arn);
      expectPolicy(replacement);
    }

    /** The second subscription selected, its settings open and an unsaved filter policy typed. */
    async function openDraft() {
      vi.mocked(api.getTopic).mockReset().mockResolvedValue(topicRead(2));
      holdSubscriptions({ '': { subscriptions: [first, second] } });
      holdDeliveries({});
      vi.mocked(api.getSubscriptionSettings).mockReset().mockResolvedValue({ FilterPolicy: policy });
      const router = open();
      await waitFor(() => expect(rowSelection(2)?.getElement()).toBeVisible());
      openSettings(2);
      await waitFor(() => expectPolicy(policy));
      fireEvent.change(policyTextarea() as HTMLTextAreaElement, { target: { value: replacement } });
      expectKept();
      await waitFor(() => expect(topicRefresh().findLoadingIndicator()).toBeNull());
      return router;
    }

    it.each(['Refresh', 'reconnect'] as const)(
      '%s → the selection, the open settings and the typed policy stay, the button is busy, and everything shown is read afresh',
      async (how) => {
        await openDraft();
        const before = readCounts();
        const counts = hold<api.TopicRead>();
        const list = hold<api.SubscriptionPage>();
        const settings = hold<api.SubscriptionSettingsAttributes>();
        // The page's own read of the topic, and the open settings' read of its type.
        vi.mocked(api.getTopic).mockReturnValue(counts.promise);
        vi.mocked(api.listSubscriptions).mockReturnValue(list.promise);
        vi.mocked(api.getSubscriptionSettings).mockReturnValue(settings.promise);
        holdDeliveries({ [queueArn('jobs')]: { kind: 'allowed' }, [queueArn('archive')]: { kind: 'allowed' } });

        trigger(how);
        await waitFor(() => {
          expect(readCounts()).toEqual(before.map((count, index) => count + (index === 0 || index === 2 ? 2 : 1)));
        });
        expect(topicRefresh().findLoadingIndicator()).not.toBeNull();
        expect(topicStatus()).not.toContain('Loading topic');
        expectKept();
        topicRefresh().click();
        expect(vi.mocked(api.getTopic).mock.calls.length).toBe((before[0] ?? 0) + 2);

        await act(async () => {
          counts.resolve(topicRead(3));
          list.resolve({ subscriptions: [sqs('new'), second] });
          settings.resolve({ FilterPolicy: '{"color":["green"]}' });
        });
        await expectText('3 confirmed, 0 pending');
        await expectRows([
          ['sqs', queueArn('new'), 'Confirmed', 'No permission'],
          ['sqs', queueArn('archive'), 'Confirmed', 'Allowed'],
        ]);
        await waitFor(() => expect(topicRefresh().findLoadingIndicator()).toBeNull());
        expect(editor()?.findContent().getElement()).toHaveTextContent('{"color":["green"]}');
        expectKept();
      },
    );

    it('reconnected after a refused list → the list is read again with the selection and the typed policy kept', async () => {
      await openDraft();
      vi.mocked(api.listSubscriptions).mockRejectedValue(refused('ListSubscriptionsByTopic'));
      topicRefresh().click();
      await waitFor(() => expect(table().findEmptySlot()?.findButton()?.getElement()).toHaveTextContent('Retry'));
      holdSubscriptions({ '': { subscriptions: [first, second] } });
      trigger('reconnect');
      await waitFor(() => expect(rowSelection(2)?.getElement()).toBeVisible());
      expectKept();
    });

    it.each(['Refresh', 'reconnect'] as const)(
      '%s finds the selected subscription gone → its selection and settings go, the tabs stay',
      async (how) => {
        await openDraft();
        holdSubscriptions({ '': { subscriptions: [first] } });
        trigger(how);
        await waitFor(() => expect(editor()).toBeNull());
        expect(table().findRows()).toHaveLength(1);
        expect(rowSelection(1)?.getElement()).not.toBeChecked();
        expect(isDisabled(action('Subscription settings'))).toBe(true);
      },
    );

    it.each(['Refresh', 'reconnect'] as const)(
      '%s refused → the failure in place of the tabs; "Retry" shows "Loading topic", then "Topic not found"',
      async (how) => {
        await openDraft();
        vi.mocked(api.getTopic).mockRejectedValue(refused('GetTopicAttributes'));
        trigger(how);
        const retry = await screen.findByRole('button', { name: 'Retry' });
        expect(PAGE.findContentLayout()?.findContent()?.getElement()).toHaveTextContent('InternalError: it broke');
        expect(PAGE.findTabs()).toBeNull();
        expect(topicRefresh().findLoadingIndicator()).toBeNull();

        const answer = hold<api.TopicRead>();
        vi.mocked(api.getTopic).mockReturnValue(answer.promise);
        fireEvent.click(retry);
        await waitFor(() => expect(topicStatus()).toEqual(['Loading topic']));
        expect(PAGE.findTabs()).toBeNull();
        answer.resolve({ found: false });
        expect(await screen.findByText('Topic not found')).toBeVisible();

        vi.mocked(api.getTopic).mockReturnValue(new Promise(() => undefined));
        topicRefresh().click();
        await waitFor(() => expect(topicStatus()).toEqual(['Loading topic']));
        expect(screen.queryByText('Topic not found')).toBeNull();
      },
    );

    it('another topic opened after a "Refresh", and the first one again → each starts from "Loading topic", nothing kept', async () => {
      const router = await openDraft();
      const calls = vi.mocked(api.getTopic).mock.calls.length;
      topicRefresh().click();
      await waitFor(() => expect(vi.mocked(api.getTopic).mock.calls.length).toBe(calls + 2));
      await waitFor(() => expect(topicRefresh().findLoadingIndicator()).toBeNull());
      expectKept();

      vi.mocked(api.getTopic).mockReturnValue(new Promise(() => undefined));
      for (const arn of [OTHER_ARN, TOPIC_ARN]) {
        await act(async () => {
          await router.navigate(pathOf(arn));
        });
        await waitFor(() => expect(topicStatus()).toEqual(['Loading topic']));
        expect(vi.mocked(api.getTopic).mock.lastCall?.[1]).toBe(arn);
        expect(PAGE.findTabs()).toBeNull();
        expect(editor()).toBeNull();
      }
    });
  });
});
