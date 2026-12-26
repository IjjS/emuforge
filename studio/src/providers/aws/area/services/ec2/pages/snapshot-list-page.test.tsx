import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { listAvailabilityZones } from '../../../lib/ec2-availability-zones';
import { deleteSnapshot, listSnapshots, type Snapshot } from '../snapshot-api';
import { listVolumeSnapshots } from '../volume-api';

// The screens join EC2's own list in a unit of their own; until then the area is given them here.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { snapshotScreens } = await import('../snapshot-screens');
  return { SCREENS: [...SCREENS.filter((each) => !snapshotScreens.includes(each)), ...snapshotScreens] };
});

vi.mock('../snapshot-api', async (original) => ({
  ...(await original<typeof import('../snapshot-api')>()),
  createSnapshot: vi.fn(),
  deleteSnapshot: vi.fn(),
  listSnapshots: vi.fn(),
}));

vi.mock('../volume-api', async (original) => ({
  ...(await original<typeof import('../volume-api')>()),
  listVolumes: vi.fn(),
  listVolumeSnapshots: vi.fn(),
}));

vi.mock('../../../lib/ec2-availability-zones', async (original) => ({
  ...(await original<typeof import('../../../lib/ec2-availability-zones')>()),
  listAvailabilityZones: vi.fn(() => Promise.resolve(['us-east-1a'])),
}));

const endpoint = 'http://127.0.0.1:8311';
const list = '/aws/ec2/snapshots';
const signal = expect.any(AbortSignal) as AbortSignal;
const connected: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
const notStarted: AreaConnection = {
  engineOrigin: endpoint,
  result: {
    kind: 'emulator-unreachable',
    reason: 'not_started',
    message: 'The emulator is not started.',
    checkedAt: 1,
    emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' },
  },
};
const page = createWrapper(document.body);
const first: Snapshot = {
  id: 'snap-first',
  volumeId: 'vol-outside',
  state: 'pending',
  progress: '40%',
  size: 3,
  startedAt: new Date('2026-12-26T06:04:29Z'),
  description: '<b>before</b> change',
  tags: [
    { key: 'env', value: '<i>dev</i>' },
    { key: 'keep', value: '' },
  ],
};
const second: Snapshot = { id: 'snap-second', state: 'completed', tags: [] };

function Area({ connection }: { connection: AreaConnection }) {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (pathname !== visit.pathname) setVisit({ pathname, count: visit.count + 1 });
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={visit.count}
      connection={connection}
    />
  );
}

const Connection = createContext(connected);

function ConnectedArea() {
  return <Area connection={useContext(Connection)} />;
}

function open(at = connected) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <ConnectedArea /> }], { initialEntries: [list] });
  const client = new QueryClient();
  const tree = (connection: AreaConnection) => (
    <Connection value={connection}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(at));
  return { router, connect: (connection: AreaConnection) => view.rerender(tree(connection)) };
}

function deferred<T>() {
  let resolve!: (answer: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function refusal(failure: RequestFailure) {
  return new RequestError(failure);
}

function table() {
  const found = page.findTable();
  if (found === null) throw new Error('Missing snapshot table');
  return found;
}

function headerAction(name: 'Refresh' | 'Delete snapshot' | 'Create snapshot') {
  const index = ['Refresh', 'Delete snapshot', 'Create snapshot'].indexOf(name);
  const action = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[index];
  if (action === undefined) throw new Error(`Missing ${name}`);
  expect(action.getElement()).toHaveAccessibleName(name);
  return action;
}

function ids() {
  return table()
    .findRows()
    .map(
      (_, index) =>
        table()
          .findBodyCell(index + 1, 2)
          ?.getElement().textContent,
    );
}

function row(index: number) {
  return table()
    .findColumnHeaders()
    .slice(1)
    .map((_, column) =>
      table()
        .findBodyCell(index, column + 2)
        ?.getElement(),
    );
}

function pageButton(direction: 'next' | 'previous') {
  const pagination = table().findPagination();
  if (pagination === null) throw new Error('Missing pagination');
  return direction === 'next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
}

function empty() {
  return table().findEmptySlot();
}

async function expectIds(expected: string[]) {
  await waitFor(() => expect(ids()).toEqual(expected));
}

function dialog() {
  const modal = page.findModal();
  if (modal === null) throw new Error('Missing dialog');
  return modal;
}

function dialogAction(name: 'Cancel' | 'Delete snapshot' | 'Deleting snapshot') {
  const action = dialog().findFooter()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (action === undefined) throw new Error(`Missing ${name}`);
  expect(action.getElement()).toHaveTextContent(name);
  return action;
}

const typed = () => dialog().findContent().findInput();
const type = (value: string) => act(() => typed()?.setInputValue(value));

async function askToDelete(id: string) {
  await waitFor(() => expect(ids()).toContain(id));
  act(() =>
    table()
      .findRowSelectionArea(ids().indexOf(id) + 1)
      ?.click(),
  );
  act(() => headerAction('Delete snapshot').click());
  await waitFor(() => expect(dialog().findHeader().getElement()).toHaveTextContent('Delete snapshot?'));
}

function successText() {
  return page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;
}

/** The snapshots the chooser on "Create volume" offers when it is opened now. */
async function offeredSnapshots(router: ReturnType<typeof open>['router']) {
  await act(() => router.navigate('/aws/ec2/volumes/create'));
  const chooser = await waitFor(() => {
    const found = page
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent === 'Snapshot - optional')
      ?.findControl()
      ?.findSelect();
    if (found == null) throw new Error('Missing snapshot chooser');
    return found;
  });
  const reads = vi.mocked(listVolumeSnapshots).mock.calls.length;
  act(() => chooser.openDropdown());
  await waitFor(() => expect(vi.mocked(listVolumeSnapshots).mock.calls.length).toBeGreaterThan(reads));
  await waitFor(() => expect(chooser.findDropdown().findOptions().length).toBeGreaterThan(1));
  const values = chooser
    .findDropdown()
    .findOptions()
    .map((option) => option.findLabel().getElement().textContent);
  act(() => chooser.closeDropdown());
  return values;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(listAvailabilityZones).mockResolvedValue(['us-east-1a']);
  vi.mocked(listSnapshots).mockResolvedValue({ items: [first, second] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('snapshot list', () => {
  it('reads own snapshots, saying it loads and then that there are none', async () => {
    const read = deferred<Awaited<ReturnType<typeof listSnapshots>>>();
    vi.mocked(listSnapshots).mockReturnValueOnce(read.promise);
    open();
    await waitFor(() => expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading snapshots…'));
    expect(table().findHeaderSlot()?.getElement()).toHaveTextContent('Only your snapshots are shown.');
    expect(listSnapshots).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal);
    await act(async () => read.resolve({ items: [] }));
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('No snapshots found.'));
    expect(headerAction('Create snapshot').getElement()).toHaveAttribute('href', `${list}/create`);
  });

  it('shows what was returned for a snapshot made outside, as text, with its progress only when given', async () => {
    open();
    await expectIds([first.id, second.id]);
    const [id, state, volume, size, started, description, tags] = row(1);
    expect(id).toHaveTextContent('snap-first');
    expect(state).toHaveTextContent(/^pending\s*40%$/);
    expect(volume).toHaveTextContent('vol-outside');
    expect(size).toHaveTextContent('3 GiB');
    expect(started).toHaveTextContent('December 26, 2026');
    expect(description?.textContent).toBe('<b>before</b> change');
    expect(tags).toHaveTextContent('env = <i>dev</i>');
    expect(tags).toHaveTextContent('keep');
    expect(row(2).map((cell) => cell?.textContent)).toEqual(['snap-second', 'completed', '-', '-', '-', '-', '-']);
  });

  it('follows the token from a short page, ends without one and goes back to the earlier page', async () => {
    vi.mocked(listSnapshots).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === undefined ? { items: [first], next: 'page-two' } : { items: [second] }),
    );
    open();
    await expectIds([first.id]);
    act(() => pageButton('next').click());
    await expectIds([second.id]);
    expect(listSnapshots).toHaveBeenLastCalledWith(endpoint, 'page-two', signal);
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => pageButton('previous').click());
    await expectIds([first.id]);
    expect(listSnapshots).toHaveBeenLastCalledWith(endpoint, undefined, signal);
  });

  it('shows the state a refresh returns, on the page it was asked on', async () => {
    let answered: Snapshot = { ...second, state: 'pending', progress: '10%' };
    vi.mocked(listSnapshots).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === undefined ? { items: [first], next: 'page-two' } : { items: [answered] }),
    );
    open();
    await expectIds([first.id]);
    act(() => pageButton('next').click());
    await waitFor(() => expect(row(1)[1]).toHaveTextContent(/^pending\s*10%$/));
    answered = { ...second, state: 'completed', progress: '100%' };
    act(() => headerAction('Refresh').click());
    await waitFor(() => expect(row(1)[1]).toHaveTextContent(/^completed\s*100%$/));
    expect(listSnapshots).toHaveBeenLastCalledWith(endpoint, 'page-two', signal);
  });

  it('drops a selection the page no longer shows', async () => {
    vi.mocked(listSnapshots).mockImplementation((_endpoint, token) =>
      Promise.resolve(token === undefined ? { items: [first], next: 'page-two' } : { items: [second] }),
    );
    open();
    await expectIds([first.id]);
    act(() => table().findRowSelectionArea(1)?.click());
    expect(headerAction('Delete snapshot').getElement()).not.toHaveAttribute('aria-disabled');
    act(() => pageButton('next').click());
    await expectIds([second.id]);
    expect(headerAction('Delete snapshot').getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => pageButton('previous').click());
    await expectIds([first.id]);
    expect(headerAction('Delete snapshot').getElement()).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the newer list when an earlier read answers late', async () => {
    const early = deferred<Awaited<ReturnType<typeof listSnapshots>>>();
    vi.mocked(listSnapshots)
      .mockReturnValueOnce(early.promise)
      .mockResolvedValueOnce({ items: [second] });
    const { connect } = open();
    await waitFor(() => expect(listSnapshots).toHaveBeenCalledTimes(1));
    connect({ engineOrigin: endpoint, result: { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: 9311 } });
    connect(connected);
    await expectIds([second.id]);
    await act(async () => early.resolve({ items: [first] }));
    expect(ids()).toEqual([second.id]);
  });

  it('says the emulator is not started, with Retry and Connection status, and reads by itself once connected', async () => {
    vi.mocked(listSnapshots).mockRejectedValue(
      refusal({ kind: 'emulator-did-not-answer', operation: 'DescribeSnapshots', message: '' }),
    );
    const { connect } = open(notStarted);
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('Not started on port 9311'));
    expect(empty()?.getElement()).toHaveTextContent('The snapshot list could not be read.');
    expect(empty()?.findLink()?.getElement()).toHaveTextContent('Connection status');
    expect(empty()?.findLink()?.getElement()).toHaveAttribute('href', '/');
    expect(table().findLoadingText()).toBeNull();
    act(() => empty()?.findButton()?.click());
    await waitFor(() => expect(listSnapshots).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    vi.mocked(listSnapshots).mockResolvedValue({ items: [second] });
    connect(connected);
    await expectIds([second.id]);
  });

  it('reads a list shown before the connection was lost again once connected again', async () => {
    const { connect } = open();
    await expectIds([first.id, second.id]);
    connect(notStarted);
    expect(ids()).toEqual([first.id, second.id]);
    vi.mocked(listSnapshots).mockResolvedValue({ items: [] });
    connect(connected);
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('No snapshots found.'));
  });

  it.each<[string, RequestFailure, string[]]>([
    [
      'a refusal',
      { kind: 'other', operation: 'DescribeSnapshots', code: 'InternalError', message: '<b>broken</b>' },
      ['Could not load snapshots.', 'InternalError: <b>broken</b>'],
    ],
    [
      'an access refusal',
      { kind: 'access-denied', operation: 'DescribeSnapshots', message: 'not allowed' },
      ['Access denied', 'DescribeSnapshots was refused: not allowed'],
    ],
    [
      'a silent engine',
      { kind: 'engine-did-not-answer', operation: 'DescribeSnapshots' },
      [`The EmuForge engine at ${endpoint} did not answer`],
    ],
    [
      'a silent emulator',
      { kind: 'emulator-did-not-answer', operation: 'DescribeSnapshots', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
    ],
  ])('says what stopped the read after %s and shows the snapshots on Retry', async (_name, failure, texts) => {
    vi.mocked(listSnapshots).mockRejectedValueOnce(refusal(failure));
    open();
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    for (const text of texts) expect(empty()?.getElement()).toHaveTextContent(text);
    expect(headerAction('Refresh').isDisabled()).toBe(false);
    act(() => empty()?.findButton()?.click());
    await expectIds([first.id, second.id]);
  });

  /** Every control that would read the list again is unavailable and, pressed, sends nothing. */
  function expectNoMoreReads() {
    const reads = vi.mocked(listSnapshots).mock.calls.length;
    expect(empty()?.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator');
    expect(empty()?.getElement()).toHaveTextContent(
      'The emulator answered 501 Not Implemented for DescribeSnapshots, so Studio cannot show the snapshot list.',
    );
    const retry = empty()?.findButton();
    expect(retry?.getElement()).toHaveTextContent('Retry');
    for (const button of [retry, headerAction('Refresh')]) {
      expect(button?.isDisabled()).toBe(true);
      act(() => button?.focus());
      expect(button?.findDisabledReason()?.getElement()).toHaveTextContent('501 Not Implemented for DescribeSnapshots');
      act(() => button?.click());
    }
    for (const direction of ['previous', 'next'] as const) {
      expect(pageButton(direction).getElement()).toHaveAttribute('aria-disabled', 'true');
      act(() => pageButton(direction).click());
    }
    expect(listSnapshots).toHaveBeenCalledTimes(reads);
  }

  it('names DescribeSnapshots answered 501 and makes Refresh, Retry and the pages unavailable', async () => {
    vi.mocked(listSnapshots).mockRejectedValue(refusal({ kind: 'not-implemented', operation: 'DescribeSnapshots' }));
    open();
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    expectNoMoreReads();
    expect(listSnapshots).toHaveBeenCalledOnce();
    expect(headerAction('Create snapshot').isDisabled()).toBe(false);
  });

  it('does the same when a further page is answered 501', async () => {
    vi.mocked(listSnapshots)
      .mockResolvedValueOnce({ items: [first], next: 'page-two' })
      .mockRejectedValue(refusal({ kind: 'not-implemented', operation: 'DescribeSnapshots' }));
    open();
    await expectIds([first.id]);
    act(() => pageButton('next').click());
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    expectNoMoreReads();
    expect(listSnapshots).toHaveBeenCalledTimes(2);
  });

  it('does not read a 501 again when the connection is first known, but does after a lost one', async () => {
    vi.mocked(listSnapshots).mockRejectedValue(refusal({ kind: 'not-implemented', operation: 'DescribeSnapshots' }));
    const { connect } = open({ engineOrigin: endpoint, result: undefined });
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    connect(connected);
    expectNoMoreReads();
    expect(listSnapshots).toHaveBeenCalledOnce();
    vi.mocked(listSnapshots).mockResolvedValue({ items: [second] });
    connect(notStarted);
    expect(listSnapshots).toHaveBeenCalledOnce();
    connect(connected);
    await expectIds([second.id]);
    expect(headerAction('Refresh').isDisabled()).toBe(false);
  });
});

describe('delete snapshot', () => {
  it('sends nothing until the whole ID is typed, and nothing when cancelled', async () => {
    open();
    await askToDelete(first.id);
    for (const value of ['', 'snap-fir', 'SNAP-FIRST', second.id]) {
      type(value);
      expect(dialogAction('Delete snapshot').getElement()).toBeDisabled();
      act(() => dialogAction('Delete snapshot').click());
    }
    type(first.id);
    expect(dialogAction('Delete snapshot').getElement()).toBeEnabled();
    act(() => dialogAction('Cancel').click());
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(deleteSnapshot).not.toHaveBeenCalled();
    expect(ids()).toEqual([first.id, second.id]);
  });

  it('names the description, size and source volume of the snapshot, only those returned', async () => {
    open();
    await askToDelete(first.id);
    const content = () => dialog().findContent().getElement();
    expect(content()).toHaveTextContent('snap-first is deleted from the local emulator. This cannot be undone.');
    expect(content()).toHaveTextContent('Description: <b>before</b> change');
    expect(content()).toHaveTextContent('Size: 3 GiB');
    expect(content()).toHaveTextContent('Source volume ID: vol-outside');
    act(() => dialogAction('Cancel').click());
    await waitFor(() => expect(page.findModal()).toBeNull());
    await askToDelete(second.id);
    for (const label of ['Description', 'Size', 'Source volume ID']) {
      expect(content()).not.toHaveTextContent(label);
    }
  });

  it.each(['at once', 'after the result is shown'])(
    'deletes by ID once, and keeps the result when the list answers %s',
    async (timing) => {
      const write = deferred<undefined>();
      const reread = deferred<Awaited<ReturnType<typeof listSnapshots>>>();
      vi.mocked(deleteSnapshot).mockReturnValueOnce(write.promise);
      vi.mocked(listSnapshots)
        .mockResolvedValueOnce({ items: [first, second] })
        .mockReturnValueOnce(reread.promise);
      if (timing === 'at once') reread.resolve({ items: [second] });
      open();
      await askToDelete(first.id);
      type(first.id);
      act(() => dialogAction('Delete snapshot').click());
      expect(dialogAction('Deleting snapshot').getElement()).toBeDisabled();
      expect(dialogAction('Cancel').getElement()).toBeDisabled();
      act(() => dialogAction('Deleting snapshot').click());
      expect(successText()).toBeUndefined();
      expect(ids()).toEqual([first.id, second.id]);

      await act(async () => write.resolve(undefined));
      await waitFor(() => expect(successText()).toBe(`Deleted snapshot ${first.id}.`));
      await act(async () => reread.resolve({ items: [second] }));
      await expectIds([second.id]);
      expect(page.findModal()).toBeNull();
      expect(successText()).toBe(`Deleted snapshot ${first.id}.`);
      expect(deleteSnapshot).toHaveBeenCalledExactlyOnceWith(endpoint, first.id, signal);
    },
  );

  it('no longer offers the snapshot in the chooser on Create volume', async () => {
    let held = [first, second];
    vi.mocked(listSnapshots).mockImplementation(() => Promise.resolve({ items: held }));
    vi.mocked(listVolumeSnapshots).mockImplementation(() => Promise.resolve({ items: held }));
    vi.mocked(deleteSnapshot).mockImplementation((_endpoint, id) => {
      held = held.filter((snapshot) => snapshot.id !== id);
      return Promise.resolve();
    });
    const { router } = open();
    expect(await offeredSnapshots(router)).toEqual(['No snapshot', first.id, second.id]);
    await act(() => router.navigate(list));
    await askToDelete(first.id);
    type(first.id);
    act(() => dialogAction('Delete snapshot').click());
    await expectIds([second.id]);
    expect(await offeredSnapshots(router)).toEqual(['No snapshot', second.id]);
  });

  it.each<[string, RequestFailure, string[]]>([
    [
      'the snapshot is in use',
      { kind: 'other', operation: 'DeleteSnapshot', code: 'InvalidSnapshot.InUse', message: 'in use by <b>ami-1</b>' },
      ['Delete snapshot failed', 'InvalidSnapshot.InUse: in use by <b>ami-1</b>'],
    ],
    [
      'access is refused',
      { kind: 'access-denied', operation: 'DeleteSnapshot', message: 'not allowed' },
      ['Access denied', 'DeleteSnapshot was refused: not allowed'],
    ],
    [
      'the engine is silent',
      { kind: 'engine-did-not-answer', operation: 'DeleteSnapshot' },
      [`The EmuForge engine at ${endpoint} did not answer`],
    ],
    [
      'the emulator is silent',
      { kind: 'emulator-did-not-answer', operation: 'DeleteSnapshot', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
    ],
  ])('keeps the dialog, the typed ID and the snapshot when %s', async (_name, failure, texts) => {
    vi.mocked(deleteSnapshot).mockRejectedValueOnce(refusal(failure));
    open();
    await askToDelete(first.id);
    type(first.id);
    act(() => dialogAction('Delete snapshot').click());
    for (const text of texts) {
      await waitFor(() => expect(dialog().findContent().getElement()).toHaveTextContent(text));
    }
    expect(typed()?.getInputValue()).toBe(first.id);
    expect(dialogAction('Delete snapshot').getElement()).toBeEnabled();
    expect(ids()).toEqual([first.id, second.id]);
    expect(deleteSnapshot).toHaveBeenCalledTimes(1);
    expect(successText()).toBeUndefined();
  });

  it('names DeleteSnapshot and makes the action unavailable on a 501', async () => {
    vi.mocked(deleteSnapshot).mockRejectedValueOnce(refusal({ kind: 'not-implemented', operation: 'DeleteSnapshot' }));
    open();
    await askToDelete(first.id);
    type(first.id);
    act(() => dialogAction('Delete snapshot').click());
    await waitFor(() =>
      expect(page.findFlashbar()?.findItemsByType('info')[0]?.getElement()).toHaveTextContent(
        '501 Not Implemented for DeleteSnapshot',
      ),
    );
    expect(page.findModal()).toBeNull();
    expect(ids()).toEqual([first.id, second.id]);
    expect(headerAction('Delete snapshot').getElement()).toHaveAttribute('aria-disabled', 'true');
  });
});
