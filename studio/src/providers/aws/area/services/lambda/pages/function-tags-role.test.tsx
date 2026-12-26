import createWrapper, { ButtonWrapper } from '@cloudscape-design/components/test-utils/dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createContext, useContext } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type MockInstance } from 'vitest';

import { engineEndpoint } from '../../../../../../lib/aws/client-factory';
import { engineSession } from '../../../../../../lib/aws/engine-session';
import type { CheckResult } from '../../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';

const ACCOUNT = '000000000000';
const SESSION_TOKEN = 'lambda-tag-test';
const ADD = 'Add tag';
const REMOVE = 'Remove tag';
const GENERAL = 'Edit general configuration';
const ORIGINAL_ROLE = `arn:aws:iam::${ACCOUNT}:role/service-role/original`;
const NEXT_ROLE = `arn:aws:iam::${ACCOUNT}:role/application/lambda/next`;
const TAGS_PATH = '/2017-03-31/tags/';
const REFUSAL = 'The requested setting was refused.';
const UNAVAILABLE = 'Not implemented by the emulator';

const path = (name: string) => `/aws/lambda/functions/function/${name}?tab=configuration`;
const arn = (name: string) => `arn:aws:lambda:us-east-1:${ACCOUNT}:function:${name}`;
const tagPath = (name: string) => TAGS_PATH + arn(name);
const detailPath = (name: string) => `/2015-03-31/functions/${name}`;

type Answer = Response | Promise<Response>;
type Change = {
  Description?: string;
  Role?: string;
  MemorySize?: number;
  Timeout?: number;
  EphemeralStorage?: { Size: number };
};

function refused(status: number, code: string, message = REFUSAL) {
  return Response.json({ message }, { status, headers: { 'x-amzn-errortype': code } });
}

function hold() {
  let answer!: (response: Response) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<Response>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { answer, fail, promise };
}

function role(name: string, arn: string, description: string, service = 'lambda.amazonaws.com') {
  const path = arn.split(':role')[1]?.slice(0, -name.length);
  const policy = encodeURIComponent(
    JSON.stringify({
      Statement: [{ Effect: 'Allow', Action: 'sts:AssumeRole', Principal: { Service: service } }],
    }),
  );
  return `<member><RoleName>${name}</RoleName><Arn>${arn}</Arn><Path>${path}</Path>
    <Description>${description}</Description><AssumeRolePolicyDocument>${policy}</AssumeRolePolicyDocument></member>`;
}

function rolesPage(roles: string[], marker?: string) {
  return new Response(
    `<ListRolesResponse><ListRolesResult><Roles>${roles.join('')}</Roles>
    <IsTruncated>${marker !== undefined}</IsTruncated>${marker ? `<Marker>${marker}</Marker>` : ''}
    </ListRolesResult></ListRolesResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );
}

class FakeEngine {
  /** New requests reach no engine. One already held is answered or failed by its case. */
  down = false;
  tags = new Map<string, Record<string, string>>([
    ['orders', { ' release / one ': '', 'release / one': 'production' }],
    ['invoices', { billing: 'monthly' }],
  ]);
  requests: { method: string; path: string }[] = [];
  additions: { resource: string; body: unknown }[] = [];
  removals: { resource: string; keys: string[] }[] = [];
  configurations: { path: string; body: Change }[] = [];
  roleMarkers: (string | null)[] = [];
  configuration = {
    State: 'Active',
    LastUpdateStatus: 'Successful',
    Description: 'Initial description',
    MemorySize: 128,
    Timeout: 3,
    EphemeralStorage: { Size: 512 },
    Role: ORIGINAL_ROLE,
  };
  roles = [role('original', ORIGINAL_ROLE, 'Runs orders'), role('next', NEXT_ROLE, 'Processes events')];
  tagAnswer = (name: string) => Response.json({ Tags: this.tags.get(name) });
  detailAnswer = (name: string) =>
    Response.json({
      Configuration: { ...this.configuration, FunctionName: name, FunctionArn: arn(name) },
    });
  sessionAnswer = () => Response.json({ token: SESSION_TOKEN });
  readSession: () => Answer = this.sessionAnswer;
  readTags: (name: string) => Answer = this.tagAnswer;
  readFunction: (name: string) => Answer = this.detailAnswer;
  readRoles: (marker: string | null) => Answer = () => rolesPage(this.roles);
  writeTags: () => Answer = () => new Response(null, { status: 204 });
  writeConfiguration: () => Answer = () => Response.json({});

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
    if (path === '/__emuforge/session') return this.readSession();
    if (path.startsWith(TAGS_PATH)) {
      const resource = path.slice(TAGS_PATH.length);
      const name = resource.slice(resource.lastIndexOf(':') + 1);
      if (method === 'GET') return this.readTags(name);
      if (method === 'POST') {
        const body = (await request.json()) as { Tags: Record<string, string> };
        this.additions.push({ resource, body });
        const response = await this.writeTags();
        if (response.ok) this.tags.set(name, { ...this.tags.get(name), ...body.Tags });
        return response;
      }
      if (method === 'DELETE') {
        const keys = url.searchParams.getAll('tagKeys');
        this.removals.push({ resource, keys });
        const response = await this.writeTags();
        if (response.ok) {
          const remaining = Object.fromEntries(
            Object.entries(this.tags.get(name) ?? {}).filter(([key]) => !keys.includes(key)),
          );
          this.tags.set(name, remaining);
        }
        return response;
      }
    }
    const detail = /^\/2015-03-31\/functions\/([^/]+)$/.exec(path);
    if (detail?.[1] !== undefined) return this.readFunction(detail[1]);
    if (path.endsWith('/configuration')) {
      if (method === 'GET') return Response.json({});
      const body = (await request.json()) as Change;
      this.configurations.push({ path, body });
      const response = await this.writeConfiguration();
      if (response.ok) Object.assign(this.configuration, body);
      return response;
    }
    if (path.endsWith('/url')) return refused(404, 'ResourceNotFoundException');
    if (method === 'POST' && path === '/') {
      const params = new URLSearchParams(await request.text());
      if (params.get('Action') === 'ListRoles') {
        const marker = params.get('Marker');
        this.roleMarkers.push(marker);
        return this.readRoles(marker);
      }
    }
    throw new Error(`Unexpected request ${method} ${path}`);
  };
}

let engine: FakeEngine;
let port = 9750;
beforeEach(() => {
  engine = new FakeEngine();
  vi.stubGlobal('fetch', engine.fetch);
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

const TestConnection = createContext<AreaConnection>({ engineOrigin: undefined, result: undefined });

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
  const router = createMemoryRouter([{ path: '*', element: <ConnectedArea /> }], { initialEntries: [path('orders')] });
  const engineOrigin = engineEndpoint(++port);
  const area = (result: CheckResult) => (
    <QueryClientProvider client={client}>
      <TestConnection.Provider value={{ engineOrigin, result }}>
        <RouterProvider router={router} />
      </TestConnection.Provider>
    </QueryClientProvider>
  );
  const connected = (target?: string) =>
    area({
      kind: 'connected',
      checkedAt: Date.now(),
      emulator: { endpoint: 'https://127.0.0.1:9700', port: 9700 },
      target,
    });
  const { rerender } = render(connected());
  return {
    router,
    reportHealth: (target?: string) => rerender(connected(target)),
    reportUnreachable: () => {
      rerender(area({ kind: 'engine-unreachable', checkedAt: Date.now(), lastEmulatorPort: 9700 }));
      expect(document.body).toHaveTextContent(`The EmuForge engine at ${engineOrigin} is not answering`);
    },
  };
}

function required<T>(value: T | null | undefined, description: string): T {
  if (value == null) throw new Error(`Expected ${description}.`);
  return value;
}

function section(title: string) {
  return required(
    createWrapper(document.body)
      .findAllContainers()
      .find((entry) => entry.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title),
    title,
  );
}

function pairs(title = 'Tags') {
  return (section(title).findContent().findKeyValuePairs()?.findItems() ?? []).map((item) => [
    item.findLabel()?.getElement().textContent,
    item.findValue()?.getElement().textContent,
  ]);
}

const addButton = () => screen.getByRole('button', { name: ADD });
const editButton = () => screen.getByRole('button', { name: GENERAL });
const removeButton = (key: string) => screen.getByRole('button', { name: `${REMOVE} ${key}` });

async function openTag(action: 'add' | 'remove', key = 'release / one') {
  const name = action === 'add' ? ADD : `${REMOVE} ${key}`;
  const opener = await screen.findByRole('button', { name });
  await waitFor(() => expect(opener).toBeEnabled());
  await userEvent.click(opener);
  return screen.findByRole('dialog', { name: action === 'add' ? ADD : REMOVE });
}

function field(dialog: HTMLElement, name: string, value: string) {
  fireEvent.change(within(dialog).getByRole('textbox', { name }), { target: { value } });
}

function submit(dialog: HTMLElement, name = 'Save') {
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

async function openGeneral() {
  await userEvent.click(await screen.findByRole('button', { name: GENERAL }));
  return screen.findByRole('dialog', { name: GENERAL });
}

function rolePicker(dialog: HTMLElement) {
  const field = createWrapper(dialog)
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent === 'Execution role');
  return required(field?.findControl()?.findSelect(), 'execution role picker');
}

async function chooseRole(dialog: HTMLElement) {
  const picker = rolePicker(dialog);
  picker.openDropdown();
  await waitFor(() => expect(picker.findDropdown().findOptionByValue(NEXT_ROLE)).not.toBeNull());
  picker.selectOptionByValue(NEXT_ROLE);
  expect(picker.findTrigger().getElement()).toHaveTextContent('next');
}

const readTags = () => engine.count('GET', tagPath('orders'));
const readDetail = () => engine.count('GET', detailPath('orders'));
/** The flash message that reads `message`. */
const success = (message: string) =>
  required(
    createWrapper(document.body)
      .findFlashbar()
      ?.findItems()
      .map((item) => item.findContent()?.getElement())
      .find((content) => content?.textContent.replace(/\s+/g, ' ').trim() === message),
    `the message ${message}`,
  );

describe('Lambda function tags', () => {
  it('keeps exact pairs in stable key order across refreshes and shows empty and external data', async () => {
    const sorted = [
      [' release / one ', ''],
      ['Alpha', 'capitalized'],
      ['alpha', 'lowercase'],
      ['beta', 'second'],
      ['release / one', 'production'],
      ['Zeta', 'last'],
    ];
    engine.tags.set('orders', Object.fromEntries([...sorted].reverse()));
    open();
    await screen.findByRole('button', { name: ADD });
    await waitFor(() => expect(pairs()).toEqual(sorted));
    expect(readTags()).toBe(1);

    const refreshed = sorted.map(([key, value]) => [key, key === 'beta' ? 'updated' : value]);
    engine.tags.set('orders', Object.fromEntries(refreshed));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(pairs()).toEqual(refreshed));

    engine.tags.set('orders', {});
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(section('Tags').findContent().getElement()).toHaveTextContent(/^[-–—]$/));
    expect(screen.queryByRole('button', { name: /^Remove tag/ })).toBeNull();

    engine.tags.set('orders', { outside: 'updated outside Studio' });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(pairs()).toEqual([['outside', 'updated outside Studio']]));
    expect(readTags()).toBe(4);
  });

  it('adds one exact pair, rereads before and after the write, and retains unrelated entries', async () => {
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', ' cost + operations / west ');
    submit(dialog);
    await waitFor(() =>
      expect(pairs()).toEqual([
        [' cost + operations / west ', ''],
        [' release / one ', ''],
        ['release / one', 'production'],
      ]),
    );
    expect(engine.additions).toEqual([
      { resource: arn('orders'), body: { Tags: { ' cost + operations / west ': '' } } },
    ]);
    expect(readTags()).toBe(3);
    expect(success('Tag cost + operations / west added.')).toBeVisible();
  });

  it.each([
    { key: '', value: '', message: 'Enter a tag key.' },
    { key: 'release / one', value: '', message: 'This key is already in use.' },
    { key: 'aWs:managed', value: '', message: 'Tag keys cannot start with aws:.' },
    { key: 'k'.repeat(129), value: '', message: 'Use at most 128 characters for the key and 256 for the value.' },
    { key: 'other', value: 'v'.repeat(257), message: 'Use at most 128 characters for the key and 256 for the value.' },
    { key: 'other', value: '', message: 'A function can have up to 50 tags.', full: true },
  ])('refuses invalid input: $message', async ({ key, value, message, full }) => {
    if (full) engine.tags.set('orders', Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`tag-${i}`, ''])));
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', key);
    field(dialog, 'Value', value);
    submit(dialog);
    expect(within(dialog).getAllByText(message).length).toBeGreaterThan(0);
    expect(engine.additions).toEqual([]);
    expect(readTags()).toBe(1);
  });

  it('accepts distinct case and the maximum lengths at 49 stored tags', async () => {
    const key = 'K'.repeat(128);
    const value = 'v'.repeat(256);
    engine.tags.set('orders', {
      [key.toLowerCase()]: '',
      ...Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`tag-${i}`, ''])),
    });
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', key);
    field(dialog, 'Value', value);
    submit(dialog);
    await waitFor(() => expect(pairs()).toContainEqual([key, value]));
    expect(pairs()).toContainEqual([key.toLowerCase(), '']);
    expect(engine.additions).toEqual([{ resource: arn('orders'), body: { Tags: { [key]: value } } }]);
  });

  it('detects an external duplicate during recheck and retains the draft', async () => {
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', 'outside');
    field(dialog, 'Value', 'draft');
    engine.tags.set('orders', { ...engine.tags.get('orders'), outside: 'external' });
    submit(dialog);
    expect(await within(dialog).findByText('This key is already in use.')).toBeVisible();
    expect(within(dialog).getByRole('textbox', { name: 'Key' })).toHaveFocus();
    expect(within(dialog).getByRole('textbox', { name: 'Value' })).toHaveValue('draft');
    expect(engine.additions).toEqual([]);
    expect(engine.tags.get('orders')?.outside).toBe('external');
  });

  it('keeps the list and draft when the recheck fails', async () => {
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', 'outside');
    field(dialog, 'Value', 'draft');
    engine.readTags = () => refused(403, 'AccessDeniedException');
    const focused = vi.fn((event: FocusEvent) => event.target);
    dialog.addEventListener('focusin', focused);
    submit(dialog);
    const failure = await within(dialog).findByRole('group', { name: /Access denied.*ListTags/ });
    expect(failure).toHaveTextContent('ListTags');
    expect(failure).toHaveTextContent('AccessDeniedException');
    expect(failure).toHaveTextContent(REFUSAL);
    expect(failure).toHaveFocus();
    expect(focused.mock.results.filter(({ value }) => value === failure)).toHaveLength(1);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Key' })).toHaveValue('outside');
    expect(within(dialog).getByRole('textbox', { name: 'Value' })).toHaveValue('draft');
    expect(pairs()).toContainEqual(['release / one', 'production']);
    expect(engine.additions).toEqual([]);
  });

  it('confirms exact removal and treats keys differing by whitespace as distinct', async () => {
    open();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Remove tag/ })).toHaveLength(2));
    const spaced = required(
      within(section('Tags').getElement()).getAllByRole('button', { name: /^Remove tag/ })[0],
      'first tag action',
    );
    await userEvent.click(spaced);
    const dialog = await screen.findByRole('dialog', { name: REMOVE });
    expect(dialog).toHaveTextContent('Remove tag release / one from orders?');
    expect(dialog.querySelector('.aws-area-value-name')?.textContent).toBe(' release / one ');
    submit(dialog, REMOVE);
    await waitFor(() => expect(pairs()).toEqual([['release / one', 'production']]));
    expect(engine.removals).toEqual([{ resource: arn('orders'), keys: [' release / one '] }]);
    expect(success('Tag release / one removed.')).toBeVisible();
  });

  it.each([
    ['add', 'Cancel'],
    ['add', 'Escape'],
    ['remove', 'Cancel'],
    ['remove', 'Escape'],
  ] as const)('%s closes with %s and restores focus without writing', async (action, dismissal) => {
    engine.tags.set('orders', { 'release / one': 'production' });
    open();
    await screen.findByRole('button', { name: 'Remove tag release / one' });
    const opener = action === 'add' ? addButton() : removeButton('release / one');
    const dialog = await openTag(action);
    if (action === 'add') field(dialog, 'Key', 'draft');
    if (dismissal === 'Cancel') await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    else fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), { key: 'Escape', keyCode: 27 });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
    expect(engine.additions).toEqual([]);
    expect(engine.removals).toEqual([]);
  });

  it.each(['add', 'remove'] as const)('%s keeps focus and submits only once while pending', async (action) => {
    engine.tags.set('orders', { 'release / one': 'production' });
    const pending = hold();
    engine.writeTags = () => pending.promise;
    open();
    await screen.findByRole('button', { name: 'Remove tag release / one' });
    const dialog = await openTag(action);
    if (action === 'add') field(dialog, 'Key', 'new');
    const button = within(dialog).getByRole('button', { name: action === 'add' ? 'Save' : REMOVE });
    await userEvent.click(button);
    await waitFor(() => expect(engine.additions.length + engine.removals.length).toBe(1));
    expect(button).toHaveFocus();
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Escape', keyCode: 27 });
    expect(dialog).toBeInTheDocument();
    await act(() => pending.answer(new Response(null, { status: 204 })));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(engine.additions.length + engine.removals.length).toBe(1);
  });
});

describe('Lambda tag refusals', () => {
  const failures = [
    { reason: 'Access denied', code: 'AccessDeniedException', reply: () => refused(403, 'AccessDeniedException') },
    {
      reason: 'The EmuForge engine at',
      code: undefined,
      reply: () => {
        throw new TypeError('Failed to fetch');
      },
    },
    {
      reason: 'The emulator did not answer',
      code: 'EmulatorUnavailable',
      reply: () => refused(503, 'EmulatorUnavailable'),
    },
    { reason: UNAVAILABLE, code: 'NotImplemented', reply: () => refused(501, 'NotImplemented') },
    {
      reason: 'InvalidParameterValueException',
      code: 'InvalidParameterValueException',
      reply: () => refused(400, 'InvalidParameterValueException'),
    },
  ];

  it('announces each identical add-tag refusal once while preserving the key and value', async () => {
    engine.writeTags = () => refused(403, 'AccessDeniedException');
    open();
    const dialog = await openTag('add');
    const scope = within(dialog);
    field(dialog, 'Key', 'owner');
    field(dialog, 'Value', 'draft');
    const input = scope.getByRole('textbox', { name: 'Value' });
    const name = /Access denied.*TagResource.*The requested setting was refused/;
    const focused = vi.fn((event: FocusEvent) => event.target);
    dialog.addEventListener('focusin', focused);

    submit(dialog);
    const first = await scope.findByRole('group', { name });
    expect(first).toHaveFocus();

    input.focus();
    field(dialog, 'Value', 'corrected');
    expect(input).toHaveFocus();
    expect(scope.getByRole('group', { name })).toBe(first);
    expect(engine.additions).toHaveLength(1);

    submit(dialog);
    await waitFor(() => expect(engine.additions).toHaveLength(2));
    const second = await scope.findByRole('group', { name });
    expect(second).toHaveFocus();
    expect(focused.mock.results.map(({ value }) => value)).toEqual([first, input, second]);
    expect(second.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    expect(scope.getByRole('textbox', { name: 'Key' })).toHaveValue('owner');
    expect(input).toHaveValue('corrected');
    await userEvent.click(scope.getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
  });

  describe.each(['ListTags', 'TagResource', 'UntagResource'] as const)('%s', (operation) => {
    it.each(failures)('keeps the section or dialog recoverable for $reason', async ({ reason, code, reply }) => {
      engine.tags.set('orders', { 'release / one': 'production' });
      if (operation === 'ListTags') {
        engine.readTags = reply;
        open();
        const retry = await screen.findByRole('button', { name: 'Retry' });
        const tags = section('Tags').getElement();
        expect(tags).toHaveTextContent(reason);
        expect(tags).toHaveTextContent(operation);
        if (code !== undefined) expect(tags).toHaveTextContent(code);
        expect(addButton()).toBeDisabled();
        expect(editButton()).toBeEnabled();
        engine.readTags = engine.tagAnswer;
        fireEvent.click(retry);
        await waitFor(() => expect(pairs()).toEqual([['release / one', 'production']]));
        return;
      }
      engine.writeTags = reply;
      open();
      await screen.findByRole('button', { name: 'Remove tag release / one' });
      const dialog = await openTag(operation === 'TagResource' ? 'add' : 'remove');
      if (operation === 'TagResource') field(dialog, 'Key', 'draft');
      const focused = vi.fn((event: FocusEvent) => event.target);
      dialog.addEventListener('focusin', focused);
      submit(dialog, operation === 'TagResource' ? 'Save' : REMOVE);
      const failure = await within(dialog).findByRole('group', { name: new RegExp(operation) });
      expect(failure).toHaveTextContent(reason);
      expect(failure).toHaveTextContent(operation);
      if (code !== undefined) expect(failure).toHaveTextContent(code);
      if (code !== undefined) expect(failure).toHaveTextContent(REFUSAL);
      expect(failure).toHaveFocus();
      expect(focused.mock.results.filter(({ value }) => value === failure)).toHaveLength(1);
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
      if (operation === 'TagResource') {
        expect(within(dialog).getByRole('textbox', { name: 'Key' })).toHaveValue('draft');
      } else {
        expect(dialog).toHaveTextContent('Remove tag release / one from orders?');
      }
      expect(screen.queryByRole('list', { name: 'Notifications' })).toBeNull();
      expect(pairs()).toEqual([['release / one', 'production']]);
    });
  });
});

describe('Lambda execution role', () => {
  it('shows the copyable current ARN and fresh paged trusted choices with paths and descriptions', async () => {
    const untrustedArn = `arn:aws:iam::${ACCOUNT}:role/untrusted`;
    const untrusted = role('untrusted', untrustedArn, 'Used by EC2', 'ec2.amazonaws.com');
    const [original, next] = engine.roles;
    engine.readRoles = (marker) =>
      marker === null
        ? rolesPage([required(original, 'original role'), untrusted], 'second')
        : rolesPage([required(next, 'next role')]);
    open();
    expect(await screen.findByRole('button', { name: 'Copy Execution role' })).toBeVisible();
    expect(pairs('General configuration')).toContainEqual(['Execution role', ORIGINAL_ROLE]);
    const dialog = await openGeneral();
    await waitFor(() => expect(engine.roleMarkers).toEqual([null]));
    const picker = rolePicker(dialog);
    picker.openDropdown();
    await waitFor(() =>
      expect(picker.findDropdown().findOptionByValue(ORIGINAL_ROLE)?.getElement()).toHaveTextContent(
        `${ORIGINAL_ROLE} · Runs orders`,
      ),
    );
    expect(picker.findDropdown().findOptionByValue(untrustedArn)).toBeNull();
    fireEvent.click(within(dialog).getByText('Load more'));
    await waitFor(() =>
      expect(picker.findDropdown().findOptionByValue(NEXT_ROLE)?.getElement()).toHaveTextContent(
        `${NEXT_ROLE} · Processes events`,
      ),
    );
    expect(engine.roleMarkers).toEqual([null, null, 'second']);
    picker.closeDropdown();
    engine.readRoles = () => rolesPage([role('original', ORIGINAL_ROLE, 'Changed outside Studio')]);
    picker.openDropdown();
    await waitFor(() =>
      expect(picker.findDropdown().findOptionByValue(ORIGINAL_ROLE)?.getElement()).toHaveTextContent(
        `${ORIGINAL_ROLE} · Changed outside Studio`,
      ),
    );
  });

  it('keeps an external unlisted role selected until another role is chosen', async () => {
    engine.roles = [required(engine.roles[1], 'next role')];
    open();
    const dialog = await openGeneral();
    expect(await within(dialog).findByText("Not in the emulator's list")).toBeVisible();
    expect(rolePicker(dialog).getElement()).toHaveTextContent(ORIGINAL_ROLE);
    await chooseRole(dialog);
    expect(within(dialog).queryByText("Not in the emulator's list")).toBeNull();
  });

  it.each([
    { label: 'role only', fields: {}, expected: { Role: NEXT_ROLE } },
    {
      label: 'role and description',
      fields: { Description: 'Edited' },
      expected: { Role: NEXT_ROLE, Description: 'Edited' },
    },
    {
      label: 'role and all three general fields',
      fields: { Description: 'Edited', 'Memory (MB)': '256', 'Timeout (seconds)': '8' },
      expected: { Role: NEXT_ROLE, Description: 'Edited', MemorySize: 256, Timeout: 8 },
    },
  ])('sends exactly the changed fields for $label', async ({ fields, expected }) => {
    open();
    const dialog = await openGeneral();
    await chooseRole(dialog);
    for (const [name, value] of Object.entries(fields)) field(dialog, name, value);
    submit(dialog);
    await waitFor(() => expect(pairs('General configuration')).toContainEqual(['Execution role', NEXT_ROLE]));
    expect(engine.configurations).toEqual([{ path: `${detailPath('orders')}/configuration`, body: expected }]);
    await waitFor(() => expect(success('General configuration of orders saved.')).toBeVisible());
  });

  it.each<{ label: string; fields: Record<string, string>; expected: Change }>([
    { label: 'Description', fields: { Description: ' Edited  text ' }, expected: { Description: ' Edited  text ' } },
    { label: 'a cleared Description', fields: { Description: '' }, expected: { Description: '' } },
    { label: 'Memory', fields: { 'Memory (MB)': '256' }, expected: { MemorySize: 256 } },
    { label: 'Timeout', fields: { 'Timeout (seconds)': '15' }, expected: { Timeout: 15 } },
    {
      label: 'Description and Memory',
      fields: { Description: 'Edited', 'Memory (MB)': '256' },
      expected: { Description: 'Edited', MemorySize: 256 },
    },
    {
      label: 'Description and Timeout',
      fields: { Description: 'Edited', 'Timeout (seconds)': '15' },
      expected: { Description: 'Edited', Timeout: 15 },
    },
    {
      label: 'Memory and Timeout',
      fields: { 'Memory (MB)': '256', 'Timeout (seconds)': '15' },
      expected: { MemorySize: 256, Timeout: 15 },
    },
    {
      label: 'all three general fields',
      fields: { Description: 'Edited', 'Memory (MB)': '256', 'Timeout (seconds)': '15' },
      expected: { Description: 'Edited', MemorySize: 256, Timeout: 15 },
    },
    { label: 'the function name for an untouched form', fields: {}, expected: {} },
    {
      label: 'storage',
      fields: { 'Ephemeral storage': '1024' },
      expected: { EphemeralStorage: { Size: 1024 } },
    },
  ])('sends only $label and omits the unchanged role', async ({ fields, expected }) => {
    open();
    const dialog = await openGeneral();
    for (const [name, value] of Object.entries(fields)) field(dialog, name, value);
    submit(dialog);
    await waitFor(() => expect(success('General configuration of orders saved.')).toBeVisible());
    expect(engine.configurations).toEqual([{ path: `${detailPath('orders')}/configuration`, body: expected }]);
  });

  it('restricts General configuration editing until the function is ready', async () => {
    engine.configuration.LastUpdateStatus = 'InProgress';
    open();
    expect(await screen.findByRole('button', { name: GENERAL })).toHaveAttribute('aria-disabled', 'true');
    expect(engine.configurations).toEqual([]);
  });

  it('retains a refused edit, the service failure, and the prior role', async () => {
    engine.writeConfiguration = () => refused(400, 'InvalidParameterValueException');
    open();
    const dialog = await openGeneral();
    await chooseRole(dialog);
    submit(dialog);
    const failure = await within(dialog).findByRole('alert');
    expect(failure).toHaveTextContent('UpdateFunctionConfiguration failed');
    expect(within(failure).getByRole('group')).toHaveFocus();
    expect(failure).toHaveTextContent(REFUSAL);
    expect(rolePicker(dialog).getElement()).toHaveTextContent('next');
    expect(pairs('General configuration')).toContainEqual(['Execution role', ORIGINAL_ROLE]);
    expect(screen.queryByRole('list', { name: 'Notifications' })).toBeNull();
  });
});

describe('Configuration drafts during reconnect', () => {
  it.each(['add', 'general'] as const)(
    'keeps the %s draft through same-session detail revalidation',
    async (editor) => {
      const wasOnline = onlineManager.isOnline();
      const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      try {
        const general = editor === 'general';
        engine.writeConfiguration = () => refused(400, 'InvalidParameterValueException');
        const { reportHealth } = open();
        const dialog = general ? await openGeneral() : await openTag('add');
        const fields: [string, string][] = general
          ? [['Description', 'Unsaved description']]
          : [
              ['Key', 'draft-key'],
              ['Value', 'draft value'],
            ];
        for (const [label, value] of fields) field(dialog, label, value);
        if (general) submit(dialog);
        const failure = general ? await within(dialog).findByRole('alert') : undefined;
        const save = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Save' });
        const saveButton = new ButtonWrapper(save);
        const expectDraft = () => {
          expect(dialog).toBeVisible();
          for (const [label, value] of fields)
            expect(within(dialog).getByRole('textbox', { name: label })).toHaveValue(value);
          if (failure !== undefined) {
            expect(failure).toBeVisible();
            expect(failure).toHaveTextContent(REFUSAL);
          }
        };
        const expectBlockedSave = () => {
          expect(saveButton.isDisabled()).toBe(true);
          fireEvent.click(save);
          expect(engine.configurations).toHaveLength(general ? 1 : 0);
          expect(engine.additions).toHaveLength(0);
        };

        browserOnline.mockReturnValue(false);
        fireEvent(window, new Event('offline'));
        await screen.findByText('Browser is offline');
        expectDraft();
        expectBlockedSave();

        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));
        await screen.findByText('Rechecking the emulator connection');
        expectDraft();
        expectBlockedSave();
        expect(readDetail()).toBe(1);

        const freshDetail = hold();
        engine.readFunction = () => freshDetail.promise;
        reportHealth();
        await screen.findByText('Verifying the function');
        await waitFor(() => expect(readDetail()).toBe(2));
        const tags = within(section('Tags').findContent().getElement());
        expect(tags.getByText('Loading tags')).toBeVisible();
        expect(tags.queryByText(/^[-–—]$/)).toBeNull();
        expectDraft();
        expectBlockedSave();

        engine.configuration.Description = 'Revalidated description';
        engine.readFunction = engine.detailAnswer;
        await act(() => freshDetail.answer(engine.detailAnswer('orders')));
        await waitFor(() => {
          expect(pairs('General configuration')).toContainEqual(['Description', 'Revalidated description']);
          expect(saveButton.isDisabled()).toBe(false);
        });
        expectDraft();
        expect(engine.configurations).toHaveLength(general ? 1 : 0);
        expect(engine.additions).toHaveLength(0);

        reportHealth('another target');
        await waitFor(() => expect(dialog).not.toBeInTheDocument());
      } finally {
        browserOnline.mockRestore();
        act(() => onlineManager.setOnline(wasOnline));
      }
    },
  );
});

const generalSaved = 'General configuration of orders saved.';
const buttonOf = (dialog: HTMLElement, name: string) =>
  new ButtonWrapper(within(dialog).getByRole<HTMLButtonElement>('button', { name }));

/** The refusal of a submission that an outage interrupted, whole: it names no operation. */
const engineRefusal = () => `The EmuForge engine at ${engineEndpoint(port)} did not answer`;
const engineSilent = () => `The EmuForge engine at ${engineEndpoint(port)} is not answering`;

/** The focusable name in a section's heading. */
function headingOf(title: string): HTMLElement {
  const heading = section(title).findHeader()?.findHeader()?.findHeadingText();
  const name = required(heading?.find('[tabindex="-1"]')?.getElement(), `the ${title} heading`);
  expect(name).toHaveTextContent(title);
  return name;
}

/** The error under the field `label` of a dialog. */
const fieldError = (dialog: HTMLElement, label: string) =>
  createWrapper(dialog)
    .findAllFormFields()
    .find((entry) => entry.findLabel()?.getElement().textContent === label)
    ?.findError()
    ?.getElement();

/** An action held back with its reason: focusable, so the reason can be read, and unavailable. */
function expectHeldBack(dialog: HTMLElement, name: string, reason: string) {
  const action = within(dialog).getByRole('button', { name });
  expect(action).toHaveAttribute('aria-disabled', 'true');
  expect(action).toHaveAccessibleDescription(reason);
}

/** The rereads after a write, answered in the order a case names. */
async function answerRereads(first: 'tags' | 'detail', send: () => void) {
  const tags = hold();
  const detail = hold();
  const counts = { tags: readTags(), detail: readDetail() };
  const holdRereads = () => {
    engine.readTags = () => tags.promise;
    engine.readFunction = () => detail.promise;
  };
  engine.writeTags = () => {
    counts.tags = readTags();
    holdRereads();
    return new Response(null, { status: 204 });
  };
  engine.writeConfiguration = () => {
    holdRereads();
    return Response.json({});
  };
  send();
  await waitFor(() => {
    expect(readTags()).toBe(counts.tags + 1);
    expect(readDetail()).toBe(counts.detail + 1);
  });
  const answers = [() => tags.answer(engine.tagAnswer('orders')), () => detail.answer(engine.detailAnswer('orders'))];
  for (const answer of first === 'tags' ? answers : answers.reverse()) await act(async () => answer());
}

describe('General edits across a browser reconnect', () => {
  const wasOnline = onlineManager.isOnline();
  let browserOnline: MockInstance<() => boolean>;
  beforeEach(() => {
    browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  });
  afterEach(() => {
    browserOnline.mockRestore();
    act(() => onlineManager.setOnline(wasOnline));
  });

  /** Goes offline with the dialog open, applies `outside`, reconnects, and holds Save until the fresh detail. */
  async function reconnect(area: ReturnType<typeof open>, dialog: HTMLElement, outside: Change) {
    const expectBlocked = (reason: string) => {
      expectHeldBack(dialog, 'Save', reason);
      submit(dialog);
      expect(engine.configurations).toEqual([]);
    };
    browserOnline.mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    await screen.findByText('Browser is offline');
    expectBlocked('Reconnect to verify this function.');
    Object.assign(engine.configuration, outside);

    browserOnline.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    await screen.findByText('Rechecking the emulator connection');
    expectBlocked('Wait for a new connection check.');

    const detail = hold();
    engine.readFunction = () => detail.promise;
    area.reportHealth();
    await screen.findByText('Verifying the function');
    await waitFor(() => expect(readDetail()).toBe(2));
    expectBlocked('Wait for current function details.');
    engine.readFunction = engine.detailAnswer;
    await act(async () => detail.answer(engine.detailAnswer('orders')));
    await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
  }

  const values = (dialog: HTMLElement) =>
    ['Description', 'Memory (MB)', 'Timeout (seconds)'].map(
      (name) => within(dialog).getByRole<HTMLInputElement>('textbox', { name }).value,
    );

  it.each([
    { label: 'an unchanged role', first: 'tags', role: ORIGINAL_ROLE, retype: false },
    { label: 'a replaced role', first: 'detail', role: NEXT_ROLE, retype: false },
    { label: 'memory edited and restored', first: 'tags', role: ORIGINAL_ROLE, retype: true },
  ] as const)('keeps outside values with $label, $first first', async ({ first, role, retype }) => {
    const area = open();
    const dialog = await openGeneral();
    field(dialog, 'Description', 'draft');
    await reconnect(area, dialog, { MemorySize: 256, Timeout: 15, Role: role });
    expect(values(dialog)).toEqual(['draft', '128', '3']);
    if (retype) {
      field(dialog, 'Memory (MB)', '512');
      field(dialog, 'Memory (MB)', '128');
    }
    await answerRereads(first, () => submit(dialog));
    await waitFor(() => expect(success(generalSaved)).toBeVisible());
    expect(engine.configurations).toEqual([
      { path: `${detailPath('orders')}/configuration`, body: { Description: 'draft' } },
    ]);
    const shown = pairs('General configuration');
    for (const pair of [
      ['Description', 'draft'],
      ['Memory', '256 MB'],
      ['Timeout', '15 seconds'],
      ['Execution role', role],
    ])
      expect(shown).toContainEqual(pair);
    expect(dialog).not.toBeInTheDocument();
  });

  it('sends a description that now matches the stored one', async () => {
    engine.configuration.Description = 'old';
    const area = open();
    const dialog = await openGeneral();
    field(dialog, 'Description', 'new');
    await reconnect(area, dialog, { Description: 'new' });
    submit(dialog);
    await waitFor(() => expect(success(generalSaved)).toBeVisible());
    expect(engine.configurations.map(({ body }) => body)).toEqual([{ Description: 'new' }]);
  });

  it('sends a description changed outside as well, and keeps the draft when it is refused', async () => {
    engine.configuration.Description = 'old';
    const area = open();
    const dialog = await openGeneral();
    field(dialog, 'Description', 'draft');
    await reconnect(area, dialog, { Description: 'outside' });
    engine.writeConfiguration = () => refused(400, 'InvalidParameterValueException');
    submit(dialog);
    const failure = await within(dialog).findByRole('alert');
    expect(failure).toHaveTextContent('UpdateFunctionConfiguration failed');
    expect(within(failure).getByRole('group')).toHaveFocus();
    expect(engine.configurations.map(({ body }) => body)).toEqual([{ Description: 'draft' }]);
    expect(values(dialog)).toEqual(['draft', '128', '3']);
    expect(pairs('General configuration')).toContainEqual(['Description', 'outside']);
    expect(screen.queryByRole('list', { name: 'Notifications' })).toBeNull();
  });
});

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

describe('Tag dialogs through an engine outage', () => {
  type Area = ReturnType<typeof open>;
  const writes = () => engine.additions.length + engine.removals.length;

  function expectBlocked(dialog: HTMLElement, action: string, reason: string) {
    const [sent, read] = [writes(), readTags()];
    expectHeldBack(dialog, action, reason);
    submit(dialog, action);
    expect(writes()).toBe(sent);
    expect(readTags()).toBe(read);
  }

  /** Submits, fails the request and the health check in the given order, and repeats the failed check. */
  async function loseEngine(
    area: Area,
    dialog: HTMLElement,
    failing: { order: string; operation: 'ListTags' | 'TagResource' | 'UntagResource'; expectDraft: () => void },
  ) {
    const { order, operation, expectDraft } = failing;
    const action = operation === 'UntagResource' ? REMOVE : 'Save';
    const announced = recordRefusals(new RegExp(`did not answer.*${operation}`));
    const request = hold();
    const answer = vi.fn(() => request.promise);
    if (operation === 'ListTags') engine.readTags = answer;
    else engine.writeTags = answer;
    submit(dialog, action);
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(1));
    const loseHealth = () => {
      engine.down = true;
      area.reportUnreachable();
      expectDraft();
    };
    if (order === 'health first') loseHealth();
    await act(async () => request.fail(new TypeError('Failed to fetch')));
    const refusal = await within(dialog).findByRole('group', { name: new RegExp(`did not answer.*${operation}`) });
    expect(refusal).toHaveFocus();
    if (order === 'action first') loseHealth();

    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    cancel.focus();
    area.reportUnreachable();
    const expectKept = () => {
      expect(dialog).toBeVisible();
      expect(refusal).toBeVisible();
      expect(cancel).toHaveFocus();
      expect(announced()).toEqual(['focus']);
      expectDraft();
    };
    expectKept();
    expectBlocked(dialog, action, engineSilent());
    engine.readTags = engine.tagAnswer;
    engine.writeTags = () => new Response(null, { status: 204 });
    return { action, expectKept };
  }

  /** The engine answers again. The dialog is kept and blocked until the function's fresh detail. */
  async function recover(area: Area, dialog: HTMLElement, action: string, expectKept: () => void) {
    const detail = hold();
    const reads = readDetail();
    const sent = writes();
    engine.readFunction = () => detail.promise;
    engine.down = false;
    area.reportHealth();
    await waitFor(() => expect(readDetail()).toBe(reads + 1));
    expectKept();
    expectBlocked(dialog, action, 'Wait for current function details.');
    engine.readFunction = engine.detailAnswer;
    await act(async () => detail.answer(engine.detailAnswer('orders')));
    await waitFor(() => expect(buttonOf(dialog, action).isDisabled()).toBe(false));
    expectKept();
    await interruptBrowser(area, dialog, action, expectKept);
    expect(writes()).toBe(sent);
  }

  /** Takes the browser offline and back with the engine answering. The action stays blocked until a new verification. */
  async function interruptBrowser(area: Area, dialog: HTMLElement, action: string, expectKept: () => void) {
    const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onTestFinished(() => {
      browserOnline.mockRestore();
      act(() => onlineManager.setOnline(true));
    });
    fireEvent(window, new Event('offline'));
    expectKept();
    expectBlocked(dialog, action, 'Reconnect to verify this function.');
    browserOnline.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    expectKept();
    expectBlocked(dialog, action, 'Wait for a new connection check.');
    area.reportHealth();
    await waitFor(() => expect(buttonOf(dialog, action).isDisabled()).toBe(false));
    expectKept();
  }

  async function openNewTag() {
    const dialog = await openTag('add');
    field(dialog, 'Key', 'owner');
    field(dialog, 'Value', 'draft value');
    const expectDraft = () => {
      expect(within(dialog).getByRole('textbox', { name: 'Key' })).toHaveValue('owner');
      expect(within(dialog).getByRole('textbox', { name: 'Value' })).toHaveValue('draft value');
    };
    return { dialog, expectDraft };
  }

  describe.each(['action first', 'health first'])('%s', (order) => {
    it.each([
      { operation: 'ListTags', first: 'tags' },
      { operation: 'TagResource', first: 'detail' },
    ] as const)('adds the kept tag after a failed $operation, $first first', async ({ operation, first }) => {
      const area = open();
      const { dialog, expectDraft } = await openNewTag();
      const { action, expectKept } = await loseEngine(area, dialog, { order, operation, expectDraft });
      // The SDK can attempt a failed request more than once.
      const failed = engine.additions.length;
      if (operation === 'ListTags') expect(failed).toBe(0);
      await recover(area, dialog, action, expectKept);
      const checks = readTags();
      await answerRereads(first, () => submit(dialog));
      await waitFor(() => expect(pairs()).toContainEqual(['owner', 'draft value']));
      // One check for a duplicate before the write and one reread after it.
      expect(readTags()).toBe(checks + 2);
      expect(engine.additions).toHaveLength(failed + 1);
      expect(engine.additions.at(-1)).toEqual({ resource: arn('orders'), body: { Tags: { owner: 'draft value' } } });
      expect(success('Tag owner added.')).toBeVisible();
      expect(dialog).not.toBeInTheDocument();
    });

    it('blocks a key added outside during the outage', async () => {
      const area = open();
      const { dialog, expectDraft } = await openNewTag();
      const { action, expectKept } = await loseEngine(area, dialog, { order, operation: 'TagResource', expectDraft });
      const failed = engine.additions.length;
      // The section's read misses the outside key, so only the check at submission can find it.
      const shown = { ...engine.tags.get('orders') };
      engine.readTags = () => Response.json({ Tags: shown });
      engine.tags.set('orders', { owner: 'outside' });
      await recover(area, dialog, action, expectKept);
      expect(pairs()).not.toContainEqual(['owner', 'outside']);
      const check = hold();
      engine.readTags = () => check.promise;
      const reads = readTags();
      submit(dialog);
      await waitFor(() => expect(readTags()).toBe(reads + 1));
      expect(fieldError(dialog, 'Key')).toBeUndefined();
      await act(async () => check.answer(engine.tagAnswer('orders')));
      await waitFor(() => expect(fieldError(dialog, 'Key')).toHaveTextContent('This key is already in use.'));
      expectDraft();
      expect(readTags()).toBe(reads + 1);
      expect(engine.additions).toHaveLength(failed);
      expect(engine.tags.get('orders')).toEqual({ owner: 'outside' });
    });

    it('removes only the confirmed key after recovery', async () => {
      engine.tags.set('orders', { 'release / one': 'production', kept: 'yes' });
      const area = open();
      const dialog = await openTag('remove');
      const expectDraft = () => expect(dialog).toHaveTextContent('Remove tag release / one from orders?');
      const { action, expectKept } = await loseEngine(area, dialog, { order, operation: 'UntagResource', expectDraft });
      const failed = engine.removals.length;
      await recover(area, dialog, action, expectKept);
      await answerRereads('tags', () => submit(dialog, REMOVE));
      await waitFor(() => expect(pairs()).toEqual([['kept', 'yes']]));
      expect(engine.removals).toHaveLength(failed + 1);
      expect(engine.removals.at(-1)).toEqual({ resource: arn('orders'), keys: ['release / one'] });
      expect(success('Tag release / one removed.')).toBeVisible();
    });
  });

  it.each(['while the engine is unreachable', 'while the function is verified again', 'after a new verification'])(
    'refuses once and writes nothing when the check for a duplicate succeeds %s',
    async (moment) => {
      const area = open();
      const { dialog, expectDraft } = await openNewTag();
      const announced = recordRefusals(new RegExp(`^${engineRefusal()}$`));
      const check = hold();
      const checks = readTags();
      engine.readTags = () => check.promise;
      submit(dialog);
      await waitFor(() => expect(readTags()).toBe(checks + 1));
      engine.readTags = engine.tagAnswer;
      const refusal = () => within(dialog).getByRole('group', { name: `Error ${engineRefusal()}` });
      const answerCheck = async () => {
        expect(announced()).toEqual([]);
        await act(async () => check.answer(engine.tagAnswer('orders')));
        await waitFor(() => expect(refusal()).toHaveFocus());
      };
      const expectNoWrite = () => {
        expect(dialog).toBeVisible();
        expectDraft();
        expect(engine.additions).toEqual([]);
        expect(engine.requests.filter(({ method, path }) => method === 'POST' && path !== '/')).toEqual([]);
      };
      const settled = () =>
        waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Saving' })).not.toBeInTheDocument());

      area.reportUnreachable();
      if (moment === 'while the engine is unreachable') {
        await answerCheck();
        await settled();
        expectNoWrite();
        expectBlocked(dialog, 'Save', engineSilent());
      }
      const detail = hold();
      const reads = readDetail();
      engine.readFunction = () => detail.promise;
      area.reportHealth();
      await waitFor(() => expect(readDetail()).toBe(reads + 1));
      if (moment === 'while the function is verified again') {
        await answerCheck();
        await settled();
        expectNoWrite();
        expectBlocked(dialog, 'Save', 'Wait for current function details.');
      }
      engine.readFunction = engine.detailAnswer;
      await act(async () => detail.answer(engine.detailAnswer('orders')));
      if (moment === 'after a new verification') {
        await waitFor(() => expect(addButton()).toBeEnabled());
        await answerCheck();
      }
      await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
      await settled();
      expectNoWrite();
      // The refusal outlives the recovery, and names neither the read that succeeded nor the write never sent.
      expect(refusal()).toHaveFocus();
      expect(dialog).not.toHaveTextContent(/ListTags|TagResource|failed/);
      expect(announced()).toEqual(['focus']);

      submit(dialog);
      await waitFor(() => expect(pairs()).toContainEqual(['owner', 'draft value']));
      expect(engine.additions).toEqual([{ resource: arn('orders'), body: { Tags: { owner: 'draft value' } } }]);
      expect(success('Tag owner added.')).toBeVisible();
    },
  );

  const tagWrites = () => engine.count('POST', tagPath('orders'));
  const sessions = () => engine.count('GET', '/__emuforge/session');
  const settled = (dialog: HTMLElement) =>
    waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Saving' })).not.toBeInTheDocument());

  /** Submits, passes the check for a duplicate, and holds the write on the engine's session before its dispatch. */
  async function holdDispatch(dialog: HTMLElement) {
    const [check, session] = [hold(), hold()];
    const [checks, asked] = [readTags(), sessions()];
    engine.readTags = () => check.promise;
    submit(dialog);
    await waitFor(() => expect(readTags()).toBe(checks + 1));
    engine.readTags = engine.tagAnswer;
    // As another command does when the engine refuses the token they share.
    engineSession(engineEndpoint(port)).forget(SESSION_TOKEN);
    engine.readSession = () => session.promise;
    await act(async () => check.answer(engine.tagAnswer('orders')));
    await waitFor(() => expect(sessions()).toBe(asked + 1));
    expect(fieldError(dialog, 'Key')).toBeUndefined();
    expect(tagWrites()).toBe(0);
    return async () => {
      engine.readSession = engine.sessionAnswer;
      await act(async () => session.answer(engine.sessionAnswer()));
    };
  }

  async function addExplicitly(dialog: HTMLElement) {
    const checks = readTags();
    submit(dialog);
    await waitFor(() => expect(success('Tag owner added.')).toBeVisible());
    await waitFor(() => expect(pairs()).toContainEqual(['owner', 'draft value']));
    // A new check for a duplicate before the write, and one reread after it.
    expect(readTags()).toBe(checks + 2);
    expect(engine.additions.at(-1)).toEqual({ resource: arn('orders'), body: { Tags: { owner: 'draft value' } } });
  }

  it.each(['while the engine is unreachable', 'while the function is verified again'])(
    'sends no write that waited for a session when the session comes %s',
    async (moment) => {
      const area = open();
      const { dialog, expectDraft } = await openNewTag();
      const announced = recordRefusals(new RegExp(`^${engineRefusal()}$`));
      const releaseSession = await holdDispatch(dialog);
      const refusal = () => within(dialog).getByRole('group', { name: `Error ${engineRefusal()}` });
      const expectHeld = async () => {
        await waitFor(() => expect(refusal()).toHaveFocus());
        await settled(dialog);
        expect(dialog).not.toHaveTextContent(/ListTags|TagResource|failed/);
        expect(announced()).toEqual(['focus']);
        expectDraft();
        expect(tagWrites()).toBe(0);
      };

      area.reportUnreachable();
      expect(announced()).toEqual([]);
      if (moment === 'while the engine is unreachable') {
        await releaseSession();
        await expectHeld();
        expectBlocked(dialog, 'Save', engineSilent());
      }
      const detail = hold();
      const reads = readDetail();
      engine.readFunction = () => detail.promise;
      area.reportHealth();
      if (moment === 'while the function is verified again') {
        expect(announced()).toEqual([]);
        await releaseSession();
      }
      // The reading that verifies the function is sent on the same session, and the write is not.
      await waitFor(() => expect(readDetail()).toBe(reads + 1));
      await expectHeld();
      expectBlocked(dialog, 'Save', 'Wait for current function details.');

      engine.readFunction = engine.detailAnswer;
      await act(async () => detail.answer(engine.detailAnswer('orders')));
      await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
      await expectHeld();
      await addExplicitly(dialog);
      expect(tagWrites()).toBe(1);
    },
  );

  it('sends no second attempt after an outage, and names the write that was sent', async () => {
    const area = open();
    const { dialog, expectDraft } = await openNewTag();
    const session = hold();
    const asked = sessions();
    engine.writeTags = () => {
      engine.readSession = () => session.promise;
      return refused(401, 'SessionInvalid');
    };
    submit(dialog);
    // The engine refused the first attempt for its session, and the resend waits for a new one.
    await waitFor(() => expect(sessions()).toBe(asked + 1));
    expect(tagWrites()).toBe(1);
    area.reportUnreachable();
    engine.readSession = engine.sessionAnswer;
    engine.writeTags = () => new Response(null, { status: 204 });
    await act(async () => session.answer(engine.sessionAnswer()));
    const refusal = await within(dialog).findByRole('group', { name: /did not answer.*TagResource failed/ });
    expect(refusal).toHaveFocus();
    await settled(dialog);
    expectDraft();
    area.reportHealth();
    await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
    expect(refusal).toHaveFocus();
    expect(tagWrites()).toBe(1);
    await addExplicitly(dialog);
    expect(tagWrites()).toBe(2);
  });

  it.each(['the browser goes offline', 'the section reads its tags again'])(
    'names no engine outage when %s while the write waits for a session',
    async (cause) => {
      const area = open();
      const { dialog, expectDraft } = await openNewTag();
      const announced = recordRefusals(new RegExp(`^${engineRefusal()}$|TagResource`));
      const releaseSession = await holdDispatch(dialog);
      if (cause === 'the browser goes offline') {
        const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        onTestFinished(() => {
          browserOnline.mockRestore();
          act(() => onlineManager.setOnline(true));
        });
        fireEvent(window, new Event('offline'));
        await releaseSession();
        await settled(dialog);
        expectBlocked(dialog, 'Save', 'Reconnect to verify this function.');
        browserOnline.mockReturnValue(true);
        fireEvent(window, new Event('online'));
        area.reportHealth();
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await waitFor(() =>
          expect(section('Tags').findContent().findStatusIndicator()?.getElement()).toHaveTextContent(/^Loading tags$/),
        );
        await releaseSession();
      }
      await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
      await settled(dialog);
      expect(within(dialog).queryByRole('group', { name: /did not answer/ })).toBeNull();
      expect(announced()).toEqual([]);
      expectDraft();
      expect(tagWrites()).toBe(0);
      await addExplicitly(dialog);
      expect(tagWrites()).toBe(1);
    },
  );

  it('names no engine outage when only the section reads its tags again during the check', async () => {
    open();
    const { dialog, expectDraft } = await openNewTag();
    const announced = recordRefusals(new RegExp(`^${engineRefusal()}$`));
    const [check, section] = [hold(), hold()];
    const checks = readTags();
    engine.readTags = () => check.promise;
    submit(dialog);
    await waitFor(() => expect(readTags()).toBe(checks + 1));
    engine.readTags = () => section.promise;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(readTags()).toBe(checks + 2));
    await act(async () => check.answer(engine.tagAnswer('orders')));
    await waitFor(() => expectHeldBack(dialog, 'Save', 'Loading tags'));
    expect(within(dialog).queryByRole('group', { name: /did not answer/ })).toBeNull();
    expect(announced()).toEqual([]);
    expectDraft();
    expect(engine.additions).toEqual([]);
    engine.readTags = engine.tagAnswer;
    await act(async () => section.answer(engine.tagAnswer('orders')));
    await waitFor(() => expect(buttonOf(dialog, 'Save').isDisabled()).toBe(false));
    submit(dialog);
    await waitFor(() => expect(success('Tag owner added.')).toBeVisible());
    expect(engine.additions).toEqual([{ resource: arn('orders'), body: { Tags: { owner: 'draft value' } } }]);
  });

  describe('Remove tag held back', () => {
    const removals = () => engine.count('DELETE', tagPath('orders'));
    const removed = { resource: arn('orders'), keys: ['release / one'] };

    async function openRemoval() {
      engine.tags.set('orders', { 'release / one': 'production', kept: 'yes' });
      const area = open();
      const dialog = await openTag('remove');
      return { area, dialog };
    }

    /** A new submission is the only thing that writes, once. */
    async function removeExplicitly(dialog: HTMLElement, sent: number) {
      await waitFor(() => expect(buttonOf(dialog, REMOVE).isDisabled()).toBe(false));
      expect(dialog).toHaveTextContent('Remove tag release / one from orders?');
      expect(removals()).toBe(sent);
      submit(dialog, REMOVE);
      await waitFor(() => expect(success('Tag release / one removed.')).toBeVisible());
      await waitFor(() => expect(pairs()).toEqual([['kept', 'yes']]));
      expect(removals()).toBe(sent + 1);
      expect(engine.removals.at(-1)).toEqual(removed);
    }

    it.each([
      'comes while the engine is unreachable',
      'comes while the function is verified again',
      'fails while the engine is unreachable',
    ])('sends no write that waited for a session when the session %s', async (moment) => {
      const { area, dialog } = await openRemoval();
      const announced = recordRefusals(new RegExp(`^${engineRefusal()}$`));
      const session = hold();
      const asked = sessions();
      // As another command does when the engine refuses the token they share.
      engineSession(engineEndpoint(port)).forget(SESSION_TOKEN);
      engine.readSession = () => session.promise;
      submit(dialog, REMOVE);
      await waitFor(() => expect(sessions()).toBe(asked + 1));
      const releaseSession = async () => {
        engine.readSession = engine.sessionAnswer;
        await act(async () => {
          if (moment.startsWith('fails')) session.fail(new TypeError('Failed to fetch'));
          else session.answer(engine.sessionAnswer());
        });
      };
      const expectHeld = async (reason: string) => {
        const name = `Error ${engineRefusal()}`;
        await waitFor(() => expect(within(dialog).getByRole('group', { name })).toHaveFocus());
        await waitFor(() => expectHeldBack(dialog, REMOVE, reason));
        expect(dialog).not.toHaveTextContent(/UntagResource|failed/);
        expect(announced()).toEqual(['focus']);
        expectBlocked(dialog, REMOVE, reason);
        expect(removals()).toBe(0);
      };

      area.reportUnreachable();
      expect(announced()).toEqual([]);
      const verifying = moment.endsWith('verified again');
      if (!verifying) {
        await releaseSession();
        await expectHeld(engineSilent());
      }
      const detail = hold();
      const reads = readDetail();
      engine.readFunction = () => detail.promise;
      area.reportHealth();
      if (verifying) await releaseSession();
      // The reading that verifies the function is sent on the new session, and the write is not.
      await waitFor(() => expect(readDetail()).toBe(reads + 1));
      await expectHeld('Wait for current function details.');
      engine.readFunction = engine.detailAnswer;
      await act(async () => detail.answer(engine.detailAnswer('orders')));
      await removeExplicitly(dialog, 0);
    });

    it.each([
      'refused for its session',
      'unanswered, while the engine is unreachable',
      'unanswered, after a new verification',
    ])('sends no second attempt after an outage when the first was %s', async (first) => {
      const { area, dialog } = await openRemoval();
      const announced = recordRefusals(/did not answer.*UntagResource/);
      const [attempt, session] = [hold(), hold()];
      const asked = sessions();
      engine.writeTags = () => attempt.promise;
      submit(dialog, REMOVE);
      await waitFor(() => expect(removals()).toBe(1));
      // A further attempt would be answered.
      engine.writeTags = () => new Response(null, { status: 204 });
      const waiting = first === 'refused for its session';
      if (waiting) {
        engine.readSession = () => session.promise;
        await act(async () => attempt.answer(refused(401, 'SessionInvalid')));
        await waitFor(() => expect(sessions()).toBe(asked + 1));
      }
      area.reportUnreachable();
      if (first === 'unanswered, after a new verification') {
        area.reportHealth();
        await waitFor(() => expect(addButton()).toBeEnabled());
      }
      expect(announced()).toEqual([]);
      engine.readSession = engine.sessionAnswer;
      await act(async () => {
        if (waiting) session.answer(engine.sessionAnswer());
        else attempt.fail(new TypeError('Failed to fetch'));
      });
      const refusal = await within(dialog).findByRole('group', { name: /did not answer.*UntagResource failed/ });
      expect(refusal).toHaveFocus();
      expect(removals()).toBe(1);
      area.reportHealth();
      await removeExplicitly(dialog, 1);
      expect(announced()).toEqual(['focus']);
    });

    it('repeats an unanswered attempt as usual while the engine stays connected', async () => {
      const { dialog } = await openRemoval();
      engine.writeTags = () => {
        engine.writeTags = () => new Response(null, { status: 204 });
        return Promise.reject(new TypeError('Failed to fetch'));
      };
      submit(dialog, REMOVE);
      await waitFor(() => expect(success('Tag release / one removed.')).toBeVisible());
      expect(engine.removals).toEqual([removed, removed]);
    });
  });

  it('closes with Cancel while the engine is unreachable and stays closed after recovery', async () => {
    const area = open();
    const { dialog, expectDraft } = await openNewTag();
    await loseEngine(area, dialog, { order: 'action first', operation: 'ListTags', expectDraft });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
    area.reportUnreachable();
    engine.down = false;
    const reads = readDetail();
    area.reportHealth();
    await waitFor(() => expect(readDetail()).toBe(reads + 1));
    await waitFor(() => expect(addButton()).toBeEnabled());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(engine.additions).toEqual([]);
  });

  it.each([
    { action: 'add', exit: 'Escape' },
    { action: 'remove', exit: 'Close' },
  ] as const)(
    'moves focus to the Tags heading when $action closes with $exit in an outage',
    async ({ action, exit }) => {
      engine.tags.set('orders', { 'release / one': 'production' });
      const area = open();
      const dialog = await openTag(action);
      engine.down = true;
      area.reportUnreachable();
      if (exit === 'Escape') {
        fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), { key: 'Escape', keyCode: 27 });
      } else {
        await userEvent.click(within(dialog).getByRole('button', { name: exit }));
      }
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      expect(headingOf('Tags')).toHaveFocus();
      expect(writes()).toBe(0);
    },
  );

  it('moves focus from the Tags heading to Refresh when recovery takes the section off the page', async () => {
    const area = open();
    const dialog = await openTag('add');
    engine.down = true;
    area.reportUnreachable();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const heading = headingOf('Tags');
    expect(heading).toHaveFocus();
    const detail = hold();
    engine.readFunction = () => detail.promise;
    engine.down = false;
    area.reportHealth();
    await waitFor(() => expect(heading).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
    engine.readFunction = engine.detailAnswer;
    await act(async () => detail.answer(engine.detailAnswer('orders')));
    await waitFor(() => expect(addButton()).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Refresh' })).toHaveFocus();
    expect(writes()).toBe(0);
  });

  it('leaves focus on the opener after a connected dismissal', async () => {
    open();
    const dialog = await openTag('add');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(dialog).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
  });

  it('leaves focus on the opener after a connected save', async () => {
    open();
    const dialog = await openTag('add');
    field(dialog, 'Key', 'owner');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(success('Tag owner added.')).toBeVisible());
    expect(dialog).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
  });

  it('names pending and failed tag reads as the reason after recovery', async () => {
    const area = open();
    const { dialog } = await openNewTag();
    engine.down = true;
    area.reportUnreachable();
    const current = hold();
    engine.readTags = () => current.promise;
    engine.down = false;
    area.reportHealth();
    await waitFor(() => expectHeldBack(dialog, 'Save', 'Loading tags'));
    await act(async () => current.answer(refused(400, 'InvalidParameterValueException')));
    await waitFor(() => expectHeldBack(dialog, 'Save', 'The tags could not be read'));
    submit(dialog);
    expect(engine.additions).toEqual([]);
  });

  it('names the emulator when the engine answers that it is unavailable', async () => {
    open();
    const { dialog, expectDraft } = await openNewTag();
    engine.writeTags = () => refused(503, 'EmulatorUnavailable');
    submit(dialog);
    const refusal = await within(dialog).findByRole('group', { name: /The emulator did not answer.*TagResource/ });
    expect(refusal).toHaveFocus();
    expect(refusal).not.toHaveTextContent('EmuForge engine');
    expectDraft();
  });
});

describe.each(['add', 'remove', 'role'] as const)('rereads after %s', (action) => {
  it.each(['tags', 'function', 'tags refusal'] as const)(
    'keeps saved feedback when %s answers first',
    async (first) => {
      engine.tags.set('orders', { 'release / one': 'production' });
      const rereadTags = hold();
      const rereadFunction = hold();
      const holdRereads = () => {
        engine.readTags = () => rereadTags.promise;
        engine.readFunction = () => rereadFunction.promise;
      };
      engine.writeTags = () => {
        holdRereads();
        return new Response(null, { status: 204 });
      };
      engine.writeConfiguration = () => {
        holdRereads();
        return Response.json({});
      };
      open();
      await screen.findByRole('button', { name: 'Remove tag release / one' });
      let message: string;
      if (action === 'role') {
        const dialog = await openGeneral();
        await chooseRole(dialog);
        submit(dialog);
        message = 'General configuration of orders saved.';
      } else {
        const dialog = await openTag(action);
        if (action === 'add') field(dialog, 'Key', 'new');
        submit(dialog, action === 'add' ? 'Save' : REMOVE);
        message = action === 'add' ? 'Tag new added.' : 'Tag release / one removed.';
      }

      await waitFor(() => expect(readDetail()).toBe(2));
      await waitFor(() => expect(readTags()).toBe(action === 'add' ? 3 : 2));
      expect(screen.getByText('Loading tags')).toBeVisible();
      const answerTags = () =>
        rereadTags.answer(
          first === 'tags refusal' ? refused(400, 'InvalidParameterValueException') : engine.tagAnswer('orders'),
        );
      const answerDetail = () => rereadFunction.answer(engine.detailAnswer('orders'));
      if (first === 'function') {
        await act(answerDetail);
        await act(answerTags);
      } else {
        await act(answerTags);
        await act(answerDetail);
      }
      await waitFor(() => expect(success(message)).toBeVisible());
      expect(pairs('General configuration')).toContainEqual([
        'Execution role',
        action === 'role' ? NEXT_ROLE : ORIGINAL_ROLE,
      ]);
      if (first === 'tags refusal') {
        const retry = within(section('Tags').getElement()).getByRole('button', { name: 'Retry' });
        expect(editButton()).toBeEnabled();
        expect(addButton()).toBeDisabled();
        engine.readTags = engine.tagAnswer;
        fireEvent.click(retry);
      }
      const expected = action === 'remove' ? [] : [['release / one', 'production']];
      if (action === 'add') expected.unshift(['new', '']);
      await waitFor(() => expect(pairs()).toEqual(expected));
      expect(success(message)).toBeVisible();
    },
  );
});

it.each(['draft', 'recheck', 'tag write', 'role write'])(
  'drops the previous function UI and delayed feedback after leaving a %s',
  async (phase) => {
    const pending = hold();
    const { router } = open();
    await waitFor(() => expect(pairs()).toContainEqual(['release / one', 'production']));
    if (phase === 'role write') {
      const dialog = await openGeneral();
      await chooseRole(dialog);
      engine.writeConfiguration = () => pending.promise;
      submit(dialog);
      await waitFor(() => expect(engine.configurations).toHaveLength(1));
    } else {
      const dialog = await openTag('add');
      field(dialog, 'Key', 'orders draft');
      if (phase === 'recheck') {
        engine.readTags = (name) => (name === 'orders' ? pending.promise : engine.tagAnswer(name));
        submit(dialog);
        await waitFor(() => expect(readTags()).toBe(2));
      } else if (phase === 'tag write') {
        engine.writeTags = () => pending.promise;
        submit(dialog);
        await waitFor(() => expect(engine.additions).toHaveLength(1));
      }
    }
    await act(async () => {
      await router.navigate(path('invoices'));
    });
    await waitFor(() => expect(pairs()).toEqual([['billing', 'monthly']]));
    await act(() =>
      pending.answer(phase === 'tag write' ? new Response(null, { status: 204 }) : engine.tagAnswer('orders')),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Notifications' })).toBeNull();
    expect(pairs()).toEqual([['billing', 'monthly']]);
    expect(engine.additions).toHaveLength(phase === 'tag write' ? 1 : 0);
  },
);
