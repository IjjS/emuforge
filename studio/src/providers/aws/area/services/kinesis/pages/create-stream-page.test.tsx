import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash } from '../../../components/area-flash';
import type { AreaConnection } from '../../../components/emulator-line';
import { PageFlashContext } from '../../../components/page-flash';
import { PageResourcesContext } from '../../../components/page-resources';
import { useAreaFlash } from '../../../components/use-area-flash';
import { createStream } from '../create-api';
import { CreateStreamPage } from './create-stream-page';

vi.mock('../create-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../create-api')>()),
  createStream: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8311';
const PATH = '/aws/kinesis/streams';
const NAME = 'Stream name';
const SHARDS = 'Shard count';
const SIZE = 'Largest record size - optional';
const create = vi.mocked(createStream);
const resources = vi.fn();
const page = createWrapper(document.body);

beforeEach(() => {
  vi.resetAllMocks();
  create.mockResolvedValue({ kind: 'created' });
});

function Frame() {
  const root = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const flash = useAreaFlash(pathname, pathname === `${PATH}/create` ? 0 : 1, true);
  return (
    <AreaRootContext.Provider value={root}>
      <PageResourcesContext.Provider value={resources}>
        <PageFlashContext.Provider value={flash.pageFlash}>
          <div ref={root}>
            {flash.shown && <AreaFlash result={flash.shown} onDismiss={flash.dismiss} onAnnounce={flash.announce} />}
            <Outlet />
          </div>
        </PageFlashContext.Provider>
      </PageResourcesContext.Provider>
    </AreaRootContext.Provider>
  );
}

function open(connection: AreaConnection = { engineOrigin: ENGINE, result: undefined }) {
  const router = createMemoryRouter(
    [
      {
        element: <Frame />,
        children: [
          { path: `${PATH}/create`, element: <CreateStreamPage connection={connection} params={{}} /> },
          { path: `${PATH}/stream`, element: <h1>Stream details</h1> },
          { path: PATH, element: <h1>Streams</h1> },
        ],
      },
    ],
    { initialEntries: [`${PATH}/create`] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function findField(label: string) {
  return page.findAllFormFields().find((field) => field.findLabel()?.getElement().textContent?.trim() === label);
}

function input(label: string): HTMLInputElement {
  const control = findField(label)?.getElement().querySelector('input');
  if (!control) throw new Error(`Missing input for ${label}`);
  return control;
}

function enter(label: string, value: string) {
  fireEvent.change(input(label), { target: { value } });
}

function chooseMode(mode: string) {
  const radio = page.findRadioGroup()?.findInputByValue(mode);
  if (!radio) throw new Error(`Missing capacity mode ${mode}`);
  fireEvent.click(radio.getElement());
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create stream' }));
}

function cancel() {
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
}

function refusal(code: string, message: string) {
  return { kind: 'other', operation: 'CreateStream', code, message } as const;
}

it('opens the form with the descriptions, defaults and no request', () => {
  open();
  expect(screen.getByRole('heading', { name: 'Create stream', level: 1 })).toBeInTheDocument();
  expect(input(NAME)).toHaveValue('');
  expect(findField(NAME)?.findConstraint()?.getElement()).toHaveTextContent(
    '1 to 128 characters. Letters, digits and _ . - only.',
  );
  expect(findField('Capacity mode')).toBeDefined();
  expect(screen.getByRole('radio', { name: /Provisioned/ })).toBeChecked();
  expect(screen.getByRole('radio', { name: /On-demand/ })).not.toBeChecked();
  expect(page.findRadioGroup()?.getElement()).toHaveTextContent('You set the number of shards.');
  expect(page.findRadioGroup()?.getElement()).toHaveTextContent('The emulator sets the number of shards.');
  expect(input(SHARDS)).toHaveValue('1');
  expect(findField(SHARDS)?.findConstraint()?.getElement()).toHaveTextContent('A whole number, 1 or more.');
  expect(input(SIZE)).toHaveValue('');
  expect(findField(SIZE)?.findConstraint()?.getElement()).toHaveTextContent(
    "1024 to 10240 KiB. Leave empty for the emulator's default.",
  );
  expect(page.findAttributeEditor()?.findRows()).toHaveLength(0);
  expect(create).not.toHaveBeenCalled();
});

it('names streams as the page resources', () => {
  open();
  expect(resources).toHaveBeenLastCalledWith({ word: 'streams' });
});

it('hides the shard count in On-demand and restores its value in Provisioned', () => {
  open();
  enter(SHARDS, '7');
  chooseMode('ON_DEMAND');
  expect(findField(SHARDS)).toBeUndefined();
  chooseMode('PROVISIONED');
  expect(input(SHARDS)).toHaveValue('7');
});

it.each([
  [NAME, '', 'Enter a name.'],
  [SHARDS, '0', 'A whole number, 1 or more.'],
])('focuses an invalid %s without sending a request', (label, value, message) => {
  open();
  if (label !== NAME) enter(NAME, 'orders');
  enter(label, value);
  submit();
  expect(findField(label)?.findError()?.getElement()).toHaveTextContent(message);
  expect(input(label)).toHaveFocus();
  expect(create).not.toHaveBeenCalled();
});

it('sends the entered request once while showing progress', () => {
  open();
  create.mockImplementationOnce(() => new Promise(() => undefined));
  enter(NAME, 'orders');
  enter(SHARDS, '2');
  enter(SIZE, '2048');
  submit();
  expect(create).toHaveBeenCalledExactlyOnceWith(
    ENGINE,
    { StreamName: 'orders', StreamModeDetails: { StreamMode: 'PROVISIONED' }, ShardCount: 2, MaxRecordSizeInKiB: 2048 },
    expect.any(AbortSignal),
  );
  const button = screen.getByRole('button', { name: 'Create stream' });
  expect(createWrapper(button).findButton()?.findLoadingIndicator()).toBeTruthy();
  const form = button.closest('form');
  if (!form) throw new Error('Missing stream form');
  fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
});

it('opens the created stream by its query value and hands over the success flash', async () => {
  const router = open();
  enter(NAME, '..');
  submit();
  await screen.findByRole('heading', { name: 'Stream details' });
  expect(router.state.location).toMatchObject({ pathname: `${PATH}/stream`, search: '?name=..' });
  expect(page.findFlashbar()?.getElement()).toHaveTextContent('Stream .. is being created.');
});

it.each([
  ['name-held', 'ResourceInUseException', NAME, 'Stream orders already exists.'],
  ['shard-limit', 'LimitExceededException', SHARDS, 'The shard limit was exceeded.'],
] as const)('shows a %s refusal at its field until that field changes', async (kind, code, label, message) => {
  const router = open();
  create.mockResolvedValueOnce({ kind, failure: refusal(code, message) });
  enter(NAME, 'orders');
  enter(SHARDS, '2');
  submit();
  await waitFor(() => expect(findField(label)?.findError()?.getElement()).toHaveTextContent(message));
  expect(input(label)).toHaveFocus();
  expect(router.state.location.pathname).toBe(`${PATH}/create`);
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('2');
  expect(page.findAlert()).toBeNull();
  enter(label, label === NAME ? 'events' : '1');
  expect(findField(label)?.findError()).toBeNull();
});

it('shows the shard-limit code and message above the actions in On-demand', async () => {
  open();
  const message = 'The shard limit was exceeded.';
  create.mockResolvedValueOnce({ kind: 'shard-limit', failure: refusal('LimitExceededException', message) });
  enter(NAME, 'orders');
  chooseMode('ON_DEMAND');
  submit();
  await screen.findByText(message, { exact: false });
  expect(page.findAlert()?.getElement()).toHaveTextContent('CreateStream failed');
  expect(page.findAlert()?.getElement()).toHaveTextContent(`LimitExceededException: ${message}`);
  expect(input(NAME)).toHaveValue('orders');
  expect(findField(SHARDS)).toBeUndefined();
});

it('keeps the entered form and shows another refusal with the operation, code and message', async () => {
  open();
  const message = 'The emulator rejected this request.';
  create.mockRejectedValueOnce(new RequestError(refusal('ValidationException', message)));
  enter(NAME, 'orders');
  enter(SHARDS, '3');
  enter(SIZE, '2048');
  submit();
  await screen.findByText(message, { exact: false });
  expect(page.findAlert()?.getElement()).toHaveTextContent('CreateStream failed');
  expect(page.findAlert()?.getElement()).toHaveTextContent(`ValidationException: ${message}`);
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('3');
  expect(input(SIZE)).toHaveValue('2048');
});

it('shows a 501 and disables the create action', async () => {
  open();
  create.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'CreateStream' }));
  enter(NAME, 'orders');
  submit();
  await screen.findByText('Not implemented by the emulator');
  expect(page.findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for CreateStream.',
  );
  expect(screen.getByRole('button', { name: 'Create stream' })).toBeDisabled();
});

const connectionFailures: [RequestFailure, AreaConnection['result'], RegExp][] = [
  [{ kind: 'engine-did-not-answer', operation: 'CreateStream' }, undefined, /The EmuForge engine at .* did not answer/],
  [
    { kind: 'emulator-did-not-answer', operation: 'CreateStream', message: 'Emulator unavailable.' },
    {
      kind: 'emulator-unreachable',
      checkedAt: 1,
      emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' },
      reason: 'not_started',
      message: '',
    },
    /Not started on port 9311/,
  ],
];
it.each(connectionFailures)('preserves the form after %j', async (failure, result, sentence) => {
  open({ engineOrigin: ENGINE, result });
  create.mockRejectedValueOnce(new RequestError(failure));
  enter(NAME, 'orders');
  enter(SHARDS, '2');
  submit();
  await waitFor(() => expect(page.findAlert()?.getElement()).toHaveTextContent(sentence));
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('2');
});

it('cancels a form with its opening values immediately', async () => {
  const router = open();
  cancel();
  await screen.findByRole('heading', { name: 'Streams' });
  expect(router.state.location.pathname).toBe(PATH);
});

it('keeps an edited form on request and discards it when confirmed', async () => {
  const router = open();
  enter(NAME, 'orders');
  cancel();
  let dialog = screen.getByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(input(NAME)).toHaveValue('orders');
  expect(router.state.location.pathname).toBe(`${PATH}/create`);

  cancel();
  dialog = screen.getByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
  await screen.findByRole('heading', { name: 'Streams' });
  expect(router.state.location.pathname).toBe(PATH);
});
