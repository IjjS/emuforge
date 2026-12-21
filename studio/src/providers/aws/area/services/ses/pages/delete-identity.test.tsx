import {
  DeleteEmailIdentityCommand,
  GetEmailIdentityCommand,
  ListEmailIdentitiesCommand,
  NotFoundException,
  SESv2Client,
  type GetEmailIdentityResponse,
  type ListEmailIdentitiesResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { IDENTITIES_PATH, identityPath } from '../paths';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));

const name = 'Mixed+Sender@Example.test';
const survivor = 'survivor@example.test';
const title = 'Delete email identity';
const confirmation = 'To confirm, type “delete” in the field.';
const get =
  vi.fn<(input: GetEmailIdentityCommand['input'], signal: AbortSignal) => Promise<GetEmailIdentityResponse>>();
const list = vi.fn<(input: ListEmailIdentitiesCommand['input']) => Promise<ListEmailIdentitiesResponse>>();
const remove = vi.fn<(input: DeleteEmailIdentityCommand['input'], signal: AbortSignal) => Promise<unknown>>();

beforeEach(() => {
  get.mockReset().mockResolvedValue({ IdentityType: 'EMAIL_ADDRESS' });
  list.mockReset().mockResolvedValue({ EmailIdentities: [{ IdentityName: name }, { IdentityName: survivor }] });
  remove.mockReset().mockResolvedValue({});
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  type Command = GetEmailIdentityCommand | ListEmailIdentitiesCommand | DeleteEmailIdentityCommand;
  vi.spyOn(
    SESv2Client.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    if (command instanceof GetEmailIdentityCommand) return get(command.input, abortSignal);
    if (command instanceof ListEmailIdentitiesCommand) return list(command.input);
    return remove(command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const pending = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { pending, resolve, reject };
}

function open(path: string = identityPath(name)) {
  const client = new QueryClient();
  const engineOrigin = 'http://127.0.0.1:8310';
  const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  function RoutedArea({ generation, target }: { generation: number; target: string }) {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, changes: 0 });
    const changes = visit.pathname === pathname ? visit.changes : visit.changes + 1;
    if (visit.pathname !== pathname) setVisit({ pathname, changes });
    return (
      <AreaLayout
        connection={{ engineOrigin, result: { kind: 'connected', emulator, target, checkedAt: 0 } }}
        targetGeneration={generation}
        headerSelector="header"
        onPageTitle={onPageTitle}
        onContentTarget={onContentTarget}
        routeChanges={changes}
      />
    );
  }

  function area(generation: number, target: string) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <RoutedArea generation={generation} target={target} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(area(0, 'Original'));
  return { client, replaceTarget: () => view.rerender(area(1, 'Replacement')) };
}

async function openDelete() {
  const trigger = await screen.findByRole('button', { name: title });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: title });
  return {
    trigger,
    dialog,
    confirm: within(dialog).getByRole('button', { name: 'Delete' }),
    cancel: within(dialog).getByRole('button', { name: 'Cancel' }),
    input: within(dialog).getByRole('textbox', { name: confirmation }),
  };
}

const typed = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const flash = () => createWrapper().findFlashbar()?.getElement();
const missing = () =>
  new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: 'Identity removed elsewhere' });

it.each(['Cancel', 'Escape'])('opens an exact-name confirmation and resets it after %s', async (dismiss) => {
  open();
  const { trigger, dialog, input, cancel, confirm } = await openDelete();
  expect(dialog).toHaveTextContent(`Delete ${name} from your local emulator? This cannot be undone.`);
  for (const value of ['', 'Delete', ' delete', 'delete ']) {
    typed(input, value);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
  }

  typed(input, 'delete');
  expect(confirm).toBeEnabled();
  if (dismiss === 'Cancel') fireEvent.click(cancel);
  else {
    act(() => input.focus());
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape', keyCode: 27 });
  }
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(dialog).not.toBeInTheDocument();
  const reopened = await openDelete();
  expect(reopened.input).toHaveValue('');
  expect(reopened.confirm).toBeDisabled();
  expect(remove).not.toHaveBeenCalled();
});

it.each(['before', 'after'])(
  'hands a confirmed delete to a fresh list when disappearing detail replies %s it',
  async (order) => {
    const detail = hold<GetEmailIdentityResponse>();
    const refreshed = hold<ListEmailIdentitiesResponse>();
    const write = hold<unknown>();
    get.mockResolvedValueOnce({ IdentityType: 'EMAIL_ADDRESS' }).mockReturnValueOnce(detail.pending);
    list
      .mockResolvedValueOnce({
        EmailIdentities: [{ IdentityName: name }, { IdentityName: survivor, VerificationStatus: 'PENDING' }],
      })
      .mockReturnValueOnce(refreshed.pending);
    remove.mockReturnValueOnce(write.pending);

    const { client } = open(IDENTITIES_PATH);
    fireEvent.click(await screen.findByRole('link', { name }));
    const { input, confirm } = await openDelete();
    typed(input, 'delete');
    fireEvent.click(confirm);
    expect(remove.mock.calls.map(([body]) => body)).toStrictEqual([{ EmailIdentity: name }]);
    act(() => {
      void client.refetchQueries({ type: 'active' });
    });
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    if (order === 'before') await act(() => detail.reject(missing()));

    await act(() => write.resolve({}));
    await screen.findByRole('heading', { name: 'Email identities', level: 1 });
    await waitFor(() =>
      expect(list.mock.calls.map(([body]) => body)).toStrictEqual([{ PageSize: 25 }, { PageSize: 25 }]),
    );
    expect(flash()).toHaveTextContent(`Email identity ${name} deleted.`);
    await act(() =>
      refreshed.resolve({
        EmailIdentities: [{ IdentityName: survivor, VerificationStatus: 'SUCCESS', SendingEnabled: true }],
      }),
    );
    const remaining = await screen.findByRole('link', { name: survivor });
    if (order === 'after') await act(() => detail.reject(missing()));
    expect(remaining.closest('tr')).toHaveTextContent('SUCCESS');
    expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to email identities' })).not.toBeInTheDocument();
    expect(flash()).toHaveTextContent(`Email identity ${name} deleted.`);
  },
);

it('guards a pending delete, preserves focus and confirmation, and keeps an ordinary refusal or 501 in the dialog', async () => {
  const write = hold<unknown>();
  remove.mockReturnValueOnce(write.pending).mockRejectedValueOnce({ $metadata: { httpStatusCode: 501 } });
  open();
  const { dialog, input, confirm, cancel } = await openDelete();
  typed(input, 'delete');
  act(() => confirm.focus());
  fireEvent.click(confirm);
  expect(confirm).toHaveAttribute('aria-disabled', 'true');
  expect(confirm).toHaveFocus();
  fireEvent.click(confirm);
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
  fireEvent.keyDown(confirm, { key: 'Escape', code: 'Escape', keyCode: 27 });
  expect(remove).toHaveBeenCalledOnce();
  expect(dialog).toBeInTheDocument();

  await act(() => write.reject(missing()));
  await within(dialog).findByText('Could not delete the email identity');
  expect(dialog).toHaveTextContent('NotFoundException: Identity removed elsewhere');
  expect(input).toHaveValue('delete');
  expect(confirm).toBeEnabled();
  expect(list).not.toHaveBeenCalled();
  expect(flash()).toBeUndefined();

  fireEvent.click(confirm);
  await within(dialog).findByText('Not implemented by the emulator');
  expect(dialog).toHaveTextContent('501 Not Implemented for DeleteEmailIdentity.');
  expect(confirm).toBeDisabled();
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
  expect(remove).toHaveBeenCalledTimes(2);
  expect(input).toHaveValue('delete');
  fireEvent.click(cancel);
  expect(await screen.findByRole('button', { name: title })).toHaveAttribute('aria-disabled', 'true');
});

it('drops a late delete and keeps the new target on its own detail', async () => {
  const write = hold<unknown>();
  remove.mockReturnValueOnce(write.pending);
  const { replaceTarget } = open();
  const { input, confirm } = await openDelete();
  typed(input, 'delete');
  fireEvent.click(confirm);
  expect(remove).toHaveBeenCalledOnce();
  replaceTarget();
  await screen.findByRole('button', { name: title });
  await act(() => write.resolve({}));
  expect(remove.mock.lastCall?.[1].aborted).toBe(true);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name, level: 1 })).toBeInTheDocument();
  expect(flash()).toHaveTextContent('The target is now Replacement.');
  expect(flash()).not.toHaveTextContent('deleted.');
  expect(list).not.toHaveBeenCalled();
});

it('has no Delete action while detail loads, after it goes missing, or when retrying fails', async () => {
  const detail = hold<GetEmailIdentityResponse>();
  get.mockReturnValueOnce(detail.pending).mockRejectedValueOnce(new Error('Could not read identity'));
  open();
  const deleteAction = () => screen.queryByRole('button', { name: title });
  await screen.findByText('Loading email identity');
  expect(deleteAction()).not.toBeInTheDocument();
  await act(() => detail.reject(missing()));
  await screen.findByRole('link', { name: 'Back to email identities' });
  expect(deleteAction()).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByText('Could not load email identity');
  expect(deleteAction()).not.toBeInTheDocument();
  expect(remove).not.toHaveBeenCalled();
});
