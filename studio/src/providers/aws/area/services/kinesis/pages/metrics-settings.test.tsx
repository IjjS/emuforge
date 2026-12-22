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
const enable = vi.fn<Send>();
const disable = vi.fn<Send>();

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
  enable.mockResolvedValue({});
  disable.mockResolvedValue({});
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
      case 'EnableEnhancedMonitoringCommand':
        return enable(command, options);
      case 'DisableEnhancedMonitoringCommand':
        return disable(command, options);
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

const action = 'Edit shard-level metrics';
const success = `Shard-level metrics updated for ${name}.`;
const button = (label: string) => screen.getByRole('button', { name: label });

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

const descriptions = {
  IncomingBytes: 'Request a byte count for incoming data on each shard.',
  IncomingRecords: 'Request a count of records written to each shard.',
  IteratorAgeMilliseconds: 'Request the iterator age in milliseconds for each shard.',
  OutgoingBytes: 'Request a byte count for data read from each shard.',
  OutgoingRecords: 'Request a count of records read from each shard.',
  ReadProvisionedThroughputExceeded: 'Request a count of reads over each shard’s throughput limit.',
  WriteProvisionedThroughputExceeded: 'Request a count of writes over each shard’s throughput limit.',
};
type Metric = keyof typeof descriptions;
const all = Object.keys(descriptions) as Metric[];
const warning = 'Metrics were added, but some could not be removed.';
const metrics = (...names: Metric[]) => answer({ EnhancedMonitoring: [{ ShardLevelMetrics: names }] });
const box = (dialog: Awaited<ReturnType<typeof edit>>, metric: Metric) =>
  dialog.getByRole('checkbox', { name: metric });
const save = (dialog: Awaited<ReturnType<typeof edit>>) => dialog.getByRole('button', { name: 'Save' });

it('shows the outside set and checks exactly those named metrics independent of order', async () => {
  read.mockResolvedValue(metrics('OutgoingBytes', 'IncomingBytes'));
  showStream();
  await waitFor(() => expect(detail('Shard-level metrics')).toHaveTextContent('OutgoingBytes, IncomingBytes'));
  const dialog = await edit();
  expect(dialog.getAllByRole('checkbox')).toHaveLength(7);
  for (const name of all) {
    expect(box(dialog, name)).toHaveAccessibleDescription(descriptions[name]);
    if (name === 'IncomingBytes' || name === 'OutgoingBytes') expect(box(dialog, name)).toBeChecked();
    else expect(box(dialog, name)).not.toBeChecked();
  }
  fireEvent.click(box(dialog, 'IncomingBytes'));
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  fireEvent.click(box(dialog, 'IncomingBytes'));
  expect(save(dialog)).toBeDisabled();
  expect(enable).not.toHaveBeenCalled();
  expect(disable).not.toHaveBeenCalled();
});

it('shows None for known empty metrics and allows choosing the first metric', async () => {
  read.mockResolvedValue(metrics());
  showStream();
  expect(await screen.findByText('None')).toBeVisible();
  const dialog = await edit();
  expect(dialog.getAllByRole('checkbox').every((control) => !control.matches(':checked'))).toBe(true);
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  expect(save(dialog)).toBeEnabled();
});

it.each([
  [{ EnhancedMonitoring: undefined }, 'Shard-level metrics are unavailable.'],
  [{ StreamStatus: 'UPDATING' }, 'Available once the stream is active.'],
] as const)('keeps the metrics action visible and unavailable for %j', async (changes, reason) => {
  read.mockResolvedValue(answer(changes));
  showStream();
  const trigger = await screen.findByRole('button', { name: action });
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getAllByText(reason).some((text) => text.getAttribute('aria-hidden') !== 'true')).toBe(true);
  fireEvent.click(trigger);
  expect(createWrapper().findModal()).toBeNull();
});

const changes: { label: string; before: Metric[]; add: Metric[]; remove: Metric[] }[] = [
  { label: 'add one', before: ['IncomingBytes'], add: ['OutgoingBytes'], remove: [] },
  { label: 'remove one', before: ['IncomingBytes', 'OutgoingBytes'], add: [], remove: ['OutgoingBytes'] },
  { label: 'select all', before: [], add: all, remove: [] },
  { label: 'clear all', before: all, add: [], remove: all },
  { label: 'swap', before: ['IncomingBytes'], add: ['OutgoingBytes'], remove: ['IncomingBytes'] },
];

it.each(changes)('sends only the named changes to $label, once, in order', async ({ before, add, remove }) => {
  const pending = deferred<object>();
  (add.length > 0 ? enable : disable).mockReturnValueOnce(pending.promise);
  const reread = deferred<object>();
  const section = deferred<object>();
  read.mockResolvedValueOnce(metrics(...before)).mockReturnValueOnce(reread.promise);
  const client = showStream();
  const dialog = await edit();
  for (const metric of [...add, ...remove]) fireEvent.click(box(dialog, metric));
  const form = box(dialog, 'IncomingBytes').closest('form');
  if (form === null) throw new Error('Shard-level metrics form is missing.');
  fireEvent.submit(form);
  fireEvent.submit(form);
  consumers.mockClear().mockReturnValueOnce(section.promise);
  await act(() => pending.resolve({}));
  await expectFlash();
  await waitFor(() => expect(consumers).toHaveBeenCalled());
  await act(() => section.resolve({ Consumers: [] }));
  await act(() => reread.resolve(metrics('IncomingRecords')));

  const operations = send.mock.calls.filter(([command]) => command.constructor.name.includes('EnhancedMonitoring'));
  expect(operations.map(([command]) => [command.constructor.name, command.input])).toEqual([
    ...(add.length ? [['EnableEnhancedMonitoringCommand', { StreamARN: arn, ShardLevelMetrics: add }]] : []),
    ...(remove.length ? [['DisableEnhancedMonitoringCommand', { StreamARN: arn, ShardLevelMetrics: remove }]] : []),
  ]);
  expect(await screen.findByText('IncomingRecords')).toBeVisible();
  await expectFlash();
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
});

it.each(['Cancel', 'Close dialog', 'Escape'])('dismisses with %s without writing', async (how) => {
  showStream();
  const dialog = await edit();
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  dismiss(dialog, how);
  expect(enable).not.toHaveBeenCalled();
  expect(disable).not.toHaveBeenCalled();
});

async function swap() {
  const dialog = await edit();
  fireEvent.click(box(dialog, 'IncomingBytes'));
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  fireEvent.click(save(dialog));
  return dialog;
}

it('stops when enabling is refused and retains the selection', async () => {
  enable.mockRejectedValueOnce(refusal('ValidationException', 'Add refused.'));
  showStream();
  const dialog = await swap();
  expect(await dialog.findByText(/Add refused/)).toBeVisible();
  expect(box(dialog, 'IncomingBytes')).not.toBeChecked();
  expect(box(dialog, 'OutgoingBytes')).toBeChecked();
  expect(save(dialog)).toBeEnabled();
  expect(disable).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(success)).not.toBeInTheDocument();
});

it('keeps the partial warning, waits for a successful fresh read and recomputes the remaining changes', async () => {
  disable.mockRejectedValueOnce(refusal('ValidationException', 'Remove refused.'));
  const client = showStream();
  await screen.findByRole('button', { name: action });
  read
    .mockRejectedValueOnce(refusal('InternalFailure', 'Summary refused.'))
    .mockResolvedValueOnce(metrics('OutgoingBytes', 'OutgoingRecords'));
  const dialog = await swap();

  expect(await dialog.findByText(warning)).toBeVisible();
  expect(await dialog.findByText(/Remove refused/)).toBeVisible();
  expect(
    dialog.getByRole('group', { name: (name) => name.includes(warning) && name.includes('Remove refused.') }),
  ).toHaveFocus();
  expect(await dialog.findByText(/Summary refused/)).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  expect(screen.queryByText(success)).not.toBeInTheDocument();
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(save(dialog)).toBeEnabled());
  expect(box(dialog, 'OutgoingBytes')).toBeChecked();
  expect(box(dialog, 'OutgoingRecords')).not.toBeChecked();
  read.mockResolvedValueOnce(metrics('OutgoingBytes'));
  fireEvent.click(save(dialog));
  await expectFlash();
  expect(enable).toHaveBeenCalledTimes(1);
  expect(disable).toHaveBeenCalledTimes(2);
  expect(disable.mock.calls[1]?.[0].input).toEqual({ StreamARN: arn, ShardLevelMetrics: ['OutgoingRecords'] });
  expect(await screen.findByText('OutgoingBytes')).toBeVisible();
});

it('reports the partial result with the unavailable removal and retires an earlier summary read', async () => {
  disable.mockRejectedValueOnce(refusal('NotImplemented', 'No remove operation.', 501));
  const older = deferred<object>();
  const client = showStream();
  await screen.findByRole('button', { name: action });
  read.mockReturnValueOnce(older.promise).mockResolvedValueOnce(metrics('IncomingBytes', 'OutgoingBytes'));
  const oldRead = client.refetchQueries({ queryKey: [...KINESIS_KEY, 'stream', name], type: 'active' });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  const olderSignal = send.mock.calls.filter(
    ([command]) => command.constructor.name === 'DescribeStreamSummaryCommand',
  )[1]?.[1].abortSignal;
  const dialog = await swap();
  expect(await dialog.findByText(warning)).toBeVisible();
  await waitFor(() =>
    expect(dialog.getByText(/The emulator answered 501 Not Implemented for DisableEnhancedMonitoring/)).toBeVisible(),
  );
  expect(
    dialog.getByRole('group', { name: (name) => name.includes(warning) && name.includes('DisableEnhancedMonitoring') }),
  ).toHaveFocus();
  expect(dialog.getByText('Not implemented by the emulator')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  await waitFor(() => expect(detail('Shard-level metrics')).toHaveTextContent('IncomingBytes, OutgoingBytes'));
  expect(olderSignal?.aborted).toBe(true);
  await act(async () => {
    older.resolve(metrics('IncomingRecords'));
    await oldRead;
  });
  expect(detail('Shard-level metrics')).not.toHaveTextContent('IncomingRecords');
  expect(dialog.getByText(warning)).toBeVisible();
  expect(screen.queryByText(success)).not.toBeInTheDocument();
  dismiss(dialog, 'Cancel');
  expect(button(action)).toHaveAttribute('aria-disabled', 'true');
  expect(detail('Shard-level metrics')).toHaveTextContent('IncomingBytes, OutgoingBytes');
});

it('shows a missing-stream refusal and rechecks the stream', async () => {
  enable.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'No matching stream.'));
  showStream();
  const dialog = await edit();
  read.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Missing.'));
  fireEvent.click(box(dialog, 'OutgoingBytes'));
  fireEvent.click(save(dialog));
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(screen.getByText(/No matching stream/)).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  expect(disable).not.toHaveBeenCalled();
});
