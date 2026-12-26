import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createContext, useContext } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { engineSession } from '../../../../../../lib/aws/engine-session';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';

const SET = 'Set reserved concurrency';
const EDIT = 'Edit reserved concurrency';
const REMOVE = 'Remove reservation';
const RULE = 'Enter a whole number from 0 to 2147483647.';
const ZERO_WARNING = 'With 0 reserved, synchronous invocations are refused.';
const LIMIT = 'The function reached its reserved concurrency limit.';
const ZERO_CONFIRMED = 'Reserved concurrency is set to 0.';
const THROTTLED = 'TooManyRequestsException';
const RATE = 'Rate Exceeded.';
const UNAVAILABLE = 'Not implemented by the emulator';
const GET = 'GetFunctionConcurrency';
const PUT = 'PutFunctionConcurrency';
const DELETE = 'DeleteFunctionConcurrency';

const functionPath = (name = 'orders', tab = 'configuration') =>
  `/aws/lambda/functions/function/${name}${tab === 'test' ? '' : `?tab=${tab}`}`;
const detailPath = (name = 'orders') => `/2015-03-31/functions/${name}`;
const concurrencyPath = (method: string, name = 'orders') =>
  `/${method === 'GET' ? '2019-09-30' : '2017-10-31'}/functions/${name}/concurrency`;

const SESSION_PATH = '/__emuforge/session';
const SESSION_TOKEN = 'lambda-concurrency-test';

type Answer = Response | Promise<Response>;

function refusal(status: number, code: string, message: string) {
  return Response.json({ message }, { status, headers: { 'x-amzn-errortype': code } });
}

function hold() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Response>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { resolve, reject, promise };
}

function reservationAnswer(value: number | null) {
  return Response.json({ ReservedConcurrentExecutions: value });
}

class FakeEngine {
  /** New requests reach no engine. One already held is answered or failed by its case. */
  down = false;
  reservations = new Map<string, number>();
  requests: { method: string; path: string }[] = [];
  writes: { method: string; path: string; search: string; body: unknown }[] = [];
  invocations: { path: string; search: string; type: string | null; log: string | null; event: string }[] = [];
  read: (name: string) => Answer = (name) => reservationAnswer(this.reservations.get(name) ?? null);
  write: (method: string) => Answer = (method) =>
    method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({});
  invoke: () => Answer = () => refusal(429, THROTTLED, RATE);
  detailAnswer = (name: string) =>
    Response.json({
      Configuration: {
        FunctionName: name,
        FunctionArn: `arn:aws:lambda:us-east-1:000000000000:function:${name}`,
        State: 'Active',
        LastUpdateStatus: 'Successful',
      },
    });
  updatingAnswer = (name: string) =>
    Response.json({
      Configuration: {
        FunctionName: name,
        FunctionArn: `arn:aws:lambda:us-east-1:000000000000:function:${name}`,
        State: 'Active',
        LastUpdateStatus: 'InProgress',
      },
    });
  detail: (name: string) => Answer = this.detailAnswer;
  sessionAnswer = () => Response.json({ token: SESSION_TOKEN });
  session: () => Answer = this.sessionAnswer;

  count(method: string, path: string) {
    return this.requests.filter((request) => request.method === method && request.path === path).length;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    const { method } = request;
    this.requests.push({ method, path });
    if (this.down) throw new TypeError('Failed to fetch');
    if (path === SESSION_PATH) return this.session();

    const concurrency = /^\/(?:2019-09-30|2017-10-31)\/functions\/([^/]+)\/concurrency$/.exec(path);
    const name = concurrency?.[1];
    if (name !== undefined) {
      if (method === 'GET') return this.read(name);
      const body = method === 'PUT' ? ((await request.json()) as { ReservedConcurrentExecutions: number }) : null;
      this.writes.push({ method, path, search: url.search, body });
      const result = await this.write(method);
      if (result.ok) {
        if (body === null) this.reservations.delete(name);
        else this.reservations.set(name, body.ReservedConcurrentExecutions);
      }
      return result;
    }

    const detail = /^\/2015-03-31\/functions\/([^/]+)$/.exec(path);
    if (detail?.[1] !== undefined) return this.detail(detail[1]);
    if (path.endsWith('/configuration')) return Response.json({});
    if (path.includes('/tags/')) return Response.json({ Tags: {} });
    if (path.endsWith('/url')) return refusal(404, 'ResourceNotFoundException', 'No function URL.');
    if (path.endsWith('/versions'))
      return Response.json({ Versions: [{ Version: '$LATEST' }, { Version: '4', Description: 'Published' }] });
    if (path.endsWith('/aliases')) return Response.json({ Aliases: [{ Name: 'live', FunctionVersion: '4' }] });
    if (path.endsWith('/invocations')) {
      this.invocations.push({
        path,
        search: url.search,
        type: request.headers.get('x-amz-invocation-type'),
        log: request.headers.get('x-amz-log-type'),
        event: await request.text(),
      });
      return this.invoke();
    }
    throw new Error(`Unexpected request ${method} ${path}`);
  };
}

let engine: FakeEngine;
let port = 9850;
beforeEach(() => {
  engine = new FakeEngine();
  vi.stubGlobal('fetch', engine.fetch);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TestConnection = createContext<AreaConnection>({ engineOrigin: undefined, result: undefined });
let reportConnected: () => void;
let reportUnreachable: () => void;

function ConnectedArea() {
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={0}
      connection={useContext(TestConnection)}
    />
  );
}

function open(tab = 'configuration') {
  // Studio leaves reconnect reads to the function page after a fresh health result.
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnReconnect: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: <ConnectedArea />,
      },
    ],
    { initialEntries: [functionPath('orders', tab)] },
  );
  const engineOrigin = engineEndpoint(++port);
  const view = (result: CheckResult) => (
    <QueryClientProvider client={client}>
      <TestConnection.Provider value={{ engineOrigin, result }}>
        <RouterProvider router={router} />
      </TestConnection.Provider>
    </QueryClientProvider>
  );
  const connected = () =>
    view({
      kind: 'connected',
      checkedAt: Date.now(),
      emulator: { endpoint: 'https://127.0.0.1:9700', port: 9700 },
    });
  const { rerender } = render(connected());
  reportConnected = () => rerender(connected());
  reportUnreachable = () => {
    rerender(view({ kind: 'engine-unreachable', checkedAt: Date.now(), lastEmulatorPort: 9700 }));
    expect(document.body).toHaveTextContent(`The EmuForge engine at ${engineOrigin} is not answering`);
  };
  return router;
}

function sectionContainer(title: string) {
  const container = createWrapper(document.body)
    .findAllContainers()
    .find((entry) => entry.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title);
  if (!container) throw new Error(`Expected the ${title} section.`);
  return container;
}

const section = (title = 'Reserved concurrency') => within(sectionContainer(title).getElement());

const button = (name: string) => screen.getByRole('button', { name });
const checkValue = async (value: string) => {
  await waitFor(() => expect(section().getByText(value, { exact: true })).toBeVisible());
};

async function openDialog(title: string) {
  const opener = await screen.findByRole('button', { name: title });
  await waitFor(() => expect(opener).toBeEnabled());
  await userEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: title });
  return { opener, dialog, scope: within(dialog) };
}

function reservationField(dialog: HTMLElement) {
  return within(dialog).getByRole('textbox', { name: 'Reserved concurrency' });
}

function enter(dialog: HTMLElement, value: string) {
  fireEvent.change(reservationField(dialog), { target: { value } });
}

function getTargetSelect() {
  const select = createWrapper(document.body).findSelect();
  if (select === null) throw new Error('Expected the invoke target selector.');
  return select;
}

async function selectTarget(target: string) {
  act(() => getTargetSelect().openDropdown());
  await waitFor(() => expect(getTargetSelect().findDropdown().findOptionByValue(target)?.getElement()).toBeVisible());
  act(() => getTargetSelect().selectOptionByValue(target));
}

function submitWrite(scope: ReturnType<typeof within>, name: string) {
  fireEvent.click(scope.getByRole('button', { name }));
}

describe('Reserved concurrency', () => {
  it('reads by unqualified name, shows absence and refreshes externally changed zero and positive values', async () => {
    open();
    await checkValue('Not reserved');
    expect(section().getByText('Reserved concurrent executions')).toBeVisible();
    expect(section().queryByText(ZERO_WARNING)).not.toBeInTheDocument();
    expect(engine.count('GET', concurrencyPath('GET'))).toBe(1);
    expect(screen.queryByRole('button', { name: REMOVE })).not.toBeInTheDocument();
    const first = await openDialog(SET);
    expect(reservationField(first.dialog)).toHaveValue('');
    await userEvent.click(first.scope.getByRole('button', { name: 'Cancel' }));

    for (const value of [0, 12]) {
      engine.reservations.set('orders', value);
      await userEvent.click(button('Refresh'));
      await checkValue(String(value));
      expect(section().getByText('Reserved concurrent executions')).toBeVisible();
      if (value === 0) expect(section().getByText(ZERO_WARNING)).toBeVisible();
      else expect(section().queryByText(ZERO_WARNING)).not.toBeInTheDocument();
      expect(button(REMOVE)).toBeEnabled();
      const { dialog, scope } = await openDialog(EDIT);
      expect(reservationField(dialog)).toHaveValue(String(value));
      await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    }
    expect(engine.count('GET', concurrencyPath('GET'))).toBe(3);
    expect(engine.writes).toEqual([]);
  });

  it('shows the rule and zero warning before saving and rejects blank, fractional, negative and overflowing input', async () => {
    open();
    const { dialog, scope } = await openDialog(SET);
    expect(scope.getByText(RULE)).toBeVisible();
    expect(scope.getByText(ZERO_WARNING)).toBeVisible();
    for (const value of ['', '0.5', '-1', '2147483648']) {
      enter(dialog, value);
      submitWrite(scope, 'Save');
      expect(reservationField(dialog)).toBeInvalid();
      expect(reservationField(dialog)).toHaveFocus();
      expect(scope.getAllByText(RULE)).toHaveLength(2);
    }
    expect(engine.writes).toEqual([]);
    enter(dialog, '2147483647');
    submitWrite(scope, 'Save');
    await checkValue('2147483647');
    expect(engine.writes[0]?.body).toEqual({ ReservedConcurrentExecutions: 2147483647 });
    const unchanged = await openDialog(EDIT);
    expect(unchanged.scope.getByRole('button', { name: 'Save' })).toBeDisabled();
    submitWrite(unchanged.scope, 'Save');
    expect(engine.writes).toHaveLength(1);
  });

  it('sets zero, edits to a positive number, and removes only after confirmation', async () => {
    open();
    const zero = await openDialog(SET);
    enter(zero.dialog, '0');
    submitWrite(zero.scope, 'Save');
    await checkValue('0');
    expect(screen.getByText('Reserved concurrency set to 0.')).toBeVisible();

    const positive = await openDialog(EDIT);
    enter(positive.dialog, '14');
    submitWrite(positive.scope, 'Save');
    await checkValue('14');
    expect(screen.getByText('Reserved concurrency set to 14.')).toBeVisible();

    const cancelled = await openDialog(REMOVE);
    expect(cancelled.dialog).toHaveTextContent('Remove the reservation for orders?');
    await userEvent.click(cancelled.scope.getByRole('button', { name: 'Cancel' }));
    await checkValue('14');

    const removal = await openDialog(REMOVE);
    submitWrite(removal.scope, REMOVE);
    await checkValue('Not reserved');
    expect(screen.getByText('Reservation removed.')).toBeVisible();
    expect(engine.writes).toEqual([
      { method: 'PUT', path: concurrencyPath('PUT'), search: '', body: { ReservedConcurrentExecutions: 0 } },
      { method: 'PUT', path: concurrencyPath('PUT'), search: '', body: { ReservedConcurrentExecutions: 14 } },
      { method: 'DELETE', path: concurrencyPath('DELETE'), search: '', body: null },
    ]);
    await waitFor(() => expect(engine.count('GET', detailPath())).toBe(4));
    expect(engine.count('GET', concurrencyPath('GET'))).toBe(4);
  });

  it('loads and retries independently, and preserves a successful save when its follow-up read fails', async () => {
    const initial = hold();
    const loadRefusal = () => refusal(400, 'InvalidParameterValueException', 'The reservation could not be read.');
    engine.read = () => initial.promise;
    open();
    const loading = await screen.findByText('Loading reserved concurrency…');
    expect(loading).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit general configuration' })).toBeEnabled();
    expect(screen.queryByText('Not reserved')).not.toBeInTheDocument();

    await act(async () => initial.resolve(loadRefusal()));
    expect(await screen.findByText('Could not load reserved concurrency.')).toBeVisible();
    expect(section().getByText('InvalidParameterValueException')).toBeVisible();
    expect(screen.queryByRole('button', { name: SET })).not.toBeInTheDocument();

    engine.read = () => reservationAnswer(null);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry reserved concurrency' }));
    await checkValue('Not reserved');

    const { dialog, scope } = await openDialog(SET);
    engine.read = loadRefusal;
    enter(dialog, '11');
    submitWrite(scope, 'Save');
    expect(await screen.findByText('Reserved concurrency set to 11.')).toBeVisible();
    expect(await screen.findByText('Could not load reserved concurrency.')).toBeVisible();
    expect(screen.queryByText('Not reserved')).not.toBeInTheDocument();
    expect(button(SET)).toBeDisabled();
  });

  it.each(['reservation first', 'function first'])('keeps success when refreshed data arrives %s', async (order) => {
    const deferredReservation = hold();
    const deferredFunction = hold();
    open();
    const { dialog, scope } = await openDialog(SET);
    engine.read = () => deferredReservation.promise;
    engine.detail = () => deferredFunction.promise;

    enter(dialog, '6');
    submitWrite(scope, 'Save');
    expect(await screen.findByText('Reserved concurrency set to 6.')).toBeVisible();
    await waitFor(() => {
      expect(engine.count('GET', concurrencyPath('GET'))).toBe(2);
      expect(engine.count('GET', detailPath())).toBe(2);
    });

    const settleReservation = async () => {
      await act(async () => deferredReservation.resolve(reservationAnswer(6)));
      await checkValue('6');
    };
    const settleFunction = async () => {
      await act(async () => deferredFunction.resolve(engine.detailAnswer('orders')));
      await waitFor(() => expect(button('Refresh')).toBeEnabled());
    };
    if (order === 'reservation first') {
      await settleReservation();
      await settleFunction();
    } else {
      await settleFunction();
      expect(screen.getByText('Loading reserved concurrency…')).toBeVisible();
      await settleReservation();
    }
    expect(screen.getAllByText('Reserved concurrency set to 6.')).toHaveLength(1);
    await checkValue('6');
  });

  it.each([SET, EDIT, REMOVE])('dismisses %s through Cancel or Escape and restores focus', async (action) => {
    if (action !== SET) engine.reservations.set('orders', 0);
    open();
    for (const dismissal of ['Cancel', 'Escape']) {
      const { dialog, opener, scope } = await openDialog(action);
      if (action !== REMOVE) enter(dialog, '10');
      const cancel = scope.getByRole('button', { name: 'Cancel' });
      if (dismissal === 'Cancel') await userEvent.click(cancel);
      else fireEvent.keyDown(cancel, { key: 'Escape', keyCode: 27 });
      await waitFor(() => {
        expect(dialog).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
      });
    }
    expect(engine.writes).toEqual([]);
  });

  it.each([SET, EDIT, REMOVE])('keeps focus and sends a single request while %s is pending', async (action) => {
    if (action !== SET) engine.reservations.set('orders', 4);
    const answer = hold();
    engine.write = () => answer.promise;
    open();
    const { dialog, scope } = await openDialog(action);
    if (action !== REMOVE) enter(dialog, '10');
    const confirm = scope.getByRole('button', { name: action === REMOVE ? REMOVE : 'Save' });
    await userEvent.click(confirm);
    await waitFor(() => expect(engine.writes).toHaveLength(1));
    expect(confirm).toHaveFocus();
    fireEvent.click(confirm);
    fireEvent.keyDown(confirm, { key: 'Escape', keyCode: 27 });
    expect(dialog).toBeVisible();
    expect(confirm).toHaveFocus();
    expect(engine.writes).toHaveLength(1);

    await act(async () =>
      answer.resolve(refusal(400, 'InvalidParameterValueException', 'The capacity is unavailable.')),
    );
    expect(await scope.findByText(action === REMOVE ? `${DELETE} failed` : `${PUT} failed`)).toBeVisible();
    expect(scope.getByText('InvalidParameterValueException')).toBeVisible();
    expect(scope.getByText(/The capacity is unavailable/)).toBeVisible();
    expect(
      screen.queryByText(action === REMOVE ? 'Reservation removed.' : 'Reserved concurrency set to 10.'),
    ).not.toBeInTheDocument();
    if (action === REMOVE) expect(dialog).toHaveTextContent('Remove the reservation for orders?');
    else expect(reservationField(dialog)).toHaveValue('10');
  });

  const failures = [
    {
      kind: 'denied',
      answer: () => refusal(403, 'AccessDeniedException', 'Missing reservation permission.'),
      text: /Missing reservation permission/,
    },
    {
      kind: 'engine unreachable',
      answer: () => Promise.reject(new TypeError('Failed to fetch')),
      text: /Check that the EmuForge engine is running/,
    },
    {
      kind: 'emulator unreachable',
      answer: () => refusal(424, 'EmulatorUnavailable', 'The engine could not reach the emulator.'),
      text: /Check that the emulator is running and connected to the engine/,
    },
    {
      kind: 'unavailable',
      answer: () => refusal(501, 'NotImplementedException', 'Reservation operation unavailable.'),
      text: UNAVAILABLE,
    },
  ];

  for (const operation of [GET, PUT, DELETE]) {
    it.each(failures)(`${operation} shows the $kind failure and recovery`, async ({ kind, answer, text }) => {
      const checkingRead = operation === GET;
      const removing = operation === DELETE;
      if (removing) engine.reservations.set('orders', 1);
      if (checkingRead) engine.read = answer;
      else engine.write = answer;

      open();
      const write = checkingRead ? undefined : await openDialog(removing ? REMOVE : SET);
      const focused = vi.fn((event: FocusEvent) => event.target);
      if (write !== undefined) {
        const { dialog, scope } = write;
        dialog.addEventListener('focusin', focused);
        if (!removing) enter(dialog, '7');
        submitWrite(scope, removing ? REMOVE : 'Save');
      }

      await waitFor(() => {
        const alert =
          write === undefined
            ? section().getByRole('alert')
            : write.scope.getByRole('group', { name: new RegExp(operation) });
        const failure = within(alert);
        expect(failure.getByText(text)).toBeVisible();
        expect(failure.getByText(new RegExp(operation))).toBeVisible();
        if (write !== undefined) {
          expect(alert).toHaveFocus();
          expect(focused.mock.results.filter(({ value }) => value === alert)).toHaveLength(1);
          expect(write.scope.queryByRole('alert')).not.toBeInTheDocument();
        }
      });
      expect(screen.queryByText('Reserved concurrency set to 7.')).not.toBeInTheDocument();
      expect(screen.queryByText('Reservation removed.')).not.toBeInTheDocument();
      if (write !== undefined && !removing) expect(reservationField(write.dialog)).toHaveValue('7');
      if (kind === 'unavailable') {
        if (checkingRead) {
          expect(section().getByRole('button', { name: 'Retry reserved concurrency' })).toBeDisabled();
        } else {
          const dialog = screen.getByRole('dialog', { name: removing ? REMOVE : SET });
          expect(within(dialog).getByRole('button', { name: removing ? REMOVE : 'Save' })).toHaveAttribute(
            'aria-disabled',
            'true',
          );
          await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
          expect(button(removing ? REMOVE : SET)).toHaveAttribute('aria-disabled', 'true');
        }
      }
    });
  }

  it('announces each identical edit refusal once while retaining the reservation draft', async () => {
    engine.reservations.set('orders', 1);
    engine.write = () => refusal(403, 'AccessDeniedException', 'Missing reservation permission.');
    open();
    const { dialog, scope } = await openDialog(EDIT);
    enter(dialog, '7');
    const input = reservationField(dialog);
    const name = /Access denied.*PutFunctionConcurrency.*Missing reservation permission/;
    const focused = vi.fn((event: FocusEvent) => event.target);
    dialog.addEventListener('focusin', focused);

    submitWrite(scope, 'Save');
    const first = await scope.findByRole('group', { name });
    expect(first).toHaveFocus();

    input.focus();
    enter(dialog, '8');
    expect(input).toHaveFocus();
    expect(scope.getByRole('group', { name })).toBe(first);
    expect(engine.writes).toHaveLength(1);

    submitWrite(scope, 'Save');
    await waitFor(() => expect(engine.writes).toHaveLength(2));
    const second = await scope.findByRole('group', { name });
    expect(second).toHaveFocus();
    expect(focused.mock.results.map(({ value }) => value)).toEqual([first, input, second]);
    expect(second.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    expect(input).toHaveValue('8');
    await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
    await checkValue('1');
  });

  it.each(['draft', 'write', 'read'])('discards prior function %s on navigation', async (previous) => {
    const pending = hold();
    engine.reservations.set('invoices', 3);
    if (previous === 'read') engine.read = (name) => (name === 'orders' ? pending.promise : reservationAnswer(3));
    if (previous === 'write') engine.write = () => pending.promise;

    const router = open();
    if (previous === 'read') {
      await screen.findByText('Loading reserved concurrency…');
      await waitFor(() => expect(engine.count('GET', concurrencyPath('GET'))).toBe(1));
    } else {
      const { dialog, scope } = await openDialog(SET);
      enter(dialog, '20');
      if (previous === 'write') {
        submitWrite(scope, 'Save');
        await waitFor(() => expect(engine.writes).toHaveLength(1));
      }
    }
    await act(() => router.navigate(functionPath('invoices')));
    await checkValue('3');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(async () => pending.resolve(reservationAnswer(20)));
    expect(section().queryByText('20')).not.toBeInTheDocument();
    expect(screen.queryByText('Reserved concurrency set to 20.')).not.toBeInTheDocument();
    expect(engine.count('GET', concurrencyPath('GET', 'invoices'))).toBe(1);
  });
});

describe('Test reservation refusals', () => {
  const event = '{"order":17}';

  async function invokeEvent() {
    const invoke = await screen.findByRole('button', { name: 'Invoke' });
    await waitFor(() => expect(invoke).toBeEnabled());
    fireEvent.change(screen.getByRole('textbox', { name: 'Event JSON' }), { target: { value: event } });
    await userEvent.click(invoke);
  }

  it.each([undefined, '4', 'live'])('confirms zero afresh for target %s without repeating Invoke', async (target) => {
    engine.reservations.set('orders', 8);
    const router = open();
    await checkValue('8');
    engine.reservations.set('orders', 0);
    await act(() => router.navigate(functionPath('orders', 'test')));
    if (target !== undefined) {
      await screen.findByText('Not invoked yet');
      await selectTarget(target);
    }

    await invokeEvent();
    await waitFor(() => {
      const result = section('Result');
      expect(result.getByText(LIMIT)).toBeVisible();
      expect(result.getByText(ZERO_CONFIRMED)).toBeVisible();
      expect(result.getByText(THROTTLED)).toBeVisible();
      expect(result.getByText(/Rate Exceeded\./)).toBeVisible();
      expect(result.getByText(/Submitted target/)).toHaveTextContent(target ?? '$LATEST');
    });
    const announcement = screen.getByText(
      `The invocation was refused. ${THROTTLED}. ${RATE} ${LIMIT} ${ZERO_CONFIRMED}`,
    );
    expect(announcement.closest('[aria-live="polite"]')).toBeInTheDocument();
    expect(engine.invocations).toEqual([
      {
        path: `${detailPath()}/invocations`,
        search: target === undefined ? '' : `?Qualifier=${target}`,
        type: 'RequestResponse',
        log: 'Tail',
        event,
      },
    ]);
    expect(engine.count('GET', concurrencyPath('GET'))).toBe(2);
    const invocation = engine.requests.findIndex(({ path }) => path.endsWith('/invocations'));
    expect(engine.requests.slice(invocation + 1)).toContainEqual({ method: 'GET', path: concurrencyPath('GET') });
  });

  it.each(['positive', 'absent', 'failed'])(
    'keeps only the throttling refusal when the fresh lookup is %s',
    async (read) => {
      engine.read = () =>
        read === 'failed'
          ? refusal(403, 'AccessDeniedException', 'Diagnostic read denied.')
          : reservationAnswer(read === 'positive' ? 7 : null);
      open('test');
      await invokeEvent();
      await waitFor(() => expect(section('Result').getByText(THROTTLED)).toBeVisible());
      expect(section('Result').getByText(/Rate Exceeded\./)).toBeVisible();
      expect(section('Result').queryByText(LIMIT)).not.toBeInTheDocument();
      expect(section('Result').queryByText(ZERO_CONFIRMED)).not.toBeInTheDocument();
      expect(screen.queryByText(/Diagnostic read denied/)).not.toBeInTheDocument();
      expect(engine.count('GET', concurrencyPath('GET'))).toBe(1);
      expect(engine.invocations).toHaveLength(1);
    },
  );

  it.each([
    {
      outcome: 'another refusal',
      response: () => refusal(400, 'InvalidRequestContentException', 'Bad JSON.'),
      text: 'InvalidRequestContentException',
    },
    {
      outcome: 'a handler error',
      response: () => Response.json({ reason: 'Oops' }, { headers: { 'x-amz-function-error': 'Unhandled' } }),
      text: /The function returned an error/,
    },
    { outcome: 'a success', response: () => Response.json({ result: 'sent' }), text: 'Succeeded' },
  ])('keeps $outcome distinct without reading the reservation', async ({ response, text }) => {
    engine.invoke = response;
    open('test');
    await invokeEvent();
    await waitFor(() => expect(section('Result').getByText(text)).toBeVisible());
    expect(section('Result').queryByText(LIMIT)).not.toBeInTheDocument();
    expect(engine.count('GET', concurrencyPath('GET'))).toBe(0);
    expect(engine.invocations).toHaveLength(1);
  });

  it('binds the late confirmation to the submitted target after selecting another target', async () => {
    const pending = hold();
    engine.read = () => pending.promise;
    open('test');
    await screen.findByText('Not invoked yet');
    await selectTarget('4');
    await invokeEvent();
    await waitFor(() => expect(engine.count('GET', concurrencyPath('GET'))).toBe(1));
    await selectTarget('live');
    await act(async () => pending.resolve(reservationAnswer(0)));
    await waitFor(() => expect(section('Result').getByText(LIMIT)).toBeVisible());
    expect(section('Result').getByText(/Submitted target/)).toHaveTextContent('Submitted target 4');
    expect(screen.getByRole('button', { name: /Invoke target/ })).toHaveTextContent('live');
    expect(engine.invocations).toHaveLength(1);
  });
});

const WAIT_FOR_DETAILS = 'Wait for current function details.';
const engineSilent = () => `The EmuForge engine at ${engineEndpoint(port)} is not answering`;

/** The focusable name in a section's heading. */
function headingOf(title: string): HTMLElement {
  const heading = sectionContainer(title).findHeader()?.findHeader()?.findHeadingText();
  const name = heading?.find('[tabindex="-1"]')?.getElement();
  if (name === undefined) throw new Error(`Expected the ${title} heading.`);
  expect(name).toHaveTextContent(title);
  return name;
}

/** The words of each flash message on the page. */
const flashTexts = () =>
  (createWrapper(document.body).findFlashbar()?.findItems() ?? []).map(
    (item) => item.findContent()?.getElement().textContent,
  );

/** An action held back with its reason: focusable, so the reason can be read, and unavailable. */
function expectHeldBack(action: HTMLElement, reason: string) {
  expect(action).toHaveAttribute('aria-disabled', 'true');
  expect(action).toHaveAccessibleDescription(reason);
}

async function expectAvailable(action: HTMLElement) {
  await waitFor(() => expect(action).not.toHaveAttribute('aria-disabled'));
  expect(action).toBeEnabled();
}

/** Leaves the dialog by the named exit. */
async function dismiss(dialog: HTMLElement, exit: string) {
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  if (exit === 'Escape') fireEvent.keyDown(cancel, { key: 'Escape', keyCode: 27 });
  else await userEvent.click(within(dialog).getByRole('button', { name: exit }));
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
}

const LIVE_REGIONS = '[aria-live], [role="alert"], [role="status"]';

/** Every announcement of a refusal from now on: focus moved to it, or its words added to a live region. */
function recordRefusals(words: RegExp): () => string[] {
  const said: string[] = [];
  const handleFocus = ({ target }: FocusEvent) => {
    if (target instanceof Element && target.matches('[role="group"]') && words.test(target.textContent)) {
      said.push('focus');
    }
  };
  const record = (mutations: MutationRecord[]) => {
    for (const { target, addedNodes } of mutations) {
      for (const node of addedNodes) {
        const element = node instanceof Element ? node : null;
        const live =
          (target instanceof Element && target.closest(LIVE_REGIONS) !== null) ||
          element?.matches(LIVE_REGIONS) === true ||
          (element?.querySelector(LIVE_REGIONS) ?? null) !== null;
        if (live && words.test(node.textContent ?? '')) said.push('live region');
      }
    }
  };
  const observer = new MutationObserver(record);
  observer.observe(document.body, { subtree: true, childList: true });
  document.addEventListener('focusin', handleFocus);
  onTestFinished(() => {
    observer.disconnect();
    document.removeEventListener('focusin', handleFocus);
  });
  return () => {
    record(observer.takeRecords());
    return [...said].sort();
  };
}

/** Submits, fails the request and the health check in the given order, and repeats the failed check. */
async function loseEngine(
  order: string,
  dialog: HTMLElement,
  { action, operation, expectDraft }: { action: string; operation: string; expectDraft: () => void },
) {
  const announced = recordRefusals(new RegExp(`did not answer.*${operation}`));
  const request = hold();
  const answer = vi.fn(() => request.promise);
  const write = engine.write;
  engine.write = answer;
  fireEvent.click(within(dialog).getByRole('button', { name: action }));
  await waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
  const loseHealth = () => {
    engine.down = true;
    reportUnreachable();
    expectDraft();
  };
  if (order === 'health first') loseHealth();
  await act(async () => request.reject(new TypeError('Failed to fetch')));
  const refusal = await within(dialog).findByRole('group', { name: new RegExp(`did not answer.*${operation}`) });
  expect(refusal).toHaveFocus();
  if (order === 'action first') loseHealth();

  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  cancel.focus();
  reportUnreachable();
  engine.write = write;
  // The SDK can attempt a failed request more than once.
  const sent = engine.writes.length;
  const expectKept = (reason: string) => {
    expect(dialog).toBeVisible();
    expect(refusal).toBeVisible();
    expect(cancel).toHaveFocus();
    expect(announced()).toEqual(['focus']);
    expectDraft();
    const submit = within(dialog).getByRole('button', { name: action });
    expectHeldBack(submit, reason);
    fireEvent.click(submit);
    expect(engine.writes).toHaveLength(sent);
  };
  expectKept(engineSilent());
  return { sent, expectKept };
}

/** Takes the browser offline and back with the engine answering. The action stays blocked until a new verification. */
async function interruptBrowser(expectKept: (reason: string) => void, submit: HTMLElement) {
  const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  onTestFinished(() => {
    browserOnline.mockRestore();
    act(() => onlineManager.setOnline(true));
  });
  engine.detail = engine.detailAnswer;
  engine.read = (name) => reservationAnswer(engine.reservations.get(name) ?? null);
  fireEvent(window, new Event('offline'));
  expectKept('Reconnect to verify this function.');
  browserOnline.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expectKept('Wait for a new connection check.');
  reportConnected();
  await expectAvailable(submit);
}

describe('Reserved concurrency through an engine outage', () => {
  const detailReads = () => engine.count('GET', detailPath());
  const sectionReads = () => engine.count('GET', concurrencyPath('GET'));

  /** Holds the function's fresh detail, then lets the engine answer again. */
  async function reconnect(expectKept: (reason: string) => void) {
    const detail = hold();
    const reads = detailReads();
    engine.detail = () => detail.promise;
    engine.down = false;
    reportConnected();
    await waitFor(() => expect(detailReads()).toBe(reads + 1));
    expectKept(WAIT_FOR_DETAILS);
    return detail;
  }

  /** Submits again and answers the section and the function in the order a case names. */
  async function submitAndReread(first: 'section' | 'detail', submit: HTMLElement) {
    const section = hold();
    const detail = hold();
    const counts = { section: sectionReads(), detail: detailReads() };
    engine.read = () => section.promise;
    engine.detail = () => detail.promise;
    fireEvent.click(submit);
    await waitFor(() => {
      expect(sectionReads()).toBe(counts.section + 1);
      expect(detailReads()).toBe(counts.detail + 1);
    });
    const answers = [
      () => section.resolve(reservationAnswer(engine.reservations.get('orders') ?? null)),
      () => detail.resolve(engine.detailAnswer('orders')),
    ];
    for (const answer of first === 'section' ? answers : answers.reverse()) await act(async () => answer());
  }

  describe.each(['action first', 'health first'])('%s', (order) => {
    it('sets the kept count once the function is ready', async () => {
      open();
      const { dialog, scope } = await openDialog(SET);
      enter(dialog, '7');
      const expectDraft = () => expect(reservationField(dialog)).toHaveValue('7');
      const { sent, expectKept } = await loseEngine(order, dialog, { action: 'Save', operation: PUT, expectDraft });
      const updating = await reconnect(expectKept);
      const settled = hold();
      const reads = detailReads();
      engine.detail = () => settled.promise;
      await act(async () => updating.resolve(engine.updatingAnswer('orders')));
      await checkValue('Not reserved');
      expectKept('Wait until the function is ready.');
      await waitFor(() => expect(detailReads()).toBe(reads + 1));
      expectKept('Wait until the function is ready.');
      await act(async () => settled.resolve(engine.detailAnswer('orders')));
      const save = scope.getByRole('button', { name: 'Save' });
      await expectAvailable(save);
      await interruptBrowser(expectKept, save);
      expectDraft();
      expect(engine.writes).toHaveLength(sent);

      await submitAndReread('section', save);
      await checkValue('7');
      expect(engine.writes).toHaveLength(sent + 1);
      expect(engine.writes.at(-1)).toMatchObject({ method: 'PUT', body: { ReservedConcurrentExecutions: 7 } });
      expect(flashTexts()).toEqual(['Reserved concurrency set to 7.']);
      expect(dialog).not.toBeInTheDocument();
    });

    it('edits the kept count only after the current reservation is read', async () => {
      engine.reservations.set('orders', 7);
      open();
      const { dialog, scope } = await openDialog(EDIT);
      enter(dialog, '8');
      const expectDraft = () => expect(reservationField(dialog)).toHaveValue('8');
      const { sent, expectKept } = await loseEngine(order, dialog, { action: 'Save', operation: PUT, expectDraft });
      const current = hold();
      const reads = sectionReads();
      engine.read = () => current.promise;
      const detail = await reconnect(expectKept);
      await act(async () => detail.resolve(engine.detailAnswer('orders')));
      await waitFor(() => expect(sectionReads()).toBe(reads + 1));
      expectKept('Loading reserved concurrency…');
      await act(async () => current.resolve(reservationAnswer(7)));
      const save = scope.getByRole('button', { name: 'Save' });
      await expectAvailable(save);
      await interruptBrowser(expectKept, save);
      expectDraft();

      await submitAndReread('detail', save);
      await checkValue('8');
      expect(engine.writes).toHaveLength(sent + 1);
      expect(engine.writes.at(-1)).toMatchObject({ method: 'PUT', body: { ReservedConcurrentExecutions: 8 } });
      expect(flashTexts()).toEqual(['Reserved concurrency set to 8.']);
    });

    it('removes the same reservation after recovery', async () => {
      engine.reservations.set('orders', 7);
      open();
      const { dialog, scope } = await openDialog(REMOVE);
      const expectDraft = () => expect(dialog).toHaveTextContent('Remove the reservation for orders?');
      const failing = { action: REMOVE, operation: DELETE, expectDraft };
      const { sent, expectKept } = await loseEngine(order, dialog, failing);
      const detail = await reconnect(expectKept);
      await act(async () => detail.resolve(engine.detailAnswer('orders')));
      const remove = scope.getByRole('button', { name: REMOVE });
      await expectAvailable(remove);
      await interruptBrowser(expectKept, remove);
      expectDraft();

      await submitAndReread('section', remove);
      await checkValue('Not reserved');
      expect(engine.writes).toHaveLength(sent + 1);
      expect(engine.writes.at(-1)).toMatchObject({ method: 'DELETE', path: concurrencyPath('DELETE') });
      expect(flashTexts()).toEqual(['Reservation removed.']);
    });
  });

  it.each([
    { title: SET, held: null, exit: 'Escape' },
    { title: EDIT, held: 7, exit: 'Cancel' },
    { title: REMOVE, held: 7, exit: 'Close' },
  ])('moves focus to the section heading when $title closes with $exit in an outage', async ({ title, held, exit }) => {
    if (held !== null) engine.reservations.set('orders', held);
    open();
    const { dialog } = await openDialog(title);
    engine.down = true;
    reportUnreachable();
    await dismiss(dialog, exit);
    expect(headingOf('Reserved concurrency')).toHaveFocus();
    expect(engine.writes).toHaveLength(0);
  });

  it('moves focus to the section heading when the dialog closes before the current reservation is read', async () => {
    open();
    const { dialog, scope } = await openDialog(SET);
    engine.down = true;
    reportUnreachable();
    const current = hold();
    engine.read = () => current.promise;
    engine.down = false;
    reportConnected();
    const save = scope.getByRole('button', { name: 'Save' });
    await waitFor(() => expectHeldBack(save, 'Loading reserved concurrency…'));
    await dismiss(dialog, 'Cancel');
    expect(headingOf('Reserved concurrency')).toHaveFocus();
    await act(async () => current.resolve(reservationAnswer(null)));
    await checkValue('Not reserved');
    expect(engine.writes).toHaveLength(0);
  });

  it('names a failed reservation read as the reason after recovery', async () => {
    open();
    const { dialog, scope } = await openDialog(SET);
    enter(dialog, '7');
    engine.down = true;
    reportUnreachable();
    engine.read = () => refusal(500, 'ServiceException', 'Not read.');
    engine.down = false;
    reportConnected();
    const save = scope.getByRole('button', { name: 'Save' });
    await waitFor(() => expectHeldBack(save, 'Could not load reserved concurrency.'));
    fireEvent.click(save);
    expect(engine.writes).toHaveLength(0);
  });

  it('gives an unchanged reservation no reason while connected', async () => {
    engine.reservations.set('orders', 7);
    open();
    const { scope } = await openDialog(EDIT);
    const save = scope.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    expect(save).not.toHaveAccessibleDescription();
  });

  it.each(['Escape', 'Save'])('leaves focus on the opener after a connected %s', async (exit) => {
    open();
    const { opener, dialog, scope } = await openDialog(SET);
    if (exit === 'Save') {
      enter(dialog, '7');
      await userEvent.click(scope.getByRole('button', { name: 'Save' }));
      await checkValue('7');
      expect(dialog).not.toBeInTheDocument();
    } else {
      await dismiss(dialog, exit);
    }
    expect(opener).toHaveFocus();
  });

  it('closes with Close while the engine is unreachable and stays closed after recovery', async () => {
    engine.reservations.set('orders', 7);
    open();
    const { dialog, scope } = await openDialog(REMOVE);
    const expectDraft = () => expect(dialog).toHaveTextContent('Remove the reservation for orders?');
    const { sent } = await loseEngine('action first', dialog, { action: REMOVE, operation: DELETE, expectDraft });
    await userEvent.click(scope.getByRole('button', { name: 'Close' }));
    expect(dialog).not.toBeInTheDocument();
    reportUnreachable();
    engine.down = false;
    reportConnected();
    await waitFor(() => expect(button(REMOVE)).toBeEnabled());
    await checkValue('7');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(engine.writes).toHaveLength(sent);
  });
});

describe.each([
  { title: SET, held: null, draft: '7', action: 'Save', operation: PUT, saved: 'Reserved concurrency set to 7.' },
  { title: EDIT, held: 7, draft: '8', action: 'Save', operation: PUT, saved: 'Reserved concurrency set to 8.' },
  { title: REMOVE, held: 7, draft: undefined, action: REMOVE, operation: DELETE, saved: 'Reservation removed.' },
])('$title held back by an engine outage', ({ title, held, draft, action, operation, saved }) => {
  const written =
    draft === undefined
      ? { method: 'DELETE', path: concurrencyPath('DELETE'), body: null }
      : { method: 'PUT', path: concurrencyPath('PUT'), body: { ReservedConcurrentExecutions: Number(draft) } };
  const sessions = () => engine.count('GET', SESSION_PATH);
  const detailReads = () => engine.count('GET', detailPath());
  const submitOf = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: action });
  const unsent = () => `Error The EmuForge engine at ${engineEndpoint(port)} did not answer`;

  async function prepare() {
    if (held !== null) engine.reservations.set('orders', held);
    open();
    const { dialog } = await openDialog(title);
    if (draft !== undefined) enter(dialog, draft);
    const expectDraft = () => {
      if (draft === undefined) expect(dialog).toHaveTextContent('Remove the reservation for orders?');
      else expect(reservationField(dialog)).toHaveValue(draft);
    };
    return { dialog, expectDraft };
  }

  /** Holds the function's fresh detail while a health check finds the engine again. */
  function holdVerification() {
    const detail = hold();
    engine.detail = () => detail.promise;
    reportConnected();
    return async () => {
      engine.detail = engine.detailAnswer;
      await act(async () => detail.resolve(engine.detailAnswer('orders')));
    };
  }

  /** A new submission is the only thing that writes, once. */
  async function submitExplicitly(dialog: HTMLElement, expectDraft: () => void, sent: number) {
    await expectAvailable(submitOf(dialog));
    expectDraft();
    expect(engine.writes).toHaveLength(sent);
    fireEvent.click(submitOf(dialog));
    await waitFor(() => expect(flashTexts()).toEqual([saved]));
    expect(dialog).not.toBeInTheDocument();
    expect(engine.writes).toHaveLength(sent + 1);
    expect(engine.writes.at(-1)).toMatchObject(written);
  }

  it.each([
    'comes while the engine is unreachable',
    'comes while the function is verified again',
    'fails while the engine is unreachable',
  ])('sends no write that waited for a session when the session %s', async (moment) => {
    const { dialog, expectDraft } = await prepare();
    const announced = recordRefusals(new RegExp(`^The EmuForge engine at ${engineEndpoint(port)} did not answer$`));
    const session = hold();
    const asked = sessions();
    // As another command does when the engine refuses the token they share.
    engineSession(engineEndpoint(port)).forget(SESSION_TOKEN);
    engine.session = () => session.promise;
    fireEvent.click(submitOf(dialog));
    await waitFor(() => expect(sessions()).toBe(asked + 1));
    const releaseSession = async () => {
      engine.session = engine.sessionAnswer;
      await act(async () => {
        if (moment.startsWith('fails')) session.reject(new TypeError('Failed to fetch'));
        else session.resolve(engine.sessionAnswer());
      });
    };
    const expectHeld = async (reason: string) => {
      await waitFor(() => expect(within(dialog).getByRole('group', { name: unsent() })).toHaveFocus());
      await waitFor(() => expectHeldBack(submitOf(dialog), reason));
      expect(dialog).not.toHaveTextContent(/failed/);
      expect(announced()).toEqual(['focus']);
      expectDraft();
      fireEvent.click(submitOf(dialog));
      expect(engine.writes).toEqual([]);
    };

    reportUnreachable();
    expect(announced()).toEqual([]);
    const verifying = moment.endsWith('verified again');
    if (!verifying) {
      await releaseSession();
      await expectHeld(engineSilent());
    }
    const reads = detailReads();
    const verify = holdVerification();
    if (verifying) await releaseSession();
    // The reading that verifies the function is sent on the new session, and the write is not.
    await waitFor(() => expect(detailReads()).toBe(reads + 1));
    await expectHeld(WAIT_FOR_DETAILS);
    await verify();
    await submitExplicitly(dialog, expectDraft, 0);
  });

  it.each([
    'refused for its session',
    'unanswered, while the engine is unreachable',
    'unanswered, after a new verification',
  ])('sends no second attempt after an outage when the first was %s', async (first) => {
    const { dialog, expectDraft } = await prepare();
    const announced = recordRefusals(new RegExp(`did not answer.*${operation}`));
    const [attempt, session] = [hold(), hold()];
    const write = engine.write;
    engine.write = () => attempt.promise;
    const asked = sessions();
    fireEvent.click(submitOf(dialog));
    await waitFor(() => expect(engine.writes).toHaveLength(1));
    // A further attempt would be answered.
    engine.write = write;
    const waiting = first === 'refused for its session';
    if (waiting) {
      engine.session = () => session.promise;
      await act(async () => attempt.resolve(refusal(401, 'SessionInvalid', 'Unknown session.')));
      await waitFor(() => expect(sessions()).toBe(asked + 1));
    }
    reportUnreachable();
    if (first === 'unanswered, after a new verification') {
      reportConnected();
      await waitFor(() => expect(button(title)).toBeEnabled());
    }
    expect(announced()).toEqual([]);
    engine.session = engine.sessionAnswer;
    await act(async () => {
      if (waiting) session.resolve(engine.sessionAnswer());
      else attempt.reject(new TypeError('Failed to fetch'));
    });
    const refused = await within(dialog).findByRole('group', {
      name: new RegExp(`did not answer.*${operation} failed`),
    });
    expect(refused).toHaveFocus();
    expect(engine.writes).toHaveLength(1);
    reportConnected();
    await submitExplicitly(dialog, expectDraft, 1);
    expect(announced()).toEqual(['focus']);
  });

  it('repeats an unanswered attempt as usual while the engine stays connected', async () => {
    const { dialog } = await prepare();
    const write = engine.write;
    engine.write = () => {
      engine.write = write;
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    fireEvent.click(submitOf(dialog));
    await waitFor(() => expect(flashTexts()).toEqual([saved]));
    expect(dialog).not.toBeInTheDocument();
    expect(engine.writes).toHaveLength(2);
    expect(engine.writes[1]).toEqual(engine.writes[0]);
  });
});
