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

const SECTION = 'Asynchronous invocation';
const SET = 'Set asynchronous invocation settings';
const EDIT = 'Edit asynchronous invocation settings';
const SETTINGS_ACTION = /^(Set|Edit) asynchronous invocation settings$/;
const RETRIES = 'Maximum retry attempts';
const AGE = 'Maximum event age (seconds)';
const RETRY_RULE = 'Choose 0, 1 or 2 retries.';
const AGE_RULE = 'Enter a whole number from 60 to 21600 seconds.';
const EMPTY = 'No asynchronous invocation settings.';
const LOADING = 'Loading asynchronous invocation settings…';
const LOAD_FAILED = 'Could not load asynchronous invocation settings.';
const SAVED = 'Asynchronous invocation settings saved.';
const UNAVAILABLE = 'Not implemented by the emulator';
const NOT_FOUND = 'ResourceNotFoundException';
const GET = 'GetFunctionEventInvokeConfig';
const PUT = 'PutFunctionEventInvokeConfig';
const UPDATE = 'UpdateFunctionEventInvokeConfig';

const functionPath = (name = 'orders') => `/aws/lambda/functions/function/${name}?tab=configuration`;
const detailPath = (name = 'orders') => `/2015-03-31/functions/${name}`;
const settingsPath = (name = 'orders') => `/2019-09-25/functions/${name}/event-invoke-config`;
const functionUrlPath = (name = 'orders') => `/2021-10-31/functions/${name}/url`;

const SESSION_PATH = '/__emuforge/session';
const SESSION_TOKEN = 'lambda-async-invocation-test';

type Answer = Response | Promise<Response>;

interface Settings {
  MaximumRetryAttempts?: number;
  MaximumEventAgeInSeconds?: number;
}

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

class FakeEngine {
  /** New requests reach no engine. One already held is answered or failed by its case. */
  down = false;
  settings = new Map<string, Settings>();
  reads: { path: string; search: string; signal: AbortSignal }[] = [];
  writes: { method: string; path: string; search: string; body: Settings; signal: AbortSignal }[] = [];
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
  readAnswer = (name: string) => {
    const stored = this.settings.get(name);
    return stored === undefined
      ? refusal(404, NOT_FOUND, 'The function has no invocation settings.')
      : Response.json(stored);
  };
  read: (name: string) => Answer = this.readAnswer;
  write: () => Answer = () => Response.json({});

  readCount(path: string) {
    return this.reads.filter((read) => read.path === path).length;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname);
    const { method, signal } = request;
    const { search } = url;
    if (method === 'GET') this.reads.push({ path, search, signal });
    if (this.down) throw new TypeError('Failed to fetch');
    if (path === SESSION_PATH) return this.session();

    const name = /^\/2019-09-25\/functions\/([^/]+)\/event-invoke-config$/.exec(path)?.[1];
    if (name !== undefined) {
      if (method === 'GET') return this.read(name);
      const body = (await request.json()) as Settings;
      this.writes.push({ method, path, search, body, signal });
      const result = await this.write();
      if (result.ok) {
        const previous = method === 'POST' ? this.settings.get(name) : undefined;
        this.settings.set(name, { ...previous, ...body });
      }
      return result;
    }

    const detail = /^\/2015-03-31\/functions\/([^/]+)$/.exec(path)?.[1];
    if (detail !== undefined) return this.detail(detail);
    if (path.endsWith('/url')) return refusal(404, NOT_FOUND, 'No function URL.');
    if (path.endsWith('/configuration')) return Response.json({});
    if (path.endsWith('/concurrency')) return Response.json({ ReservedConcurrentExecutions: 5 });
    if (path.includes('/tags/')) return Response.json({ Tags: {} });
    throw new Error(`Unexpected request ${method} ${path}`);
  };
}

let engine: FakeEngine;
let port = 9860;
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
afterEach(() => vi.unstubAllGlobals());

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

function open() {
  // Studio leaves reconnect reads to the function page after a fresh health result.
  const client = new QueryClient({ defaultOptions: { queries: { refetchOnReconnect: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: <ConnectedArea />,
      },
    ],
    { initialEntries: [functionPath()] },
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

function section(title = SECTION) {
  const container = createWrapper(document.body)
    .findAllContainers()
    .find((entry) => entry.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title);
  if (!container) throw new Error(`Expected the ${title} section.`);
  return container;
}

async function checkValues(retries: string, age: string) {
  await waitFor(() => {
    const items = createWrapper(section().getElement()).findKeyValuePairs()?.findItems();
    expect(
      items
        ?.find((item) => item.findLabel()?.getElement().textContent === RETRIES)
        ?.findValue()
        ?.getElement(),
    ).toHaveTextContent(new RegExp(`^${retries}$`));
    expect(
      items
        ?.find((item) => item.findLabel()?.getElement().textContent === AGE)
        ?.findValue()
        ?.getElement(),
    ).toHaveTextContent(new RegExp(`^${age}$`));
  });
}

async function edit(action = SET) {
  const opener = await screen.findByRole('button', { name: action });
  await waitFor(() => expect(opener).toBeEnabled());
  await userEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: EDIT });
  const scope = within(dialog);
  const retry = createWrapper(dialog).findSelect();
  if (retry === null) throw new Error('Expected retry choices.');
  return {
    opener,
    dialog,
    scope,
    retry,
    age: scope.getByRole('textbox', { name: AGE }),
    save: scope.getByRole('button', { name: 'Save' }),
    cancel: scope.getByRole('button', { name: 'Cancel' }),
  };
}

function enterAge(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function refresh() {
  return userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
}

function chooseRetry(form: Awaited<ReturnType<typeof edit>>, value: string) {
  act(() => form.retry.openDropdown());
  act(() => form.retry.selectOptionByValue(value));
}

describe('Lambda asynchronous invocation settings', () => {
  it('waits for standalone function confirmation before showing an empty state and edit action', async () => {
    const confirmation = hold();
    engine.detail = (name) =>
      engine.readCount(settingsPath()) === 0 ? engine.detailAnswer(name) : confirmation.promise;
    open();
    await waitFor(() => expect(engine.readCount(detailPath())).toBe(2));
    expect(screen.getByText(LOADING)).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SETTINGS_ACTION })).not.toBeInTheDocument();
    expect(engine.readCount(functionUrlPath())).toBe(1);
    expect(engine.reads.find(({ path }) => path === settingsPath())?.search).toBe('');
    await act(async () => confirmation.resolve(engine.detailAnswer('orders')));
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(screen.getByRole('button', { name: SET })).toBeEnabled();
    expect(screen.queryByRole('button', { name: EDIT })).not.toBeInTheDocument();
  });

  it.each([
    ['missing function', 404, NOT_FOUND, 'The function no longer exists.'],
    ['refused confirmation', 403, 'AccessDeniedException', 'Missing read permission.'],
  ])('shows a %s without offering to create settings', async (_case, status, code, message) => {
    engine.detail = (name) =>
      engine.readCount(settingsPath()) === 0 ? engine.detailAnswer(name) : refusal(status, code, message);
    open();
    expect(await screen.findByText(LOAD_FAILED)).toBeVisible();
    const failure = within(within(section().getElement()).getByRole('alert'));
    expect(failure.getByText(code)).toBeVisible();
    expect(failure.getByText(new RegExp(message))).toBeVisible();
    expect(failure.getByText(/GetFunction (failed|was refused)/)).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SETTINGS_ACTION })).not.toBeInTheDocument();
  });

  it('renders external records after Refresh and initializes the editor with the reported numbers', async () => {
    const records = [
      { settings: {}, retries: 'Not set', age: 'Not set' },
      { settings: { MaximumRetryAttempts: 0 }, retries: '0', age: 'Not set' },
      { settings: { MaximumEventAgeInSeconds: 60 }, retries: 'Not set', age: '60' },
      { settings: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 120 }, retries: '2', age: '120' },
    ];
    engine.settings.set('orders', {});
    open();
    for (const [index, { settings, retries, age }] of records.entries()) {
      if (index > 0) {
        engine.settings.set('orders', settings);
        await refresh();
      }
      await checkValues(retries, age);
      expect(screen.queryByRole('button', { name: SET })).not.toBeInTheDocument();
      const form = await edit(EDIT);
      expect(form.save).toBeDisabled();
      expect(form.scope.getByText(RETRY_RULE)).toBeVisible();
      expect(form.scope.getByText(AGE_RULE)).toBeVisible();
      expect(form.retry.findTrigger().getElement()).toHaveTextContent(retries === 'Not set' ? 'Unset' : retries);
      expect(form.age).toHaveValue(age === 'Not set' ? '' : age);
      act(() => form.retry.openDropdown());
      const dropdown = form.retry.findDropdown();
      for (const [value, expected] of [
        ['0', 'The emulator stores 0 retry attempts.'],
        ['1', 'The emulator stores 1 retry attempt.'],
        ['2', 'The emulator stores 2 retry attempts.'],
      ] as const) {
        const description = dropdown.findOptionByValue(value)?.findDescription()?.getElement();
        expect(description).toBeVisible();
        expect(description?.textContent).toBe(expected);
      }
      expect(dropdown.findOptions()).toHaveLength(retries === 'Not set' ? 4 : 3);
      const unset = dropdown.findOptionByValue('');
      if (retries === 'Not set') {
        const description = unset?.findDescription()?.getElement();
        expect(description).toBeVisible();
        expect(description?.textContent).toBe('Leave the retry count unset.');
      } else {
        expect(unset).toBeNull();
      }
      act(() => form.retry.closeDropdown());
      await userEvent.click(form.cancel);
    }
    expect(engine.readCount(detailPath())).toBe(4);
    expect(engine.writes).toHaveLength(0);
  });

  it('blocks submission while both fields are unset or the age is invalid', async () => {
    open();
    const form = await edit();
    expect(form.save).toBeDisabled();
    chooseRetry(form, '2');
    chooseRetry(form, '');
    expect(form.save).toBeDisabled();
    for (const age of ['60.5', '59', '21601']) {
      enterAge(form.age, age);
      fireEvent.click(form.save);
      expect(form.age).toBeInvalid();
      expect(form.age).toHaveFocus();
      expect(form.scope.getAllByText(AGE_RULE)).toHaveLength(2);
    }
    expect(engine.writes).toHaveLength(0);
  });

  it('keeps a previously set age and submits only the changed retry count', async () => {
    engine.settings.set('orders', { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 120 });
    open();
    const form = await edit(EDIT);
    chooseRetry(form, '0');
    enterAge(form.age, '');
    fireEvent.click(form.save);
    expect(form.age).toBeInvalid();
    expect(form.scope.getAllByText(AGE_RULE)).toHaveLength(2);
    expect(engine.writes).toHaveLength(0);
    enterAge(form.age, '120');
    fireEvent.click(form.save);
    await checkValues('0', '120');
    expect(engine.writes).toEqual([
      expect.objectContaining({ method: 'POST', path: settingsPath(), search: '', body: { MaximumRetryAttempts: 0 } }),
    ]);
  });

  const scenarios = [
    {
      label: 'retries alone',
      retry: '0',
      age: undefined,
      body: { MaximumRetryAttempts: 0 },
      shown: ['0', 'Not set'] as const,
    },
    {
      label: 'age alone',
      retry: undefined,
      age: '60',
      body: { MaximumEventAgeInSeconds: 60 },
      shown: ['Not set', '60'] as const,
    },
    {
      label: 'both numbers',
      retry: '2',
      age: '21600',
      body: { MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 21600 },
      shown: ['2', '21600'] as const,
    },
  ];
  for (const method of ['PUT', 'POST']) {
    it.each(scenarios)(
      `${method} sends $label by function name and rereads the settings`,
      async ({ retry, age, body, shown }) => {
        if (method === 'POST') engine.settings.set('orders', {});
        open();
        const form = await edit(method === 'PUT' ? SET : EDIT);
        if (retry !== undefined) chooseRetry(form, retry);
        if (age !== undefined) enterAge(form.age, age);
        fireEvent.click(form.save);
        await checkValues(shown[0], shown[1]);
        expect(await screen.findByText(SAVED)).toBeVisible();
        expect(screen.getByRole('button', { name: EDIT })).toBeEnabled();
        expect(screen.queryByRole('button', { name: SET })).not.toBeInTheDocument();
        expect(engine.writes).toEqual([expect.objectContaining({ method, path: settingsPath(), search: '', body })]);
        expect(engine.readCount(settingsPath())).toBe(2);
      },
    );
  }

  it('loads independently, retries a failed read, and keeps feedback visible if the post-save read fails', async () => {
    const initial = hold();
    const loadRefusal = () => refusal(400, 'InvalidParameterValueException', 'The settings could not be read.');
    engine.read = () => initial.promise;
    open();
    expect(await screen.findByText(LOADING)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit general configuration' })).toBeEnabled();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();

    await act(async () => initial.resolve(loadRefusal()));
    expect(await screen.findByText(LOAD_FAILED)).toBeVisible();
    expect(screen.getByText('InvalidParameterValueException')).toBeVisible();
    expect(screen.queryByRole('button', { name: SETTINGS_ACTION })).not.toBeInTheDocument();
    expect(engine.readCount(detailPath())).toBe(1);

    engine.read = engine.readAnswer;
    await userEvent.click(screen.getByRole('button', { name: 'Retry asynchronous invocation settings' }));
    expect(await screen.findByText(EMPTY)).toBeVisible();
    const form = await edit();
    chooseRetry(form, '1');
    engine.read = loadRefusal;
    fireEvent.click(form.save);
    expect(await screen.findByText(SAVED)).toBeVisible();
    expect(await screen.findByText(LOAD_FAILED)).toBeVisible();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SETTINGS_ACTION })).not.toBeInTheDocument();
    expect(engine.settings.get('orders')).toEqual({ MaximumRetryAttempts: 1 });
  });

  it.each([true, false])(
    'keeps the updated values and one announcement when settings read finishes first: %s',
    async (settingsFirst) => {
      engine.settings.set('orders', { MaximumRetryAttempts: 2 });
      const settings = hold();
      const detail = hold();
      open();
      const form = await edit(EDIT);
      engine.read = () => settings.promise;
      engine.detail = () => detail.promise;
      enterAge(form.age, '61');
      fireEvent.click(form.save);
      expect(await screen.findByText(SAVED)).toBeVisible();
      await waitFor(() => {
        expect(engine.readCount(settingsPath())).toBe(2);
        expect(engine.readCount(detailPath())).toBe(2);
      });
      const finishSettings = async () => {
        await act(async () => settings.resolve(engine.readAnswer('orders')));
        await checkValues('2', '61');
      };
      const finishDetail = async () => act(async () => detail.resolve(engine.detailAnswer('orders')));
      if (settingsFirst) {
        await finishSettings();
        await finishDetail();
      } else {
        await finishDetail();
        expect(screen.getByText(LOADING)).toBeVisible();
        await finishSettings();
      }
      await checkValues('2', '61');
      expect(screen.getAllByText(SAVED)).toHaveLength(1);
      expect(engine.writes[0]?.body).toEqual({ MaximumEventAgeInSeconds: 61 });
    },
  );

  for (const existing of [false, true]) {
    const action = existing ? UPDATE : PUT;
    it(`dismisses ${action} through Cancel or Escape and restores focus`, async () => {
      if (existing) engine.settings.set('orders', {});
      open();
      for (const dismissal of ['Cancel', 'Escape']) {
        const form = await edit(existing ? EDIT : SET);
        enterAge(form.age, '300');
        if (dismissal === 'Cancel') await userEvent.click(form.cancel);
        else fireEvent.keyDown(form.cancel, { key: 'Escape', keyCode: 27 });
        await waitFor(() => {
          expect(form.dialog).not.toBeInTheDocument();
          expect(form.opener).toHaveFocus();
        });
      }
      expect(engine.writes).toHaveLength(0);
    });

    it(`keeps focus and suppresses a second ${action}, then shows its refusal with the draft`, async () => {
      if (existing) engine.settings.set('orders', {});
      const write = hold();
      engine.write = () => write.promise;
      open();
      const form = await edit(existing ? EDIT : SET);
      chooseRetry(form, '0');
      enterAge(form.age, '300');
      await userEvent.click(form.save);
      await waitFor(() => expect(engine.writes).toHaveLength(1));
      expect(form.save).toHaveFocus();
      fireEvent.click(form.save);
      fireEvent.keyDown(form.save, { key: 'Escape', keyCode: 27 });
      expect(form.dialog).toBeVisible();
      expect(form.save).toHaveFocus();
      expect(engine.writes).toHaveLength(1);

      await act(async () =>
        write.resolve(
          existing
            ? refusal(404, NOT_FOUND, 'The invocation settings changed externally.')
            : refusal(400, 'InvalidParameterValueException', 'The invocation settings were refused.'),
        ),
      );
      expect(await form.scope.findByText(`${action} failed`)).toBeVisible();
      expect(form.scope.getByText(existing ? NOT_FOUND : 'InvalidParameterValueException')).toBeVisible();
      expect(form.scope.getByText(existing ? /changed externally/ : /were refused/)).toBeVisible();
      expect(form.retry.findTrigger().getElement()).toHaveTextContent('0');
      expect(form.age).toHaveValue('300');
      expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
      expect(engine.writes.map(({ method }) => method)).toEqual([existing ? 'POST' : 'PUT']);
    });
  }

  const failures = [
    {
      kind: 'denied',
      answer: () => refusal(403, 'AccessDeniedException', 'Missing asynchronous invocation permission.'),
      text: /Missing asynchronous invocation permission/,
      code: 'AccessDeniedException',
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
      code: 'EmulatorUnavailable',
    },
    {
      kind: 'unavailable',
      answer: () => refusal(501, 'NotImplementedException', 'Invocation settings operation unavailable.'),
      text: UNAVAILABLE,
      code: 'NotImplementedException',
    },
  ];

  for (const action of [GET, PUT, UPDATE]) {
    it.each(failures)(`${action} displays the $kind state`, async ({ kind, answer, text, code }) => {
      if (action === UPDATE) engine.settings.set('orders', {});
      if (action === GET) engine.read = answer;
      else engine.write = answer;
      open();

      const form = action === GET ? undefined : await edit(action === UPDATE ? EDIT : SET);
      const focused = vi.fn((event: FocusEvent) => event.target);
      if (form !== undefined) {
        form.dialog.addEventListener('focusin', focused);
        enterAge(form.age, '301');
        fireEvent.click(form.save);
      }
      await waitFor(() => {
        const alert =
          form === undefined
            ? within(section().getElement()).getByRole('alert')
            : form.scope.getByRole('group', { name: new RegExp(action) });
        expect(within(alert).getByText(text)).toBeVisible();
        expect(alert).toHaveTextContent(action);
        if (code !== undefined) expect(alert).toHaveTextContent(code);
        if (form !== undefined) {
          expect(alert).toHaveFocus();
          expect(focused.mock.results.filter(({ value }) => value === alert)).toHaveLength(1);
          expect(form.scope.queryByRole('alert')).not.toBeInTheDocument();
        }
      });
      expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
      if (form === undefined) {
        expect(engine.readCount(detailPath())).toBe(1);
        expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: SETTINGS_ACTION })).not.toBeInTheDocument();
        if (kind === 'unavailable') {
          expect(screen.getByRole('button', { name: 'Retry asynchronous invocation settings' })).toBeDisabled();
        }
      } else {
        expect(form.age).toHaveValue('301');
        if (kind === 'unavailable') {
          expect(form.save).toHaveAttribute('aria-disabled', 'true');
          await userEvent.click(form.cancel);
          expect(form.opener).toHaveAttribute('aria-disabled', 'true');
        }
      }
    });
  }

  it('announces each identical settings refusal once and leaves focus alone while correcting the draft', async () => {
    engine.write = () => refusal(403, 'AccessDeniedException', 'Missing asynchronous invocation permission.');
    open();
    const form = await edit();
    chooseRetry(form, '2');
    enterAge(form.age, '301');
    const name = /Access denied.*PutFunctionEventInvokeConfig.*Missing asynchronous invocation permission/;
    const focused = vi.fn((event: FocusEvent) => event.target);
    form.dialog.addEventListener('focusin', focused);

    fireEvent.click(form.save);
    const first = await form.scope.findByRole('group', { name });
    expect(first).toHaveFocus();

    form.age.focus();
    enterAge(form.age, '302');
    expect(form.age).toHaveFocus();
    expect(form.scope.getByRole('group', { name })).toBe(first);
    expect(engine.writes).toHaveLength(1);

    fireEvent.click(form.save);
    await waitFor(() => expect(engine.writes).toHaveLength(2));
    const second = await form.scope.findByRole('group', { name });
    expect(second).toHaveFocus();
    expect(focused.mock.results.map(({ value }) => value)).toEqual([first, form.age, second]);
    expect(second.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    expect(form.age).toHaveValue('302');
    expect(form.retry.findTrigger().getElement()).toHaveTextContent('2');
    await userEvent.click(form.cancel);
    expect(form.dialog).not.toBeInTheDocument();
  });

  it('retries a section read failure through the page alert', async () => {
    engine.read = () => refusal(403, 'AccessDeniedException', 'Missing asynchronous invocation permission.');
    open();
    expect(await screen.findByText(LOAD_FAILED)).toBeVisible();
    const scope = within(section().getElement());
    const alert = scope.getByRole('alert');
    expect(alert).toHaveTextContent(LOAD_FAILED);
    expect(alert).toHaveTextContent('Missing asynchronous invocation permission.');

    engine.read = engine.readAnswer;
    await userEvent.click(scope.getByRole('button', { name: 'Retry asynchronous invocation settings' }));
    expect(await scope.findByText(EMPTY)).toBeVisible();
  });

  it('discards the draft on navigation between functions', async () => {
    engine.settings.set('invoices', { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 90 });
    const router = open();
    const previous = await edit();
    chooseRetry(previous, '0');
    enterAge(previous.age, '90');
    await act(async () => router.navigate(functionPath('invoices')));
    await checkValues('1', '90');
    expect(previous.dialog).not.toBeInTheDocument();
    expect(engine.writes).toHaveLength(0);
    const current = await edit(EDIT);
    expect(current.retry.findTrigger().getElement()).toHaveTextContent('1');
    expect(current.age).toHaveValue('90');
    expect(current.save).toBeDisabled();
  });

  it('cancels superseded settings reads and ignores their late result', async () => {
    const answer = hold();
    engine.settings.set('invoices', { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 90 });
    engine.read = (name) => (name === 'orders' ? answer.promise : engine.readAnswer(name));
    const router = open();
    expect(await screen.findByText(LOADING)).toBeVisible();
    await waitFor(() => expect(engine.readCount(settingsPath())).toBe(1));
    const oldRead = engine.reads.find(({ path }) => path === settingsPath());
    await act(async () => router.navigate(functionPath('invoices')));
    await checkValues('1', '90');
    expect(oldRead?.signal.aborted).toBe(true);
    await act(async () => answer.resolve(Response.json({ MaximumRetryAttempts: 2, MaximumEventAgeInSeconds: 300 })));
    await checkValues('1', '90');
    expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
  });

  it('cancels a pending write on navigation and does not announce its late success', async () => {
    const answer = hold();
    engine.write = () => answer.promise;
    engine.settings.set('invoices', { MaximumRetryAttempts: 2 });
    const router = open();
    const previous = await edit();
    enterAge(previous.age, '300');
    fireEvent.click(previous.save);
    await waitFor(() => expect(engine.writes).toHaveLength(1));
    await act(async () => router.navigate(functionPath('invoices')));
    await checkValues('2', 'Not set');
    expect(previous.dialog).not.toBeInTheDocument();
    expect(engine.writes[0]?.signal.aborted).toBe(true);
    await act(async () => answer.resolve(Response.json({})));
    expect(screen.queryByText(SAVED)).not.toBeInTheDocument();
    await checkValues('2', 'Not set');
  });
});

const WAIT_FOR_DETAILS = 'Wait for current function details.';
const engineSilent = () => `The EmuForge engine at ${engineEndpoint(port)} is not answering`;

/** The focusable name in a section's heading. */
function headingOf(title: string): HTMLElement {
  const heading = section(title).findHeader()?.findHeader()?.findHeadingText();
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
  engine.read = engine.readAnswer;
  fireEvent(window, new Event('offline'));
  expectKept('Reconnect to verify this function.');
  browserOnline.mockReturnValue(true);
  fireEvent(window, new Event('online'));
  expectKept('Wait for a new connection check.');
  reportConnected();
  await expectAvailable(submit);
}

describe('Asynchronous invocation settings through an engine outage', () => {
  /** Holds the function's fresh detail, then lets the engine answer again. */
  async function reconnect(expectKept: (reason: string) => void) {
    const detail = hold();
    const reads = engine.readCount(detailPath());
    engine.detail = () => detail.promise;
    engine.down = false;
    reportConnected();
    await waitFor(() => expect(engine.readCount(detailPath())).toBe(reads + 1));
    expectKept(WAIT_FOR_DETAILS);
    return detail;
  }

  /** Submits again and answers the section and the function in the order a case names. */
  async function submitAndReread(first: 'section' | 'detail', save: HTMLElement) {
    const section = hold();
    const detail = hold();
    const counts = { section: engine.readCount(settingsPath()), detail: engine.readCount(detailPath()) };
    engine.read = () => section.promise;
    engine.detail = () => detail.promise;
    fireEvent.click(save);
    await waitFor(() => {
      expect(engine.readCount(settingsPath())).toBe(counts.section + 1);
      expect(engine.readCount(detailPath())).toBe(counts.detail + 1);
    });
    const answers = [
      () => section.resolve(engine.readAnswer('orders')),
      () => detail.resolve(engine.detailAnswer('orders')),
    ];
    for (const answer of first === 'section' ? answers : answers.reverse()) await act(async () => answer());
  }

  describe.each(['action first', 'health first'])('%s', (order) => {
    it('updates only the kept age after the current settings are read', async () => {
      engine.settings.set('orders', { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 301 });
      open();
      const earlier = await edit(EDIT);
      enterAge(earlier.age, '302');
      fireEvent.click(earlier.save);
      await checkValues('1', '302');
      expect(engine.writes.map(({ body }) => body)).toEqual([{ MaximumEventAgeInSeconds: 302 }]);
      expect(engine.settings.get('orders')).toEqual({ MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 302 });
      const form = await edit(EDIT);
      enterAge(form.age, '301');
      const expectDraft = () => {
        expect(form.age).toHaveValue('301');
        expect(form.retry.findTrigger().getElement()).toHaveTextContent('1');
      };
      const failing = { action: 'Save', operation: UPDATE, expectDraft };
      const { sent, expectKept } = await loseEngine(order, form.dialog, failing);
      const current = hold();
      const reads = engine.readCount(settingsPath());
      engine.read = () => current.promise;
      const detail = await reconnect(expectKept);
      await act(async () => detail.resolve(engine.detailAnswer('orders')));
      await waitFor(() => expect(engine.readCount(settingsPath())).toBe(reads + 1));
      expectKept(LOADING);
      await act(async () => current.resolve(engine.readAnswer('orders')));
      await expectAvailable(form.save);
      await interruptBrowser(expectKept, form.save);
      expectDraft();

      await submitAndReread('section', form.save);
      await checkValues('1', '301');
      expect(engine.writes).toHaveLength(sent + 1);
      expect(engine.writes.at(-1)).toMatchObject({ method: 'POST', path: settingsPath() });
      expect(engine.writes.at(-1)?.body).toEqual({ MaximumEventAgeInSeconds: 301 });
      // The first is the earlier save's.
      expect(flashTexts()).toEqual([SAVED, SAVED]);
      expect(form.dialog).not.toBeInTheDocument();
    });

    it('creates the kept settings once the function is ready', async () => {
      open();
      const form = await edit(SET);
      chooseRetry(form, '1');
      enterAge(form.age, '301');
      const expectDraft = () => {
        expect(form.age).toHaveValue('301');
        expect(form.retry.findTrigger().getElement()).toHaveTextContent('1');
      };
      const failing = { action: 'Save', operation: PUT, expectDraft };
      const { sent, expectKept } = await loseEngine(order, form.dialog, failing);
      const updating = await reconnect(expectKept);
      // The section confirms absence with a function read of its own, so readiness is held by the answer's state.
      engine.detail = engine.updatingAnswer;
      await act(async () => updating.resolve(engine.updatingAnswer('orders')));
      expect(await screen.findByText(EMPTY)).toBeVisible();
      expectKept('Wait until the function is ready.');
      engine.detail = engine.detailAnswer;
      await expectAvailable(form.save);
      await interruptBrowser(expectKept, form.save);
      expectDraft();
      expect(engine.writes).toHaveLength(sent);

      await submitAndReread('detail', form.save);
      await checkValues('1', '301');
      expect(engine.writes).toHaveLength(sent + 1);
      expect(engine.writes.at(-1)).toMatchObject({ method: 'PUT', path: settingsPath() });
      expect(engine.writes.at(-1)?.body).toEqual({ MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 301 });
      expect(flashTexts()).toEqual([SAVED]);
    });
  });

  it.each([
    { action: SET, exit: 'Escape' },
    { action: EDIT, exit: 'Close' },
  ])('moves focus to the section heading when $action closes with $exit in an outage', async ({ action, exit }) => {
    if (action === EDIT) engine.settings.set('orders', { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 302 });
    open();
    const form = await edit(action);
    engine.down = true;
    reportUnreachable();
    await dismiss(form.dialog, exit);
    expect(headingOf('Asynchronous invocation')).toHaveFocus();
    expect(engine.writes).toHaveLength(0);
  });

  it('leaves focus on the opener after a connected save', async () => {
    open();
    const form = await edit(SET);
    enterAge(form.age, '301');
    await userEvent.click(form.save);
    await checkValues('Not set', '301');
    expect(form.dialog).not.toBeInTheDocument();
    expect(form.opener).toHaveFocus();
  });

  it('names a failed settings read as the reason after recovery', async () => {
    open();
    const form = await edit(SET);
    enterAge(form.age, '301');
    engine.down = true;
    reportUnreachable();
    engine.read = () => refusal(500, 'ServiceException', 'Not read.');
    engine.down = false;
    reportConnected();
    await waitFor(() => expectHeldBack(form.save, LOAD_FAILED));
    fireEvent.click(form.save);
    expect(engine.writes).toHaveLength(0);
  });
});

describe.each([
  { title: SET, stored: undefined, method: 'PUT', operation: PUT },
  {
    title: EDIT,
    stored: { MaximumRetryAttempts: 1, MaximumEventAgeInSeconds: 302 },
    method: 'POST',
    operation: UPDATE,
  },
])('$title held back by an engine outage', ({ title, stored, method, operation }) => {
  const body = { ...(stored === undefined && { MaximumRetryAttempts: 1 }), MaximumEventAgeInSeconds: 301 };
  const sessions = () => engine.readCount(SESSION_PATH);
  const detailReads = () => engine.readCount(detailPath());
  const submitOf = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Save' });
  const unsent = () => `Error The EmuForge engine at ${engineEndpoint(port)} did not answer`;

  async function prepare() {
    if (stored !== undefined) engine.settings.set('orders', stored);
    open();
    const form = await edit(title);
    if (stored === undefined) chooseRetry(form, '1');
    enterAge(form.age, '301');
    const expectDraft = () => {
      expect(form.age).toHaveValue('301');
      expect(form.retry.findTrigger().getElement()).toHaveTextContent('1');
    };
    return { dialog: form.dialog, expectDraft };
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
    await waitFor(() => expect(flashTexts()).toEqual([SAVED]));
    expect(dialog).not.toBeInTheDocument();
    expect(engine.writes).toHaveLength(sent + 1);
    expect(engine.writes.at(-1)).toMatchObject({ method, path: settingsPath(), body });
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
      await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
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
    await waitFor(() => expect(flashTexts()).toEqual([SAVED]));
    expect(dialog).not.toBeInTheDocument();
    expect(engine.writes).toHaveLength(2);
    expect(engine.writes[1]).toEqual(expect.objectContaining({ method, path: settingsPath(), body }));
  });
});
