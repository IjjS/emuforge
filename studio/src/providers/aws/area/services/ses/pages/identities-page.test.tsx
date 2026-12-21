import { ListEmailIdentitiesCommand, SESv2Client, type ListEmailIdentitiesResponse } from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import { preloadArea } from '../../../../../../test/area-preload';
import type { AreaConnection } from '../../../components/emulator-line';
import { IdentitiesPage } from './identities-page';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));
const engineOrigin = 'http://127.0.0.1:8310';
const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
const connected = { kind: 'connected', emulator, checkedAt: 0, target: 'Original' } as const;
const list =
  vi.fn<(input: ListEmailIdentitiesCommand['input'], signal: AbortSignal) => Promise<ListEmailIdentitiesResponse>>();
const operation = 'ListEmailIdentities';

beforeEach(() => {
  list.mockReset();
  vi.spyOn(
    SESv2Client.prototype as {
      send: (command: ListEmailIdentitiesCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => list(command.input, abortSignal));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(result: AreaConnection['result'] = connected) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <IdentitiesPage connection={{ engineOrigin, result }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function answer(IdentityName: string, NextToken?: string): ListEmailIdentitiesResponse {
  return { EmailIdentities: [{ IdentityName }], NextToken };
}

function holdPage() {
  let resolve!: (value: ListEmailIdentitiesResponse) => void;
  const pending = new Promise<ListEmailIdentitiesResponse>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function table() {
  const wrapper = createWrapper().findTable();
  if (wrapper === null) throw new Error('Expected the email identities table.');
  return wrapper;
}

function empty() {
  const slot = table().findEmptySlot()?.getElement();
  if (slot === undefined) throw new Error('Expected the email identities table state.');
  return within(slot);
}

function sentInputs() {
  return list.mock.calls.map(([input]) => input);
}

it('loads the first page, shows the empty copy and asks for 25 without a token', async () => {
  const held = holdPage();
  list.mockReturnValueOnce(held.pending);
  open();
  expect(screen.getByText('Loading email identities')).toBeInTheDocument();
  await act(() => held.resolve({}));
  expect(await screen.findByText('No email identities')).toBeInTheDocument();
  expect(empty().getByText('Create an identity to start testing a sender.')).toBeInTheDocument();
  expect(sentInputs()).toStrictEqual([{ PageSize: 25 }]);
});

it('shows four columns and each verification and sending value independently', async () => {
  list.mockResolvedValueOnce({
    EmailIdentities: [
      {
        IdentityName: 'One+test@Example.test',
        IdentityType: 'EMAIL_ADDRESS',
        VerificationStatus: 'SUCCESS',
        SendingEnabled: false,
      },
      { IdentityName: 'example.test', IdentityType: 'DOMAIN', VerificationStatus: 'PENDING', SendingEnabled: true },
      { IdentityName: 'unknown.test' },
    ],
  });
  open();
  const first = await screen.findByRole('link', { name: 'One+test@Example.test' });
  expect(first).toHaveAttribute('href', '/aws/ses/email-identities/view/n-vOne%2Btest%40Example.test');
  expect(
    table()
      .findColumnHeaders()
      .map((header) => header.getElement().textContent),
  ).toEqual(['Identity', 'Type', 'Verification status', 'Sending enabled']);
  expect(
    [1, 2, 3].map((row) => [2, 3, 4].map((column) => table().findBodyCell(row, column)?.getElement().textContent)),
  ).toEqual([
    ['EMAIL_ADDRESS', 'SUCCESS', 'No'],
    ['DOMAIN', 'PENDING', 'Yes'],
    ['-', '-', '-'],
  ]);
});

it('follows opaque tokens in both directions, then refreshes from page one with a fresh history', async () => {
  const firstToken = '  opaque+/1= ';
  const secondToken = 'more%2F+2==';
  list
    .mockResolvedValueOnce(answer('first.test', firstToken))
    .mockResolvedValueOnce(answer('second.test', secondToken))
    .mockResolvedValueOnce(answer('third.test'))
    .mockResolvedValueOnce(answer('second changed.test', secondToken))
    .mockResolvedValueOnce(answer('first changed.test'));
  open();
  await screen.findByRole('link', { name: 'first.test' });
  expect(screen.getByRole('button', { name: 'Page 1' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Page 2' })).not.toBeInTheDocument();
  expect(screen.queryByText(/of \d+|total/i)).not.toBeInTheDocument();

  press('Next page');
  await screen.findByRole('link', { name: 'second.test' });
  press('Next page');
  await screen.findByRole('link', { name: 'third.test' });
  press('Previous page');
  await screen.findByRole('link', { name: 'second changed.test' });
  press('Refresh');
  await screen.findByRole('link', { name: 'first changed.test' });
  expect(screen.queryByRole('link', { name: 'second changed.test' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Page 2' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
  expect(sentInputs()).toStrictEqual([
    { PageSize: 25 },
    { PageSize: 25, NextToken: firstToken },
    { PageSize: 25, NextToken: secondToken },
    { PageSize: 25, NextToken: firstToken },
    { PageSize: 25 },
  ]);
});

it('distinguishes a vanished later page and offers to go back', async () => {
  list
    .mockResolvedValueOnce(answer('first.test', 'next'))
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce(answer('first.test'));
  open();
  await screen.findByRole('link', { name: 'first.test' });
  press('Next page');
  await screen.findByText('No more email identities');
  expect(empty().queryByText('No email identities')).not.toBeInTheDocument();
  fireEvent.click(empty().getByRole('button', { name: 'Previous' }));
  expect(await screen.findByRole('link', { name: 'first.test' })).toBeInTheDocument();
  expect(sentInputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25, NextToken: 'next' }, { PageSize: 25 }]);
});

it('drops the earlier rows and token when Refresh supersedes a pending page', async () => {
  const old = holdPage();
  list
    .mockResolvedValueOnce(answer('first.test', 'next'))
    .mockReturnValueOnce(old.pending)
    .mockResolvedValueOnce(answer('new.test'));
  open();
  await screen.findByRole('link', { name: 'first.test' });
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  press('Refresh');
  await screen.findByRole('link', { name: 'new.test' });
  await act(() => old.resolve(answer('old.test', 'obsolete')));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(screen.queryByRole('link', { name: 'old.test' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
});

it('reopens page one for a new target at the same engine origin while page two is still pending', async () => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const old = holdPage();
  list
    .mockResolvedValueOnce(answer('first.test', 'next'))
    .mockReturnValueOnce(old.pending)
    .mockResolvedValueOnce(answer('new-target.test'));
  const client = new QueryClient();
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  function area(generation: number, target: string) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/aws/ses/email-identities']}>
          <AreaLayout
            connection={{ engineOrigin, result: { ...connected, target } }}
            targetGeneration={generation}
            headerSelector="header"
            onPageTitle={onPageTitle}
            onContentTarget={onContentTarget}
            routeChanges={0}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }
  const view = render(area(0, 'Original'));
  await screen.findByRole('link', { name: 'first.test' });
  press('Next page');
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  view.rerender(area(1, 'Replacement'));
  await screen.findByRole('link', { name: 'new-target.test' });
  await act(() => old.resolve(answer('old-target.test', 'obsolete')));
  expect(list.mock.calls[1]?.[1].aborted).toBe(true);
  expect(sentInputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25, NextToken: 'next' }, { PageSize: 25 }]);
  expect(screen.queryByRole('link', { name: 'old-target.test' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
});

it('shows the actual error and reads again on explicit Retry', async () => {
  list
    .mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation, code: 'InvalidToken', message: 'Token no longer exists' }),
    )
    .mockResolvedValueOnce(answer('after-retry.test'));
  open();
  expect(await screen.findByText('Could not load email identities')).toBeInTheDocument();
  expect(empty().getByRole('alert')).toHaveTextContent('InvalidToken: Token no longer exists');
  expect(list).toHaveBeenCalledTimes(1);

  press('Retry');
  expect(await screen.findByRole('link', { name: 'after-retry.test' })).toBeInTheDocument();
  expect(sentInputs()).toStrictEqual([{ PageSize: 25 }, { PageSize: 25 }]);
});

const failures: {
  label: string;
  failure: RequestFailure;
  connection: AreaConnection['result'];
  text: string;
  recovery: boolean;
}[] = [
  {
    label: 'access refusal',
    failure: { kind: 'access-denied', operation, message: 'Sender reads are denied.' },
    connection: connected,
    text: 'ListEmailIdentities was refused: Sender reads are denied.',
    recovery: false,
  },
  {
    label: 'engine failure',
    failure: { kind: 'engine-did-not-answer', operation },
    connection: { kind: 'engine-unreachable', checkedAt: 0, lastEmulatorPort: undefined },
    text: `The EmuForge engine at ${engineOrigin} is not answering`,
    recovery: true,
  },
  {
    label: 'emulator failure',
    failure: { kind: 'emulator-did-not-answer', operation, message: 'Emulator did not accept the connection.' },
    connection: { kind: 'emulator-unreachable', checkedAt: 0, emulator, reason: '', message: '' },
    text: `Not answering at ${emulator.endpoint}`,
    recovery: true,
  },
];

it.each(failures)('shows $label with its recovery controls', async ({ failure, connection, text, recovery }) => {
  list.mockRejectedValueOnce(new RequestError(failure));
  open(connection);

  await screen.findByText('Could not load email identities');
  const state = empty();
  expect(state.getByRole('alert')).toHaveTextContent(text);
  if (failure.kind === 'access-denied') expect(state.getByText('Access denied')).toBeInTheDocument();
  expect(state.getByRole('button', { name: 'Retry' })).toBeEnabled();
  if (recovery) expect(state.getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
  else expect(state.queryByRole('link', { name: 'Connection status' })).not.toBeInTheDocument();
});

it('names the list operation after a 501 and leaves it unavailable', async () => {
  list.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));

  open();
  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(empty().getByText(/501 Not Implemented for ListEmailIdentities/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});
