import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { createContext, useContext } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { listVolumes, type Volume } from '../volume-api';

vi.mock('../volume-api', async (original) => ({
  ...(await original<typeof import('../volume-api')>()),
  listVolumes: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8311';
const first: Volume = {
  id: 'vol-first',
  size: 8,
  type: 'gp2',
  zone: 'us-east-1a',
  state: 'available',
  attachments: [],
};
const second: Volume = { ...first, id: 'vol-second' };
const checking: AreaConnection = { engineOrigin: endpoint, result: undefined };
const emulator = { port: 9311, endpoint: 'https://127.0.0.1:9311' };
const notStarted: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'emulator-unreachable', reason: 'not_started', message: '', checkedAt: 1, emulator },
};
// Every other way to lose the connection, with what each says.
const losses: [AreaConnection['result'], string][] = [
  [
    { kind: 'emulator-unreachable', reason: 'no_answer', message: '', checkedAt: 2, emulator },
    'Not answering at https://127.0.0.1:9311',
  ],
  [
    { kind: 'engine-unreachable', checkedAt: 3, lastEmulatorPort: 9311 },
    'The EmuForge engine at http://127.0.0.1:8311 is not answering',
  ],
  [
    { kind: 'engine-error', checkedAt: 4, status: 500, code: 'EngineBroken', message: undefined },
    'The EmuForge engine answered with an error: EngineBroken',
  ],
  [
    { kind: 'engine-error', checkedAt: 5, status: 502, code: undefined, message: undefined },
    'The EmuForge engine answered with HTTP status 502',
  ],
];
const connected: AreaConnection = { engineOrigin: endpoint, result: { kind: 'connected', checkedAt: 0, emulator } };
const signal = expect.any(AbortSignal) as AbortSignal;

const Connection = createContext(checking);

function Area() {
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={0}
      connection={useContext(Connection)}
    />
  );
}

function open(at = checking) {
  const client = new QueryClient();
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], {
    initialEntries: ['/aws/ec2/volumes'],
  });
  const tree = (connection: AreaConnection) => (
    <Connection value={connection}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(at));
  return { connect: (connection: AreaConnection) => view.rerender(tree(connection)) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function frameStatusLink() {
  return within(screen.getByRole('group', { name: 'Local emulator, not AWS' })).getByRole('link', {
    name: 'Connection status',
  });
}

function expectOutage(reason: string) {
  const content = emptySlot();
  expect(content?.findStatusIndicator()?.getElement()).toHaveTextContent(reason);
  expect(content?.getElement()).toHaveTextContent('The volume list could not be read.');
  expect(content?.findLink()?.getElement()).toHaveTextContent('Connection status');
  expect(content?.findLink()?.getElement()).toHaveAttribute('href', '/');
  expect(frameStatusLink()).toHaveAttribute('href', '/');
  expect(content?.findButton()).toBeNull();
  expect(table().findRows()).toHaveLength(0);
  expect(table().findLoadingText()).toBeNull();
  expect(screen.queryByText('No volumes')).not.toBeInTheDocument();
  const refresh = headerAction(0);
  expect(refresh.findLoadingIndicator()).toBeNull();
  expect(refresh.getElement()).toBeDisabled();
  for (const direction of ['next', 'previous'] as const) {
    expect(pageButton(direction).getElement()).toHaveAttribute('aria-disabled', 'true');
  }
  expect(headerAction(1).getElement()).toHaveAttribute('href', '/aws/ec2/volumes/create');
}

function table() {
  const wrapper = createWrapper(document.body).findTable();
  if (wrapper === null) throw new Error('Missing volume table');
  return wrapper;
}

function headerAction(index: number) {
  const action = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[index];
  if (action === undefined) throw new Error('Missing volume table header action');
  return action;
}

function emptySlot() {
  return table().findEmptySlot();
}

function volumeLink() {
  return table().findBodyCell(1, 1)?.findLink()?.getElement();
}

async function expectVolume(id: string) {
  await waitFor(() => {
    expect(volumeLink()).toHaveTextContent(id);
    expect(volumeLink()).toHaveAttribute('href', `/aws/ec2/volumes/volume/${id}`);
  });
}

function pageButton(direction: 'next' | 'previous') {
  const pagination = table().findPagination();
  if (pagination === null) throw new Error('Missing volume pagination');
  return direction === 'next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
}

function move(direction: 'next' | 'previous') {
  act(() => pageButton(direction).click());
}

function pages() {
  vi.mocked(listVolumes).mockImplementation((_endpoint, token) =>
    Promise.resolve(token === undefined ? { items: [first], next: 'next-token' } : { items: [second] }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('volume list', () => {
  it('shows loading, then an empty list with a create link', async () => {
    vi.mocked(listVolumes).mockResolvedValue({ items: [] });
    open();

    expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading volumes');
    await waitFor(() => expect(emptySlot()?.getElement()).toHaveTextContent('No volumes'));
    const create = headerAction(1).getElement();
    expect(create).toHaveAccessibleName('Create volume');
    expect(create).toHaveAttribute('href', '/aws/ec2/volumes/create');
  });

  it('uses the returned token, links the rows and goes back from the last page', async () => {
    pages();
    open();

    await expectVolume(first.id);
    const listing = table();
    const row = listing
      .findColumnHeaders()
      .map((_, index) => listing.findBodyCell(1, index + 1)?.getElement().textContent);
    expect(listing.findRows()).toHaveLength(1);
    expect(row).toEqual([first.id, 'available', '8 GiB', 'gp2', 'us-east-1a']);

    move('next');
    await expectVolume(second.id);
    expect(table().findRows()).toHaveLength(1);
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
    move('previous');
    await expectVolume(first.id);
    expect(vi.mocked(listVolumes).mock.calls.map(([, token]) => token)).toEqual([undefined, 'next-token', undefined]);
  });

  it('refreshes page one after an external change while viewing page two', async () => {
    pages();
    open();
    await expectVolume(first.id);
    move('next');
    await expectVolume(second.id);

    vi.mocked(listVolumes).mockResolvedValueOnce({ items: [{ ...first, id: 'vol-external' }] });
    const refresh = headerAction(0);
    expect(refresh.getElement()).toHaveAccessibleName('Refresh');
    act(() => refresh.click());

    await expectVolume('vol-external');
    expect(table().findRows()).toHaveLength(1);
    expect(pageButton('previous').getElement()).toHaveAttribute('aria-disabled', 'true');
    expect(listVolumes).toHaveBeenLastCalledWith(endpoint, undefined, expect.any(AbortSignal));
  });

  it('replaces a failed read with returned rows on Retry', async () => {
    vi.mocked(listVolumes)
      .mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'DescribeVolumes', code: 'InternalError' }))
      .mockResolvedValueOnce({ items: [first] });
    open();

    await waitFor(() => expect(emptySlot()?.getElement()).toHaveTextContent('InternalError'));
    const retry = emptySlot()?.findButton();
    if (retry == null) throw new Error('Missing volume read retry action');
    expect(retry.getElement()).toHaveAccessibleName('Retry');
    act(() => retry.click());
    await expectVolume(first.id);
    expect(emptySlot()).toBeNull();
  });

  it('shows the area’s not-implemented state on a 501', async () => {
    vi.mocked(listVolumes).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeVolumes' }),
    );
    open();
    await waitFor(() =>
      expect(emptySlot()?.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
    );
    expect(emptySlot()?.getElement()).toHaveTextContent('DescribeVolumes');
    expect(emptySlot()?.findButton()?.getElement()).toHaveAttribute('aria-disabled', 'true');
    expect(headerAction(0).getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => emptySlot()?.findButton()?.click());
    act(() => headerAction(0).click());
    expect(listVolumes).toHaveBeenCalledTimes(1);
  });
});

describe('volume list without a connection', () => {
  it.each<[string, AreaConnection, RequestFailure, string]>([
    [
      'access denied before the first status answer',
      checking,
      { kind: 'access-denied', operation: 'DescribeVolumes', message: 'not allowed' },
      'DescribeVolumes was refused: not allowed',
    ],
    [
      'access denied while connected',
      connected,
      { kind: 'access-denied', operation: 'DescribeVolumes', message: 'not allowed' },
      'DescribeVolumes was refused: not allowed',
    ],
    [
      'no answer before the first status answer',
      checking,
      { kind: 'emulator-did-not-answer', operation: 'DescribeVolumes', message: 'connection refused' },
      'connection refused',
    ],
    [
      'no answer while connected',
      connected,
      { kind: 'emulator-did-not-answer', operation: 'DescribeVolumes', message: 'connection refused' },
      'connection refused',
    ],
  ])('explains %s and shows the answer of a Retry', async (_name, at, failure, reason) => {
    vi.mocked(listVolumes)
      .mockRejectedValueOnce(new RequestError(failure))
      .mockResolvedValueOnce({ items: [first] });
    open(at);
    expect(table().findLoadingText()).not.toBeNull();
    await waitFor(() => expect(emptySlot()?.getElement()).toHaveTextContent(reason));
    act(() => emptySlot()?.findButton()?.click());
    await expectVolume(first.id);
  });

  it('explains a stopped emulator on direct entry, then each later state in its own words', () => {
    const { connect } = open(notStarted);
    expectOutage('Not started on port 9311');
    for (const [result, reason] of losses) {
      connect({ engineOrigin: endpoint, result });
      expectOutage(reason);
      expect(emptySlot()?.getElement()).not.toHaveTextContent('Not started');
    }
    expect(listVolumes).not.toHaveBeenCalled();
  });

  it('ends a read that is under way when the connection is lost', async () => {
    const early = deferred<Awaited<ReturnType<typeof listVolumes>>>();
    vi.mocked(listVolumes).mockReturnValueOnce(early.promise);
    const { connect } = open(connected);
    expect(table().findLoadingText()).not.toBeNull();
    connect(notStarted);
    expectOutage('Not started on port 9311');
    await act(async () => early.resolve({ items: [first] }));
    expectOutage('Not started on port 9311');
  });

  it.each([
    ['fresh rows', [{ ...first, id: 'vol-fresh' }]],
    ['no volumes', []],
  ])('drops a later page and reads page one again to show %s', async (_name, items) => {
    pages();
    const { connect } = open(connected);
    await expectVolume(first.id);
    const late = deferred<Awaited<ReturnType<typeof listVolumes>>>();
    vi.mocked(listVolumes).mockReturnValueOnce(late.promise);
    move('next');
    await waitFor(() => expect(listVolumes).toHaveBeenLastCalledWith(endpoint, 'next-token', signal));

    connect(notStarted);
    expectOutage('Not started on port 9311');
    vi.mocked(listVolumes).mockReset().mockResolvedValue({ items });
    connect(connected);
    const expectFresh = () => {
      if (items.length === 0) expect(emptySlot()?.getElement()).toHaveTextContent(/^No volumes$/);
      else expect(volumeLink()).toHaveTextContent('vol-fresh');
    };
    await waitFor(expectFresh);
    expect(listVolumes).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal);

    await act(async () => late.resolve({ items: [second], next: 'late-token' }));
    expectFresh();
    expect(screen.queryByText(second.id)).not.toBeInTheDocument();
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
  });

  it('drops the rows of a loaded later page', async () => {
    pages();
    const { connect } = open(connected);
    await expectVolume(first.id);
    move('next');
    await expectVolume(second.id);
    connect(notStarted);
    expectOutage('Not started on port 9311');
    connect(connected);
    await expectVolume(first.id);
    expect(listVolumes).toHaveBeenLastCalledWith(endpoint, undefined, signal);
  });
});
