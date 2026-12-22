import { KinesisClient, type StreamDescriptionSummary } from '@aws-sdk/client-kinesis';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import AwsArea from '../../../index';
import { KINESIS_KEY } from '../queries';

const endpoint = 'http://127.0.0.1:8310';
const name = 'outside-stream';
const arn = `arn:aws:kinesis:us-east-1:000000000000:stream/${name}`;
const listKey = [...KINESIS_KEY, 'streams'];
const path = `/aws/kinesis/streams/stream?name=${name}`;
const summary: StreamDescriptionSummary = {
  StreamName: name,
  StreamARN: arn,
  StreamStatus: 'ACTIVE',
  StreamModeDetails: { StreamMode: 'ON_DEMAND' },
  RetentionPeriodHours: 24,
  StreamCreationTimestamp: undefined,
  OpenShardCount: 1,
  EnhancedMonitoring: [{ ShardLevelMetrics: ['IncomingBytes'] }],
  MaxRecordSizeInKiB: 2048,
  WarmThroughput: { CurrentMiBps: 64, TargetMiBps: 128 },
};
type Send = (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
const send = vi.fn<Send>();
const read = vi.fn<() => Promise<object>>();
const consumers = vi.fn<() => Promise<object>>();
const update = vi.fn<Send>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  read.mockResolvedValue(answer());
  consumers.mockResolvedValue({ Consumers: [] });
  update.mockResolvedValue({});
  send.mockImplementation(async (command, options) => {
    switch (command.constructor.name) {
      case 'DescribeStreamSummaryCommand':
        return read();
      case 'GetResourcePolicyCommand':
        return { Policy: '{}' };
      case 'ListShardsCommand':
        return { Shards: [] };
      case 'ListTagsForStreamCommand':
        return { Tags: [] };
      case 'ListStreamConsumersCommand':
        return consumers();
      case 'UpdateMaxRecordSizeCommand':
        return update(command, options);
      default:
        throw new Error(command.constructor.name);
    }
  });
  vi.spyOn(KinesisClient.prototype as unknown as { send: Send }, 'send').mockImplementation(send);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function answer(overrides: Partial<StreamDescriptionSummary> = {}) {
  return { StreamDescriptionSummary: { ...summary, ...overrides } };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}

function showStream() {
  const router = createMemoryRouter(
    [
      {
        path: '/aws/*',
        element: (
          <AwsArea
            headerSelector="#top-bar"
            onPageTitle={() => undefined}
            onContentTarget={() => undefined}
            routeChanges={0}
            connection={{
              engineOrigin: endpoint,
              result: {
                kind: 'connected',
                emulator: { endpoint: 'https://127.0.0.1:9310', port: 9310 },
                checkedAt: 0,
              },
            }}
          />
        ),
      },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient();
  client.setQueryData(listKey, []);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return client;
}

const action = 'Edit largest record size';
const success = `Largest record size updated for ${name}.`;

async function edit() {
  fireEvent.click(await screen.findByRole('button', { name: action }));
  return waitFor(() => {
    const dialog = createWrapper().findModal();
    if (dialog === null) throw new Error(`Missing dialog: ${action}`);
    expect(dialog.findHeader().getElement()).toHaveTextContent(action);
    return within(dialog.getElement());
  });
}

function detail(label: string) {
  return createWrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === label)
    ?.findValue()
    ?.getElement();
}

function refusal(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function expectFlash() {
  return waitFor(() => expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent(success));
}

function dismiss(dialog: Awaited<ReturnType<typeof edit>>, how: string) {
  if (how === 'Escape') {
    fireEvent.keyDown(dialog.getByRole('button', { name: 'Cancel' }), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    fireEvent.click(dialog.getByRole('button', { name: how }));
  }
  expect(createWrapper().findModal()).toBeNull();
}

const field = (dialog: Awaited<ReturnType<typeof edit>>) =>
  dialog.getByRole('textbox', { name: 'Largest record size (KiB)' });
const save = (dialog: Awaited<ReturnType<typeof edit>>) => dialog.getByRole('button', { name: 'Save' });

it('shows the external size, prefills the editor and compares the value numerically', async () => {
  read.mockResolvedValueOnce(answer({ MaxRecordSizeInKiB: 4096 }));
  showStream();
  await waitFor(() => expect(detail('Largest record size')).toHaveTextContent('4096 KiB'));
  const dialog = await edit();
  expect(field(dialog)).toHaveValue('4096');
  expect(dialog.getByText('Whole number from 1024 to 10240.')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  fireEvent.change(field(dialog), { target: { value: '04096' } });
  expect(save(dialog)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it.each(['', '1024.5', '1023', '10241'])('rejects record size %j inline', async (value) => {
  showStream();
  const dialog = await edit();
  fireEvent.change(field(dialog), { target: { value } });
  expect(dialog.getByText('Enter a whole number from 1024 to 10240 KiB.')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it.each([
  [{ MaxRecordSizeInKiB: undefined }, 'Largest record size is unavailable.'],
  [{ StreamStatus: 'UPDATING' }, 'Available once the stream is active.'],
] as const)('keeps the record size action visible and unavailable for %j', async (changes, reason) => {
  read.mockResolvedValue(answer(changes));
  showStream();
  const trigger = await screen.findByRole('button', { name: action });
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getAllByText(reason).some((text) => text.getAttribute('aria-hidden') !== 'true')).toBe(true);
  fireEvent.click(trigger);
  expect(createWrapper().findModal()).toBeNull();
});

it.each([1024, 1025, 10240])('saves %i once and shows the fresh read with the result', async (size) => {
  const pending = deferred<object>();
  update.mockReturnValueOnce(pending.promise);
  const client = showStream();
  const dialog = await edit();
  fireEvent.change(field(dialog), { target: { value: String(size) } });
  const form = field(dialog).closest('form');
  if (form === null) throw new Error('Record size form is missing.');
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(update).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ input: { StreamARN: arn, MaxRecordSizeInKiB: size } }),
    { abortSignal: expect.any(AbortSignal) },
  );
  const reread = deferred<object>();
  const section = deferred<object>();
  read.mockReturnValueOnce(reread.promise);
  consumers.mockClear().mockReturnValueOnce(section.promise);
  await act(() => pending.resolve({}));
  await expectFlash();
  await waitFor(() => expect(consumers).toHaveBeenCalled());
  await act(() => section.resolve({ Consumers: [] }));
  await act(() => reread.resolve(answer({ MaxRecordSizeInKiB: 5120 })));
  await waitFor(() => expect(detail('Largest record size')).toHaveTextContent('5120 KiB'));
  await expectFlash();
  expect(read).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
});

it('shows the returned refusal and keeps the attempted size editable', async () => {
  update.mockRejectedValueOnce(refusal('ValidationException', 'Requested size was refused.'));
  showStream();
  const dialog = await edit();
  fireEvent.change(field(dialog), { target: { value: '1025' } });
  fireEvent.click(save(dialog));
  expect(await dialog.findByText(/Requested size was refused/)).toBeVisible();
  expect(field(dialog)).toHaveValue('1025');
  expect(field(dialog)).not.toHaveAttribute('readonly');
  expect(save(dialog)).toBeEnabled();
  expect(screen.queryByText(success)).not.toBeInTheDocument();
});

it.each(['Cancel', 'Close dialog', 'Escape'])('dismisses with %s without writing', async (how) => {
  showStream();
  const dialog = await edit();
  fireEvent.change(field(dialog), { target: { value: '1025' } });
  dismiss(dialog, how);
  expect(update).not.toHaveBeenCalled();
});

it('refreshes the summary after a missing-stream refusal and retains the reason', async () => {
  update.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'The stream was removed.'));
  const client = showStream();
  const dialog = await edit();
  read.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Missing.'));
  fireEvent.change(field(dialog), { target: { value: '1025' } });
  fireEvent.click(save(dialog));
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(screen.getByText(/The stream was removed/)).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(false);
});

it('names UpdateMaxRecordSize on 501 and keeps the edit action unavailable', async () => {
  update.mockRejectedValueOnce(refusal('NotImplemented', 'Missing operation.', 501));
  showStream();
  const dialog = await edit();
  fireEvent.change(field(dialog), { target: { value: '1025' } });
  fireEvent.click(save(dialog));
  expect(await dialog.findByText(/The emulator answered 501 Not Implemented for UpdateMaxRecordSize/)).toBeVisible();
  expect(dialog.getByText('Not implemented by the emulator')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  dismiss(dialog, 'Cancel');
  expect(screen.getByRole('button', { name: action })).toHaveAttribute('aria-disabled', 'true');
});
