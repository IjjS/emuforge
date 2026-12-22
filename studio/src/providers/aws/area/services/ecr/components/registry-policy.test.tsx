import { DeleteRegistryPolicyCommand, GetRegistryPolicyCommand, PutRegistryPolicyCommand } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { AreaRootContext } from '../../../area-root';
import { AreaFlash, FlashAnnouncer } from '../../../components/area-flash';
import { PageFlashContext } from '../../../components/page-flash';
import { useAreaFlash } from '../../../components/use-area-flash';
import { RegistryPolicySection } from './registry-policy';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const endpoint = 'http://127.0.0.1:8302';
const registryId = '000000000042';
const stored = ' {\n  "Statement" : [{"Effect": "Allow"}]\n} ';
const fresher = '{\n  "Statement": "<external>"\n}';
const normalized = '{\n  "Statement": "normalized"\n}';
const found = (policyText = stored) => ({ registryId, policyText });
const get = vi.fn<(command: GetRegistryPolicyCommand, options: { abortSignal: AbortSignal }) => Promise<object>>();
const put = vi.fn<(command: PutRegistryPolicyCommand) => Promise<object>>();
const remove = vi.fn<(command: DeleteRegistryPolicyCommand) => Promise<object>>();

function refusal(name: string, message: string, status = 400) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const missing = refusal('RegistryPolicyNotFoundException', 'Registry policy is already absent.');

function deferred() {
  let resolve!: (response: object) => void;
  let reject!: (error: unknown) => void;
  const response = new Promise<object>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { response, resolve, reject };
}

beforeEach(() => {
  get.mockReset().mockResolvedValue(found());
  put.mockReset().mockResolvedValue({});
  remove.mockReset().mockResolvedValue({});
  vi.mocked(createAwsClient).mockReturnValue({
    send: (
      command: GetRegistryPolicyCommand | PutRegistryPolicyCommand | DeleteRegistryPolicyCommand,
      options: { abortSignal: AbortSignal },
    ) => {
      if (command instanceof GetRegistryPolicyCommand) return get(command, options);
      if (command instanceof PutRegistryPolicyCommand) return put(command);
      return remove(command);
    },
  } as unknown as ReturnType<typeof createAwsClient>);
});

function mount() {
  const client = new QueryClient();
  function Area({ engineOrigin, visible }: { engineOrigin: string; visible: boolean }) {
    const root = useRef<HTMLDivElement>(null);
    const { pageFlash, shown, dismiss, announce, announcement } = useAreaFlash('/aws/ecr/registry-settings', 0, true);
    return (
      <AreaRootContext.Provider value={root}>
        <PageFlashContext.Provider value={pageFlash}>
          <div ref={root}>
            <h1>Registry settings</h1>
            <FlashAnnouncer announcement={announcement} />
            {shown && <AreaFlash result={shown} onDismiss={dismiss} onAnnounce={announce} />}
            {visible && <RegistryPolicySection connection={{ engineOrigin, result: undefined }} />}
          </div>
        </PageFlashContext.Provider>
      </AreaRootContext.Provider>
    );
  }

  function page(engineOrigin: string, visible: boolean) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <Area engineOrigin={engineOrigin} visible={visible} />
        </QueryClientProvider>
      </MemoryRouter>
    );
  }

  const view = render(page(endpoint, true));
  return {
    ...view,
    enter: (engineOrigin = endpoint) => view.rerender(page(engineOrigin, true)),
    leave: () => view.rerender(page(endpoint, false)),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
const findButton = (name: string) => screen.findByRole('button', { name });
const create = 'Create registry policy';
const edit = 'Edit registry policy';
const deletePolicy = 'Delete registry policy';
const refresh = 'Refresh registry policy';
const save = 'Save changes';

async function open(name: string) {
  fireEvent.click(await findButton(name));
  return screen.findByRole('dialog', { name: name === deletePolicy ? `${deletePolicy}?` : name });
}

function field(dialog: HTMLElement) {
  return within(dialog).getByRole('textbox');
}

function change(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function dismiss(dialog: HTMLElement, method: 'Cancel' | 'Close' | 'Escape') {
  if (method === 'Escape') {
    fireEvent.keyDown(field(dialog), { key: 'Escape', code: 'Escape', keyCode: 27 });
  } else {
    fireEvent.click(within(dialog).getByRole('button', { name: method }));
  }
}

it('reads with an empty input and displays the registry ID and exact policy as preformatted text', async () => {
  const { container } = mount();
  await findButton(edit);
  expect(get.mock.calls[0]?.[0].input).toStrictEqual({});
  expect(get.mock.calls[0]?.[1].abortSignal).toBeInstanceOf(AbortSignal);
  expect(screen.getByText('Registry ID')).toBeInTheDocument();
  expect(screen.getByText(registryId)).toBeInTheDocument();
  expect(container.querySelector('pre')?.textContent).toBe(stored);
  expect(button(deletePolicy)).toBeEnabled();
  expect(screen.queryByRole('button', { name: create })).not.toBeInTheDocument();
});

it('labels the policy and copies its verbatim text from a control outside the document', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  try {
    const { container } = mount();
    expect(await screen.findByRole('heading', { name: 'Policy document' })).toBeInTheDocument();
    const copy = button('Copy policy document');
    const policyText = container.querySelector('pre');
    expect(policyText?.textContent).toBe(stored);
    expect(policyText).not.toContainElement(copy);
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledExactlyOnceWith(stored);
    expect(await screen.findByText('Policy document copied')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('opens Create only after the specific absence, starts blank and sends malformed nonempty text unchanged', async () => {
  get.mockRejectedValue(missing);
  put.mockRejectedValueOnce(refusal('InvalidParameterException', 'Policy is not JSON.'));
  mount();
  expect(await screen.findByText('No registry policy')).toBeInTheDocument();

  const dialog = await open(create);
  const field = await within(dialog).findByRole('textbox', { name: 'Registry policy' });
  const action = within(dialog).getByRole('button', { name: save });
  expect(field.tagName).toBe('TEXTAREA');
  expect(field).toHaveValue('');
  expect(field).toHaveAccessibleDescription('At most 10,240 characters. Enter the registry policy as JSON.');
  expect(action).toBeDisabled();
  change(field, 'x'.repeat(10_241));
  expect(action).toBeDisabled();
  expect(field).toHaveAccessibleDescription(/must be at most 10,240 characters/);

  const malformed = ' malformed \n ';
  change(field, malformed);
  fireEvent.click(action);
  expect(await within(dialog).findByText('InvalidParameterException')).toBeInTheDocument();
  expect(within(dialog).getByText('Could not save registry policy.')).toBeInTheDocument();
  expect(dialog).toHaveTextContent('Policy is not JSON.');
  expect(field).toHaveValue(malformed);
  expect(put.mock.calls.map(([command]) => command.input)).toStrictEqual([{ policyText: malformed }]);
  expect(get).toHaveBeenCalledTimes(2);

  const valid = '{"Statement":[]}';
  get.mockResolvedValueOnce(found(normalized));
  change(field, valid);
  fireEvent.click(action);
  expect(await findButton(edit)).toBeEnabled();
  expect(screen.getByText('Registry policy saved.')).toBeInTheDocument();
  expect(put.mock.calls[1]?.[0].input).toStrictEqual({ policyText: valid });
});

it('opens Edit with the fresh external policy and sends exactly the changed text at the limit', async () => {
  get.mockResolvedValueOnce(found()).mockResolvedValueOnce(found(fresher)).mockResolvedValue(found(normalized));
  const { container } = mount();
  const dialog = await open(edit);
  const field = await within(dialog).findByRole('textbox', { name: 'Registry policy' });
  const action = within(dialog).getByRole('button', { name: save });
  expect(field).toHaveValue(fresher);
  expect(action).toBeDisabled();
  fireEvent.click(action);
  expect(put).not.toHaveBeenCalled();
  change(field, '');
  expect(action).toBeDisabled();
  const text = ` {\n${' '.repeat(10_234)}\n} `;
  expect(text).toHaveLength(10_240);
  change(field, text);
  fireEvent.click(action);
  await waitFor(() => expect(container.querySelector('pre')?.textContent).toBe(normalized));
  expect(put.mock.calls.map(([command]) => command.input)).toStrictEqual([{ policyText: text }]);
  expect(screen.getByText('Registry policy saved.')).toBeInTheDocument();
  expect(screen.getByText('Success Registry policy saved.')).toBeInTheDocument();
  expect(get).toHaveBeenCalledTimes(3);
});

it.each([
  { action: create, before: missing, after: found(fresher), nextAction: edit },
  { action: edit, before: found(), after: missing, nextAction: create },
])('replaces a stale $action action with $nextAction', async ({ action, before, after, nextAction }) => {
  const opening = deferred();
  if (before === missing) get.mockRejectedValueOnce(before);
  else get.mockResolvedValueOnce(before);
  get.mockReturnValueOnce(opening.response);
  mount();
  const dialog = await open(action);
  expect(within(dialog).getByText('Loading registry policy…')).toBeInTheDocument();
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  await act(async () => {
    if (after === missing) opening.reject(after);
    else opening.resolve(after);
  });
  expect(await findButton(nextAction)).toBeEnabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it.each([false, true])('deletes the registry policy and rereads it when already missing is %s', async (gone) => {
  get.mockResolvedValueOnce(found()).mockRejectedValue(missing);
  if (gone) remove.mockRejectedValueOnce(missing);
  mount();
  const dialog = await open(deletePolicy);
  expect(dialog).toHaveTextContent('This deletes the registry policy from your local emulator.');
  const action = within(dialog).getByRole('button', { name: 'Delete' });
  for (const value of ['', 'Delete', 'delete ']) {
    change(field(dialog), value);
    expect(action).toBeDisabled();
  }
  change(field(dialog), 'delete');
  fireEvent.click(action);
  expect(await screen.findByText('No registry policy')).toBeInTheDocument();
  expect(remove.mock.calls.map(([command]) => command.input)).toStrictEqual([{}]);
  if (gone) {
    expect(screen.getByText('Registry policy was not found.')).toBeInTheDocument();
    expect(screen.getByText('RegistryPolicyNotFoundException')).toBeInTheDocument();
    expect(screen.getByText(/Registry policy is already absent/)).toBeInTheDocument();
    expect(screen.queryByText('Registry policy deleted.')).not.toBeInTheDocument();
  } else {
    expect(screen.getByText('Registry policy deleted.')).toBeInTheDocument();
    expect(screen.getByText('Success Registry policy deleted.')).toBeInTheDocument();
  }
  expect(get).toHaveBeenCalledTimes(2);
});

it.each([
  [refusal('AccessDeniedException', 'Policy read was denied.', 403), 'Policy read was denied.'],
  [refusal('RepositoryPolicyNotFoundException', 'Another resource was not found.'), 'Another resource was not found.'],
  [new TypeError('Failed to fetch'), 'Check that the EmuForge engine is running, then retry.'],
  [
    refusal('EmulatorTimeout', 'The emulator timed out.', 502),
    'Check that the local emulator is running on the configured port, then retry.',
  ],
])('shows a retryable policy read failure with %s', async (error, detail) => {
  get.mockRejectedValueOnce(error);
  mount();
  expect(await screen.findByText(new RegExp(detail, 'u'))).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: create })).not.toBeInTheDocument();
  fireEvent.click(button('Retry'));
  expect(await findButton(edit)).toBeEnabled();
});

it('retains a disabled, named Refresh when GetRegistryPolicy is not implemented', async () => {
  get.mockRejectedValueOnce(refusal('NotImplemented', 'Unavailable.', 501));
  mount();
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for GetRegistryPolicy/)).toBeInTheDocument();
  expect(button(refresh)).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByRole('button', { name: create })).not.toBeInTheDocument();
});

it('drops late replies on consecutive refreshes and enters again without cached policy text', async () => {
  const first = deferred();
  const second = deferred();
  const nextEntry = deferred();
  get.mockReturnValueOnce(first.response).mockReturnValueOnce(second.response).mockResolvedValueOnce(found(fresher));
  const { container, leave, enter } = mount();
  expect(screen.getByText('Loading registry policy…')).toBeInTheDocument();
  await waitFor(() => expect(get).toHaveBeenCalledOnce());
  fireEvent.click(button(refresh));
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  fireEvent.click(button(refresh));
  await waitFor(() => expect(container.querySelector('pre')?.textContent).toBe(fresher));
  await act(async () => {
    second.resolve(found('Old refresh'));
    first.resolve(found('Old entry'));
  });
  expect(get.mock.calls.slice(0, 2).map(([, options]) => options.abortSignal.aborted)).toEqual([true, true]);
  expect(container.querySelector('pre')?.textContent).toBe(fresher);

  get.mockReturnValueOnce(nextEntry.response);
  leave();
  enter();
  expect(screen.getByText('Loading registry policy…')).toBeInTheDocument();
  expect(container.querySelector('pre')).toBeNull();
  await act(async () => nextEntry.resolve(found(normalized)));
  await waitFor(() => expect(container.querySelector('pre')?.textContent).toBe(normalized));
});

it.each([
  { mode: edit, write: put, action: save, text: fresher },
  { mode: deletePolicy, write: remove, action: 'Delete', text: 'delete' },
])(
  'dismisses a changed $mode without writing through Cancel, Close and Escape',
  async ({ mode, write, action, text }) => {
    const { container } = mount();
    for (const method of ['Cancel', 'Close', 'Escape'] as const) {
      const trigger = await findButton(mode);
      trigger.focus();
      const dialog = await open(mode);
      const input = await within(dialog).findByRole('textbox');
      expect(input).toHaveValue(mode === edit ? stored : '');
      expect(createWrapper(container).findModal()?.getElement()).toBe(dialog);
      change(input, text);
      expect(within(dialog).getByRole('button', { name: action })).toBeEnabled();
      dismiss(dialog, method);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(trigger).toHaveFocus();
    }
    expect(write).not.toHaveBeenCalled();
  },
);

it.each([
  { mode: edit, write: put, action: save, text: fresher, operation: 'PutRegistryPolicy', verb: 'save' },
  {
    mode: deletePolicy,
    write: remove,
    action: 'Delete',
    text: 'delete',
    operation: 'DeleteRegistryPolicy',
    verb: 'delete',
  },
])(
  'blocks dismissal and repeat $verb while pending, retains denial and marks only $operation unavailable',
  async ({ mode, write, action, text, operation, verb }) => {
    const pending = deferred();
    write.mockReturnValueOnce(pending.response).mockRejectedValueOnce(refusal('NotImplemented', 'Unavailable.', 501));
    mount();
    const dialog = await open(mode);
    const input = await within(dialog).findByRole('textbox');
    const submit = within(dialog).getByRole('button', { name: action });
    change(input, text);
    fireEvent.click(submit);
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    fireEvent.click(submit);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
    dismiss(dialog, 'Cancel');
    dismiss(dialog, 'Close');
    dismiss(dialog, 'Escape');
    expect(dialog).toBeInTheDocument();
    expect(write).toHaveBeenCalledOnce();

    await act(async () => pending.reject(refusal('AccessDeniedException', 'Write permission is missing.', 403)));
    expect(await within(dialog).findByText(`Could not ${verb} registry policy.`)).toBeInTheDocument();
    expect(within(dialog).getByText('AccessDeniedException')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Write permission is missing.');
    expect(
      within(dialog).getByRole('group', { name: /Could not .* registry policy.*Write permission is missing/ }),
    ).toHaveFocus();
    expect(input).toHaveValue(text);
    fireEvent.click(submit);

    expect(await within(dialog).findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(within(dialog).getByText(new RegExp(`501 Not Implemented for ${operation}`, 'u'))).toBeInTheDocument();
    expect(within(dialog).getByRole('group', { name: /Not implemented by the emulator/ })).toHaveFocus();
    expect(submit).toHaveAttribute('aria-disabled', 'true');
    dismiss(dialog, 'Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(button(mode)).toHaveAttribute('aria-disabled', 'true');
    expect(button(mode === edit ? deletePolicy : edit)).toBeEnabled();
    expect(write).toHaveBeenCalledTimes(2);
  },
);

it.each([
  { mode: edit, staleFirst: true, readFails: false },
  { mode: edit, staleFirst: false, readFails: false },
  { mode: edit, staleFirst: false, readFails: true },
  { mode: deletePolicy, staleFirst: true, readFails: false },
  { mode: deletePolicy, staleFirst: false, readFails: false },
  { mode: deletePolicy, staleFirst: false, readFails: true },
])(
  'keeps the $mode flash with competing reads (stale first=$staleFirst, read fails=$readFails)',
  async ({ mode, staleFirst, readFails }) => {
    const deleting = mode === deletePolicy;
    const write = deferred();
    const stale = deferred();
    const fresh = deferred();
    (deleting ? remove : put).mockReturnValueOnce(write.response);
    const { container } = mount();
    const refreshButton = button(refresh);
    const dialog = await open(mode);
    const input = await within(dialog).findByRole('textbox');
    change(input, deleting ? 'delete' : fresher);
    fireEvent.click(within(dialog).getByRole('button', { name: deleting ? 'Delete' : save }));
    await waitFor(() => expect(deleting ? remove : put).toHaveBeenCalledOnce());

    get.mockReturnValueOnce(stale.response).mockReturnValueOnce(fresh.response);
    const before = get.mock.calls.length;
    fireEvent.click(refreshButton);
    await waitFor(() => expect(get).toHaveBeenCalledTimes(before + 1));
    await act(async () => write.resolve({}));
    const flashText = deleting ? 'Registry policy deleted.' : 'Registry policy saved.';
    expect(await screen.findByText(flashText)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Loading registry policy…')).toBeInTheDocument();
    await waitFor(() => expect(get).toHaveBeenCalledTimes(before + 2));

    if (staleFirst) {
      await act(async () => stale.resolve(found('Outdated policy')));
      expect(screen.getByText('Loading registry policy…')).toBeInTheDocument();
    }
    await act(async () => {
      if (readFails) fresh.reject(refusal('AccessDeniedException', 'Follow-up read was denied.', 403));
      else if (deleting) fresh.reject(missing);
      else fresh.resolve(found(normalized));
    });
    if (!staleFirst) await act(async () => stale.resolve(found('Outdated policy')));

    if (readFails) {
      expect(await screen.findByText(/Follow-up read was denied/)).toBeInTheDocument();
      expect(screen.queryByText(/Could not (save|delete) registry policy/)).not.toBeInTheDocument();
    } else if (deleting) {
      expect(await screen.findByText('No registry policy')).toBeInTheDocument();
    } else {
      await waitFor(() => expect(container.querySelector('pre')?.textContent).toBe(normalized));
    }
    expect(get.mock.calls[before]?.[1].abortSignal.aborted).toBe(true);
    expect(screen.queryByText('Outdated policy')).not.toBeInTheDocument();
    expect(screen.getByText(flashText)).toBeInTheDocument();
  },
);
