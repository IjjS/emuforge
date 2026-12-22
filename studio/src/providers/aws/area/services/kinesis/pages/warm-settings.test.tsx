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
const account = vi.fn<Send>();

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
  account.mockResolvedValue(commitment('ENABLED'));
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
      case 'UpdateStreamWarmThroughputCommand':
        return update(command, options);
      case 'DescribeAccountSettingsCommand':
        return account(command, options);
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

const action = 'Edit warm throughput';
const success = `Warm throughput change requested for ${name}.`;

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
  return screen.queryByText(label)?.nextElementSibling;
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

function commitment(status: string | undefined) {
  return status === undefined ? {} : { MinimumThroughputBillingCommitment: { Status: status } };
}

const fieldName = 'Target throughput (MiB/s)';
const save = (dialog: Awaited<ReturnType<typeof edit>>) => dialog.getByRole('button', { name: 'Save' });
const field = (dialog: Awaited<ReturnType<typeof edit>>) => dialog.findByRole('textbox', { name: fieldName });

it.each([
  [{ StreamModeDetails: { StreamMode: 'PROVISIONED' } }, 'Warm throughput requires on-demand mode.'],
  [{ WarmThroughput: undefined }, 'Target throughput is unavailable.'],
  [{ WarmThroughput: { CurrentMiBps: 64 } }, 'Target throughput is unavailable.'],
  [{ StreamStatus: 'UPDATING' }, 'Available once the stream is active.'],
] as const)('shows why warm throughput is unavailable for %j without reading the account', async (changes, reason) => {
  read.mockResolvedValue(answer(changes));
  showStream();
  const trigger = await screen.findByRole('button', { name: action });
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getAllByText(reason).some((text) => text.getAttribute('aria-hidden') !== 'true')).toBe(true);
  fireEvent.click(trigger);
  expect(createWrapper().findModal()).toBeNull();
  expect(account).not.toHaveBeenCalled();
});

it('shows separate current and target values in MiB/s', async () => {
  showStream();
  await waitFor(() => expect(detail('Current')).toHaveTextContent('64 MiB/s'));
  expect(detail('Target')).toHaveTextContent('128 MiB/s');
  expect(screen.getByText('Current')).toBeVisible();
  expect(screen.getByText('Target')).toBeVisible();
  expect(account).not.toHaveBeenCalled();
});

it('shows a dash when only current is missing, and starts from a zero target', async () => {
  read.mockResolvedValueOnce(answer({ WarmThroughput: { TargetMiBps: 0 } }));
  showStream();
  await waitFor(() => expect(detail('Target')).toHaveTextContent('0 MiB/s'));
  expect(detail('Current')).toHaveTextContent(/^\s*-\s*$/);
  const dialog = await edit();
  expect(await field(dialog)).toHaveValue('0');
  expect(dialog.getByText('Whole number of 0 or more.')).toBeVisible();
  fireEvent.change(await field(dialog), { target: { value: '00' } });
  expect(save(dialog)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it.each([
  ['DISABLED', 'Changing warm throughput requires a minimum throughput billing commitment.'],
  [undefined, 'Could not confirm the minimum throughput billing commitment.'],
  ['UNRECOGNIZED', 'Could not confirm the minimum throughput billing commitment.'],
])('holds Save for account commitment %s and reads it again on reopening', async (status, reason) => {
  const pending = deferred<object>();
  account.mockReturnValueOnce(pending.promise);
  showStream();
  const dialog = await edit();
  expect(dialog.getByText('Checking minimum throughput billing commitment')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  await act(() => pending.resolve(commitment(status)));
  expect(await dialog.findByText(reason)).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  dismiss(dialog, 'Cancel');

  const reopened = await edit();
  fireEvent.change(await field(reopened), { target: { value: '256' } });
  expect(save(reopened)).toBeEnabled();
  expect(account).toHaveBeenCalledTimes(2);
  expect(account.mock.calls.every(([command]) => Object.keys(command.input as object).length === 0)).toBe(true);
  expect(update).not.toHaveBeenCalled();
  expect(send.mock.calls.some(([command]) => command.constructor.name === 'UpdateAccountSettingsCommand')).toBe(false);
});

it.each(['ENABLED', 'ENABLED_UNTIL_EARLIEST_ALLOWED_END'])(
  'checks the account again in the same dialog and allows edits when %s',
  async (status) => {
    const pending = deferred<object>();
    account.mockResolvedValueOnce(commitment('DISABLED')).mockReturnValueOnce(pending.promise);
    showStream();
    const dialog = await edit();
    expect(await dialog.findByText('The commitment is set outside this form.')).toBeVisible();
    expect(save(dialog)).toBeDisabled();

    send.mockClear();
    fireEvent.click(dialog.getByRole('button', { name: 'Check again' }));
    expect(await dialog.findByText('Checking minimum throughput billing commitment')).toBeVisible();
    expect(save(dialog)).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
    await act(() => pending.resolve(commitment(status)));

    const input = await field(dialog);
    expect(input).toHaveValue('128');
    expect(save(dialog)).toBeDisabled();
    fireEvent.change(input, { target: { value: '256' } });
    expect(save(dialog)).toBeEnabled();
    expect(account).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map(([command]) => command.constructor.name)).toEqual(['DescribeAccountSettingsCommand']);
    expect(send.mock.calls[0]?.[0].input).toEqual({});
    dismiss(dialog, 'Cancel');
  },
);

it('keeps Check again loading in place and reports a completed check that still finds no commitment', async () => {
  const pending = deferred<object>();
  const result = 'No commitment was found on this check.';
  account.mockResolvedValueOnce(commitment('DISABLED')).mockReturnValueOnce(pending.promise);
  showStream();
  const dialog = await edit();
  const checkAgain = await dialog.findByRole('button', { name: 'Check again' });
  const control = createWrapper()
    .findAllButtons()
    .find((button) => button.getElement() === checkAgain);
  expect(dialog.queryByText(result)).not.toBeInTheDocument();

  send.mockClear();
  fireEvent.click(checkAgain);
  expect(await dialog.findByText('Checking minimum throughput billing commitment')).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Check again' })).toBe(checkAgain);
  expect(control?.findLoadingIndicator()?.getElement()).toBeVisible();
  expect(checkAgain).toHaveAttribute('aria-disabled', 'true');
  expect(save(dialog)).toBeDisabled();
  expect(dialog.queryByText(result)).not.toBeInTheDocument();
  fireEvent.click(checkAgain);

  await act(() => pending.resolve(commitment('DISABLED')));
  expect(await dialog.findByText(result)).toHaveAttribute('role', 'status');
  expect(checkAgain).toBeEnabled();
  expect(control?.findLoadingIndicator()).toBeNull();
  expect(save(dialog)).toBeDisabled();
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  expect(send.mock.calls.map(([command]) => command.constructor.name)).toEqual(['DescribeAccountSettingsCommand']);
});

it('reports the refusal when Check again cannot read the account status', async () => {
  account
    .mockResolvedValueOnce(commitment('DISABLED'))
    .mockRejectedValueOnce(refusal('AccessDeniedException', 'Account settings are restricted.'));
  showStream();
  const dialog = await edit();
  fireEvent.click(await dialog.findByRole('button', { name: 'Check again' }));

  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Account settings are restricted.'));
  expect(dialog.queryByText('No commitment was found on this check.')).not.toBeInTheDocument();
  expect(save(dialog)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it('discards a late eligible response from a closed dialog', async () => {
  const previous = deferred<object>();
  account.mockReturnValueOnce(previous.promise).mockResolvedValueOnce(commitment('DISABLED'));
  showStream();
  const first = await edit();
  expect(first.getByText('Checking minimum throughput billing commitment')).toBeVisible();
  dismiss(first, 'Close dialog');
  const second = await edit();
  const explanation = 'Changing warm throughput requires a minimum throughput billing commitment.';
  expect(await second.findByText(explanation)).toBeVisible();
  expect(account.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  await act(() => previous.resolve(commitment('ENABLED')));
  expect(second.getByText(explanation)).toBeVisible();
  expect(save(second)).toBeDisabled();
  expect(second.queryByRole('textbox', { name: fieldName })).not.toBeInTheDocument();
});

it('shows an account read refusal, retries and leaves other settings usable', async () => {
  account.mockRejectedValueOnce(refusal('AccessDeniedException', 'Account settings are restricted.'));
  showStream();
  const dialog = await edit();
  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Account settings are restricted.'));
  expect(save(dialog)).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  fireEvent.change(await field(dialog), { target: { value: '256' } });
  expect(save(dialog)).toBeEnabled();
  expect(account).toHaveBeenCalledTimes(2);
  dismiss(dialog, 'Cancel');
  fireEvent.click(screen.getByRole('button', { name: 'Edit largest record size' }));
  expect(await screen.findByRole('textbox', { name: 'Largest record size (KiB)' })).toHaveValue('2048');
  expect(update).not.toHaveBeenCalled();
});

it.each(['', '-1', '1.5'])('rejects warm throughput %j inline', async (value) => {
  showStream();
  const dialog = await edit();
  fireEvent.change(await field(dialog), { target: { value } });
  expect(dialog.getByText('Enter a whole number of 0 or more.')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  expect(update).not.toHaveBeenCalled();
});

it.each([
  ['ENABLED', 0],
  ['ENABLED_UNTIL_EARLIEST_ALLOWED_END', 256],
] as const)('saves a changed target once with account status %s', async (status, target) => {
  const pending = deferred<object>();
  const section = deferred<object>();
  const after = deferred<object>();
  const reread = deferred<object>();
  account.mockResolvedValueOnce(commitment(status));
  update.mockReturnValueOnce(pending.promise);
  const client = showStream();
  const dialog = await edit();
  const input = await field(dialog);
  expect(input).toHaveValue('128');
  fireEvent.change(input, { target: { value: String(target) } });
  const form = input.closest('form');
  if (form === null) throw new Error('Warm throughput form is missing.');
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(update).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ input: { StreamARN: arn, WarmThroughputMiBps: target } }),
    { abortSignal: expect.any(AbortSignal) },
  );
  expect(send.mock.calls.some(([command]) => command.constructor.name === 'UpdateAccountSettingsCommand')).toBe(false);

  consumers.mockClear().mockReturnValueOnce(section.promise);
  read.mockReturnValueOnce(after.promise).mockReturnValueOnce(reread.promise);
  await act(() => pending.resolve({}));
  await expectFlash();
  await waitFor(() => expect(consumers).toHaveBeenCalled());
  await act(() => section.resolve({ Consumers: [] }));
  await act(() =>
    after.resolve(answer({ StreamStatus: 'UPDATING', WarmThroughput: { CurrentMiBps: 64, TargetMiBps: 384 } })),
  );
  await waitFor(() => expect(detail('Target')).toHaveTextContent('384 MiB/s'));
  const settling = client.refetchQueries(
    { queryKey: [...KINESIS_KEY, 'stream', name], type: 'active' },
    { cancelRefetch: false },
  );
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  await act(async () => {
    reread.resolve(answer({ WarmThroughput: { CurrentMiBps: 384, TargetMiBps: 512 } }));
    await settling;
  });
  await waitFor(() => expect(detail('Target')).toHaveTextContent('512 MiB/s'));
  expect(detail('Current')).toHaveTextContent('384 MiB/s');
  await expectFlash();
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
});

it('shows a limit refusal with an editable target', async () => {
  update.mockRejectedValueOnce(refusal('LimitExceededException', 'The account limit was exceeded.'));
  showStream();
  const dialog = await edit();
  const input = await field(dialog);
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(save(dialog));
  expect(await dialog.findByText(/The account limit was exceeded/)).toBeVisible();
  expect(input).toHaveValue('123456');
  expect(input).not.toHaveAttribute('readonly');
  expect(save(dialog)).toBeEnabled();
  expect(screen.queryByText(success)).not.toBeInTheDocument();
});

it.each(['Cancel', 'Close dialog', 'Escape'])('dismisses with %s without writing', async (how) => {
  showStream();
  const dialog = await edit();
  fireEvent.change(await field(dialog), { target: { value: '256' } });
  dismiss(dialog, how);
  expect(update).not.toHaveBeenCalled();
});

it('refreshes the stream on a missing-resource refusal and keeps its reason', async () => {
  update.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'No matching stream.'));
  showStream();
  const dialog = await edit();
  read.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'Missing.'));
  fireEvent.change(await field(dialog), { target: { value: '256' } });
  fireEvent.click(save(dialog));
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(screen.getByText(/No matching stream/)).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
});

it.each(['DescribeAccountSettings', 'UpdateStreamWarmThroughput'])(
  'reports 501 for %s and disables only warm editing',
  async (operation) => {
    if (operation === 'DescribeAccountSettings') {
      account.mockRejectedValueOnce(refusal('NotImplemented', 'Missing operation.', 501));
    } else {
      update.mockRejectedValueOnce(refusal('NotImplemented', 'Missing operation.', 501));
    }
    showStream();
    const dialog = await edit();
    if (operation === 'UpdateStreamWarmThroughput') {
      fireEvent.change(await field(dialog), { target: { value: '256' } });
      fireEvent.click(save(dialog));
    }
    expect(
      await dialog.findByText(new RegExp(`The emulator answered 501 Not Implemented for ${operation}`)),
    ).toBeVisible();
    expect(dialog.getByText('Not implemented by the emulator')).toBeVisible();
    expect(save(dialog)).toBeDisabled();
    dismiss(dialog, 'Cancel');
    expect(screen.getByRole('button', { name: action })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Edit largest record size' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Edit shard-level metrics' })).toBeEnabled();
  },
);
