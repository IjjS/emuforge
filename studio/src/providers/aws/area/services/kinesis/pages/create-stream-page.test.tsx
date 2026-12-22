import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { DESCRIBE_LIMITS, describeLimits, type AccountUsage } from '../limits-api';
import { CreateStreamPage } from './create-stream-page';

vi.mock('../create-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../create-api')>()),
  createStream: vi.fn(),
}));
vi.mock('../limits-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../limits-api')>()),
  describeLimits: vi.fn(),
}));

const ENGINE = 'http://127.0.0.1:8311';
const PATH = '/aws/kinesis/streams';
const NAME = 'Stream name';
const SHARDS = 'Shard count';
const SIZE = 'Largest record size - optional';
const create = vi.mocked(createStream);
const limits = vi.mocked(describeLimits);
const usage: AccountUsage = {
  shards: { used: 1, limit: 9 },
  onDemandStreams: { used: 3, limit: 7 },
  channels: { used: 4, limit: 8 },
};
const resources = vi.fn();
const page = createWrapper(document.body);

beforeEach(() => {
  vi.resetAllMocks();
  create.mockResolvedValue({ kind: 'created' });
  limits.mockResolvedValue(usage);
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
  const control = findField(label)?.findControl()?.findInput()?.findNativeInput().getElement();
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

function formButton(label: string) {
  const button = page
    .findAllButtons()
    .find((item) => item.findTextRegion()?.getElement().textContent?.trim() === label);
  if (!button) throw new Error(`Missing button ${label}`);
  return button;
}

function submit() {
  fireEvent.click(formButton('Create stream').getElement());
}

function cancel() {
  fireEvent.click(formButton('Cancel').getElement());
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
  const modes = page.findRadioGroup();
  const options = modes?.findButtons();
  expect(options).toHaveLength(2);
  expect(modes?.findInputByValue('PROVISIONED')?.getElement()).toBeChecked();
  expect(modes?.findInputByValue('ON_DEMAND')?.getElement()).not.toBeChecked();
  for (const [value, label, description] of [
    ['PROVISIONED', 'Provisioned', 'You set the number of shards.'],
    ['ON_DEMAND', 'On-demand', 'The emulator sets the number of shards.'],
  ] as const) {
    const option = options?.find((button) => button.findNativeInput().getElement().value === value);
    expect(option?.findLabel().getElement()).toHaveTextContent(label);
    expect(option?.findDescription()?.getElement()).toHaveTextContent(description);
  }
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

function expectShardUsage(value: string) {
  const pair = page.findKeyValuePairs()?.findItems()[0];
  expect(pair?.findLabel()?.getElement()).toHaveTextContent('Open shards in the account');
  expect(pair?.findValue()?.getElement()).toHaveTextContent(value);
}

it('loads account limits, then refreshes the account without altering or submitting the entered form', async () => {
  open();
  expect(await screen.findByRole('heading', { name: 'Account limits' })).toBeVisible();
  await waitFor(() => expectShardUsage('1 of 9'));
  expect(limits).toHaveBeenCalledExactlyOnceWith(ENGINE, expect.any(AbortSignal));

  enter(NAME, 'orders');
  enter(SHARDS, '2');
  limits.mockResolvedValueOnce({ ...usage, shards: { used: 5, limit: 9 } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh account limits' }));
  await waitFor(() => expectShardUsage('5 of 9'));
  expect(limits).toHaveBeenCalledTimes(2);
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('2');
  expect(create).not.toHaveBeenCalled();
});

it.each(['pending', 'failed', 'exhausted'])(
  'creates with the chosen capacity while account limits are %s',
  async (state) => {
    let resolveLimits!: (value: AccountUsage) => void;
    if (state === 'pending') {
      limits.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveLimits = resolve;
        }),
      );
    }
    if (state === 'failed') {
      limits.mockRejectedValueOnce(
        new RequestError({ kind: 'access-denied', operation: DESCRIBE_LIMITS, message: 'Denied.' }),
      );
    }
    if (state === 'exhausted') limits.mockResolvedValueOnce({ ...usage, shards: { used: 9, limit: 9 } });

    const router = open();
    if (state === 'pending') expect(screen.getByText('Loading account limits')).toBeVisible();
    if (state === 'failed') {
      const retry = await screen.findByRole('button', { name: 'Retry' });
      enter(NAME, 'orders');
      fireEvent.click(retry);
      await waitFor(() => expectShardUsage('1 of 9'));
      expect(create).not.toHaveBeenCalled();
      limits.mockRejectedValueOnce(
        new RequestError({ kind: 'access-denied', operation: DESCRIBE_LIMITS, message: 'Denied.' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Refresh account limits' }));
      expect(await screen.findByText(/DescribeLimits was refused: Denied/)).toBeVisible();
    }
    if (state === 'exhausted') await waitFor(() => expectShardUsage('9 of 9'));
    enter(NAME, 'orders');
    enter(SHARDS, '2');
    submit();
    expect(await screen.findByRole('heading', { name: 'Stream details' })).toBeVisible();
    if (state === 'pending') await act(() => resolveLimits(usage));
    expect(router.state.location).toMatchObject({ pathname: `${PATH}/stream`, search: '?name=orders' });
    expect(page.findFlashbar()?.getElement()).toHaveTextContent('Stream orders is being created.');
    expect(create).toHaveBeenCalledExactlyOnceWith(
      ENGINE,
      { StreamName: 'orders', StreamModeDetails: { StreamMode: 'PROVISIONED' }, ShardCount: 2 },
      expect.any(AbortSignal),
    );
  },
);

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
  const button = formButton('Create stream');
  expect(button.findLoadingIndicator()).toBeTruthy();
  const form = button.getElement().closest('form');
  if (!form) throw new Error('Missing stream form');
  fireEvent.submit(form);
  expect(create).toHaveBeenCalledTimes(1);
});

it('opens the created stream by its query value and hands over the success flash', async () => {
  const router = open();
  enter(NAME, '..');
  await act(async () => submit());
  expect(screen.getByRole('heading', { name: 'Stream details' })).toBeInTheDocument();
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
  await act(async () => submit());
  expect(findField(label)?.findError()?.getElement()).toHaveTextContent(message);
  expect(input(label)).toHaveFocus();
  expect(router.state.location.pathname).toBe(`${PATH}/create`);
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('2');
  expect(page.findAlert()).toBeNull();
  enter(label, label === NAME ? 'events' : '1');
  expect(findField(label)?.findError()).toBeNull();
});

it('clears the shard count refusal when the capacity mode changes', async () => {
  open();
  const message = 'The shard limit was exceeded.';
  create.mockResolvedValueOnce({ kind: 'shard-limit', failure: refusal('LimitExceededException', message) });
  enter(NAME, 'orders');
  enter(SHARDS, '2');
  await act(async () => submit());
  expect(findField(SHARDS)?.findError()?.getElement()).toHaveTextContent(message);

  chooseMode('ON_DEMAND');
  expect(findField(SHARDS)).toBeUndefined();
  chooseMode('PROVISIONED');
  expect(input(SHARDS)).toHaveValue('2');
  expect(findField(SHARDS)?.findError()).toBeNull();
});

it('shows the shard-limit code and message above the actions in On-demand', async () => {
  open();
  const message = 'The shard limit was exceeded.';
  create.mockResolvedValueOnce({ kind: 'shard-limit', failure: refusal('LimitExceededException', message) });
  enter(NAME, 'orders');
  chooseMode('ON_DEMAND');
  await act(async () => submit());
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
  await act(async () => submit());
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
  await act(async () => submit());
  expect(page.findAlert()?.getElement()).toHaveTextContent('Not implemented by the emulator');
  expect(page.findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for CreateStream.',
  );
  expect(formButton('Create stream').getElement()).toBeDisabled();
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
  await act(async () => submit());
  expect(page.findAlert()?.getElement()).toHaveTextContent(sentence);
  expect(input(NAME)).toHaveValue('orders');
  expect(input(SHARDS)).toHaveValue('2');
});

it('cancels a form with its opening values immediately', async () => {
  const router = open();
  await act(async () => cancel());
  expect(screen.getByRole('heading', { name: 'Streams' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(PATH);
});

it('keeps an edited form on request and discards it when confirmed', async () => {
  const router = open();
  enter(NAME, 'orders');
  await act(async () => cancel());
  expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?');
  await act(async () => fireEvent.click(formButton('Keep editing').getElement()));
  expect(input(NAME)).toHaveValue('orders');
  expect(router.state.location.pathname).toBe(`${PATH}/create`);

  await act(async () => cancel());
  expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?');
  await act(async () => fireEvent.click(formButton('Discard').getElement()));
  expect(screen.getByRole('heading', { name: 'Streams' })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(PATH);
});
