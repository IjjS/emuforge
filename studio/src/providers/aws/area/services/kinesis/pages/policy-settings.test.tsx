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
const arnOf = (stream: string) => `arn:aws:kinesis:us-east-1:000000000000:stream/${stream}`;
const arn = arnOf(name);
const pathOf = (stream: string) => `/aws/kinesis/streams/stream?name=${stream}`;
const listKey = [...KINESIS_KEY, 'streams'];
const detailKey = [...KINESIS_KEY, 'stream', name];
const policyText = '{\n  "text": "<strong>outside</strong>"\n}';
const writtenText = '{ "Statement": [], "Version": "2012-10-17" } ';
const saved = `Resource policy saved for ${name}.`;
const deleted = `Resource policy deleted for ${name}.`;

type Send = (command: { input: Record<string, unknown> }, options: { abortSignal: AbortSignal }) => Promise<object>;
const summary = vi.fn<Send>();
const get = vi.fn<Send>();
const put = vi.fn<Send>();
const remove = vi.fn<Send>();

function streamAnswer(stream = name, status: StreamDescriptionSummary['StreamStatus'] = 'ACTIVE') {
  return {
    StreamDescriptionSummary: {
      StreamName: stream,
      StreamARN: arnOf(stream),
      StreamStatus: status,
      StreamModeDetails: { StreamMode: 'ON_DEMAND' },
      RetentionPeriodHours: 24,
      OpenShardCount: 1,
      MaxRecordSizeInKiB: 1024,
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  summary.mockImplementation(async ({ input }) => streamAnswer(String(input.StreamName)));
  get.mockResolvedValue({ Policy: '{}' });
  put.mockResolvedValue({});
  remove.mockResolvedValue({});
  vi.spyOn(KinesisClient.prototype as unknown as { send: Send }, 'send').mockImplementation(
    async (command, options) => {
      switch (command.constructor.name) {
        case 'DescribeStreamSummaryCommand':
          return summary(command, options);
        case 'GetResourcePolicyCommand':
          return get(command, options);
        case 'PutResourcePolicyCommand':
          return put(command, options);
        case 'DeleteResourcePolicyCommand':
          return remove(command, options);
        case 'ListShardsCommand':
          return { Shards: [] };
        case 'ListTagsForStreamCommand':
          return { Tags: [] };
        case 'ListStreamConsumersCommand':
          return { Consumers: [] };
        default:
          throw new Error(command.constructor.name);
      }
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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
    { initialEntries: [pathOf(name)] },
  );
  const client = new QueryClient();
  client.setQueryData(listKey, []);
  client.setQueryData(detailKey, {});
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

function refusal(code: string, message: string, status = 400) {
  return { name: code, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const button = (label: string) => screen.getByRole('button', { name: label });
const documentField = (dialog: ReturnType<typeof within>) => dialog.getByRole('textbox', { name: 'Policy (JSON)' });
const confirmField = (dialog: ReturnType<typeof within>) => dialog.getByRole('textbox', { name: 'Stream name' });
const save = (dialog: ReturnType<typeof within>) => dialog.getByRole('button', { name: 'Save' });
const deletion = (dialog: ReturnType<typeof within>) => dialog.getByRole('button', { name: 'Delete policy' });

function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

async function openDialog(action: string) {
  await waitFor(() => {
    expect(button(action)).toBeEnabled();
    expect(button(action)).not.toHaveAttribute('aria-disabled', 'true');
  });
  fireEvent.click(button(action));
  return waitFor(() => {
    const modal = createWrapper().findModal();
    if (modal === null) throw new Error(`Missing dialog for ${action}`);
    return within(modal.getElement());
  });
}

function expectFlash(text: string) {
  return waitFor(() => expect(createWrapper().findFlashbar()?.getElement()).toHaveTextContent(text));
}

it('waits for the ARN, loads independently, then opens a blank editor for the exact empty sentinel', async () => {
  const pendingSummary = deferred<object>();
  const pendingPolicy = deferred<object>();
  summary.mockReturnValueOnce(pendingSummary.promise);
  get.mockReturnValueOnce(pendingPolicy.promise);
  showStream();
  expect(screen.getByText('Loading stream')).toBeVisible();
  expect(get).not.toHaveBeenCalled();
  await act(() => pendingSummary.resolve(streamAnswer()));
  expect(await screen.findByText('Loading resource policy')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Details' })).toBeVisible();
  expect(get).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: { ResourceARN: arn } }), {
    abortSignal: expect.any(AbortSignal),
  });
  await act(() => pendingPolicy.resolve({ Policy: '{}' }));
  expect(await screen.findByText('No resource policy')).toBeVisible();
  const dialog = await openDialog('Add policy');
  expect(documentField(dialog)).toHaveValue('');
  expect(dialog.getByText('Enter a JSON document of up to 20480 bytes.')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
});

it('displays external policy text verbatim and inert, pre-fills Edit, and re-reads on Refresh', async () => {
  get.mockResolvedValueOnce({ Policy: policyText }).mockResolvedValue({ Policy: '{ }' });
  showStream();

  const displayed = await screen.findByText(policyText, { normalizer: (text) => text });
  expect(displayed.tagName).toBe('PRE');
  expect(displayed.textContent).toBe(policyText);
  expect(displayed.querySelector('strong')).toBeNull();
  expect(button('Delete policy')).toBeEnabled();

  const dialog = await openDialog('Edit policy');
  expect(documentField(dialog)).toHaveValue(policyText);
  expect(save(dialog)).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(button('Refresh'));
  expect(await screen.findByText('{ }')).toBeVisible();
  expect(screen.queryByText('No resource policy')).not.toBeInTheDocument();
  expect(button('Edit policy')).toBeEnabled();
  expect(get).toHaveBeenCalledTimes(2);
});

it('does not offer Add or enable a write when the policy field is missing', async () => {
  get.mockResolvedValue({});
  showStream();
  expect(await screen.findByText('Resource policy is unavailable.', { selector: ':not([hidden])' })).toBeVisible();
  expect(button('Edit policy')).toHaveAttribute('aria-disabled', 'true');
  expect(button('Delete policy')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: 'Add policy' })).not.toBeInTheDocument();
  fireEvent.click(button('Delete policy'));
  expect(createWrapper().findModal()).toBeNull();
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it('keeps policy actions unavailable while the stream is inactive', async () => {
  summary.mockResolvedValue(streamAnswer(name, 'UPDATING'));
  get.mockResolvedValue({ Policy: policyText });
  showStream();
  await screen.findByText(policyText, { normalizer: (text) => text });
  expect(
    screen.getAllByText('Available once the stream is active.').some((element) => element.tagName !== 'SPAN'),
  ).toBe(true);
  expect(button('Edit policy')).toHaveAttribute('aria-disabled', 'true');
  expect(button('Delete policy')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button('Edit policy'));
  expect(createWrapper().findModal()).toBeNull();
  expect(put).not.toHaveBeenCalled();
});

it.each([
  [
    refusal('AccessDeniedException', 'Read forbidden.', 403),
    'Access denied',
    'GetResourcePolicy was refused: Read forbidden.',
  ],
  [new TypeError('Failed to fetch'), 'did not answer', endpoint],
  [refusal('EmulatorUnavailable', 'Start the emulator.', 503), 'The emulator did not answer', 'Start the emulator.'],
  [
    refusal('InvalidArgumentException', 'Policy lookup refused.'),
    'The resource policy could not be read',
    'Policy lookup refused.',
  ],
])('handles a failed read and recovers independently on Try again (%j)', async (error, header, detail) => {
  get.mockRejectedValueOnce(error);
  showStream();
  const problem = await screen.findByRole('alert');
  expect(problem).toHaveTextContent(header);
  expect(problem).toHaveTextContent(detail);
  expect(button('Delete policy')).toHaveAttribute('aria-disabled', 'true');
  expect(button('Edit largest record size')).toBeEnabled();
  expect(screen.getByRole('heading', { name: 'Records' })).toBeVisible();
  fireEvent.click(button('Try again'));
  expect(await screen.findByText('No resource policy')).toBeVisible();
  expect(button('Add policy')).toBeEnabled();
  expect(summary).toHaveBeenCalledTimes(1);
});

it.each(['refresh', 'switch'] as const)('discards a late policy response after %s', async (kind) => {
  const pendingPolicy = deferred<object>();
  get.mockReturnValueOnce(pendingPolicy.promise).mockResolvedValue({ Policy: '{ "fresh": true }' });
  const { router } = showStream();
  await screen.findByText('Loading resource policy');
  if (kind === 'switch') await act(() => router.navigate(pathOf('different-stream')));
  else fireEvent.click(button('Refresh'));
  expect(await screen.findByText('{ "fresh": true }')).toBeVisible();
  expect(get).toHaveBeenLastCalledWith(
    expect.objectContaining({ input: { ResourceARN: kind === 'switch' ? arnOf('different-stream') : arn } }),
    expect.anything(),
  );
  expect(get.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  await act(() => pendingPolicy.resolve({ Policy: '{}' }));
  expect(screen.getByText('{ "fresh": true }')).toBeVisible();
  expect(button('Delete policy')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Add policy' })).not.toBeInTheDocument();
});

it('rejects malformed or blank JSON and applies the UTF-8 byte limit', async () => {
  get.mockResolvedValueOnce({ Policy: '{}' }).mockResolvedValue({ Policy: '{ "stored": true }' });
  showStream();
  const dialog = await openDialog('Add policy');
  for (const text of ['{', '']) {
    change(documentField(dialog), text);
    expect(dialog.getByText('Enter a valid JSON document.')).toBeVisible();
    expect(save(dialog)).toBeDisabled();
  }
  const multibyte = 'é'.repeat(10239);
  change(documentField(dialog), JSON.stringify(multibyte + 'x'));
  expect(dialog.getByText('The policy exceeds 20480 bytes.')).toBeVisible();
  expect(save(dialog)).toBeDisabled();
  const limit = JSON.stringify(multibyte);
  change(documentField(dialog), limit);
  expect(save(dialog)).toBeEnabled();
  fireEvent.click(save(dialog));
  expect(put).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: { ResourceARN: arn, Policy: limit } }), {
    abortSignal: expect.any(AbortSignal),
  });
  await expectFlash(saved);
  expect(await screen.findByText('{ "stored": true }')).toBeVisible();
  expect(button('Edit policy')).not.toHaveAttribute('aria-disabled', 'true');
  expect(button('Delete policy')).not.toHaveAttribute('aria-disabled', 'true');
});

it('counts formatting alone as an edit and preserves a refused draft for correction', async () => {
  const formatted = '{\n  "text": "<strong>outside</strong>"\n}\n';
  put.mockRejectedValueOnce(refusal('InvalidArgumentException', 'The emulator rejected the statements.'));
  get.mockResolvedValue({ Policy: policyText });
  showStream();
  const dialog = await openDialog('Edit policy');
  change(documentField(dialog), formatted);
  fireEvent.click(save(dialog));
  expect(await dialog.findByText(/The emulator rejected the statements\./)).toBeVisible();
  expect(documentField(dialog)).toHaveValue(formatted);
  expect(put).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ input: { ResourceARN: arn, Policy: formatted } }),
    { abortSignal: expect.any(AbortSignal) },
  );
  change(documentField(dialog), writtenText);
  fireEvent.click(save(dialog));
  expect(put).toHaveBeenLastCalledWith(expect.objectContaining({ input: { ResourceARN: arn, Policy: writtenText } }), {
    abortSignal: expect.any(AbortSignal),
  });
  await expectFlash(saved);
  expect(await screen.findByText(policyText, { normalizer: (text) => text })).toBeVisible();
});

it.each(['Add policy', 'Edit policy', 'Delete policy'])('dismisses %s without sending a write', async (action) => {
  if (action !== 'Add policy') get.mockResolvedValue({ Policy: policyText });
  showStream();
  for (const dismissal of ['Cancel', 'Escape', 'Close dialog']) {
    const dialog = await openDialog(action);
    if (action === 'Delete policy') change(confirmField(dialog), name);
    else change(documentField(dialog), writtenText);
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    if (dismissal === 'Escape') fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    else fireEvent.click(dialog.getByRole('button', { name: dismissal }));
    expect(createWrapper().findModal()).toBeNull();
  }
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it('requires the exact stream name, sends Delete once while pending, and reads the empty result', async () => {
  const pending = deferred<object>();
  remove.mockReturnValueOnce(pending.promise);
  get.mockResolvedValueOnce({ Policy: policyText });
  const { client } = showStream();
  const dialog = await openDialog('Delete policy');
  expect(dialog.getByText('Delete resource policy?')).toBeVisible();
  expect(dialog.getByText(/This removes the policy from/)).toHaveTextContent(
    `This removes the policy from ${name}. Type the stream name to confirm.`,
  );
  for (const text of ['', name.toUpperCase(), `${name} `]) {
    change(confirmField(dialog), text);
    expect(deletion(dialog)).toBeDisabled();
  }
  change(confirmField(dialog), name);
  act(() => {
    fireEvent.keyDown(confirmField(dialog), { key: 'Enter', code: 'Enter' });
    fireEvent.click(deletion(dialog));
  });
  expect(remove).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ input: { ResourceARN: arn } }), {
    abortSignal: expect.any(AbortSignal),
  });
  await act(() => pending.resolve({}));
  await expectFlash(deleted);
  expect(await screen.findByText('No resource policy')).toBeVisible();
  expect(button('Add policy')).toBeEnabled();
  expect(summary).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
});

it.each(['policy first', 'summary first'])(
  'keeps the save result through a refused policy read with %s',
  async (order) => {
    const pendingPut = deferred<object>();
    const pendingSummary = deferred<object>();
    const pendingPolicy = deferred<object>();
    put.mockReturnValueOnce(pendingPut.promise);
    summary.mockResolvedValueOnce(streamAnswer()).mockReturnValueOnce(pendingSummary.promise);
    get.mockResolvedValueOnce({ Policy: '{}' }).mockReturnValueOnce(pendingPolicy.promise);
    const { client } = showStream();
    const dialog = await openDialog('Add policy');
    change(documentField(dialog), writtenText);
    const form = documentField(dialog).closest('form');
    if (form === null) throw new Error('Policy form is missing.');
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(put).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ input: { ResourceARN: arn, Policy: writtenText } }),
      { abortSignal: expect.any(AbortSignal) },
    );

    await act(() => pendingPut.resolve({}));
    await expectFlash(saved);
    await waitFor(() => {
      expect(summary).toHaveBeenCalledTimes(2);
      expect(get).toHaveBeenCalledTimes(2);
    });
    if (order === 'summary first') await act(() => pendingSummary.resolve(streamAnswer()));
    await act(() => pendingPolicy.reject(refusal('AccessDeniedException', 'Read after save was refused.', 403)));
    expect(await screen.findByText(/Read after save was refused/)).toBeVisible();
    if (order === 'policy first') await act(() => pendingSummary.resolve(streamAnswer()));
    expect(await screen.findByRole('heading', { name: 'Details' })).toBeVisible();
    expect(button('Delete policy')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByText(writtenText, { normalizer: (text) => text })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add policy' })).not.toBeInTheDocument();
    await expectFlash(saved);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
  },
);

it('rechecks a missing policy after Delete and keeps the held stream and the refusal', async () => {
  get.mockResolvedValueOnce({ Policy: policyText });
  remove.mockRejectedValueOnce(refusal('ResourceNotFoundException', 'The policy was already deleted.', 404));
  showStream();
  const dialog = await openDialog('Delete policy');
  change(confirmField(dialog), name);
  fireEvent.click(deletion(dialog));
  expect(await dialog.findByText(/The policy was already deleted\./)).toBeVisible();
  expect(await screen.findByText('No resource policy')).toBeInTheDocument();
  expect(deletion(dialog)).toBeDisabled();
  expect(summary).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Stream not found')).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  expect(button('Add policy')).toBeEnabled();
});

it.each(['read', 'put', 'delete'] as const)(
  'rechecks the summary once if the stream vanishes during %s',
  async (operation) => {
    const missing = refusal('ResourceNotFoundException', 'The stream was deleted elsewhere.', 404);
    summary.mockResolvedValueOnce(streamAnswer()).mockRejectedValue(missing);
    if (operation === 'read') get.mockRejectedValue(missing);
    if (operation === 'put') put.mockRejectedValue(missing);
    if (operation === 'delete') {
      get.mockResolvedValueOnce({ Policy: policyText }).mockRejectedValue(missing);
      remove.mockRejectedValue(missing);
    }
    showStream();
    if (operation === 'put') {
      const dialog = await openDialog('Add policy');
      change(documentField(dialog), writtenText);
      fireEvent.click(save(dialog));
    }
    if (operation === 'delete') {
      const dialog = await openDialog('Delete policy');
      change(confirmField(dialog), name);
      fireEvent.click(deletion(dialog));
    }
    expect(await screen.findByText('Stream not found')).toBeVisible();
    expect(screen.getByText(/The stream was deleted elsewhere\./)).toBeVisible();
    expect(
      screen
        .getAllByRole('link', { name: 'Streams' })
        .some((link) => link.getAttribute('href') === '/aws/kinesis/streams'),
    ).toBe(true);
    expect(createWrapper().findModal()).toBeNull();
    expect(summary).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(operation === 'read' ? 1 : 2);
  },
);

it.each([
  [
    refusal('AccessDeniedException', 'Removal forbidden.', 403),
    'Access denied',
    'DeleteResourcePolicy was refused: Removal forbidden.',
  ],
  [new TypeError('Failed to fetch'), 'did not answer', 'DeleteResourcePolicy got no answer.'],
  [refusal('EmulatorUnavailable', 'Start the emulator.', 503), 'The emulator did not answer', 'Start the emulator.'],
])('shows the removal refusal and preserves confirmation for recovery (%j)', async (error, title, detail) => {
  get.mockResolvedValue({ Policy: policyText });
  remove.mockRejectedValueOnce(error);
  showStream();
  const dialog = await openDialog('Delete policy');
  change(confirmField(dialog), name);
  fireEvent.click(deletion(dialog));
  expect(await dialog.findByText(title, { exact: false })).toBeVisible();
  expect(createWrapper().findModal()?.findContent().findAlert()?.getElement()).toHaveTextContent(detail);
  expect(confirmField(dialog)).toHaveValue(name);
  expect(deletion(dialog)).toBeEnabled();
});

it.each([
  ['GetResourcePolicy', 'Edit policy', get],
  ['PutResourcePolicy', 'Add policy', put],
  ['DeleteResourcePolicy', 'Delete policy', remove],
] as const)('names the unavailable %s operation and keeps its action visible', async (operation, action, request) => {
  if (request === remove) get.mockResolvedValue({ Policy: policyText });
  request.mockRejectedValueOnce(refusal('NotImplemented', 'Unavailable.', 501));
  showStream();

  if (request !== get) {
    const dialog = await openDialog(action);
    if (request === remove) {
      change(confirmField(dialog), name);
      fireEvent.click(deletion(dialog));
    } else {
      change(documentField(dialog), writtenText);
      fireEvent.click(save(dialog));
    }
    expect(await dialog.findByText('Not implemented by the emulator')).toBeVisible();
    expect(dialog.getByText(new RegExp(operation))).toBeVisible();
    expect(request === remove ? deletion(dialog) : save(dialog)).toBeDisabled();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  } else {
    expect(await screen.findByText('Not implemented by the emulator')).toBeVisible();
    expect(screen.getByText(new RegExp(`501 Not Implemented for ${operation}`))).toBeVisible();
  }
  expect(button(action)).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(button(action));
  expect(createWrapper().findModal()).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
