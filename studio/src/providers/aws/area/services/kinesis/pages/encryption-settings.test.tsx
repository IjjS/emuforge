import { KMSClient } from '@aws-sdk/client-kms';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import AwsArea from '../../../index';
import { listConsumers } from '../consumer-api';
import { ENCRYPTION_OPERATIONS, startStreamEncryption, stopStreamEncryption } from '../encryption-api';
import { KINESIS_KEY, READ_AGAIN_MS } from '../queries';
import { listShards, listStreamTags } from '../stream-api';
import { listStreams, readStream, type StreamRead } from '../streams-api';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  listStreams: vi.fn(),
  readStream: vi.fn(),
}));
vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  listConsumers: vi.fn(),
}));
vi.mock('../policy-api', async (load) => ({
  ...(await load<typeof import('../policy-api')>()),
  readResourcePolicy: async () => ({ kind: 'none' as const }),
}));
vi.mock('../stream-api', async (load) => ({
  ...(await load<typeof import('../stream-api')>()),
  listShards: vi.fn(),
  listStreamTags: vi.fn(),
}));
vi.mock('../encryption-api', async (load) => ({
  ...(await load<typeof import('../encryption-api')>()),
  startStreamEncryption: vi.fn(),
  stopStreamEncryption: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8310';
const connected = {
  kind: 'connected',
  emulator: { endpoint: 'https://127.0.0.1:9310', port: 9310 },
  checkedAt: 0,
} as const;
const summary = 'DescribeStreamSummary';
const listPath = '/aws/kinesis/streams';
const pathOf = (name: string) => `${listPath}/stream?name=${name}`;
const arnOf = (name: string) => `arn:aws:kinesis:us-east-1:000000000000:stream/${name}`;
const kmsNamespace = 'arn:aws:kms:us-east-1:000000000000:';
const keyArn = (id: string) => `${kmsNamespace}key/${id}`;
const read = vi.mocked(readStream);
const consumers = vi.mocked(listConsumers);
const listing = vi.mocked(listStreams);
const start = vi.mocked(startStreamEncryption);
const stop = vi.mocked(stopStreamEncryption);
type KmsSend = (
  command: { input: { Marker?: string; KeyId?: string } },
  options: { abortSignal: AbortSignal },
) => Promise<unknown>;
const kms = vi.fn<KmsSend>();
const keyName = 'outside-key';
const replacement = 'replacement-key';
const alias = 'alias/outside';

function found({
  name = 'outside-stream',
  status = 'ACTIVE',
  type = 'NONE',
  reference,
}: { name?: string; status?: string; type?: string | null; reference?: string } = {}): StreamRead {
  return {
    found: true,
    stream: {
      name,
      status,
      arn: arnOf(name),
      mode: 'PROVISIONED',
      createdAt: undefined,
      openShardCount: 1,
      retentionHours: 24,
      encryptionType: type ?? undefined,
      keyId: reference,
      consumerCount: 0,
      maxRecordSizeInKiB: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { promise, resolve, reject };
}

function listKeys(keys: readonly string[]) {
  return { Keys: keys.map((KeyId) => ({ KeyId })) };
}

function describeKey(id: string, enabled = true) {
  return {
    KeyMetadata: {
      Arn: keyArn(id),
      KeyState: enabled ? 'Enabled' : 'Disabled',
      KeyUsage: 'SIGN_VERIFY',
      KeySpec: 'ECC_NIST_P256',
      Description: 'Created outside Studio',
    },
  };
}

function keysPaged() {
  kms.mockImplementation(async (command) => {
    const { Marker, KeyId } = command.input;
    switch (command.constructor.name) {
      case 'ListAliasesCommand':
        return Marker === undefined
          ? { Aliases: [], NextMarker: 'more-aliases' }
          : {
              Aliases: [
                { AliasName: alias, TargetKeyId: keyName },
                { AliasName: 'alias/second', TargetKeyId: keyName },
              ],
            };
      case 'ListKeysCommand':
        if (Marker === undefined) return { ...listKeys([replacement]), NextMarker: 'disabled-page' };
        if (Marker === 'disabled-page') return { ...listKeys(['disabled']), NextMarker: 'enabled-page' };
        return listKeys([keyName]);
      case 'DescribeKeyCommand':
        return describeKey(KeyId ?? '', KeyId !== 'disabled');
      default:
        throw new Error(command.constructor.name);
    }
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  read.mockResolvedValue(found());
  listing.mockResolvedValue({
    items: [
      {
        name: 'outside-stream',
        arn: arnOf('outside-stream'),
        status: 'ACTIVE',
        mode: 'PROVISIONED',
        createdAt: undefined,
      },
    ],
  });
  vi.mocked(listStreamTags).mockResolvedValue([]);
  consumers.mockResolvedValue({ items: [] });
  vi.mocked(listShards).mockResolvedValue({ items: [] });
  start.mockResolvedValue(undefined);
  stop.mockResolvedValue(undefined);
  keysPaged();
  vi.spyOn(KMSClient.prototype as unknown as { send: KmsSend }, 'send').mockImplementation(kms);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function open(path = pathOf('outside-stream')) {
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
            connection={{ result: connected, engineOrigin: endpoint }}
          />
        ),
      },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, client };
}

const button = (name: string) => screen.getByRole('button', { name });

async function modal(title: string) {
  return waitFor(() => {
    const wrapper = createWrapper().findModal();
    if (wrapper === null) throw new Error(`Missing dialog: ${title}`);
    expect(wrapper.findHeader().getElement()).toHaveTextContent(title);
    return within(wrapper.getElement());
  });
}

async function openKeyDialog(action = 'Start encryption') {
  fireEvent.click(await screen.findByRole('button', { name: action }));
  return modal(action);
}

function select() {
  const wrapper = createWrapper().findModal()?.findContent().findSelect();
  if (wrapper == null) throw new Error('KMS key selector is missing');
  return wrapper;
}

async function chooseKey(id: string) {
  await waitFor(() => {
    expect(select().findDropdown().findOptionByValue(keyArn(id))?.getElement()).toBeVisible();
  });
  select().selectOptionByValue(keyArn(id));
}

async function chooseReplacement() {
  await waitFor(() => expect(select().findTrigger().getElement()).toBeEnabled());
  select().openDropdown();
  await chooseKey(replacement);
}

function flash(text: string) {
  return waitFor(() => {
    const items = createWrapper().findFlashbar()?.findItems();
    expect(items?.some((item) => item.findContent()?.getElement().textContent === text)).toBe(true);
  });
}

function expectActionFailure(text: RegExp) {
  return waitFor(() => {
    expect(createWrapper().findModal()?.findContent().findAlert()?.getElement()).toHaveTextContent(text);
  });
}

function reject(operation: string, response: RequestFailure) {
  return new RequestError({ ...response, operation });
}

it('keeps the named stream page and distinguishes loading, missing, failed and retry states', async () => {
  const pending = deferred<StreamRead>();
  read.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: summary,
      code: 'ValidationException',
      message: 'Summary refused.',
    }),
  );
  const { router } = open();
  expect(screen.getByText('Loading stream')).toBeVisible();
  await act(() => pending.resolve({ found: false }));
  expect(await screen.findByText('Stream not found')).toBeVisible();
  expect(screen.getAllByRole('link', { name: 'Streams' }).some((link) => link.getAttribute('href') === listPath)).toBe(
    true,
  );

  await act(() => router.navigate(pathOf('outside-second')));
  expect(await screen.findByRole('alert')).toHaveTextContent('Summary refused.');
  read.mockResolvedValueOnce(found({ name: 'outside-second' }));
  fireEvent.click(button('Try again'));
  expect(await screen.findByRole('heading', { name: 'Details' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'outside-second', level: 1 })).toBeVisible();
  expect(screen.getByText(/These streams are in your local emulator/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Streams', current: 'page' })).toBeVisible();
  const crumbs = createWrapper().findBreadcrumbGroup();
  expect(crumbs?.getElement()).toHaveTextContent('Streams');
  expect(crumbs?.getElement()).toHaveTextContent('outside-second');
  for (const title of ['Details', 'Shards', 'Consumers(0)', 'Tags', 'Records']) {
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
  }
  expect(read).toHaveBeenLastCalledWith(endpoint, 'outside-second', expect.any(AbortSignal));
});

it('offers Start for NONE and copies the exact KMS reference after Refresh', async () => {
  const user = userEvent.setup();
  open();
  expect(await screen.findByRole('button', { name: 'Start encryption' })).toBeEnabled();
  const encryptionValue = createWrapper()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === 'Encryption')
    ?.findValue()
    ?.getElement();
  if (encryptionValue === undefined) throw new Error('Encryption value is missing');
  expect(within(encryptionValue).getByText('None')).toBeVisible();
  const reference = `${kmsNamespace}${alias}`;
  read.mockResolvedValueOnce(found({ type: 'KMS', reference }));
  fireEvent.click(button('Refresh'));
  await user.click(await screen.findByRole('button', { name: 'Copy key ID' }));
  expect(await navigator.clipboard.readText()).toBe(reference);
  expect(button('Change key')).toBeEnabled();
  expect(button('Stop encryption')).toBeEnabled();
});

it.each([
  { type: null, names: ['Edit encryption'], reason: 'Encryption is unavailable.' },
  { type: 'UNKNOWN', names: ['Edit encryption'], reason: 'Encryption is unavailable.' },
  { type: 'KMS', names: ['Change key', 'Stop encryption'], reason: 'The stream did not return a key ID.' },
])('keeps actions visible and unavailable for $type without a usable value', async ({ type, names, reason }) => {
  read.mockResolvedValueOnce(found({ type }));
  open();
  for (const name of names) {
    expect(await screen.findByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
  }
  expect(screen.getAllByText(reason).some((text) => text.getAttribute('aria-hidden') !== 'true')).toBe(true);
});

it('loads keys on opening, follows both marker types and reads outside changes on reopening', async () => {
  const pending = deferred<unknown>();
  kms.mockReturnValueOnce(pending.promise);
  open();
  const dialog = await openKeyDialog();
  expect(dialog.getByText('Loading keys')).toBeVisible();
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await act(() => pending.resolve({ Aliases: [], NextMarker: 'more-aliases' }));
  await waitFor(() => expect(select().findTrigger().getElement()).toHaveTextContent('Choose a KMS key.'));
  select().openDropdown();
  fireEvent.click(await dialog.findByRole('button', { name: 'Load more' }));
  await waitFor(() => {
    const option = select().findDropdown().findOptionByValue(keyArn(keyName))?.getElement();
    expect(option).toHaveTextContent(alias);
    for (const text of [keyName, 'alias/second', 'SIGN_VERIFY', 'ECC_NIST_P256', 'Created outside Studio']) {
      expect(option).toHaveTextContent(text);
    }
  });
  expect(select().findDropdown().findOptionByValue(keyArn('disabled'))).toBeNull();
  expect(kms.mock.calls.map(([command]) => command.input.Marker).filter(Boolean)).toEqual([
    'more-aliases',
    'disabled-page',
    'enabled-page',
  ]);

  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  kms.mockResolvedValueOnce({ Aliases: [] }).mockResolvedValueOnce(listKeys([]));
  const reopened = await openKeyDialog();
  expect(await reopened.findByText('No enabled keys found.')).toBeVisible();
  expect(reopened.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(kms.mock.calls.filter(([command]) => command.constructor.name === 'ListAliasesCommand')).toHaveLength(3);
  expect(start).not.toHaveBeenCalled();
});

it.each([keyName, keyArn(keyName), alias, `${kmsNamespace}${alias}`])(
  'resolves %s across pages and prevents reselecting the same key',
  async (reference) => {
    read.mockResolvedValueOnce(found({ type: 'KMS', reference }));
    open();
    const dialog = await openKeyDialog('Change key');
    await waitFor(() => expect(select().findTrigger().getElement()).toHaveTextContent(alias));
    select().openDropdown();
    await chooseKey(keyName);
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(start).not.toHaveBeenCalled();
  },
);

it('holds an unmatched starting reference after exhausting the list until a replacement is selected', async () => {
  read.mockResolvedValueOnce(found({ type: 'KMS', reference: 'alias/retired' }));
  open();
  const dialog = await openKeyDialog('Change key');
  await waitFor(() => expect(select().findTrigger().getElement()).toHaveTextContent("Not in the emulator's list"));
  expect(select().findTrigger().getElement()).toHaveTextContent('alias/retired');
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await chooseReplacement();
  expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it.each([
  { action: 'Start encryption', name: 'Encryption requested for outside-stream.', reference: undefined },
  { action: 'Change key', name: 'Key change requested for outside-stream.', reference: alias },
])(
  'sends the selected ARN, keeps the $action result, and reads back the actual key',
  async ({ action, name, reference }) => {
    if (reference !== undefined) read.mockResolvedValueOnce(found({ type: 'KMS', reference }));
    const { router, client } = open(listPath);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await screen.findByRole('link', { name: 'outside-stream' });
    await act(() => router.navigate(pathOf('outside-stream')));
    const dialog = await openKeyDialog(action);
    await chooseReplacement();
    const after = deferred<StreamRead>();
    read.mockReturnValueOnce(after.promise);
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await flash(name);
    expect(start).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      arnOf('outside-stream'),
      keyArn(replacement),
      expect.any(AbortSignal),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: [...KINESIS_KEY, 'streams'], refetchType: 'none' });
    expect(screen.getByText('Loading stream')).toBeVisible();
    await act(() => after.resolve(found({ type: 'KMS', reference: 'reported-key' })));
    expect(await screen.findByText('reported-key')).toBeVisible();
    await flash(name);
    await act(() => router.navigate(listPath));
    await waitFor(() => expect(listing).toHaveBeenCalledTimes(2));
  },
);

it('can still stop a stream with an unlisted key after the choices failed', async () => {
  read.mockResolvedValueOnce(found({ type: 'KMS', reference: alias }));
  kms.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'ListAliases',
      code: 'ServiceUnavailable',
      message: 'Keys temporarily unavailable',
    }),
  );
  open();
  const choice = await openKeyDialog('Change key');
  expect(await choice.findByRole('alert')).toHaveTextContent('Keys temporarily unavailable');
  expect(choice.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(choice.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(button('Stop encryption'));
  const dialog = await modal('Stop encryption for outside-stream?');
  fireEvent.click(dialog.getByRole('button', { name: 'Stop encryption' }));
  await flash('Requested that encryption stop for outside-stream.');
  expect(stop).toHaveBeenCalledExactlyOnceWith(endpoint, arnOf('outside-stream'), alias, expect.any(AbortSignal));
  expect(kms).toHaveBeenCalledOnce();
  expect(await screen.findByRole('button', { name: 'Start encryption' })).toBeEnabled();
});

it('shows the stream and exact recorded key as text before stopping encryption', async () => {
  const reference = 'alias/<strong>outside key</strong>';
  read.mockResolvedValueOnce(found({ type: 'KMS', reference }));
  open();
  expect(await screen.findByRole('button', { name: 'Change key' })).toBeEnabled();
  fireEvent.click(button('Stop encryption'));

  const dialog = await modal('Stop encryption for outside-stream?');
  const body = createWrapper().findModal()?.findContent().getElement();
  expect(body?.querySelector('p')?.textContent).toBe(`Stream outside-stream uses KMS key ${reference}.`);
  expect(body?.querySelector('strong')).toBeNull();
  expect(dialog.queryByRole('link')).not.toBeInTheDocument();
  expect(stop).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(createWrapper().findModal()).toBeNull());
  expect(stop).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Close dialog', 'Escape'])('dismisses with %s without writing', async (how) => {
  const user = userEvent.setup();
  open();
  const dialog = await openKeyDialog();
  await chooseReplacement();
  if (how === 'Escape') {
    fireEvent.keyDown(dialog.getByRole('button', { name: 'Cancel' }), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    await user.click(dialog.getByRole('button', { name: how }));
  }
  await waitFor(() => expect(createWrapper().findModal()).toBeNull());
  expect(start).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
});

it('holds one write while a save is pending', async () => {
  const pending = deferred<undefined>();
  start.mockReturnValueOnce(pending.promise);
  open();
  const dialog = await openKeyDialog();
  await chooseReplacement();
  const save = dialog.getByRole('button', { name: 'Save' });
  fireEvent.click(save);
  const form = select().findTrigger().getElement().closest('form');
  if (form === null) throw new Error('Missing save form');
  fireEvent.submit(form);
  expect(start).toHaveBeenCalledOnce();
  await act(() => pending.resolve(undefined));
  await flash('Encryption requested for outside-stream.');
});

const refusal: RequestFailure = {
  kind: 'other',
  operation: 'operation',
  code: 'InvalidArgumentException',
  message: 'The change was refused.',
};

it.each(['Start encryption', 'Change key', 'Stop encryption'])(
  'keeps the draft and allows correction after %s fails',
  async (action) => {
    const stopping = action === 'Stop encryption';
    if (action !== 'Start encryption') read.mockResolvedValueOnce(found({ type: 'KMS', reference: alias }));
    const request = stopping ? stop : start;
    request.mockRejectedValueOnce(reject(stopping ? ENCRYPTION_OPERATIONS.stop : ENCRYPTION_OPERATIONS.start, refusal));
    open();
    fireEvent.click(await screen.findByRole('button', { name: action }));
    const dialog = await modal(stopping ? 'Stop encryption for outside-stream?' : action);
    if (!stopping) await chooseReplacement();
    const saveName = stopping ? action : 'Save';
    fireEvent.click(dialog.getByRole('button', { name: saveName }));
    await expectActionFailure(/The change was refused\./);
    if (!stopping) expect(select().findTrigger().getElement()).toHaveTextContent(replacement);
    expect(dialog.getByRole('button', { name: saveName })).toBeEnabled();
    fireEvent.click(dialog.getByRole('button', { name: saveName }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  },
);

it.each([true, false])(
  'rereads the summary on a missing resource refusal (stream still found: %s)',
  async (stillFound) => {
    read.mockResolvedValueOnce(found()).mockResolvedValueOnce(stillFound ? found() : { found: false });
    start.mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: ENCRYPTION_OPERATIONS.start,
        code: 'ResourceNotFoundException',
        message: 'Resource vanished.',
      }),
    );
    open();
    const dialog = await openKeyDialog();
    await chooseReplacement();
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    if (stillFound) {
      await expectActionFailure(/Resource vanished\./);
      await waitFor(() => expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled());
    } else {
      expect(await screen.findByText('Stream not found')).toBeVisible();
      const alert = createWrapper()
        .findAllAlerts()
        .find((item) => item.findHeader()?.getElement().textContent === 'StartStreamEncryption failed');
      expect(alert?.findContent().getElement()).toHaveTextContent('Resource vanished.');
    }
  },
);

it.each(['CREATING', 'UPDATING', 'DELETING'])(
  'keeps settings unavailable while %s and polls until settled',
  async (status) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    read.mockResolvedValueOnce(found({ status }));
    open();
    await waitFor(() => expect(button('Start encryption')).toHaveAttribute('aria-disabled', 'true'));
    expect(screen.getAllByText('Available once the stream is active.').length).toBeGreaterThan(0);
    expect(button('Start encryption')).toHaveAttribute('aria-disabled', 'true');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(READ_AGAIN_MS);
    });
    await waitFor(() => expect(button('Start encryption')).toBeEnabled());
    expect(read).toHaveBeenCalledTimes(2);
  },
);

it.each(['section first', 'summary first', 'missing summary first', 'failed summary first'])(
  'keeps the result when independent refreshes complete %s',
  async (order) => {
    const after = deferred<StreamRead>();
    const section = deferred<{ items: [] }>();
    open();
    const dialog = await openKeyDialog();
    await chooseReplacement();
    read.mockReturnValueOnce(after.promise);
    consumers.mockClear().mockReturnValueOnce(section.promise);
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await flash('Encryption requested for outside-stream.');
    await waitFor(() => expect(consumers).toHaveBeenCalled());
    if (order === 'section first') await act(() => section.resolve({ items: [] }));
    if (order === 'failed summary first') {
      await act(() => after.reject(reject(summary, refusal)));
      expect(await screen.findByRole('alert')).toHaveTextContent('The change was refused.');
    } else {
      await act(() =>
        after.resolve(
          order === 'missing summary first' ? { found: false } : found({ type: 'KMS', reference: 'fresh-key' }),
        ),
      );
      expect(
        await screen.findByText(order === 'missing summary first' ? 'Stream not found' : 'fresh-key'),
      ).toBeVisible();
    }
    if (order !== 'section first') await act(() => section.resolve({ items: [] }));
    await flash('Encryption requested for outside-stream.');
  },
);

it('retires a previous Refresh and keeps the latest result', async () => {
  const older = deferred<StreamRead>();
  open();
  await screen.findByRole('button', { name: 'Start encryption' });
  read.mockReturnValueOnce(older.promise).mockResolvedValueOnce(found({ type: 'KMS', reference: 'new-reference' }));
  fireEvent.click(button('Refresh'));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  fireEvent.click(button('Refresh'));
  expect(await screen.findByText('new-reference')).toBeVisible();
  expect(read.mock.calls[1]?.[2].aborted).toBe(true);
  await act(() => older.resolve(found({ type: 'KMS', reference: 'stale-reference' })));
  expect(screen.queryByText('stale-reference')).not.toBeInTheDocument();
});

it('retires pending choices and writes on stream navigation without replacing the new result', async () => {
  const { router } = open();
  const keys = deferred<unknown>();
  kms.mockReturnValueOnce(keys.promise);
  const firstDialog = await openKeyDialog();
  expect(firstDialog.getByText('Loading keys')).toBeVisible();
  read.mockResolvedValueOnce(found({ name: 'second' }));
  await act(() => router.navigate(pathOf('second')));
  await act(() => keys.resolve({ Aliases: [] }));
  expect(kms.mock.calls[0]?.[1].abortSignal.aborted).toBe(true);
  expect(createWrapper().findModal()).toBeNull();

  const pending = deferred<undefined>();
  start.mockReturnValueOnce(pending.promise);
  const secondDialog = await openKeyDialog();
  await chooseReplacement();
  fireEvent.click(secondDialog.getByRole('button', { name: 'Save' }));
  read.mockResolvedValue(found({ name: 'third' }));
  await act(() => router.navigate(pathOf('third')));
  const thirdDialog = await openKeyDialog();
  await chooseReplacement();
  fireEvent.click(thirdDialog.getByRole('button', { name: 'Save' }));
  await flash('Encryption requested for third.');
  expect(start.mock.calls[0]?.[3].aborted).toBe(true);
  await act(() => pending.resolve(undefined));
  await flash('Encryption requested for third.');
  expect(screen.queryByText('Encryption requested for second.')).not.toBeInTheDocument();
});

const failures = [
  {
    failure: { kind: 'access-denied', message: 'Denied by the engine.' },
    text: /Access denied.*Denied by the engine\./,
  },
  {
    failure: { kind: 'engine-did-not-answer' },
    text: /The EmuForge engine at .* did not answer/,
  },
  {
    failure: { kind: 'emulator-did-not-answer', message: 'Timed out upstream.' },
    text: /The emulator did not answer.*Timed out upstream\./,
  },
  {
    failure: { kind: 'other', code: 'InternalFailure', message: 'The operation failed upstream.' },
    text: /InternalFailure: The operation failed upstream\./,
  },
] as const;

it.each(failures)('shows and retries the supporting read failure $failure.kind', async ({ failure, text }) => {
  kms.mockRejectedValueOnce(new RequestError({ ...failure, operation: 'ListAliases' }));
  open();
  const dialog = await openKeyDialog();
  expect(await dialog.findByRole('alert')).toHaveTextContent(text);
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  await chooseReplacement();
  expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
});

it.each(failures)('shows the operation refusal $failure.kind and keeps the selected key', async ({ failure, text }) => {
  start.mockRejectedValueOnce(new RequestError({ ...failure, operation: ENCRYPTION_OPERATIONS.start }));
  open();
  const dialog = await openKeyDialog();
  await chooseReplacement();
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await expectActionFailure(text);
  expect(select().findTrigger().getElement()).toHaveTextContent(replacement);
});

it.each([
  { operation: 'ListAliases', lookup: true, action: 'Change key' },
  { operation: ENCRYPTION_OPERATIONS.start, lookup: false, action: 'Change key' },
  { operation: ENCRYPTION_OPERATIONS.stop, lookup: false, action: 'Stop encryption' },
])('names HTTP 501 for $operation and keeps the affected action unavailable', async ({ operation, lookup, action }) => {
  read.mockResolvedValueOnce(found({ type: 'KMS', reference: alias }));
  const failure = new RequestError({ kind: 'not-implemented', operation });
  if (lookup) kms.mockRejectedValueOnce(failure);
  else (action === 'Stop encryption' ? stop : start).mockRejectedValueOnce(failure);
  open();
  fireEvent.click(await screen.findByRole('button', { name: action }));
  const stopping = action === 'Stop encryption';
  const dialog = await modal(stopping ? 'Stop encryption for outside-stream?' : action);
  const submit = dialog.getByRole('button', { name: stopping ? action : 'Save' });
  if (!lookup) {
    if (!stopping) await chooseReplacement();
    fireEvent.click(submit);
  }
  const text = new RegExp(`Not implemented by the emulator.*${operation}`);
  if (lookup) expect(await dialog.findByRole('alert')).toHaveTextContent(text);
  else await expectActionFailure(text);
  expect(submit).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(button(action)).toHaveAttribute('aria-disabled', 'true'));
  expect(button(stopping ? 'Change key' : 'Stop encryption')).toBeEnabled();
  expect(button('Actions')).toBeEnabled();
});
