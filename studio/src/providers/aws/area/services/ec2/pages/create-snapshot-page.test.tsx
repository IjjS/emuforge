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
import { createSnapshot, listSnapshots, type NewSnapshot } from '../snapshot-api';
import { listVolumes, listVolumeSnapshots, type Volume } from '../volume-api';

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
const id = 'snap-created';
const near: Volume = { id: 'vol-near', size: 3, state: 'available', zone: 'us-east-1a', attachments: [] };
const far: Volume = { id: 'vol-far', size: 8, state: 'in-use', zone: 'us-east-1b', attachments: [] };
const longDescription = 'before the change '.repeat(20).trim();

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

function openWith(first: AreaConnection) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <ConnectedArea /> }], {
    initialEntries: [`${list}/create`],
  });
  const client = new QueryClient();
  const tree = (connection: AreaConnection) => (
    <Connection value={connection}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(first));
  return { router, connect: (connection: AreaConnection) => view.rerender(tree(connection)) };
}

const open = () => openWith(connected).router;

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

function field(label: string, index = 0) {
  const found = page.findAllFormFields().filter((each) => each.findLabel()?.getElement().textContent === label)[index];
  if (found === undefined) throw new Error(`Missing ${label} field`);
  return found;
}

function volumes() {
  const select = field('Volume').findControl()?.findSelect();
  if (select == null) throw new Error('Missing volume chooser');
  return select;
}

function description() {
  const textarea = field('Description - optional').findControl()?.findTextarea();
  if (textarea == null) throw new Error('Missing description');
  return textarea;
}

async function openVolumes(...expected: string[]) {
  act(() => volumes().openDropdown());
  for (const each of expected) {
    await waitFor(() => expect(volumes().findDropdown().findOptionByValue(each)).not.toBeNull());
  }
}

/** Waits for options of the dropdown already open. */
async function shownVolume(expected: string) {
  await waitFor(() => expect(volumes().findDropdown().findOptionByValue(expected)).not.toBeNull());
}

const loadMore = () => volumes().findDropdownFooter()?.findButton() ?? null;

const closeVolumes = () =>
  act(async () => {
    volumes().closeDropdown();
    await Promise.resolve();
  });

async function chooseNear() {
  await openVolumes(near.id);
  act(() => volumes().selectOptionByValue(near.id));
}

const describeIt = (value: string) => act(() => description().setTextareaValue(value));

function tagInput(label: 'Key' | 'Value - optional', index: number) {
  const input = field(label, index).findControl()?.findInput();
  if (input == null) throw new Error(`Missing ${label}`);
  return input;
}

function addTag(index: number, key: string, value: string) {
  act(() => page.findAttributeEditor()?.findAddButton().click());
  act(() => tagInput('Key', index).setInputValue(key));
  act(() => tagInput('Value - optional', index).setInputValue(value));
}

function action(name: 'Cancel' | 'Create snapshot') {
  const button = page.findForm()?.findActions()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (button === undefined) throw new Error(`Missing ${name}`);
  expect(button.getElement()).toHaveAccessibleName(name);
  return button;
}

const submit = () => act(() => action('Create snapshot').click());
const cancel = () => act(() => action('Cancel').click());

async function answerDiscard(answer: 'Keep editing' | 'Discard') {
  await waitFor(() =>
    expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
  );
  const button = page.findModal()?.findFooter()?.findAllButtons()[answer === 'Discard' ? 1 : 0];
  expect(button?.getElement()).toHaveTextContent(answer);
  act(() => button?.click());
}

function failureAlert() {
  return page.findForm()?.findContent()?.findAlert();
}

function listedIds() {
  const table = page.findTable();
  return table?.findRows().map((_, index) => table.findBodyCell(index + 1, 2)?.getElement().textContent);
}

function successText() {
  return page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;
}

/** The snapshots the chooser on "Create volume" offers when it is opened now. */
async function offeredSnapshots(router: ReturnType<typeof open>) {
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
  vi.mocked(listVolumes).mockImplementation((_endpoint, token) =>
    Promise.resolve(token === undefined ? { items: [near], next: 'page-two' } : { items: [far] }),
  );
  vi.mocked(listSnapshots).mockResolvedValue({ items: [{ id, state: 'pending', tags: [] }] });
  vi.mocked(createSnapshot).mockResolvedValue(id);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const LACKING = 'The emulator answered 501 Not Implemented for DescribeVolumes';
const lacking = () => refusal({ kind: 'not-implemented', operation: 'DescribeVolumes' });

/** The form's own content, without the emulator line, which has a link and a status of its own. */
function formContent() {
  const content = page.findForm()?.findContent();
  if (content == null) throw new Error('Missing form');
  return content;
}

/** The states the form shows outside the list of volumes. */
const formStates = () =>
  formContent()
    .findAllStatusIndicators()
    .map((each) => each.getElement())
    .filter((each) => !volumes().getElement().contains(each) && !volumes().findDropdown().getElement().contains(each))
    .map((each) => each.textContent);

const formButton = (name: string) =>
  formContent()
    .findAllButtons()
    .find((each) => each.findTextRegion()?.getElement().textContent === name);

const statusLink = () =>
  formContent()
    .findAllLinks()
    .find((each) => each.getElement().textContent === 'Connection status');

/** Opens the list of volumes twice more: it says why it is unavailable, offers no Retry and asks nothing. */
async function expectNoMoreVolumeReads(reads: number) {
  for (let opening = 0; opening < 2; opening += 1) {
    await closeVolumes();
    act(() => volumes().openDropdown());
    await waitFor(() => expect(volumes().findDropdown().findFooterRegion()).not.toBeNull());
    expect(volumes().findErrorRecoveryButton()).toBeNull();
  }
  expect(listVolumes).toHaveBeenCalledTimes(reads);
}

describe('volume choice', () => {
  it('reads volumes when opened, says when it loads, describes each and follows the token to a further page', async () => {
    const read = deferred<Awaited<ReturnType<typeof listVolumes>>>();
    vi.mocked(listVolumes).mockReturnValueOnce(read.promise);
    open();
    await waitFor(() => expect(volumes().findTrigger().getElement()).toHaveTextContent('Choose a volume'));
    expect(listVolumes).not.toHaveBeenCalled();
    act(() => volumes().openDropdown());
    await waitFor(() => expect(volumes().findStatusIndicator()?.getElement()).toHaveTextContent('Loading volumes'));
    expect(listVolumes).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal);
    await act(async () => read.resolve({ items: [near], next: 'page-two' }));
    await shownVolume(near.id);
    expect(volumes().findDropdown().findOptionByValue(near.id)?.getElement()).toHaveTextContent(
      '3 GiB · available · us-east-1a',
    );
    expect(loadMore()?.getElement()).toHaveTextContent('Load more');
    act(() => loadMore()?.click());
    await shownVolume(far.id);
    expect(listVolumes).toHaveBeenLastCalledWith(endpoint, 'page-two', signal);
    expect(volumes().findDropdown().findOptionByValue(far.id)?.getElement()).toHaveTextContent(
      '8 GiB · in-use · us-east-1b',
    );
    expect(loadMore()).toBeNull();
    act(() => volumes().selectOptionByValue(far.id));
    submit();
    await waitFor(() => expect(createSnapshot).toHaveBeenCalledWith(endpoint, { volumeId: far.id }, signal));
  });

  it('tells attached volumes alike in all else apart by instance and device, in the list and once chosen', async () => {
    const alike = { size: 8, state: 'in-use', zone: 'us-east-1a' };
    vi.mocked(listVolumes).mockResolvedValue({
      items: [
        { ...alike, id: 'vol-1', attachments: [{ instanceId: 'i-web', device: '/dev/xvda', state: 'attached' }] },
        { ...alike, id: 'vol-2', attachments: [{ instanceId: 'i-db', device: '/dev/xvda', state: 'attached' }] },
      ],
    });
    open();
    await waitFor(volumes);
    await openVolumes('vol-1', 'vol-2');
    const tags = (each: string) =>
      volumes()
        .findDropdown()
        .findOptionByValue(each)
        ?.findTags()
        ?.map((tag) => tag.getElement().textContent);
    expect(tags('vol-1')).toEqual(['i-web /dev/xvda']);
    expect(tags('vol-2')).toEqual(['i-db /dev/xvda']);
    act(() => volumes().selectOptionByValue('vol-2'));
    expect(volumes().findTrigger().getElement()).toHaveTextContent('i-db /dev/xvda');
  });

  it('says there are no volumes, and offers one made outside on the next opening', async () => {
    vi.mocked(listVolumes).mockResolvedValueOnce({ items: [] });
    open();
    await waitFor(volumes);
    act(() => volumes().openDropdown());
    await waitFor(() => expect(volumes().findDropdown().getElement()).toHaveTextContent('No volumes found.'));
    act(() => volumes().closeDropdown());
    await openVolumes(near.id);
  });

  it.each<[string, RequestFailure, string]>([
    [
      'a refusal',
      { kind: 'other', operation: 'DescribeVolumes', code: 'InternalError', message: '<b>broken</b>' },
      'InternalError: <b>broken</b>',
    ],
    [
      'an access refusal',
      { kind: 'access-denied', operation: 'DescribeVolumes', message: 'not allowed' },
      'Access denied. DescribeVolumes was refused: not allowed',
    ],
    [
      'a silent engine',
      { kind: 'engine-did-not-answer', operation: 'DescribeVolumes' },
      `The EmuForge engine at ${endpoint} did not answer`,
    ],
    [
      'a silent emulator',
      { kind: 'emulator-did-not-answer', operation: 'DescribeVolumes', message: 'timed out' },
      'The emulator did not answer',
    ],
  ])('shows the reason of %s and reads again on Retry', async (_name, failure, text) => {
    vi.mocked(listVolumes).mockRejectedValueOnce(refusal(failure));
    open();
    await waitFor(volumes);
    act(() => volumes().openDropdown());
    await waitFor(() => expect(volumes().findStatusIndicator()?.getElement()).toHaveTextContent(text));
    act(() => volumes().findErrorRecoveryButton()?.click());
    await shownVolume(near.id);
  });

  it('names DescribeVolumes answered 501, keeps the draft and reads no more, without a second state', async () => {
    open();
    await waitFor(volumes);
    await chooseNear();
    describeIt('before change');
    await closeVolumes();
    vi.mocked(listVolumes).mockRejectedValue(lacking());
    act(() => volumes().openDropdown());
    await waitFor(() => expect(formStates()).toEqual(['Not implemented by the emulator']));
    expect(field('Volume').getElement()).toHaveTextContent(`${LACKING}, so Studio cannot show the volumes.`);
    const reads = vi.mocked(listVolumes).mock.calls.length;
    await expectNoMoreVolumeReads(reads);
    expect(formButton('Retry')).toBeUndefined();
    expect(volumes().findTrigger().getElement()).toHaveTextContent(near.id);
    expect(description().getTextareaValue()).toBe('before change');
    submit();
    await waitFor(() => expect(listedIds()).toEqual([id]));
    expect(createSnapshot).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { volumeId: near.id, description: 'before change' },
      signal,
    );
  });

  it('keeps the volumes read before a further page is answered 501, with no Load more or Retry', async () => {
    vi.mocked(listVolumes)
      .mockResolvedValueOnce({ items: [near], next: 'page-two' })
      .mockRejectedValue(lacking());
    open();
    await waitFor(volumes);
    await openVolumes(near.id);
    act(() => loadMore()?.click());
    await waitFor(() => expect(formStates()).toEqual(['Not implemented by the emulator']));
    await shownVolume(near.id);
    expect(loadMore()).toBeNull();
    await expectNoMoreVolumeReads(2);
    await shownVolume(near.id);
  });
});

describe('while the emulator is not started', () => {
  const silent = () => refusal({ kind: 'emulator-did-not-answer', operation: 'DescribeVolumes', message: '' });
  const unread = () =>
    formContent()
      .findAllBoxes()
      .find((each) => each.getElement().textContent === 'The volume list could not be read.')
      ?.getElement();

  it('says the volumes could not be read, with Retry and Connection status, and what was entered stays', async () => {
    vi.mocked(listVolumes).mockRejectedValue(silent());
    openWith(notStarted);
    await waitFor(volumes);
    describeIt('before change');
    act(() => volumes().openDropdown());
    await waitFor(() => expect(unread()).toBeDefined());
    expect(unread()).toBeVisible();
    expect(volumes().findStatusIndicator()?.getElement()).toHaveTextContent('Not started on port 9311');
    act(() => volumes().closeDropdown());
    expect(unread()).toBeVisible();
    expect(formStates()).toEqual(['Not started on port 9311']);
    expect(statusLink()?.getElement()).toHaveAttribute('href', '/');

    const reads = vi.mocked(listVolumes).mock.calls.length;
    act(() => formButton('Retry')?.click());
    await waitFor(() => expect(listVolumes).toHaveBeenCalledTimes(reads + 1));
    await waitFor(() => expect(formButton('Retry')?.getElement()).not.toHaveAttribute('aria-disabled'));
    expect(unread()).toBeVisible();

    vi.mocked(listVolumes).mockResolvedValue({ items: [near] });
    act(() => formButton('Retry')?.click());
    await waitFor(() => expect(unread()).toBeUndefined());
    await openVolumes(near.id);
    expect(description().getTextareaValue()).toBe('before change');
    expect(createSnapshot).not.toHaveBeenCalled();
  });

  it('reads an open list of volumes again by itself once connected again', async () => {
    vi.mocked(listVolumes).mockRejectedValue(silent());
    const { connect } = openWith(notStarted);
    await waitFor(volumes);
    act(() => volumes().openDropdown());
    await waitFor(() => expect(unread()).toBeDefined());
    vi.mocked(listVolumes).mockResolvedValue({ items: [near] });
    connect(connected);
    await shownVolume(near.id);
    expect(unread()).toBeUndefined();
  });

  it('makes the form’s Retry and the field unavailable once that Retry is answered 501, until reconnected', async () => {
    const { connect } = openWith(connected);
    await waitFor(volumes);
    await chooseNear();
    describeIt('before change');
    await closeVolumes();
    connect(notStarted);
    vi.mocked(listVolumes).mockRejectedValue(silent());
    act(() => volumes().openDropdown());
    await waitFor(() => expect(unread()).toBeDefined());
    await closeVolumes();

    vi.mocked(listVolumes).mockRejectedValue(lacking());
    act(() => formButton('Retry')?.click());
    await waitFor(() => expect(formStates()).toEqual(['Not implemented by the emulator']));
    expect(formContent().getElement()).toHaveTextContent(`${LACKING}, so Studio cannot show the volume list.`);
    expect(statusLink()).toBeUndefined();
    const reads = vi.mocked(listVolumes).mock.calls.length;
    await waitFor(() => expect(formButton('Retry')?.isDisabled()).toBe(true));
    act(() => formButton('Retry')?.focus());
    expect(formButton('Retry')?.findDisabledReason()?.getElement()).toHaveTextContent(`${LACKING}.`);
    act(() => formButton('Retry')?.click());
    act(() => volumes().openDropdown());
    await waitFor(() => expect(volumes().findDropdown().getElement()).toHaveTextContent(`${LACKING}.`));
    await expectNoMoreVolumeReads(reads);
    expect(formStates()).toEqual(['Not implemented by the emulator']);
    expect(volumes().findTrigger().getElement()).toHaveTextContent(near.id);
    expect(description().getTextareaValue()).toBe('before change');

    await closeVolumes();
    vi.mocked(listVolumes).mockResolvedValue({ items: [near, far] });
    connect(connected);
    expect(formStates()).toEqual([]);
    await openVolumes(far.id);
    expect(listVolumes).toHaveBeenCalledTimes(reads + 1);
    expect(volumes().findTrigger().getElement()).toHaveTextContent(near.id);
    expect(description().getTextareaValue()).toBe('before change');
  });

  it('keeps the volume, the description and the tags through a lost connection, and sends them after it', async () => {
    const { connect } = openWith(connected);
    await waitFor(volumes);
    await chooseNear();
    describeIt('before change');
    addTag(0, 'env', 'dev');
    connect(notStarted);
    vi.mocked(createSnapshot).mockRejectedValueOnce(
      refusal({ kind: 'emulator-did-not-answer', operation: 'CreateSnapshot', message: 'timed out' }),
    );
    submit();
    await waitFor(() => expect(failureAlert()?.getElement()).toHaveTextContent('The emulator did not answer'));
    connect(connected);
    submit();
    await waitFor(() => expect(listedIds()).toEqual([id]));
    expect(createSnapshot).toHaveBeenLastCalledWith(
      endpoint,
      { volumeId: near.id, description: 'before change', tags: [{ key: 'env', value: 'dev' }] },
      signal,
    );
  });
});

describe('create snapshot', () => {
  it.each<[string, () => void, Omit<NewSnapshot, 'volumeId'>]>([
    ['the volume alone', () => undefined, {}],
    ['a long description', () => describeIt(longDescription), { description: longDescription }],
    [
      'snapshot tags in order',
      () => {
        addTag(0, 'keep', '');
        addTag(1, 'env', 'dev');
      },
      {
        tags: [
          { key: 'keep', value: '' },
          { key: 'env', value: 'dev' },
        ],
      },
    ],
    [
      'a description and snapshot tags',
      () => {
        describeIt('before change');
        addTag(0, 'env', 'dev');
      },
      { description: 'before change', tags: [{ key: 'env', value: 'dev' }] },
    ],
  ])('sends %s', async (_name, fill, sent) => {
    expect(longDescription.length).toBeGreaterThan(255);
    open();
    await waitFor(volumes);
    await chooseNear();
    fill();
    submit();
    await waitFor(() => expect(listedIds()).toEqual([id]));
    expect(createSnapshot).toHaveBeenCalledExactlyOnceWith(endpoint, { volumeId: near.id, ...sent }, signal);
  });

  it('needs a volume and valid tags before it sends', async () => {
    open();
    await waitFor(volumes);
    submit();
    expect(field('Volume').findError()?.getElement()).toHaveTextContent('Choose a volume.');
    expect(volumes().findTrigger().getElement()).toHaveFocus();
    await chooseNear();
    expect(field('Volume').findError()).toBeNull();
    addTag(0, 'env', 'dev');
    addTag(1, 'env', 'test');
    submit();
    expect(field('Key', 1).findError()?.getElement()).toHaveTextContent('This key is already used.');
    act(() => tagInput('Key', 1).setInputValue('aws:x'));
    submit();
    expect(field('Key', 1).findError()?.getElement()).toHaveTextContent('A key cannot begin with “aws:”.');
    act(() => tagInput('Key', 1).setInputValue(''));
    submit();
    expect(field('Key', 1).findError()?.getElement()).toHaveTextContent('Enter a key.');
    expect(createSnapshot).not.toHaveBeenCalled();
  });

  it.each(['at once', 'after the result is shown'])(
    'sends once and shows the new snapshot with its result when the list answers %s',
    async (timing) => {
      const write = deferred<string>();
      const read = deferred<Awaited<ReturnType<typeof listSnapshots>>>();
      const answer = { items: [{ id, state: 'pending', tags: [] }] };
      vi.mocked(createSnapshot).mockReturnValueOnce(write.promise);
      vi.mocked(listSnapshots).mockReturnValue(read.promise);
      if (timing === 'at once') read.resolve(answer);
      const router = open();
      await waitFor(volumes);
      await chooseNear();
      submit();
      expect(action('Cancel').getElement()).toBeDisabled();
      submit();
      cancel();
      expect(router.state.location.pathname).toBe(`${list}/create`);
      expect(successText()).toBeUndefined();

      await act(async () => write.resolve(id));
      await waitFor(() => expect(successText()).toBe(`Created snapshot ${id}.`));
      await act(async () => read.resolve(answer));
      await waitFor(() => expect(listedIds()).toEqual([id]));
      expect(router.state.location.pathname).toBe(list);
      expect(successText()).toBe(`Created snapshot ${id}.`);
      expect(createSnapshot).toHaveBeenCalledTimes(1);
    },
  );

  it('offers the new snapshot when the chooser on Create volume is opened again', async () => {
    let held = [{ id: 'snap-older' }];
    vi.mocked(listVolumeSnapshots).mockImplementation(() => Promise.resolve({ items: held }));
    vi.mocked(createSnapshot).mockImplementation(() => {
      held = [...held, { id }];
      return Promise.resolve(id);
    });
    const router = open();
    expect(await offeredSnapshots(router)).toEqual(['No snapshot', 'snap-older']);
    await act(() => router.navigate(`${list}/create`));
    await waitFor(volumes);
    await chooseNear();
    submit();
    await waitFor(() => expect(listedIds()).toEqual([id]));
    expect(await offeredSnapshots(router)).toEqual(['No snapshot', 'snap-older', id]);
  });

  it.each<[string, RequestFailure, string[], boolean]>([
    [
      'the volume is gone',
      { kind: 'other', operation: 'CreateSnapshot', code: 'InvalidVolume.NotFound', message: 'no <b>vol-near</b>' },
      ['Create snapshot failed', 'InvalidVolume.NotFound: no <b>vol-near</b>'],
      true,
    ],
    [
      'access is refused',
      { kind: 'access-denied', operation: 'CreateSnapshot', message: 'not allowed' },
      ['Access denied', 'CreateSnapshot was refused: not allowed'],
      true,
    ],
    [
      'the engine is silent',
      { kind: 'engine-did-not-answer', operation: 'CreateSnapshot' },
      [`The EmuForge engine at ${endpoint} did not answer`],
      true,
    ],
    [
      'the emulator is silent',
      { kind: 'emulator-did-not-answer', operation: 'CreateSnapshot', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
      true,
    ],
    [
      'the emulator answers 501',
      { kind: 'not-implemented', operation: 'CreateSnapshot' },
      ['Not implemented by the emulator', '501 Not Implemented for CreateSnapshot'],
      false,
    ],
  ])('says so and keeps what was entered when %s', async (_name, failure, texts, sendable) => {
    vi.mocked(createSnapshot).mockRejectedValueOnce(refusal(failure));
    const router = open();
    await waitFor(volumes);
    await chooseNear();
    describeIt('before change');
    addTag(0, 'env', 'dev');
    submit();
    for (const text of texts) {
      await waitFor(() => expect(failureAlert()?.getElement()).toHaveTextContent(text));
    }
    expect(router.state.location.pathname).toBe(`${list}/create`);
    expect(volumes().findTrigger().getElement()).toHaveTextContent(near.id);
    expect(description().getTextareaValue()).toBe('before change');
    expect(tagInput('Key', 0).getInputValue()).toBe('env');
    expect(tagInput('Value - optional', 0).getInputValue()).toBe('dev');
    expect(action('Create snapshot').getElement().hasAttribute('disabled')).toBe(!sendable);
    expect(createSnapshot).toHaveBeenCalledTimes(1);
  });
});

describe('cancel', () => {
  it.each(['untouched', 'edited and restored'])('returns to the list at once from a form %s', async (state) => {
    const router = open();
    await waitFor(volumes);
    if (state !== 'untouched') {
      describeIt('draft');
      describeIt('');
      addTag(0, 'env', 'dev');
      act(() => page.findAttributeEditor()?.findRow(1)?.findRemoveButton()?.click());
    }
    cancel();
    await waitFor(() => expect(listedIds()).toEqual([id]));
    expect(router.state.location.pathname).toBe(list);
  });

  it('asks before it discards, and keeps what was entered on Keep editing', async () => {
    const router = open();
    await waitFor(volumes);
    await chooseNear();
    describeIt('draft');
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(volumes().findTrigger().getElement()).toHaveTextContent(near.id);
    expect(description().getTextareaValue()).toBe('draft');
    expect(action('Cancel').getElement()).toHaveFocus();
    cancel();
    await answerDiscard('Discard');
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(createSnapshot).not.toHaveBeenCalled();
  });
});
