import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { getInstance, getTerminationProtection } from '../api';
import { getDefaultVpc, listImageChoices } from '../choices-api';
import { getConsoleOutput } from '../console-api';
import { createImage, listImageCatalogue, type CatalogueImage, type NewImage } from '../image-api';
import { listInstanceSources, type InstanceSource } from '../instance-source-api';
import { listSnapshots } from '../snapshot-api';
import { listVolumeSnapshots } from '../volume-api';

// The screens join EC2's own list in a unit of their own; until then the area is given them here.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { imageScreens } = await import('../image-screens');
  const { snapshotScreens } = await import('../snapshot-screens');
  const added = [...imageScreens, ...snapshotScreens];
  return { SCREENS: [...SCREENS.filter((each) => !added.includes(each)), ...added] };
});

vi.mock('../image-api', async (original) => ({
  ...(await original<typeof import('../image-api')>()),
  listImageCatalogue: vi.fn(),
  registerImage: vi.fn(),
  createImage: vi.fn(),
  deregisterImage: vi.fn(),
}));

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  getInstance: vi.fn(),
  getTerminationProtection: vi.fn(),
}));

vi.mock('../console-api', async (original) => ({
  ...(await original<typeof import('../console-api')>()),
  getConsoleOutput: vi.fn(),
}));

vi.mock('../instance-source-api', async (original) => ({
  ...(await original<typeof import('../instance-source-api')>()),
  listInstanceSources: vi.fn(),
}));

vi.mock('../snapshot-api', async (original) => ({
  ...(await original<typeof import('../snapshot-api')>()),
  listSnapshots: vi.fn(),
}));

vi.mock('../choices-api', async (original) => ({
  ...(await original<typeof import('../choices-api')>()),
  getDefaultVpc: vi.fn(),
  listImageChoices: vi.fn(),
}));

vi.mock('../volume-api', async (original) => ({
  ...(await original<typeof import('../volume-api')>()),
  listVolumeSnapshots: vi.fn(),
}));

const endpoint = 'http://127.0.0.1:8311';
const list = '/aws/ec2/images';
const signal = expect.any(AbortSignal) as AbortSignal;
const connected: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
const page = createWrapper(document.body);
const id = 'ami-created';
const created: CatalogueImage = { id, name: 'copy', state: 'pending', snapshotIds: [], tags: [] };
const running: InstanceSource = {
  id: 'i-running',
  name: 'web',
  state: 'running',
  type: 't3.micro',
  rootDeviceName: '/dev/xvda',
  devices: [
    { device: '/dev/sdf', volumeId: 'vol-data' },
    { device: '/dev/xvda', volumeId: 'vol-root' },
  ],
};
const stopped: InstanceSource = {
  id: 'i-stopped',
  state: 'stopped',
  type: 't3.nano',
  rootDeviceName: '/dev/sda1',
  devices: [
    { device: '/dev/sda1', volumeId: 'vol-other-root' },
    { device: '/dev/sdf', volumeId: 'vol-other-data' },
  ],
};

function Area() {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (pathname !== visit.pathname) setVisit({ pathname, count: visit.count + 1 });
  return (
    <AwsArea
      headerSelector="#top-bar"
      onPageTitle={() => undefined}
      onContentTarget={() => undefined}
      routeChanges={visit.count}
      connection={connected}
    />
  );
}

async function open() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], {
    initialEntries: [`${list}/create`],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => input('Name'));
  return router;
}

function deferred<T>() {
  let resolve!: (answer: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function refusal(failure: RequestFailure) {
  return new RequestError(failure);
}

function field(label: string, index = 0) {
  const found = page.findAllFormFields().filter((each) => each.findLabel()?.getElement().textContent === label)[index];
  if (found === undefined) throw new Error(`Missing ${label} field`);
  return found;
}

function input(label: string, index = 0) {
  const found = field(label, index).findControl()?.findInput();
  if (found == null) throw new Error(`Missing ${label}`);
  return found;
}

function select(label: string) {
  const found = field(label).findControl()?.findSelect();
  if (found == null) throw new Error(`Missing ${label}`);
  return found;
}

const enter = (label: string, value: string, index = 0) => act(() => input(label, index).setInputValue(value));
/** What the form shows of the attached device `name`. */
function device(name: string) {
  const group = screen.getByRole('group', { name });
  const view = createWrapper(group);
  return {
    group,
    exclude: () => view.findCheckbox()?.findNativeInput().getElement(),
    deletion: () => view.findSelect(),
  };
}

const devices = () =>
  screen.queryAllByRole('group', { name: /^\/dev\// }).map((each) => each.getAttribute('aria-label'));
const exclude = (name: string) => act(() => device(name).exclude()?.click());

function setDeletion(name: string, value: string) {
  act(() => device(name).deletion()?.openDropdown());
  act(() => device(name).deletion()?.selectOptionByValue(value));
}

async function shownSource(expected: string) {
  await waitFor(() => expect(select('Source instance').findDropdown().findOptionByValue(expected)).not.toBeNull());
}

const openSources = () => act(() => select('Source instance').openDropdown());
/** The button at the end of the instances, while more of them follow. */
const loadMore = () => select('Source instance').findDropdownFooter()?.findButton() ?? null;
const closeSources = () => act(() => select('Source instance').closeDropdown());

async function chooseSource(source: InstanceSource) {
  openSources();
  await shownSource(running.id);
  if (source !== running) {
    act(() => loadMore()?.click());
    await shownSource(source.id);
  }
  act(() => select('Source instance').selectOptionByValue(source.id));
}

function addTag(target: 'image' | 'snapshot', index: number, key: string, value: string) {
  const editor = page.findAllAttributeEditors()[target === 'image' ? 0 : 1];
  act(() => editor?.findAddButton().click());
  const row = editor?.findRow(index + 1);
  act(() => row?.findField(1)?.findControl()?.findInput()?.setInputValue(key));
  act(() => row?.findField(2)?.findControl()?.findInput()?.setInputValue(value));
}

function tagValues(target: 'image' | 'snapshot') {
  const row = page.findAllAttributeEditors()[target === 'image' ? 0 : 1]?.findRow(1);
  return [1, 2].map((column) => row?.findField(column)?.findControl()?.findInput()?.getInputValue());
}

function action(name: 'Cancel' | 'Create image') {
  const button = page.findForm()?.findActions()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (button === undefined) throw new Error(`Missing ${name}`);
  expect(button.getElement()).toHaveAccessibleName(name);
  return button;
}

const submit = () => act(() => action('Create image').click());
const cancel = () => act(() => action('Cancel').click());

function skipReboot() {
  const found = page
    .findAllCheckboxes()
    // The wrapper's label holds the description too.
    .find((each) => each.findLabel().getElement().textContent.startsWith('Skip reboot'))
    ?.findNativeInput()
    .getElement();
  if (found === undefined) throw new Error('Missing Skip reboot');
  return found;
}

async function answerDiscard(answer: 'Keep editing' | 'Discard') {
  await waitFor(() =>
    expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
  );
  const button = page.findModal()?.findFooter()?.findAllButtons()[answer === 'Discard' ? 1 : 0];
  expect(button?.getElement()).toHaveTextContent(answer);
  act(() => button?.click());
}

const failureAlert = () => page.findForm()?.findContent()?.findAlert();

function successText() {
  return page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;
}

async function landed(expected = id) {
  await waitFor(() => expect(page.findTable()?.findRows()[0]?.getElement()).toHaveTextContent(expected));
}

/** What the chooser `label` offers when it is opened now, once `read` has been asked again. */
async function offeredNow(label: string, read: (...given: never[]) => unknown) {
  await waitFor(() => select(label));
  const reads = vi.mocked(read).mock.calls.length;
  act(() => select(label).openDropdown());
  await waitFor(() => expect(vi.mocked(read).mock.calls.length).toBeGreaterThan(reads));
  await waitFor(() =>
    expect(select(label).findStatusIndicator()?.getElement().textContent ?? '').not.toContain('Loading'),
  );
  const labels = select(label)
    .findDropdown()
    .findOptions()
    .map((option) => option.findLabel().getElement().textContent);
  act(() => select(label).closeDropdown());
  return labels;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(getDefaultVpc).mockResolvedValue(undefined);
  vi.mocked(getTerminationProtection).mockResolvedValue(false);
  vi.mocked(getInstance).mockImplementation((_endpoint, instanceId) =>
    Promise.resolve({
      found: true,
      instance: { id: instanceId, state: 'running', groups: [], volumes: [], tags: [] },
    }),
  );
  vi.mocked(listInstanceSources).mockImplementation((_endpoint, token) =>
    Promise.resolve(token === undefined ? { items: [running], next: 'page-two' } : { items: [stopped] }),
  );
  vi.mocked(listImageCatalogue).mockResolvedValue({ items: [created] });
  vi.mocked(createImage).mockResolvedValue(id);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('source choice', () => {
  it('reads instances when opened, says when it loads, describes each and follows the token', async () => {
    const read = deferred<Awaited<ReturnType<typeof listInstanceSources>>>();
    vi.mocked(listInstanceSources).mockReturnValueOnce(read.promise);
    await open();
    expect(select('Source instance').findTrigger().getElement()).toHaveTextContent('Choose an instance');
    expect(page.findForm()?.getElement()).toHaveTextContent('Choose an instance first.');
    expect(listInstanceSources).not.toHaveBeenCalled();
    openSources();
    await waitFor(() => expect(listInstanceSources).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal));
    expect(select('Source instance').findStatusIndicator()?.getElement()).toHaveTextContent('Loading instances');
    await act(async () => read.resolve({ items: [running], next: 'page-two' }));
    await shownSource(running.id);
    const option = (source: InstanceSource) =>
      select('Source instance').findDropdown().findOptionByValue(source.id)?.getElement();
    expect(option(running)).toHaveTextContent('web · running · t3.micro');
    act(() => loadMore()?.click());
    await shownSource(stopped.id);
    expect(listInstanceSources).toHaveBeenLastCalledWith(endpoint, 'page-two', signal);
    expect(option(stopped)).toHaveTextContent('stopped · t3.nano');
    expect(loadMore()).toBeNull();
  });

  it('says there are no instances, then offers one made outside, which a late first answer does not replace', async () => {
    const early = deferred<Awaited<ReturnType<typeof listInstanceSources>>>();
    vi.mocked(listInstanceSources).mockResolvedValueOnce({ items: [] }).mockReturnValueOnce(early.promise);
    await open();
    openSources();
    await waitFor(() =>
      expect(select('Source instance').findDropdown().getElement()).toHaveTextContent('No instances found.'),
    );
    closeSources();
    openSources();
    await waitFor(() => expect(listInstanceSources).toHaveBeenCalledTimes(2));
    closeSources();
    openSources();
    await shownSource(running.id);
    await act(async () => early.resolve({ items: [stopped] }));
    expect(select('Source instance').findDropdown().findOptionByValue(stopped.id)).toBeNull();
    expect(select('Source instance').findDropdown().findOptionByValue(running.id)).not.toBeNull();
  });

  it('shows and names every value of the chosen instance in the closed field, on lines that wrap', async () => {
    const name = 'a-long-instance-name-'.repeat(10);
    const addressed = { ...running, name, publicIp: '3.0.0.2', privateIp: '172.31.0.4' };
    vi.mocked(listInstanceSources).mockResolvedValue({ items: [addressed] });
    await open();
    await chooseSource(running);
    const values = `${name} · running · t3.micro · Public IP 3.0.0.2 · Private IP 172.31.0.4`;
    const trigger = select('Source instance').findTrigger().getElement();
    expect(trigger).toHaveAccessibleName(expect.stringContaining(running.id));
    expect(trigger).toHaveAccessibleName(expect.stringContaining(values));
    expect(within(trigger).getByText(values)).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere' });
  });

  it.each<[string, RequestFailure, string]>([
    [
      'a refusal',
      { kind: 'other', operation: 'DescribeInstances', code: 'InternalError', message: '<b>broken</b>' },
      'InternalError: <b>broken</b>',
    ],
    [
      'an access refusal',
      { kind: 'access-denied', operation: 'DescribeInstances', message: 'not allowed' },
      'Access denied. DescribeInstances was refused: not allowed',
    ],
    [
      'a silent engine',
      { kind: 'engine-did-not-answer', operation: 'DescribeInstances' },
      `The EmuForge engine at ${endpoint} did not answer`,
    ],
    [
      'a silent emulator',
      { kind: 'emulator-did-not-answer', operation: 'DescribeInstances', message: 'timed out' },
      'The emulator did not answer',
    ],
  ])('shows the reason of %s and reads again on Retry', async (_name, failure, text) => {
    vi.mocked(listInstanceSources).mockRejectedValueOnce(refusal(failure));
    await open();
    openSources();
    await waitFor(() => expect(select('Source instance').findStatusIndicator()?.getElement()).toHaveTextContent(text));
    expect(unavailableSource()).toBeUndefined();
    act(() => select('Source instance').findErrorRecoveryButton()?.click());
    await shownSource(running.id);
  });

  const lacksInstances = () => refusal({ kind: 'not-implemented', operation: 'DescribeInstances' });
  /** The state under the field, there whether its list is open or closed. */
  const unavailableSource = () =>
    field('Source instance')
      .findControl()
      ?.findAllStatusIndicators()
      .find((each) => each.getElement().textContent === 'Not implemented by the emulator');

  /** The field says why it reads no more, and opening it again sends nothing and shows what `settled` expects. */
  async function expectNoMoreSources(settled: () => void) {
    const reads = vi.mocked(listInstanceSources).mock.calls.length;
    for (let opening = 0; opening < 2; opening += 1) {
      closeSources();
      expect(unavailableSource()).toBeDefined();
      expect(field('Source instance').findControl()?.getElement()).toHaveTextContent(
        '501 Not Implemented for DescribeInstances',
      );
      openSources();
      await waitFor(settled);
      expect(select('Source instance').findErrorRecoveryButton()).toBeNull();
      expect(loadMore()).toBeNull();
    }
    expect(listInstanceSources).toHaveBeenCalledTimes(reads);
  }

  it('names DescribeInstances answered 501, offers no Retry and reads nothing more on reopening', async () => {
    vi.mocked(listInstanceSources).mockRejectedValue(lacksInstances());
    await open();
    enter('Name', 'copy');
    openSources();
    await waitFor(() => expect(unavailableSource()).toBeDefined());
    await expectNoMoreSources(() =>
      expect(select('Source instance').findDropdown().getElement()).toHaveTextContent(
        'Not implemented by the emulator. The emulator answered 501 Not Implemented for DescribeInstances.',
      ),
    );
    expect(listInstanceSources).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal);
    closeSources();
    submit();
    expect(field('Source instance').findError()?.getElement()).toHaveTextContent('Choose an instance.');
    expect(input('Name').getInputValue()).toBe('copy');
    expect(createImage).not.toHaveBeenCalled();
  });

  it('keeps the instances read before a further page is answered 501, and creates from one of them', async () => {
    vi.mocked(listInstanceSources)
      .mockResolvedValueOnce({ items: [running], next: 'page-two' })
      .mockRejectedValue(lacksInstances());
    await open();
    openSources();
    await shownSource(running.id);
    act(() => loadMore()?.click());
    await waitFor(() => expect(unavailableSource()).toBeDefined());
    await expectNoMoreSources(() =>
      expect(select('Source instance').findDropdown().findOptionByValue(running.id)).not.toBeNull(),
    );
    act(() => select('Source instance').selectOptionByValue(running.id));
    expect(devices()).toEqual(['/dev/sdf', '/dev/xvda, root device']);
    enter('Name', 'copy');
    submit();
    await landed();
    expect(createImage).toHaveBeenCalledExactlyOnceWith(endpoint, { instanceId: running.id, name: 'copy' }, signal);
    expect(vi.mocked(listInstanceSources).mock.calls.map(([, token]) => token)).toEqual([undefined, 'page-two']);
  });
});

describe('devices', () => {
  it('names the root by its path after another device, shows each volume and keeps the root in the image', async () => {
    await open();
    await chooseSource(running);
    expect(devices()).toEqual(['/dev/sdf', '/dev/xvda, root device']);
    expect(device('/dev/sdf').group).toHaveTextContent('vol-data');
    expect(device('/dev/sdf').exclude()).not.toBeChecked();
    const root = device('/dev/xvda, root device');
    expect(root.group).toHaveTextContent('vol-root');
    expect(root.group).toHaveTextContent('The root device is always included.');
    expect(root.exclude()).toBeUndefined();
    expect(root.deletion()).not.toBeNull();
  });

  it('offers no deletion choice for an excluded device, and brings it back when the device is included again', async () => {
    await open();
    await chooseSource(running);
    setDeletion('/dev/sdf', 'keep');
    exclude('/dev/sdf');
    expect(device('/dev/sdf').deletion()).toBeNull();
    exclude('/dev/sdf');
    expect(device('/dev/sdf').deletion()?.findTrigger().getElement()).toHaveTextContent('Keep the volume');
  });

  it('forgets every edit when the source changes', async () => {
    await open();
    enter('Name', 'copy');
    await chooseSource(running);
    exclude('/dev/sdf');
    setDeletion('/dev/xvda, root device', 'keep');
    await chooseSource(stopped);
    expect(devices()).toEqual(['/dev/sda1, root device', '/dev/sdf']);
    expect(device('/dev/sdf').exclude()).not.toBeChecked();
    await chooseSource(running);
    expect(device('/dev/sdf').exclude()).not.toBeChecked();
    submit();
    await landed();
    expect(createImage).toHaveBeenCalledExactlyOnceWith(endpoint, { instanceId: running.id, name: 'copy' }, signal);
  });

  it('says so when the instance has none', async () => {
    vi.mocked(listInstanceSources).mockResolvedValue({ items: [{ ...running, state: 'terminated', devices: [] }] });
    await open();
    await chooseSource(running);
    expect(page.findForm()?.getElement()).toHaveTextContent('This instance has no attached devices.');
  });
});

describe('create image', () => {
  it('explains the snapshots and the reboot, and needs a source, a name and valid tags', async () => {
    await open();
    expect(page.getElement()).toHaveTextContent('This creates an image and a snapshot of each included volume.');
    expect(skipReboot()).toHaveAccessibleDescription(
      'By default, the emulator reboots a running instance when creating an image.',
    );
    submit();
    expect(field('Source instance').findError()?.getElement()).toHaveTextContent('Choose an instance.');
    expect(field('Name').findError()?.getElement()).toHaveTextContent('Enter a name.');
    expect(select('Source instance').findTrigger().getElement()).toHaveFocus();
    await chooseSource(running);
    submit();
    expect(input('Name').findNativeInput().getElement()).toHaveFocus();
    enter('Name', 'copy');
    addTag('image', 0, 'env', 'dev');
    addTag('image', 1, 'env', 'test');
    submit();
    expect(field('Key', 1).findError()?.getElement()).toHaveTextContent('This key is already used.');
    enter('Key', 'team', 1);
    addTag('snapshot', 0, '', 'dev');
    submit();
    expect(field('Key', 2).findError()?.getElement()).toHaveTextContent('Enter a key.');
    expect(createImage).not.toHaveBeenCalled();
  });

  it.each<[string, InstanceSource, () => void, Partial<NewImage>]>([
    ['a running source and a name alone', running, () => undefined, {}],
    ['a stopped source and a name alone', stopped, () => undefined, {}],
    ['skip reboot', running, () => act(() => skipReboot().click()), { skipReboot: true }],
    [
      'a description and separate image and snapshot tags',
      running,
      () => {
        enter('Description - optional', 'before change');
        addTag('image', 0, 'keep', '');
        addTag('image', 1, 'env', 'dev');
        addTag('snapshot', 0, 'from', 'web');
      },
      {
        description: 'before change',
        imageTags: [
          { key: 'keep', value: '' },
          { key: 'env', value: 'dev' },
        ],
        snapshotTags: [{ key: 'from', value: 'web' }],
      },
    ],
    [
      'an excluded device, without the deletion behavior set before',
      running,
      () => {
        setDeletion('/dev/sdf', 'delete');
        exclude('/dev/sdf');
      },
      { devices: [{ device: '/dev/sdf', exclude: true }] },
    ],
    [
      'an included device that is kept',
      running,
      () => setDeletion('/dev/sdf', 'keep'),
      { devices: [{ device: '/dev/sdf', deleteOnTermination: false }] },
    ],
    [
      'an included device that is deleted',
      running,
      () => setDeletion('/dev/sdf', 'delete'),
      { devices: [{ device: '/dev/sdf', deleteOnTermination: true }] },
    ],
    [
      'every setting at once',
      running,
      () => {
        enter('Description - optional', 'before change');
        act(() => skipReboot().click());
        exclude('/dev/sdf');
        setDeletion('/dev/xvda, root device', 'keep');
        addTag('image', 0, 'env', 'dev');
        addTag('snapshot', 0, 'from', 'web');
      },
      {
        description: 'before change',
        skipReboot: true,
        devices: [
          { device: '/dev/sdf', exclude: true },
          { device: '/dev/xvda', deleteOnTermination: false },
        ],
        imageTags: [{ key: 'env', value: 'dev' }],
        snapshotTags: [{ key: 'from', value: 'web' }],
      },
    ],
  ])('sends %s', async (_name, source, fill, sent) => {
    await open();
    await chooseSource(source);
    enter('Name', 'copy');
    fill();
    submit();
    await landed();
    expect(createImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { instanceId: source.id, name: 'copy', ...sent },
      signal,
    );
  });

  it.each(['at once', 'after the result is shown'])(
    'sends once and shows the image among my images with its result when the list answers %s',
    async (timing) => {
      const write = deferred<string>();
      const read = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
      vi.mocked(createImage).mockReturnValueOnce(write.promise);
      vi.mocked(listImageCatalogue).mockReturnValue(read.promise);
      if (timing === 'at once') read.resolve({ items: [created] });
      const router = await open();
      await chooseSource(running);
      enter('Name', 'copy');
      submit();
      expect(action('Cancel').getElement()).toBeDisabled();
      submit();
      cancel();
      expect(router.state.location.pathname).toBe(`${list}/create`);
      expect(successText()).toBeUndefined();

      await act(async () => write.resolve(id));
      await waitFor(() => expect(successText()).toBe(`Created image ${id}.`));
      await act(async () => read.resolve({ items: [created] }));
      await landed();
      expect(router.state.location).toMatchObject({ pathname: list, search: '?owner=self' });
      expect(listImageCatalogue).toHaveBeenLastCalledWith(endpoint, { owner: 'self' }, undefined, signal);
      expect(successText()).toBe(`Created image ${id}.`);
      expect(createImage).toHaveBeenCalledTimes(1);
    },
  );

  it('forgets the name filter, the page and its token of the list it was opened from', async () => {
    const older = (name: string): CatalogueImage => ({ ...created, id: `ami-${name}`, name });
    let held = [older('older-one'), older('older-two')];
    // Two pages of one image under a filter, as the emulator pages; everything on one page without it.
    vi.mocked(listImageCatalogue).mockImplementation((_endpoint, { name }, token) => {
      if (name === undefined) return Promise.resolve({ items: held });
      const matches = held.filter((image) => image.name?.includes(name.replaceAll('*', '')));
      return Promise.resolve(
        token === undefined ? { items: matches.slice(0, 1), next: 'page-two' } : { items: matches.slice(1) },
      );
    });
    vi.mocked(createImage).mockImplementation(() => {
      held = [created, ...held];
      return Promise.resolve(id);
    });
    const router = await open();
    await act(() => router.navigate(`${list}?owner=self`));
    await landed('ami-older-one');
    const filter = () => page.findTable()?.findFilterSlot()?.findTextFilter()?.findInput();
    const lastRead = () => vi.mocked(listImageCatalogue).mock.lastCall?.slice(0, 3);
    act(() => filter()?.setInputValue('older'));
    await waitFor(() => expect(lastRead()).toEqual([endpoint, { owner: 'self', name: '*older*' }, undefined]));
    await landed('ami-older-one');
    act(() => page.findTable()?.findPagination()?.findNextPageButton().click());
    await landed('ami-older-two');
    expect(lastRead()).toEqual([endpoint, { owner: 'self', name: '*older*' }, 'page-two']);

    const link = page
      .findTable()
      ?.findHeaderSlot()
      ?.findHeader()
      ?.findActions()
      ?.findAllButtons()
      .find((each) => each.getElement().textContent === 'Create image from an instance');
    act(() => link?.click());
    await waitFor(() => input('Name'));
    await chooseSource(running);
    enter('Name', 'copy');
    const before = vi.mocked(listImageCatalogue).mock.calls.length;
    submit();
    await landed();
    const after = vi.mocked(listImageCatalogue).mock.calls.slice(before);
    expect(after[0]).toEqual([endpoint, { owner: 'self' }, undefined, signal]);
    for (const read of after) expect(read).toEqual(after[0]);
    expect(router.state.location).toMatchObject({ pathname: list, search: '?owner=self' });
    expect(filter()?.getInputValue()).toBe('');
    expect(page.findSegmentedControl()?.findSelectedSegment()?.getElement()).toHaveTextContent('My images');
    expect(page.findTable()?.findPagination()?.findCurrentPage().getElement()).toHaveTextContent('1');
    expect(page.findTable()?.findRows()).toHaveLength(3);
    expect(successText()).toBe(`Created image ${id}.`);
  });

  it('leads to fresh images, snapshots, snapshot and image choices and console output of the source', async () => {
    let done = false;
    const older = { id: 'snap-older', tags: [] };
    const made = { id: 'snap-made', tags: [] };
    const snapshots = () => Promise.resolve({ items: done ? [older, made] : [older] });
    vi.mocked(listSnapshots).mockImplementation(snapshots);
    vi.mocked(listVolumeSnapshots).mockImplementation(snapshots);
    vi.mocked(listImageCatalogue).mockImplementation(() => Promise.resolve({ items: done ? [created] : [] }));
    vi.mocked(listImageChoices).mockImplementation(() => Promise.resolve({ choices: done ? [created] : [] }));
    vi.mocked(getConsoleOutput).mockImplementation(() =>
      Promise.resolve({ log: { kind: 'text', text: done ? 'second boot' : 'first boot' } }),
    );
    vi.mocked(createImage).mockImplementation(() => {
      done = true;
      return Promise.resolve(id);
    });
    const router = await open();
    const go = (path: string) => act(() => router.navigate(`/aws/ec2/${path}`));
    const look = async () => {
      await go('snapshots');
      await waitFor(() => expect(page.findTable()?.findRows().length).toBe(done ? 2 : 1));
      await go('volumes/create');
      const forVolume = await offeredNow('Snapshot - optional', listVolumeSnapshots);
      await go('images/register');
      await waitFor(() => input('Root device name'));
      act(() => field('Root device type').findControl()?.findRadioGroup()?.findInputByValue('ebs')?.click());
      const forImage = await offeredNow('Snapshot', listVolumeSnapshots);
      await go('instances/launch');
      const forLaunch = await offeredNow('Image', listImageChoices);
      await go(`instances/instance/${running.id}`);
      expect(await screen.findByTestId('console-output')).toHaveTextContent(done ? 'second boot' : 'first boot');
      return { forVolume, forImage, forLaunch };
    };
    expect(await look()).toEqual({
      forVolume: ['No snapshot', older.id],
      forImage: ['No snapshot', older.id],
      forLaunch: [],
    });
    await go('images/create');
    await waitFor(() => input('Name'));
    await chooseSource(running);
    enter('Name', 'copy');
    submit();
    await landed();
    expect(await look()).toEqual({
      forVolume: ['No snapshot', older.id, made.id],
      forImage: ['No snapshot', older.id, made.id],
      forLaunch: ['copy'],
    });
  });

  it.each<[string, RequestFailure, string[], boolean]>([
    [
      'the name is taken',
      { kind: 'other', operation: 'CreateImage', code: 'InvalidAMIName.Duplicate', message: '<b>copy</b> in use' },
      ['Create image failed', 'InvalidAMIName.Duplicate: <b>copy</b> in use'],
      true,
    ],
    [
      'the source is terminated',
      { kind: 'other', operation: 'CreateImage', code: 'IncorrectInstanceState', message: 'terminated' },
      ['Create image failed', 'IncorrectInstanceState: terminated'],
      true,
    ],
    [
      'access is refused',
      { kind: 'access-denied', operation: 'CreateImage', message: 'not allowed' },
      ['Access denied', 'CreateImage was refused: not allowed'],
      true,
    ],
    [
      'the engine is silent',
      { kind: 'engine-did-not-answer', operation: 'CreateImage' },
      [`The EmuForge engine at ${endpoint} did not answer`],
      true,
    ],
    [
      'the emulator is silent',
      { kind: 'emulator-did-not-answer', operation: 'CreateImage', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
      true,
    ],
    [
      'the emulator answers 501',
      { kind: 'not-implemented', operation: 'CreateImage' },
      ['Not implemented by the emulator', '501 Not Implemented for CreateImage'],
      false,
    ],
  ])('says so and keeps what was entered when %s', async (_name, failure, texts, sendable) => {
    vi.mocked(createImage).mockRejectedValueOnce(refusal(failure));
    const router = await open();
    await chooseSource(running);
    enter('Name', 'copy');
    exclude('/dev/sdf');
    setDeletion('/dev/xvda, root device', 'keep');
    addTag('snapshot', 0, 'env', 'dev');
    submit();
    for (const text of texts) {
      await waitFor(() => expect(failureAlert()?.getElement()).toHaveTextContent(text));
    }
    expect(router.state.location.pathname).toBe(`${list}/create`);
    expect(select('Source instance').findTrigger().getElement()).toHaveTextContent(running.id);
    expect(input('Name').getInputValue()).toBe('copy');
    expect(device('/dev/sdf').exclude()).toBeChecked();
    expect(device('/dev/xvda, root device').deletion()?.findTrigger().getElement()).toHaveTextContent(
      'Keep the volume',
    );
    expect(tagValues('snapshot')).toEqual(['env', 'dev']);
    expect(action('Create image').isDisabled()).toBe(!sendable);
    if (!sendable) submit();
    expect(createImage).toHaveBeenCalledTimes(1);
  });
});

describe('cancel', () => {
  it.each(['untouched', 'edited and restored'])('returns to the list at once from a form %s', async (state) => {
    const router = await open();
    if (state !== 'untouched') {
      enter('Name', 'copy');
      enter('Name', '');
      act(() => skipReboot().click());
      act(() => skipReboot().click());
      addTag('image', 0, 'env', 'dev');
      act(() => page.findAttributeEditor()?.findRow(1)?.findRemoveButton()?.click());
    }
    cancel();
    await landed();
    expect(router.state.location.pathname).toBe(list);
  });

  it('asks before it discards, and keeps what was entered on Keep editing', async () => {
    const router = await open();
    await chooseSource(running);
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(select('Source instance').findTrigger().getElement()).toHaveTextContent(running.id);
    expect(action('Cancel').getElement()).toHaveFocus();
    cancel();
    await answerDiscard('Discard');
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(createImage).not.toHaveBeenCalled();
  });
});
