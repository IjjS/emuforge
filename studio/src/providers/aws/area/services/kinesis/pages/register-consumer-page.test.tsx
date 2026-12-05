import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import AwsArea from '../../../index';
import { listConsumerTags, listConsumers, readConsumer, registerConsumer, type RegisterResult } from '../consumer-api';
import { READ_AGAIN_MS } from '../queries';
import { listShards, listStreamTags } from '../stream-api';
import { readStream, type StreamRead } from '../streams-api';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  readStream: vi.fn(),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
  listStreamTags: vi.fn(),
}));
vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  listConsumerTags: vi.fn(),
  listConsumers: vi.fn(),
  readConsumer: vi.fn(),
  registerConsumer: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8327';
const STREAM_ARN = 'arn:aws:kinesis:us-west-2:123456789012:stream/orders';
const STREAM_URL = '/aws/kinesis/streams/stream?name=orders';
const REGISTER_URL = '/aws/kinesis/streams/stream/register-consumer?stream=orders';
const TITLE = 'Register consumer';
const NAME = 'Consumer name';
const NAME_RULE = '1 to 128 characters. Letters, digits and _ . - only.';
const read = vi.mocked(readStream);
const register = vi.mocked(registerConsumer);
const registered = {
  kind: 'registered',
  consumer: {
    arn: `${STREAM_ARN}/consumer/app-1:1780000000`,
    name: 'app-1',
    status: 'CREATING',
    registeredAt: undefined,
  },
} satisfies RegisterResult;
const inUse = {
  kind: 'in-use',
  failure: {
    kind: 'other',
    operation: 'RegisterStreamConsumer',
    code: 'ResourceInUseException',
    message: 'Cannot register.',
  },
} satisfies RegisterResult;

function foundStream(status = 'ACTIVE'): StreamRead {
  return {
    found: true,
    stream: {
      name: 'orders',
      arn: STREAM_ARN,
      status,
      mode: 'PROVISIONED',
      createdAt: undefined,
      openShardCount: 1,
      retentionHours: 24,
      encryptionType: 'NONE',
      keyId: undefined,
      consumerCount: 0,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  read.mockResolvedValue(foundStream());
  register.mockResolvedValue(registered);
  vi.mocked(readConsumer).mockResolvedValue({
    found: true,
    consumer: { ...registered.consumer, status: 'ACTIVE', streamArn: STREAM_ARN },
  });
  vi.mocked(listConsumerTags).mockResolvedValue([]);
  vi.mocked(listConsumers).mockResolvedValue({ items: [] });
  vi.mocked(listShards).mockResolvedValue({ items: [] });
  vi.mocked(listStreamTags).mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open() {
  function Area() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    if (visit.pathname !== pathname) setVisit({ pathname, count: visit.count + 1 });
    return (
      <AwsArea
        headerSelector="#top-bar"
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
        routeChanges={visit.count}
        connection={{
          engineOrigin: ENDPOINT,
          result: {
            kind: 'connected',
            emulator: { endpoint: 'https://127.0.0.1:9327', port: 9327 },
            checkedAt: 0,
          },
        }}
      />
    );
  }
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [REGISTER_URL] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function openForm() {
  const router = open();
  await screen.findByRole('textbox', { name: NAME });
  return router;
}

function nameField() {
  return screen.getByRole('textbox', { name: NAME });
}

function formField() {
  return createWrapper()
    .findAllFormFields()
    .find((field) => field.findLabel()?.getElement().textContent?.trim() === NAME);
}

function button(name = TITLE) {
  return screen.getByRole('button', { name });
}

async function formFailure() {
  const heading = await screen.findByText('RegisterStreamConsumer failed');
  const form = heading.closest('form');
  if (form === null) throw new Error('Missing registration form');
  const alert = createWrapper(form)
    .findAllAlerts()
    .find((item) => item.getElement().contains(heading));
  if (alert === undefined) throw new Error('Missing registration failure alert');
  return alert.getElement();
}

function editor() {
  const tags = createWrapper().findAttributeEditor();
  if (tags === null) throw new Error('Missing tags field');
  return tags;
}

function enter(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function addTag(row: number, key: string, value = '') {
  fireEvent.click(button('Add tag'));
  for (const [column, text] of [
    [1, key],
    [2, value],
  ] as const) {
    const input = editor().findRow(row)?.findField(column)?.findControl()?.findInput()?.findNativeInput().getElement();
    if (input === undefined) throw new Error(`Missing tag field ${row}, ${column}`);
    enter(input, text);
  }
}

it('opens with the context, name constraint, tag rows, actions and local notice', async () => {
  await openForm();
  expect(screen.getByRole('heading', { name: TITLE, level: 1 })).toBeVisible();
  expect(screen.getByText(/^Registers a consumer on stream/, { exact: false }).textContent).toBe(
    'Registers a consumer on stream orders.',
  );
  expect(formField()?.findConstraint()?.getElement()).toHaveTextContent(NAME_RULE);
  expect(screen.getByRole('heading', { name: 'Tags - optional' })).toBeVisible();
  expect(editor().findRows()).toHaveLength(0);
  expect(button('Add tag')).toBeEnabled();
  expect(button('Cancel')).toBeEnabled();
  expect(button()).toBeEnabled();
  expect(screen.getByText(/These consumers are in your local emulator/)).toBeVisible();
});

it.each([
  ['', 'Enter a consumer name.'],
  ['a/b', NAME_RULE],
])('focuses the name and stops submission for %j', async (name, message) => {
  await openForm();
  enter(nameField(), name);
  fireEvent.click(button());
  expect(formField()?.findError()?.getElement()).toHaveTextContent(message);
  expect(nameField()).toHaveFocus();
  expect(register).not.toHaveBeenCalled();
});

it('focuses a refused tag key and does not send the request', async () => {
  await openForm();
  enter(nameField(), 'app-1');
  addTag(1, 'aws:owner');
  fireEvent.click(button());
  const key = editor().findRow(1)?.findField(1);
  expect(key?.findError()?.getElement()).toHaveTextContent('A key cannot begin with “aws:”.');
  expect(key?.findControl()?.findInput()?.findNativeInput().getElement()).toHaveFocus();
  expect(register).not.toHaveBeenCalled();
});

it('makes adding a 51st row unavailable and shows the limit at the tag field', async () => {
  await openForm();
  for (let row = 1; row <= 50; row += 1) addTag(row, `tag-${row}`);
  expect(button('Add tag')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button('Add tag'));
  expect(editor().findRows()).toHaveLength(50);
  expect(screen.getByText('You can add up to 50 tags.')).toBeVisible();
  expect(register).not.toHaveBeenCalled();
});

it('keeps focus while sending the read ARN and tag rows in order, then hands over success', async () => {
  const result = deferred<RegisterResult>();
  register.mockReturnValueOnce(result.promise);
  const router = await openForm();
  enter(nameField(), 'app-1');
  const tags = [
    { key: 'stage', value: 'test' },
    { key: 'owner', value: '' },
  ];
  for (const [index, { key, value }] of tags.entries()) addTag(index + 1, key, value);

  const submit = button();
  submit.focus();
  fireEvent.click(submit);
  expect(register).toHaveBeenCalledExactlyOnceWith(ENDPOINT, STREAM_ARN, 'app-1', tags, expect.any(AbortSignal));
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  expect(submit).toHaveFocus();
  fireEvent.click(submit);
  expect(register).toHaveBeenCalledTimes(1);

  await act(() => result.resolve(registered));
  await screen.findByRole('heading', { name: 'app-1', level: 1 });
  expect(router.state.location.pathname + router.state.location.search).toBe(
    '/aws/kinesis/streams/stream/consumer?stream=orders&name=app-1',
  );
  expect(createWrapper().findFlashbar()?.findItems()[0]?.findContent()?.getElement()).toHaveTextContent(
    'Consumer app-1 is being registered.',
  );
});

it('uses the fresh active stream status to place an in-use refusal at the name', async () => {
  const freshRead = deferred<StreamRead>();
  const router = await openForm();
  read.mockReturnValueOnce(freshRead.promise);
  register.mockResolvedValueOnce(inUse);
  enter(nameField(), 'app-1');
  await act(async () => fireEvent.click(button()));

  expect(read).toHaveBeenCalledTimes(2);
  expect(button()).toHaveAttribute('aria-disabled', 'true');
  expect(formField()?.findError()).toBeNull();

  await act(() => freshRead.resolve(foundStream()));
  await screen.findByText('ResourceInUseException: Cannot register.');
  expect(formField()?.findError()?.getElement()).toHaveTextContent('ResourceInUseException: Cannot register.');
  expect(nameField()).toHaveFocus();
  expect(router.state.location.search).toBe('?stream=orders');
  enter(nameField(), 'app-2');
  expect(formField()?.findError()).toBeNull();
});

it('uses the fresh updating stream status to place an in-use refusal at the form', async () => {
  await openForm();
  read.mockResolvedValueOnce(foundStream('UPDATING'));
  register.mockResolvedValueOnce(inUse);
  enter(nameField(), 'app-1');
  fireEvent.click(button());

  expect(
    await screen.findByText('Consumers can be registered only while the stream is active. It is Updating.'),
  ).toBeVisible();
  expect(await formFailure()).toHaveTextContent('ResourceInUseException: Cannot register.');
  expect(formField()?.findError()).toBeNull();
  expect(button()).toBeDisabled();
});

it('shows a limit refusal at the form above the buttons', async () => {
  await openForm();
  register.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'RegisterStreamConsumer',
      code: 'LimitExceededException',
      message: 'Consumer limit reached.',
    }),
  );
  enter(nameField(), 'app-1');
  fireEvent.click(button());

  const error = await formFailure();
  expect(error).toHaveTextContent('LimitExceededException: Consumer limit reached.');
  expect(error.closest('form')).toContainElement(button());
  expect(error.compareDocumentPosition(button()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(formField()?.findError()).toBeNull();
  expect(button()).toBeEnabled();
});

it('shows a 501 with its operation and keeps registration unavailable', async () => {
  await openForm();
  register.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'RegisterStreamConsumer' }));
  enter(nameField(), 'app-1');
  fireEvent.click(button());

  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByText('The emulator answered 501 Not Implemented for RegisterStreamConsumer.')).toBeVisible();
  expect(button()).toBeDisabled();
});

it('shows the stream loading state, then a missing stream with a link back to Streams', async () => {
  const initialRead = deferred<StreamRead>();
  read.mockReturnValueOnce(initialRead.promise);
  open();
  expect(screen.getByText('Loading stream')).toBeVisible();
  expect(screen.queryByRole('button', { name: TITLE })).toBeNull();

  await act(() => initialRead.resolve({ found: false }));
  const notFound = await screen.findByText('Stream not found');
  const form = notFound.closest('form');
  if (form === null) throw new Error('Missing registration form');
  expect(within(form).getByRole('link', { name: 'Streams' })).toHaveAttribute('href', '/aws/kinesis/streams');
  expect(register).not.toHaveBeenCalled();
});

it('unlocks registration when the next stream read becomes active', async () => {
  const nextRead = deferred<StreamRead>();
  read.mockResolvedValueOnce(foundStream('CREATING')).mockReturnValueOnce(nextRead.promise);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openForm();
  expect(
    screen.getByText('Consumers can be registered only while the stream is active. It is Creating.'),
  ).toBeVisible();
  expect(button()).toBeDisabled();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
    nextRead.resolve(foundStream());
  });
  expect(await screen.findByRole('button', { name: TITLE })).toBeEnabled();
  expect(screen.queryByText(/Consumers can be registered only while/)).toBeNull();
});

it('cancels an unchanged form immediately', async () => {
  const router = await openForm();
  await act(async () => fireEvent.click(button('Cancel')));
  expect(router.state.location.pathname + router.state.location.search).toBe(STREAM_URL);
  expect(register).not.toHaveBeenCalled();
});

it('keeps edits on request and leaves without registering after discard', async () => {
  const router = await openForm();
  enter(nameField(), 'app-1');
  fireEvent.click(button('Cancel'));
  const dialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' })));
  expect(nameField()).toHaveValue('app-1');
  expect(router.state.location.pathname + router.state.location.search).toBe(REGISTER_URL);

  fireEvent.click(button('Cancel'));
  const nextDialog = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  await act(async () => fireEvent.click(within(nextDialog).getByRole('button', { name: 'Discard' })));
  expect(router.state.location.pathname + router.state.location.search).toBe(STREAM_URL);
  expect(register).not.toHaveBeenCalled();
});
