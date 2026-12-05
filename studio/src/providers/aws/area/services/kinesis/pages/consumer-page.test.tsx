import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { creationDateText } from '../../../components/format-date';
import type { Tag } from '../../../components/tags';
import AwsArea from '../../../index';
import {
  deregisterConsumer,
  listConsumerTags,
  readConsumer,
  tagConsumer,
  untagConsumer,
  type ConsumerRead,
} from '../consumer-api';
import { KINESIS_KEY, READ_AGAIN_MS } from '../queries';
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
  readConsumer: vi.fn(),
  listConsumerTags: vi.fn(),
  deregisterConsumer: vi.fn(),
  tagConsumer: vi.fn(),
  untagConsumer: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8324';
const STREAM_ARN = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders';
const CONSUMER_ARN = `${STREAM_ARN}/consumer/app-1:1780000000`;
const STREAM_PATH = '/aws/kinesis/streams/stream?name=orders';
const CONSUMER_PATH = '/aws/kinesis/streams/stream/consumer?stream=orders&name=app-1';
const REGISTERED = new Date('2026-05-28T20:00:00Z');
const INITIAL_TAGS = [
  { key: 'owner', value: 'orders-team' },
  { key: 'stage', value: 'dev' },
  { key: 'retired', value: 'yes' },
];
const SAVED_TAGS = [
  { key: 'owner', value: 'orders-team' },
  { key: 'stage', value: 'prod' },
  { key: 'region', value: 'local' },
];
const EMPTY_KEY = 'This tag has an empty key, which the emulator cannot be asked to remove.';
const SAVED = 'Tags of consumer app-1 saved.';
const DEREGISTERED = 'Consumer app-1 deregistered.';
const NOT_FOUND = { found: false } as const;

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
      consumerCount: 1,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function foundConsumer(status = 'ACTIVE', arn = CONSUMER_ARN): ConsumerRead {
  return { found: true, consumer: { name: 'app-1', arn, status, registeredAt: REGISTERED, streamArn: STREAM_ARN } };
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
  vi.mocked(readStream).mockResolvedValue(foundStream());
  vi.mocked(readConsumer).mockResolvedValue(foundConsumer());
  vi.mocked(listConsumerTags).mockResolvedValue(INITIAL_TAGS);
  vi.mocked(deregisterConsumer).mockResolvedValue(undefined);
  vi.mocked(tagConsumer).mockResolvedValue(undefined);
  vi.mocked(untagConsumer).mockResolvedValue(undefined);
  vi.mocked(listShards).mockResolvedValue({ items: [] });
  vi.mocked(listStreamTags).mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(path = CONSUMER_PATH) {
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
          result: {
            kind: 'connected',
            emulator: { endpoint: 'https://127.0.0.1:9324', port: 9324 },
            checkedAt: 0,
          },
          engineOrigin: ENDPOINT,
        }}
      />
    );
  }
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [path] });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}

async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
  });
}

function flashItems(message: string) {
  return (
    createWrapper()
      .findFlashbar()
      ?.findItems()
      .filter((item) => item.findContent()?.getElement().textContent === message) ?? []
  );
}

function expectDisabledReason(button: HTMLElement, reason: string) {
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).toHaveAccessibleDescription(reason);
}

async function openDeregister() {
  fireEvent.click(await screen.findByRole('button', { name: 'Deregister' }));
  return screen.findByRole('dialog', { name: 'Deregister consumer app-1?' });
}

async function editTags() {
  await screen.findByRole('cell', { name: 'orders-team' });
  const actions = createWrapper().findTable()?.findHeaderSlot()?.findHeader()?.findActions()?.getElement();
  if (actions === undefined) throw new Error('Missing Tags table header actions');
  fireEvent.click(within(actions).getByRole('button', { name: 'Manage tags' }));
  const dialog = await screen.findByRole('dialog', { name: 'Manage tags' });
  const editor = createWrapper(dialog).findAttributeEditor();
  if (editor === null) throw new Error('Missing tag rows');

  function change(row: number, column: number, value: string) {
    const input = editor?.findRow(row)?.findField(column)?.findControl()?.findInput()?.findNativeInput().getElement();
    if (input === undefined) throw new Error('Missing tag field');
    fireEvent.change(input, { target: { value } });
  }

  change(2, 2, 'prod');
  const remove = editor.findRow(3)?.findRemoveButton()?.getElement();
  if (remove === undefined) throw new Error('Missing tag removal button');
  fireEvent.click(remove);
  fireEvent.click(editor.findAddButton().getElement());
  change(3, 1, 'region');
  change(3, 2, 'local');
  return dialog;
}

function save(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
}

it('loads the stream, consumer, and tags in order and shows the details and notice', async () => {
  const stream = deferred<StreamRead>();
  const consumer = deferred<ConsumerRead>();
  vi.mocked(readStream).mockReturnValueOnce(stream.promise);
  vi.mocked(readConsumer).mockReturnValueOnce(consumer.promise);
  open();
  expect(await screen.findByText('Loading consumer')).toBeVisible();
  expect(readStream).toHaveBeenCalledExactlyOnceWith(ENDPOINT, 'orders', expect.any(AbortSignal));
  expect(readConsumer).not.toHaveBeenCalled();

  await act(() => stream.resolve(foundStream()));
  await waitFor(() =>
    expect(readConsumer).toHaveBeenCalledExactlyOnceWith(ENDPOINT, STREAM_ARN, 'app-1', expect.any(AbortSignal)),
  );
  expect(screen.getByText('Loading consumer')).toBeVisible();
  expect(listConsumerTags).not.toHaveBeenCalled();

  await act(() => consumer.resolve(foundConsumer()));
  expect(await screen.findByRole('cell', { name: 'orders-team' })).toBeVisible();
  expect(listConsumerTags).toHaveBeenCalledExactlyOnceWith(ENDPOINT, CONSUMER_ARN, expect.any(AbortSignal));
  expect(screen.getByRole('heading', { level: 1, name: 'app-1' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 2, name: 'Details' })).toBeVisible();
  expect(screen.getByText('ARN', { exact: true })).toBeVisible();
  expect(
    screen.getByText((_, element) => element?.textContent === CONSUMER_ARN, { selector: '.aws-area-value' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy ARN' })).toBeVisible();
  expect(screen.getByText('Status', { exact: true })).toBeVisible();
  expect(screen.getByText('Active', { exact: true })).toBeVisible();
  expect(screen.getByText('Registered', { exact: true })).toBeVisible();
  expect(
    screen.getByText((_, element) => element?.textContent === creationDateText(REGISTERED), {
      selector: '.aws-area-value',
    }),
  ).toBeVisible();
  expect(screen.getByText('Stream', { exact: true })).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: /^(app-1|Consumer)$/ })).getByRole('link', { name: 'orders' }),
  ).toHaveAttribute('href', STREAM_PATH);
  expect(screen.getByRole('heading', { name: 'Tags' })).toBeVisible();
  expect(screen.getByText(/These consumers are in your local emulator/)).toBeVisible();
});

it('shows No tags for an empty answer', async () => {
  vi.mocked(listConsumerTags).mockResolvedValueOnce([]);
  open();
  expect(await screen.findByText('No tags')).toBeVisible();
});

it('shows Stream not found with a way back to Streams', async () => {
  vi.mocked(readStream).mockResolvedValueOnce(NOT_FOUND);
  open();
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: /^(app-1|Consumer)$/ })).getByRole('link', { name: 'Streams' }),
  ).toHaveAttribute('href', '/aws/kinesis/streams');
  expect(readConsumer).not.toHaveBeenCalled();
});

it.each([true, false])('shows Consumer not found with a way back to the stream (invalid name: %s)', async (invalid) => {
  vi.mocked(readConsumer).mockResolvedValueOnce(NOT_FOUND);
  open(invalid ? CONSUMER_PATH.replace('app-1', 'app%2F1') : CONSUMER_PATH);
  expect(await screen.findByText('Consumer not found')).toBeVisible();
  expect(
    within(screen.getByRole('region', { name: /^(app-1|Consumer)$/ })).getByRole('link', { name: 'orders' }),
  ).toHaveAttribute('href', STREAM_PATH);
  expect(readConsumer).toHaveBeenCalledTimes(invalid ? 0 : 1);
  expect(listConsumerTags).not.toHaveBeenCalled();
});

it.each([
  ['stream', 'DescribeStreamSummary', readStream],
  ['consumer', 'DescribeStreamConsumer', readConsumer],
] as const)('shows refusal details and retries the %s read', async (resource, operation, read) => {
  const code = 'ThrottlingException';
  const message = 'The read was throttled.';
  vi.mocked(read).mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
  open();
  expect(await screen.findByText(`The ${resource} could not be read`)).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent(code);
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Active', { exact: true })).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
});

it.each([
  ['DescribeStreamSummary', readStream],
  ['DescribeStreamConsumer', readConsumer],
] as const)('shows HTTP 501 with operation %s', async (operation, read) => {
  vi.mocked(read).mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  open();
  expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent(operation);
});

it('polls a creating consumer and reads tags by its replacement ARN', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const nextArn = `${STREAM_ARN}/consumer/app-1:1780000001`;
  vi.mocked(readConsumer)
    .mockResolvedValueOnce(foundConsumer('CREATING'))
    .mockResolvedValueOnce(foundConsumer('ACTIVE', nextArn));
  vi.mocked(listConsumerTags)
    .mockResolvedValueOnce(INITIAL_TAGS)
    .mockResolvedValueOnce([{ key: 'version', value: 'new-arn' }]);
  open();
  expect(await screen.findByText('Creating')).toBeVisible();
  expect(await screen.findByRole('cell', { name: 'orders-team' })).toBeVisible();
  await poll();
  expect(await screen.findByText('Active', { exact: true })).toBeVisible();
  expect(await screen.findByRole('cell', { name: 'new-arn' })).toBeVisible();
  expect(listConsumerTags).toHaveBeenNthCalledWith(2, ENDPOINT, nextArn, expect.any(AbortSignal));
});

it.each(['CREATING', 'DELETING'])('reads the consumer but disables both changes on a %s stream', async (status) => {
  vi.mocked(readStream).mockResolvedValueOnce(foundStream(status));
  open();
  expect(await screen.findByRole('cell', { name: 'orders-team' })).toBeVisible();
  const reason = 'Consumers can be changed only while the stream is active or updating.';
  expectDisabledReason(screen.getByRole('button', { name: 'Deregister' }), reason);
  expectDisabledReason(screen.getByRole('button', { name: 'Manage tags' }), reason);
});

it.each(['ACTIVE', 'UPDATING'])('enables changes on an %s stream with tags ready', async (status) => {
  vi.mocked(readStream).mockResolvedValueOnce(foundStream(status));
  open();
  expect(await screen.findByRole('cell', { name: 'orders-team' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Deregister' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Manage tags' })).toBeEnabled();
});

it('holds Manage tags while tags are loading and after a failed read', async () => {
  const pending = deferred<Tag[]>();
  vi.mocked(listConsumerTags).mockImplementationOnce(async () => {
    await pending.promise;
    throw new RequestError({ kind: 'other', operation: 'ListTagsForResource', code: 'ThrottlingException' });
  });
  open();
  const manage = await screen.findByRole('button', { name: 'Manage tags' });
  expectDisabledReason(manage, 'Loading tags');
  await act(() => pending.resolve([]));
  expect(await screen.findByText('The tags could not be read')).toBeVisible();
  expectDisabledReason(manage, 'Tags could not be read.');
});

it('hands a successful deregistration to the stream and leaves consumer reads alone', async () => {
  vi.mocked(readConsumer).mockResolvedValueOnce(foundConsumer()).mockResolvedValue(NOT_FOUND);
  const { router } = open();
  const dialog = await openDeregister();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deregister' }));
  await waitFor(() => expect(flashItems(DEREGISTERED)).toHaveLength(1));
  expect(deregisterConsumer).toHaveBeenCalledExactlyOnceWith(ENDPOINT, CONSUMER_ARN, expect.any(AbortSignal));
  expect(readConsumer).toHaveBeenCalledOnce();
  expect(router.state.location.pathname + router.state.location.search).toBe(STREAM_PATH);
});

it('keeps deregistering when a creating consumer is reported missing while the request is pending', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const pending = deferred<undefined>();
  vi.mocked(deregisterConsumer).mockReturnValueOnce(pending.promise);
  vi.mocked(readConsumer).mockResolvedValueOnce(foundConsumer('CREATING')).mockResolvedValueOnce(NOT_FOUND);
  const { router } = open();
  const dialog = await openDeregister();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deregister' }));
  await poll();
  expect(await screen.findByText('Consumer not found')).toBeVisible();
  expect(screen.getByRole('dialog', { name: 'Deregister consumer app-1?' })).toBe(dialog);
  await act(() => pending.resolve(undefined));
  await waitFor(() => expect(flashItems(DEREGISTERED)).toHaveLength(1));
  expect(router.state.location.pathname + router.state.location.search).toBe(STREAM_PATH);
});

it.each(['before', 'after'])('preserves the saved result with a tags read arriving %s the result', async (order) => {
  const write = deferred<undefined>();
  const reread = deferred<Tag[]>();
  vi.mocked(tagConsumer).mockReturnValueOnce(write.promise);
  vi.mocked(listConsumerTags).mockResolvedValueOnce(INITIAL_TAGS);
  vi.mocked(listConsumerTags).mockReturnValueOnce(reread.promise).mockResolvedValue(SAVED_TAGS);
  const { client } = open();
  const dialog = await editTags();
  save(dialog);
  await waitFor(() => expect(tagConsumer).toHaveBeenCalledOnce());

  expect(untagConsumer).toHaveBeenCalledExactlyOnceWith(ENDPOINT, CONSUMER_ARN, ['retired'], expect.any(AbortSignal));
  expect(tagConsumer).toHaveBeenCalledExactlyOnceWith(
    ENDPOINT,
    CONSUMER_ARN,
    { stage: 'prod', region: 'local' },
    expect.any(AbortSignal),
  );
  expect(untagConsumer).toHaveBeenCalledBefore(vi.mocked(tagConsumer));

  if (order === 'before') {
    await act(async () => {
      const reading = client.refetchQueries({ queryKey: [...KINESIS_KEY, 'consumer-tags'] });
      reread.resolve(SAVED_TAGS);
      await reading;
    });
    expect(await screen.findByRole('cell', { name: 'prod' })).toBeVisible();
    expect(flashItems(SAVED)).toHaveLength(0);
  }
  await act(() => write.resolve(undefined));
  await waitFor(() => expect(flashItems(SAVED)).toHaveLength(1));
  expect(dialog).not.toBeInTheDocument();
  if (order === 'after') {
    expectDisabledReason(screen.getByRole('button', { name: 'Manage tags' }), 'Loading tags');
    await act(() => reread.resolve(SAVED_TAGS));
  }

  expect(await screen.findByRole('cell', { name: 'prod' })).toBeVisible();
  expect(screen.getByRole('cell', { name: 'local' })).toBeVisible();
  expect(screen.queryByRole('rowheader', { name: 'retired' })).not.toBeInTheDocument();
  expect(flashItems(SAVED)).toHaveLength(1);
  expect(listConsumerTags).toHaveBeenCalledTimes(order === 'before' ? 3 : 2);
});

it('shows a partial save in the dialog and flash and reads the applied removals', async () => {
  const message = 'The tag limit was reached.';
  const code = 'LimitExceededException';
  vi.mocked(listConsumerTags).mockResolvedValueOnce(INITIAL_TAGS).mockResolvedValueOnce(INITIAL_TAGS.slice(0, 2));
  vi.mocked(tagConsumer).mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation: 'TagResource', code, message }),
  );
  open();
  const dialog = await editTags();
  save(dialog);
  const partial = `The removals were saved. The added and changed tags were not: TagResource: ${code}: ${message}`;
  expect(await within(dialog).findByText(partial)).toBeVisible();
  expect(flashItems(partial)).toHaveLength(1);
  await waitFor(() => expect(listConsumerTags).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('cell', { name: 'dev' })).toBeVisible();
  expect(screen.queryByRole('rowheader', { name: 'retired' })).not.toBeInTheDocument();
});

it('shows and keeps an empty-key tag while only removing an editable key', async () => {
  vi.mocked(listConsumerTags).mockResolvedValue([{ key: '', value: 'outside' }, ...INITIAL_TAGS]);
  open();
  expect(await screen.findByRole('rowheader', { name: EMPTY_KEY })).toBeVisible();
  const dialog = await editTags();
  expect(within(dialog).getByText(EMPTY_KEY, { exact: false })).toBeVisible();
  expect(within(dialog).getByText('outside')).toBeVisible();
  save(dialog);
  await waitFor(() => expect(flashItems(SAVED)).toHaveLength(1));
  expect(untagConsumer).toHaveBeenCalledExactlyOnceWith(ENDPOINT, CONSUMER_ARN, ['retired'], expect.any(AbortSignal));
});
