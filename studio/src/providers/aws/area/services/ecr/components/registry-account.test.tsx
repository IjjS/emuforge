import { GetAccountSettingCommand, PutAccountSettingCommand } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { PageFlashContext } from '../../../components/page-flash';
import { readAccountSetting, type AccountSettingName } from '../registry-account-api';
import { RegistryAccountSection } from './registry-account';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const BASIC = 'BASIC_SCAN_TYPE_VERSION';
const SCOPE = 'REGISTRY_POLICY_SCOPE';
const BLOB = 'BLOB_MOUNTING';
const BASIC_TITLE = 'Basic scan version';
const SCOPE_TITLE = 'Registry policy scope';
const BLOB_TITLE = 'Blob mounting';
const WARNING = 'The emulator does not accept V1 again once V2 is set. Change the registry policy scope to V2?';
const SETTINGS = [
  { name: BASIC, subject: BASIC_TITLE, value: 'AWS_NATIVE' },
  { name: SCOPE, subject: SCOPE_TITLE, value: 'V1' },
  { name: BLOB, subject: BLOB_TITLE, value: 'DISABLED' },
] as const;

const ENDPOINT = 'http://127.0.0.1:8314';
const connection = { engineOrigin: ENDPOINT, result: undefined };
type ReadResult = { name: string; value: string };
const current = new Map<string, string>();
const nextRead = new Map<string, () => Promise<ReadResult>>();
const get = vi.fn<(command: GetAccountSettingCommand, options: { abortSignal: AbortSignal }) => Promise<ReadResult>>();
const put = vi.fn<(command: PutAccountSettingCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>>();

beforeEach(() => {
  current.clear();
  nextRead.clear();
  for (const { name, value } of SETTINGS) current.set(name, value);
  get.mockReset().mockImplementation(async ({ input: { name = '' } }) => {
    const read = nextRead.get(name);
    nextRead.delete(name);
    return read ? read() : { name, value: current.get(name) ?? '' };
  });
  put.mockReset().mockImplementation(async ({ input: { name = '', value = '' } }) => {
    current.set(name, value);
    return { name, value };
  });
  vi.mocked(createAwsClient).mockReturnValue({
    send: (command: GetAccountSettingCommand | PutAccountSettingCommand, options: { abortSignal: AbortSignal }) =>
      command instanceof GetAccountSettingCommand ? get(command, options) : put(command, options),
  } as unknown as ReturnType<typeof createAwsClient>);
});

function mount() {
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visit, setVisit] = useState(0);
    const [success, setSuccess] = useState('');
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider
          value={{
            show: ([item]) => {
              if (typeof item.content === 'string' && item.type === 'success') setSuccess(item.content);
            },
            handOver: vi.fn(),
          }}
        >
          <div ref={root}>
            <button onClick={() => setVisit(visit + 1)}>Reenter settings</button>
            <div role="status">{success}</div>
            <RegistryAccountSection key={visit} connection={connection} />
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <Area />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const row = (subject: string) => within(screen.getByRole('region', { name: subject }));
const refresh = (subject: string) => row(subject).getByRole('button', { name: `Refresh ${subject.toLowerCase()}` });
const readCalls = (name: AccountSettingName) => get.mock.calls.filter(([command]) => command.input.name === name);
const writes = () => put.mock.calls.map(([command]) => command.input);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function holdRead(name: AccountSettingName) {
  const pending = deferred<ReadResult>();
  nextRead.set(name, () => pending.promise);
  return {
    resolve: (value: string) => act(async () => pending.resolve({ name, value })),
    reject: (problem: unknown) => act(async () => pending.reject(problem)),
  };
}

function refusal(name: string, message: string, httpStatusCode = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode } };
}

function openEditor(name: typeof SCOPE | typeof BLOB) {
  return fireEvent.click(
    name === SCOPE
      ? row(SCOPE_TITLE).getByRole('button', { name: 'Change to V2' })
      : row(BLOB_TITLE).getByRole('button', { name: 'Edit blob mounting' }),
  );
}

async function openReadyEditor(name: typeof SCOPE | typeof BLOB) {
  const subject = name === SCOPE ? SCOPE_TITLE : BLOB_TITLE;
  await row(subject).findByText(current.get(name) ?? '');
  openEditor(name);
  const dialog = await screen.findByRole('dialog', {
    name: name === SCOPE ? 'Change registry policy scope to V2' : 'Edit blob mounting',
  });
  const body = within(dialog);
  if (name === SCOPE) await body.findByText(WARNING);
  else await body.findByText('Set blob mounting to ENABLED.');
  return dialog;
}

function blobOption(dialog: HTMLElement, value: string) {
  const input = createWrapper(dialog).findRadioGroup()?.findInputByValue(value);
  if (input === null || input === undefined) throw new Error(`No blob mounting option for ${value}`);
  return input.getElement();
}

const save = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: /Sav(e|ing) changes/ });

function dismiss(dialog: HTMLElement, method: string) {
  const body = within(dialog);
  if (method === 'Escape') {
    fireEvent.keyDown(body.getByRole('button', { name: 'Cancel' }), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    fireEvent.click(body.getByRole('button', { name: method }));
  }
}

it('reads settings independently and shows exact values, explanations and separate refresh controls', async () => {
  const basic = holdRead(BASIC);
  const scope = holdRead(SCOPE);
  const blob = holdRead(BLOB);
  mount();
  await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
  expect(get.mock.calls.map(([command]) => command.input)).toEqual(
    expect.arrayContaining(SETTINGS.map(({ name }) => ({ name }))),
  );
  for (const { subject } of SETTINGS) {
    expect(row(subject).getByText(`Loading ${subject.toLowerCase()}…`)).toBeVisible();
    expect(refresh(subject)).toBeEnabled();
  }
  await blob.resolve('ENABLED');
  expect(await row(BLOB_TITLE).findByText('ENABLED')).toBeVisible();
  await basic.reject(refusal('AccessDeniedException', 'Basic scan read refused.', 403));
  expect(await row(BASIC_TITLE).findByText(/Basic scan read refused/)).toBeVisible();
  expect(row(BLOB_TITLE).getByRole('button', { name: 'Edit blob mounting' })).toBeEnabled();
  await scope.resolve('V1');
  expect(await row(SCOPE_TITLE).findByText('V1')).toBeVisible();
  fireEvent.click(refresh(BASIC_TITLE));
  expect(await row(BASIC_TITLE).findByText('AWS_NATIVE')).toBeVisible();
  expect(row(BASIC_TITLE).getByText('No other basic scan version is available.')).toBeVisible();
  expect(row(BASIC_TITLE).getAllByRole('button')).toEqual([refresh(BASIC_TITLE)]);
  expect(readCalls(SCOPE)).toHaveLength(1);
  expect(readCalls(BLOB)).toHaveLength(1);
});

it('returns the account setting name, current value and scope eligibility from the request layer', async () => {
  const signal = new AbortController().signal;
  await expect(readAccountSetting(ENDPOINT, BASIC, signal)).resolves.toEqual({ name: BASIC, value: 'AWS_NATIVE' });
  await expect(readAccountSetting(ENDPOINT, BLOB, signal)).resolves.toEqual({ name: BLOB, value: 'DISABLED' });
  await expect(readAccountSetting(ENDPOINT, SCOPE, signal)).resolves.toEqual({
    name: SCOPE,
    value: 'V1',
    canChangeToV2: true,
  });
  current.set(SCOPE, 'V2');
  await expect(readAccountSetting(ENDPOINT, SCOPE, signal)).resolves.toEqual({
    name: SCOPE,
    value: 'V2',
    canChangeToV2: false,
  });
});

it('confirms the one-way scope change and uses the fresh read to retire the action', async () => {
  mount();
  const dialog = await openReadyEditor(SCOPE);
  expect(readCalls(SCOPE)).toHaveLength(2);
  expect(within(dialog).getByText(WARNING)).toBeVisible();
  fireEvent.click(save(dialog));
  expect(await row(SCOPE_TITLE).findByText('V2')).toBeVisible();
  expect(screen.getByText('Registry policy scope saved.')).toBeVisible();
  expect(writes()).toEqual([{ name: SCOPE, value: 'V2' }]);
  expect(readCalls(SCOPE)).toHaveLength(3);
  expect(row(SCOPE_TITLE).queryByRole('button', { name: 'Change to V2' })).not.toBeInTheDocument();
  fireEvent.click(refresh(SCOPE_TITLE));
  expect(await row(SCOPE_TITLE).findByText('V2')).toBeVisible();
  expect(row(SCOPE_TITLE).queryByRole('button', { name: 'Change to V2' })).not.toBeInTheDocument();
});

it('offers no scope change when an external update is visible on entry or on opening the editor', async () => {
  current.set(SCOPE, 'V2');
  mount();
  expect(await row(SCOPE_TITLE).findByText('V2')).toBeVisible();
  expect(row(SCOPE_TITLE).queryByRole('button', { name: 'Change to V2' })).not.toBeInTheDocument();
  current.set(SCOPE, 'V1');
  fireEvent.click(refresh(SCOPE_TITLE));
  expect(await row(SCOPE_TITLE).findByText('V1')).toBeVisible();
  current.set(SCOPE, 'V2');
  openEditor(SCOPE);
  expect(await row(SCOPE_TITLE).findByText('V2')).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(writes()).toEqual([]);
});

it.each([
  ['ENABLED', 'DISABLED'],
  ['DISABLED', 'ENABLED'],
])('starts the blob editor from fresh %s and saves just %s', async (start, changed) => {
  current.set(BLOB, changed);
  mount();
  await row(BLOB_TITLE).findByText(changed);
  current.set(BLOB, start);
  openEditor(BLOB);
  const dialog = await screen.findByRole('dialog', { name: 'Edit blob mounting' });
  expect(await within(dialog).findByText('Set blob mounting to ENABLED.')).toBeVisible();
  expect(within(dialog).getByText('Set blob mounting to DISABLED.')).toBeVisible();
  expect(blobOption(dialog, start)).toBeChecked();
  expect(save(dialog)).toBeDisabled();
  fireEvent.click(blobOption(dialog, changed));
  expect(save(dialog)).toBeEnabled();
  fireEvent.click(blobOption(dialog, start));
  expect(save(dialog)).toBeDisabled();
  fireEvent.click(save(dialog));
  expect(writes()).toEqual([]);
  fireEvent.click(blobOption(dialog, changed));
  fireEvent.click(save(dialog));
  expect(await row(BLOB_TITLE).findByText(changed)).toBeVisible();
  expect(screen.getByText('Blob mounting saved.')).toBeVisible();
  expect(writes()).toEqual([{ name: BLOB, value: changed }]);
});

it.each(SETTINGS)(
  '$subject has retryable denials and failures and names an unavailable read',
  async ({ name, subject, value }) => {
    nextRead.set(name, async () => {
      throw refusal('AccessDeniedException', 'Read not granted.', 403);
    });
    mount();
    expect(await row(subject).findByText(/Read not granted/)).toBeVisible();
    nextRead.set(name, async () => {
      throw refusal('InvalidParameterException', 'Read refused.');
    });
    fireEvent.click(row(subject).getByRole('button', { name: 'Retry' }));
    expect(await row(subject).findByText('InvalidParameterException')).toBeVisible();
    expect(row(subject).getByText(/Read refused/)).toBeVisible();
    fireEvent.click(row(subject).getByRole('button', { name: 'Retry' }));
    expect(await row(subject).findByText(value)).toBeVisible();
    nextRead.set(name, async () => {
      throw refusal('NotImplemented', 'Missing operation.', 501);
    });
    fireEvent.click(refresh(subject));
    expect(await row(subject).findByText('Not implemented by the emulator')).toBeVisible();
    expect(row(subject).getByText(/501 Not Implemented for GetAccountSetting/)).toBeVisible();
    expect(refresh(subject)).toHaveAttribute('aria-disabled', 'true');
    expect(row(subject).queryByText(value)).not.toBeInTheDocument();
  },
);

it('shows different recovery guidance for the engine and emulator', async () => {
  nextRead.set(SCOPE, async () => {
    throw new TypeError('Failed to fetch');
  });
  nextRead.set(BLOB, async () => {
    throw refusal('EmulatorUnavailable', 'Upstream refused the connection.', 503);
  });
  mount();
  expect(await row(SCOPE_TITLE).findByText('Check the engine.')).toBeVisible();
  expect(await row(BLOB_TITLE).findByText(/Check the emulator\./)).toBeVisible();
  expect(row(SCOPE_TITLE).getByText('did not answer', { exact: false })).toBeVisible();
  expect(row(BLOB_TITLE).getByText('The emulator did not answer')).toBeVisible();
});

it('aborts superseded reads and ignores late replies after a refresh or fresh entry', async () => {
  const first = holdRead(SCOPE);
  mount();
  await waitFor(() => expect(readCalls(SCOPE)).toHaveLength(1));
  const second = holdRead(SCOPE);
  fireEvent.click(refresh(SCOPE_TITLE));
  await waitFor(() => expect(readCalls(SCOPE)).toHaveLength(2));
  expect(readCalls(SCOPE)[0]?.[1].abortSignal.aborted).toBe(true);
  current.set(SCOPE, 'V2');
  fireEvent.click(refresh(SCOPE_TITLE));
  expect(await row(SCOPE_TITLE).findByText('V2')).toBeVisible();
  await second.resolve('V1');
  expect(row(SCOPE_TITLE).queryByText('V1')).not.toBeInTheDocument();
  const previousVisit = holdRead(SCOPE);
  fireEvent.click(refresh(SCOPE_TITLE));
  await waitFor(() => expect(readCalls(SCOPE)).toHaveLength(4));
  current.set(SCOPE, 'V1');
  fireEvent.click(screen.getByRole('button', { name: 'Reenter settings' }));
  expect(await row(SCOPE_TITLE).findByText('V1')).toBeVisible();
  expect(readCalls(SCOPE)[3]?.[1].abortSignal.aborted).toBe(true);
  await first.resolve('V2');
  await previousVisit.resolve('V2');
  expect(row(SCOPE_TITLE).queryByText('V2')).not.toBeInTheDocument();
  expect(row(SCOPE_TITLE).getByRole('button', { name: 'Change to V2' })).toBeEnabled();
});

it.each([SCOPE, BLOB] as const)('%s dismisses without writing by Cancel, Close, and Escape', async (name) => {
  mount();
  for (const method of ['Cancel', 'Close', 'Escape']) {
    const dialog = await openReadyEditor(name);
    if (name === BLOB) fireEvent.click(blobOption(dialog, 'ENABLED'));
    dismiss(dialog, method);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes()).toEqual([]);
  }
});

it.each([SCOPE, BLOB] as const)('%s locks a pending save and keeps the draft and refusal reason', async (name) => {
  const pending = deferred<unknown>();
  put.mockImplementationOnce(() => pending.promise);
  mount();
  const dialog = await openReadyEditor(name);
  if (name === BLOB) fireEvent.click(blobOption(dialog, 'ENABLED'));
  fireEvent.click(save(dialog));
  fireEvent.click(save(dialog));
  for (const method of ['Cancel', 'Close', 'Escape']) dismiss(dialog, method);
  expect(dialog).toBeVisible();
  expect(put).toHaveBeenCalledTimes(1);

  const code = name === SCOPE ? 'AccessDeniedException' : 'InvalidParameterException';
  await act(async () => pending.reject(refusal(code, 'Setting change refused.')));
  expect(await within(dialog).findByText(code)).toBeVisible();
  expect(within(dialog).getByText(/Setting change refused/)).toBeVisible();
  expect(within(dialog).getByRole('group', { name: /Could not save.*Setting change refused/ })).toHaveFocus();
  if (name === BLOB) expect(blobOption(dialog, 'ENABLED')).toBeChecked();
  else expect(within(dialog).getByText(WARNING)).toBeVisible();
  expect(save(dialog)).toBeEnabled();
  expect(screen.queryByText(/saved\./)).not.toBeInTheDocument();
});

it.each([
  { name: SCOPE, subject: SCOPE_TITLE, action: 'Change to V2' },
  { name: BLOB, subject: BLOB_TITLE, action: 'Edit blob mounting' },
] as const)('$subject leaves PutAccountSetting unavailable after a 501', async ({ name, subject, action }) => {
  put.mockRejectedValueOnce(refusal('NotImplemented', 'Missing operation.', 501));
  mount();
  const dialog = await openReadyEditor(name);
  if (name === BLOB) fireEvent.click(blobOption(dialog, 'ENABLED'));
  fireEvent.click(save(dialog));
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  expect(within(dialog).getByText(/501 Not Implemented for PutAccountSetting/)).toBeVisible();
  expect(
    within(dialog).getByRole('group', { name: /Not implemented by the emulator.*PutAccountSetting/ }),
  ).toHaveFocus();
  expect(save(dialog)).toHaveAttribute('aria-disabled', 'true');
  dismiss(dialog, 'Cancel');
  expect(row(subject).getByRole('button', { name: action })).toHaveAttribute('aria-disabled', 'true');
  expect(refresh(subject)).toBeEnabled();
  expect(put).toHaveBeenCalledTimes(1);
});

it.each(['before', 'after', 'read fails'])(
  'keeps the saved flash with sibling reads and a reread that finishes %s',
  async (order) => {
    const basic = holdRead(BASIC);
    const saving = deferred<unknown>();
    put.mockImplementationOnce(() => saving.promise);
    mount();
    const dialog = await openReadyEditor(BLOB);
    fireEvent.click(blobOption(dialog, 'ENABLED'));
    const saved = holdRead(BLOB);
    fireEvent.click(save(dialog));
    if (order === 'after') {
      await basic.resolve('AWS_NATIVE');
      expect(await row(BASIC_TITLE).findByText('AWS_NATIVE')).toBeVisible();
    }
    await act(async () => saving.resolve(undefined));
    expect(await screen.findByText('Blob mounting saved.')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(row(BLOB_TITLE).getByText('Loading blob mounting…')).toBeVisible();
    expect(row(BLOB_TITLE).queryByText('DISABLED')).not.toBeInTheDocument();
    if (order === 'read fails') {
      await saved.reject(refusal('InvalidParameterException', 'Readback failed.'));
      expect(await row(BLOB_TITLE).findByText(/Readback failed/)).toBeVisible();
    } else {
      await saved.resolve('ENABLED');
      expect(await row(BLOB_TITLE).findByText('ENABLED')).toBeVisible();
    }
    if (order !== 'after') {
      await basic.resolve('AWS_NATIVE');
      expect(await row(BASIC_TITLE).findByText('AWS_NATIVE')).toBeVisible();
    }
    expect(screen.getByText('Blob mounting saved.')).toBeVisible();
    expect(readCalls(BASIC)).toHaveLength(1);
    expect(readCalls(SCOPE)).toHaveLength(1);
    expect(readCalls(BLOB)).toHaveLength(3);
    expect(writes()).toEqual([{ name: BLOB, value: 'ENABLED' }]);
  },
);
