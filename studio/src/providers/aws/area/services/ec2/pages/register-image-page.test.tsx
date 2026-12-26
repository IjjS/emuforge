import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { getDefaultVpc, listImageChoices } from '../choices-api';
import { listImageCatalogue, registerImage, type CatalogueImage, type ImageRegistration } from '../image-api';
import { listVolumeSnapshots, type VolumeSnapshot } from '../volume-api';

// The screens join EC2's own list in a unit of their own; until then the area is given them here.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { imageScreens } = await import('../image-screens');
  return { SCREENS: [...SCREENS.filter((each) => !imageScreens.includes(each)), ...imageScreens] };
});

vi.mock('../image-api', async (original) => ({
  ...(await original<typeof import('../image-api')>()),
  listImageCatalogue: vi.fn(),
  registerImage: vi.fn(),
  createImage: vi.fn(),
  deregisterImage: vi.fn(),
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
const id = 'ami-registered';
const registered: CatalogueImage = { id, name: 'web', state: 'available', snapshotIds: [], tags: [] };
const near: VolumeSnapshot = { id: 'snap-near', volumeId: 'vol-near', size: 3, state: 'completed' };
const far: VolumeSnapshot = { id: 'snap-far', volumeId: 'vol-far', size: 8, state: 'pending' };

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
    initialEntries: [`${list}/register`],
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
const errorOf = (label: string, index = 0) => field(label, index).findError()?.getElement().textContent;

function pick(label: string, value: string) {
  act(() => select(label).openDropdown());
  act(() => select(label).selectOptionByValue(value));
}

/** Each choice of a fixed list, by its value with what it says it sends. */
function offered(label: string) {
  act(() => select(label).openDropdown());
  const options = select(label)
    .findDropdown()
    .findOptions()
    .map((option) => [option.findLabel().getElement().textContent, option.findDescription()?.getElement().textContent]);
  act(() => select(label).closeDropdown());
  return options;
}

function chooseRoot(type: 'instance-store' | 'ebs') {
  act(() => field('Root device type').findControl()?.findRadioGroup()?.findInputByValue(type)?.click());
}

function checkbox(label: string) {
  const found = page
    .findAllCheckboxes()
    // The wrapper's label holds the description too.
    .find((each) => each.findLabel().getElement().textContent.startsWith(label))
    ?.findNativeInput()
    .getElement();
  if (found === undefined) throw new Error(`Missing ${label}`);
  return found;
}

const check = (label: string) => act(() => checkbox(label).click());
const openSnapshots = () => act(() => select('Snapshot').openDropdown());
const closeSnapshots = () => act(() => select('Snapshot').closeDropdown());
/** The button at the end of the snapshots, while more of them follow. */
const loadMore = () => select('Snapshot').findDropdownFooter()?.findButton() ?? null;

async function shownSnapshot(expected: string) {
  await waitFor(() => expect(select('Snapshot').findDropdown().findOptionByValue(expected)).not.toBeNull());
}

async function chooseSnapshot(snapshot: VolumeSnapshot) {
  act(() => select('Snapshot').openDropdown());
  await shownSnapshot(snapshot.id);
  act(() => select('Snapshot').selectOptionByValue(snapshot.id));
}

function addTag(index: number, key: string, value: string) {
  act(() => page.findAttributeEditor()?.findAddButton().click());
  enter('Key', key, index);
  enter('Value - optional', value, index);
}

function action(name: 'Cancel' | 'Register image') {
  const button = page.findForm()?.findActions()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (button === undefined) throw new Error(`Missing ${name}`);
  expect(button.getElement()).toHaveAccessibleName(name);
  return button;
}

const submit = () => act(() => action('Register image').click());
const cancel = () => act(() => action('Cancel').click());

function enterRequired() {
  enter('Name', 'web');
  enter('Root device name', '/dev/xvda');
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

async function offeredImages(router: Awaited<ReturnType<typeof open>>) {
  await act(() => router.navigate('/aws/ec2/instances/launch'));
  await waitFor(() => select('Image'));
  const reads = vi.mocked(listImageChoices).mock.calls.length;
  act(() => select('Image').openDropdown());
  await waitFor(() => expect(vi.mocked(listImageChoices).mock.calls.length).toBeGreaterThan(reads));
  await waitFor(() => expect(select('Image').findDropdown().findOptions().length).toBeGreaterThan(0));
  const names = select('Image')
    .findDropdown()
    .findOptions()
    .map((option) => option.findLabel().getElement().textContent);
  act(() => select('Image').closeDropdown());
  return names;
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
  vi.mocked(listVolumeSnapshots).mockImplementation((_endpoint, token) =>
    Promise.resolve(token === undefined ? { items: [near], next: 'page-two' } : { items: [far] }),
  );
  vi.mocked(listImageCatalogue).mockResolvedValue({ items: [registered] });
  vi.mocked(registerImage).mockResolvedValue(id);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what the form checks', () => {
  it('shows the limits from the start and sends nothing without a name and a root device', async () => {
    await open();
    expect(field('Name').findConstraint()?.getElement()).toHaveTextContent(
      '3 to 128 characters. Use letters, numbers, parentheses, periods, hyphens, slashes or underscores.',
    );
    expect(field('Description - optional').findConstraint()?.getElement()).toHaveTextContent('Up to 255 characters.');
    submit();
    expect(errorOf('Name')).toBe('Enter a name.');
    expect(errorOf('Root device name')).toBe('Enter a root device name.');
    expect(input('Name').findNativeInput().getElement()).toHaveFocus();
    enter('Name', 'web');
    submit();
    expect(errorOf('Name')).toBeUndefined();
    expect(input('Root device name').findNativeInput().getElement()).toHaveFocus();
    expect(registerImage).not.toHaveBeenCalled();
  });

  it.each([
    ['a name of 2 characters', 'Name', 'ab', 'Enter 3 to 128 characters.'],
    ['a name of 129 characters', 'Name', 'n'.repeat(129), 'Enter 3 to 128 characters.'],
    ['a name with another character', 'Name', 'web image', 'Use only letters, numbers'],
    ['a description of 256 characters', 'Description - optional', 'd'.repeat(256), 'Enter up to 255 characters.'],
  ])('refuses %s', async (_name, label, value, error) => {
    await open();
    enterRequired();
    enter(label, value);
    submit();
    expect(errorOf(label)).toContain(error);
    expect(registerImage).not.toHaveBeenCalled();
  });

  it.each([
    ['abc', 'd'.repeat(255)],
    [`a(1).b-c/d_${'n'.repeat(117)}`, ''],
  ])('takes the name %s at its limits', async (name, description) => {
    await open();
    enterRequired();
    enter('Name', name);
    enter('Description - optional', description);
    submit();
    await landed();
    expect(registerImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { name, rootDeviceName: '/dev/xvda', ...(description !== '' && { description }) },
      signal,
    );
  });

  it('needs a snapshot or a whole size for an EBS root, and valid tags', async () => {
    await open();
    enterRequired();
    chooseRoot('ebs');
    submit();
    expect(errorOf('Size (GiB)')).toBe('Choose a snapshot or enter a size.');
    for (const size of ['1.5', '-1', 'ten']) {
      enter('Size (GiB)', size);
      submit();
      expect(errorOf('Size (GiB)')).toBe('Enter a whole number.');
    }
    await chooseSnapshot(near);
    expect(errorOf('Size (GiB) - optional')).toBe('Enter a whole number.');
    enter('Size (GiB) - optional', '');
    expect(errorOf('Size (GiB) - optional')).toBeUndefined();
    addTag(0, 'env', 'dev');
    addTag(1, 'env', 'test');
    submit();
    expect(errorOf('Key', 1)).toBe('This key is already used.');
    enter('Key', '', 1);
    submit();
    expect(errorOf('Key', 1)).toBe('Enter a key.');
    expect(registerImage).not.toHaveBeenCalled();
  });
});

describe('snapshot choice', () => {
  it('reads own snapshots when opened, says when it loads, describes each and follows the token', async () => {
    const read = deferred<Awaited<ReturnType<typeof listVolumeSnapshots>>>();
    vi.mocked(listVolumeSnapshots).mockReturnValueOnce(read.promise);
    await open();
    chooseRoot('ebs');
    expect(listVolumeSnapshots).not.toHaveBeenCalled();
    act(() => select('Snapshot').openDropdown());
    await waitFor(() =>
      expect(select('Snapshot').findStatusIndicator()?.getElement()).toHaveTextContent('Loading snapshots'),
    );
    await waitFor(() => expect(listVolumeSnapshots).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal));
    await act(async () => read.resolve({ items: [near], next: 'page-two' }));
    await shownSnapshot(near.id);
    const option = (snapshot: VolumeSnapshot) =>
      select('Snapshot').findDropdown().findOptionByValue(snapshot.id)?.getElement();
    expect(option(near)).toHaveTextContent('3 GiB · completed · vol-near');
    act(() => loadMore()?.click());
    await shownSnapshot(far.id);
    expect(listVolumeSnapshots).toHaveBeenLastCalledWith(endpoint, 'page-two', signal);
    expect(option(far)).toHaveTextContent('8 GiB · pending · vol-far');
    expect(loadMore()).toBeNull();
  });

  it('says there are no snapshots, then offers one made outside, which a late first answer does not replace', async () => {
    const early = deferred<Awaited<ReturnType<typeof listVolumeSnapshots>>>();
    vi.mocked(listVolumeSnapshots).mockResolvedValueOnce({ items: [] }).mockReturnValueOnce(early.promise);
    await open();
    chooseRoot('ebs');
    act(() => select('Snapshot').openDropdown());
    await waitFor(() =>
      expect(select('Snapshot').findDropdown().getElement()).toHaveTextContent('No snapshots found.'),
    );
    act(() => select('Snapshot').closeDropdown());
    act(() => select('Snapshot').openDropdown());
    await waitFor(() => expect(listVolumeSnapshots).toHaveBeenCalledTimes(2));
    act(() => select('Snapshot').closeDropdown());
    act(() => select('Snapshot').openDropdown());
    await shownSnapshot(near.id);
    await act(async () => early.resolve({ items: [far] }));
    expect(select('Snapshot').findDropdown().findOptionByValue(far.id)).toBeNull();
    expect(select('Snapshot').findDropdown().findOptionByValue(near.id)).not.toBeNull();
  });

  it('shows and names every value of the chosen snapshot in the closed field, on lines that wrap', async () => {
    const description = `Created by CreateImage(i-source) for ami-source ${'nightly-backup-'.repeat(12)}<b>end</b>`;
    const described = { ...near, description };
    vi.mocked(listVolumeSnapshots).mockResolvedValue({ items: [described, { id: 'snap-bare' }] });
    await open();
    enterRequired();
    chooseRoot('ebs');
    await chooseSnapshot(described);
    const values = `3 GiB · completed · vol-near · ${description}`;
    const trigger = select('Snapshot').findTrigger().getElement();
    expect(trigger).toHaveAccessibleName(expect.stringContaining(near.id));
    expect(trigger).toHaveAccessibleName(expect.stringContaining(values));
    expect(within(trigger).getByText(values)).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere' });
    await chooseSnapshot({ id: 'snap-bare' });
    expect(trigger.textContent).toBe('snap-bare');
    await chooseSnapshot(described);
    submit();
    await landed();
    expect(registerImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { name: 'web', rootDeviceName: '/dev/xvda', rootVolume: { snapshotId: near.id } },
      signal,
    );
  });

  it.each<[string, RequestFailure, string]>([
    [
      'a refusal',
      { kind: 'other', operation: 'DescribeSnapshots', code: 'InternalError', message: '<b>broken</b>' },
      'InternalError: <b>broken</b>',
    ],
    [
      'an access refusal',
      { kind: 'access-denied', operation: 'DescribeSnapshots', message: 'not allowed' },
      'Access denied. DescribeSnapshots was refused: not allowed',
    ],
    [
      'a silent engine',
      { kind: 'engine-did-not-answer', operation: 'DescribeSnapshots' },
      `The EmuForge engine at ${endpoint} did not answer`,
    ],
    [
      'a silent emulator',
      { kind: 'emulator-did-not-answer', operation: 'DescribeSnapshots', message: 'timed out' },
      'The emulator did not answer',
    ],
  ])('shows the reason of %s and reads again on Retry', async (_name, failure, text) => {
    vi.mocked(listVolumeSnapshots).mockRejectedValueOnce(refusal(failure));
    await open();
    chooseRoot('ebs');
    act(() => select('Snapshot').openDropdown());
    await waitFor(() => expect(select('Snapshot').findStatusIndicator()?.getElement()).toHaveTextContent(text));
    expect(unavailableSnapshots()).toBeUndefined();
    act(() => select('Snapshot').findErrorRecoveryButton()?.click());
    await shownSnapshot(near.id);
  });

  const lacksSnapshots = () => refusal({ kind: 'not-implemented', operation: 'DescribeSnapshots' });
  /** The state under the field, there whether its list is open or closed. */
  const unavailableSnapshots = () =>
    field('Snapshot')
      .findControl()
      ?.findAllStatusIndicators()
      .find((each) => each.getElement().textContent === 'Not implemented by the emulator');

  /** The field says why it reads no more, and opening it, also once EBS is chosen again, sends nothing and shows `settled`. */
  async function expectNoMoreSnapshots(settled: () => void) {
    const reads = vi.mocked(listVolumeSnapshots).mock.calls.length;
    for (const between of [() => undefined, () => chooseRoot('instance-store')]) {
      closeSnapshots();
      between();
      chooseRoot('ebs');
      expect(unavailableSnapshots()?.getElement()).toBeVisible();
      expect(field('Snapshot').findControl()?.getElement()).toHaveTextContent(
        '501 Not Implemented for DescribeSnapshots',
      );
      openSnapshots();
      await waitFor(settled);
      expect(select('Snapshot').findErrorRecoveryButton()).toBeNull();
      expect(loadMore()).toBeNull();
    }
    expect(listVolumeSnapshots).toHaveBeenCalledTimes(reads);
  }

  it('names DescribeSnapshots answered 501, reads nothing more and still registers by size', async () => {
    vi.mocked(listVolumeSnapshots).mockRejectedValue(lacksSnapshots());
    await open();
    enterRequired();
    chooseRoot('ebs');
    openSnapshots();
    await waitFor(() => expect(unavailableSnapshots()).toBeDefined());
    await expectNoMoreSnapshots(() =>
      expect(select('Snapshot').findDropdown().getElement()).toHaveTextContent(
        'Not implemented by the emulator. The emulator answered 501 Not Implemented for DescribeSnapshots.',
      ),
    );
    expect(listVolumeSnapshots).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, signal);
    closeSnapshots();
    enter('Size (GiB)', '9');
    submit();
    await landed();
    expect(registerImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { name: 'web', rootDeviceName: '/dev/xvda', rootVolume: { size: 9 } },
      signal,
    );
  });

  it('keeps the snapshots read before a further page is answered 501, and the one chosen', async () => {
    vi.mocked(listVolumeSnapshots)
      .mockResolvedValueOnce({ items: [near], next: 'page-two' })
      .mockRejectedValue(lacksSnapshots());
    await open();
    enterRequired();
    chooseRoot('ebs');
    openSnapshots();
    await shownSnapshot(near.id);
    act(() => loadMore()?.click());
    await waitFor(() => expect(unavailableSnapshots()).toBeDefined());
    await shownSnapshot(near.id);
    act(() => select('Snapshot').selectOptionByValue(near.id));
    await expectNoMoreSnapshots(() =>
      expect(select('Snapshot').findDropdown().findOptionByValue(near.id)).not.toBeNull(),
    );
    expect(select('Snapshot').findTrigger().getElement()).toHaveTextContent(near.id);
    closeSnapshots();
    submit();
    await landed();
    expect(registerImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { name: 'web', rootDeviceName: '/dev/xvda', rootVolume: { snapshotId: near.id } },
      signal,
    );
    expect(vi.mocked(listVolumeSnapshots).mock.calls.map(([, token]) => token)).toEqual([undefined, 'page-two']);
  });

  it('shows the EBS settings for an EBS root alone', async () => {
    await open();
    expect(select('Snapshot').getElement()).not.toBeVisible();
    chooseRoot('ebs');
    expect(select('Snapshot').getElement()).toBeVisible();
    chooseRoot('instance-store');
    expect(select('Snapshot').getElement()).not.toBeVisible();
  });
});

describe('register image', () => {
  it('shows and names the whole description of a closed choice, on lines that wrap', async () => {
    await open();
    chooseRoot('ebs');
    const expectClosed = (label: string, option: string, description: string) => {
      const trigger = select(label).findTrigger().getElement();
      expect(trigger).toHaveAccessibleName(`${label} ${option} ${description}`);
      expect(within(trigger).getByText(description)).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere' });
    };
    expectClosed(
      'Architecture - optional',
      'Not set',
      'Leave the architecture out of the request. The emulator’s default may not match your instance type.',
    );
    expectClosed('Virtualization type', 'Not set', 'Leave the virtualization type out of the request.');
    const deletion = 'When a launched instance terminates - optional';
    expectClosed(deletion, 'Not set', 'Leave the deletion behavior out of the request.');
    pick(deletion, 'keep');
    expectClosed(deletion, 'Keep the volume', 'Send false for delete on termination.');
  });

  it('offers the fixed sets, each choice saying what it sends', async () => {
    await open();
    chooseRoot('ebs');
    const sets: [string, string, string[]][] = [
      ['Architecture - optional', 'the architecture', ['i386', 'x86_64', 'arm64', 'x86_64_mac', 'arm64_mac']],
      ['Virtualization type', 'the virtualization type', ['hvm', 'paravirtual']],
      ['Boot mode', 'the boot mode', ['legacy-bios', 'uefi', 'uefi-preferred']],
      ['Volume type - optional', 'the volume type', ['standard', 'io1', 'io2', 'gp2', 'sc1', 'st1', 'gp3']],
    ];
    for (const [label, setting, values] of sets) {
      const [none, ...rest] = offered(label);
      expect(none?.[0]).toBe('Not set');
      expect(none?.[1]).toContain(`Leave ${setting} out of the request.`);
      expect(rest).toEqual(values.map((value) => [value, `Set ${setting} to ${value}.`]));
    }
    expect(offered('When a launched instance terminates - optional')).toEqual([
      ['Not set', 'Leave the deletion behavior out of the request.'],
      ['Delete the volume', 'Send true for delete on termination.'],
      ['Keep the volume', 'Send false for delete on termination.'],
    ]);
    for (const [label, sent] of [
      ['ENA support', 'Send true for elastic network adapter support.'],
      ['Simple SR-IOV support', 'Set SR-IOV network support to simple.'],
      ['IMDSv2 support', 'Set instance metadata service support to v2.0.'],
      ['TPM support', 'Set Trusted Platform Module support to v2.0.'],
    ] as const) {
      const box = checkbox(label);
      expect(box).toHaveAccessibleName(label);
      expect(box).toHaveAccessibleDescription(sent);
      expect(box).not.toBeChecked();
    }
  });

  it.each<[string, () => void | Promise<void>, Partial<ImageRegistration>]>([
    ['the name and root device alone', () => undefined, {}],
    [
      'an EBS root by size alone',
      () => {
        chooseRoot('ebs');
        enter('Size (GiB)', '9');
      },
      { rootVolume: { size: 9 } },
    ],
    [
      'an EBS root by snapshot alone, which keeps its size',
      async () => {
        chooseRoot('ebs');
        await chooseSnapshot(near);
        expect(field('Size (GiB) - optional').findConstraint()?.getElement()).toHaveTextContent(
          'Leave size empty to use the snapshot size.',
        );
      },
      { rootVolume: { snapshotId: near.id } },
    ],
    [
      'an EBS root by snapshot with a size, a type and keep, under the root name entered last',
      async () => {
        chooseRoot('ebs');
        await chooseSnapshot(near);
        enter('Size (GiB) - optional', '9');
        pick('Volume type - optional', 'gp3');
        pick('When a launched instance terminates - optional', 'keep');
        enter('Root device name', '/dev/sda1');
      },
      {
        rootDeviceName: '/dev/sda1',
        rootVolume: { snapshotId: near.id, size: 9, type: 'gp3', deleteOnTermination: false },
      },
    ],
    [
      'every optional setting',
      () => {
        enter('Description - optional', 'made here');
        pick('Architecture - optional', 'arm64');
        chooseRoot('ebs');
        enter('Size (GiB)', '9');
        pick('Volume type - optional', 'io2');
        pick('When a launched instance terminates - optional', 'delete');
        pick('Virtualization type', 'hvm');
        pick('Boot mode', 'uefi');
        for (const label of ['ENA support', 'Simple SR-IOV support', 'IMDSv2 support', 'TPM support']) check(label);
        addTag(0, 'keep', '');
        addTag(1, 'env', 'dev');
      },
      {
        rootVolume: { size: 9, type: 'io2', deleteOnTermination: true },
        description: 'made here',
        architecture: 'arm64',
        virtualization: 'hvm',
        enaSupport: true,
        sriovNetSupport: 'simple',
        bootMode: 'uefi',
        imdsSupport: 'v2.0',
        tpmSupport: 'v2.0',
        tags: [
          { key: 'keep', value: '' },
          { key: 'env', value: 'dev' },
        ],
      },
    ],
    [
      'no mapping after an EBS root was changed back to instance store',
      async () => {
        chooseRoot('ebs');
        await chooseSnapshot(near);
        enter('Size (GiB) - optional', 'ten');
        chooseRoot('instance-store');
      },
      {},
    ],
  ])('sends %s', async (_name, fill, sent) => {
    await open();
    enterRequired();
    await fill();
    submit();
    await landed();
    expect(registerImage).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { name: 'web', rootDeviceName: '/dev/xvda', ...sent },
      signal,
    );
  });

  it.each(['at once', 'after the result is shown'])(
    'sends once and shows the image among my images with its result when the list answers %s',
    async (timing) => {
      const write = deferred<string>();
      const read = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
      vi.mocked(registerImage).mockReturnValueOnce(write.promise);
      vi.mocked(listImageCatalogue).mockReturnValue(read.promise);
      if (timing === 'at once') read.resolve({ items: [registered] });
      const router = await open();
      enterRequired();
      submit();
      expect(action('Cancel').getElement()).toBeDisabled();
      submit();
      cancel();
      expect(router.state.location.pathname).toBe(`${list}/register`);
      expect(successText()).toBeUndefined();

      await act(async () => write.resolve(id));
      await waitFor(() => expect(successText()).toBe(`Registered image ${id}.`));
      await act(async () => read.resolve({ items: [registered] }));
      await landed();
      expect(router.state.location).toMatchObject({ pathname: list, search: '?owner=self' });
      expect(listImageCatalogue).toHaveBeenLastCalledWith(endpoint, { owner: 'self' }, undefined, signal);
      expect(successText()).toBe(`Registered image ${id}.`);
      expect(registerImage).toHaveBeenCalledTimes(1);
    },
  );

  it('forgets the name filter of the list, and offers the image on Launch instance when it is opened again', async () => {
    let held: CatalogueImage[] = [{ ...registered, id: 'ami-older', name: 'older' }];
    vi.mocked(listImageCatalogue).mockImplementation(() => Promise.resolve({ items: held }));
    vi.mocked(listImageChoices).mockImplementation(() => Promise.resolve({ choices: held }));
    vi.mocked(registerImage).mockImplementation(() => {
      held = [registered, ...held];
      return Promise.resolve(id);
    });
    const router = await open();
    expect(await offeredImages(router)).toEqual(['older']);
    await act(() => router.navigate(list));
    await landed('ami-older');
    const filter = () => page.findTable()?.findFilterSlot()?.findTextFilter()?.findInput();
    act(() => filter()?.setInputValue('old'));
    await waitFor(() =>
      expect(listImageCatalogue).toHaveBeenLastCalledWith(endpoint, { name: '*old*' }, undefined, signal),
    );
    await act(() => router.navigate(`${list}/register`));
    await waitFor(() => input('Name'));
    enterRequired();
    submit();
    await landed();
    expect(filter()?.getInputValue()).toBe('');
    expect(listImageCatalogue).toHaveBeenLastCalledWith(endpoint, { owner: 'self' }, undefined, signal);
    expect(await offeredImages(router)).toEqual(['web', 'older']);
  });

  it.each<[string, RequestFailure, string[], boolean]>([
    [
      'the name is taken',
      { kind: 'other', operation: 'RegisterImage', code: 'InvalidAMIName.Duplicate', message: '<b>web</b> in use' },
      ['Register image failed', 'InvalidAMIName.Duplicate: <b>web</b> in use'],
      true,
    ],
    [
      'access is refused',
      { kind: 'access-denied', operation: 'RegisterImage', message: 'not allowed' },
      ['Access denied', 'RegisterImage was refused: not allowed'],
      true,
    ],
    [
      'the engine is silent',
      { kind: 'engine-did-not-answer', operation: 'RegisterImage' },
      [`The EmuForge engine at ${endpoint} did not answer`],
      true,
    ],
    [
      'the emulator is silent',
      { kind: 'emulator-did-not-answer', operation: 'RegisterImage', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
      true,
    ],
    [
      'the emulator answers 501',
      { kind: 'not-implemented', operation: 'RegisterImage' },
      ['Not implemented by the emulator', '501 Not Implemented for RegisterImage'],
      false,
    ],
  ])('says so and keeps what was entered when %s', async (_name, failure, texts, sendable) => {
    vi.mocked(registerImage).mockRejectedValueOnce(refusal(failure));
    const router = await open();
    enterRequired();
    chooseRoot('ebs');
    await chooseSnapshot(near);
    pick('Volume type - optional', 'gp3');
    addTag(0, 'env', 'dev');
    submit();
    for (const text of texts) {
      await waitFor(() => expect(failureAlert()?.getElement()).toHaveTextContent(text));
    }
    expect(router.state.location.pathname).toBe(`${list}/register`);
    expect(input('Name').getInputValue()).toBe('web');
    expect(input('Root device name').getInputValue()).toBe('/dev/xvda');
    expect(select('Snapshot').findTrigger().getElement()).toHaveTextContent(near.id);
    expect(select('Volume type - optional').findTrigger().getElement()).toHaveTextContent('gp3');
    expect(input('Key').getInputValue()).toBe('env');
    expect(action('Register image').isDisabled()).toBe(!sendable);
    if (!sendable) submit();
    expect(registerImage).toHaveBeenCalledTimes(1);
  });
});

describe('cancel', () => {
  it.each(['untouched', 'edited and restored'])('returns to the list at once from a form %s', async (state) => {
    const router = await open();
    if (state !== 'untouched') {
      enterRequired();
      enter('Name', '');
      enter('Root device name', '');
      chooseRoot('ebs');
      enter('Size (GiB)', '9');
      chooseRoot('instance-store');
      check('ENA support');
      check('ENA support');
      pick('Boot mode', 'uefi');
      pick('Boot mode', '');
    }
    cancel();
    await landed();
    expect(router.state.location.pathname).toBe(list);
  });

  it('asks before it discards, and keeps what was entered on Keep editing', async () => {
    const router = await open();
    enterRequired();
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(input('Name').getInputValue()).toBe('web');
    expect(action('Cancel').getElement()).toHaveFocus();
    cancel();
    await answerDiscard('Discard');
    await waitFor(() => expect(router.state.location.pathname).toBe(list));
    expect(registerImage).not.toHaveBeenCalled();
  });
});
