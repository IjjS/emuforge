import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import { getDefaultVpc, listImageChoices } from '../choices-api';
import { deregisterImage, listImageCatalogue, type CatalogueImage, type ImageScope } from '../image-api';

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

const endpoint = 'http://127.0.0.1:8311';
const list = '/aws/ec2/images';
const mine = `${list}?owner=self`;
const signal = expect.any(AbortSignal) as AbortSignal;
const connected: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
const page = createWrapper(document.body);
const own: CatalogueImage = {
  id: 'ami-own',
  name: 'web-Server',
  state: 'pending',
  ownerId: '000000000000',
  architecture: 'arm64',
  isPublic: false,
  rootDeviceType: 'ebs',
  rootDeviceName: '/dev/xvda',
  description: '<b>made</b> outside',
  sourceInstanceId: 'i-source',
  snapshotIds: ['snap-data', 'snap-root'],
  tags: [
    { key: 'env', value: '<i>dev</i>' },
    { key: 'keep', value: '' },
  ],
};
const other: CatalogueImage = { id: 'ami-other', name: 'web-other', state: 'available', snapshotIds: [], tags: [] };
const shared: CatalogueImage = {
  id: 'ami-public',
  name: 'al2023',
  state: 'available',
  ownerId: '137112412989',
  ownerAlias: 'amazon',
  architecture: 'x86_64',
  isPublic: true,
  rootDeviceType: 'instance-store',
  snapshotIds: [],
  tags: [],
};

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

function open(at = list, start = connected) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <ConnectedArea /> }], { initialEntries: [at] });
  const client = new QueryClient();
  const tree = (connection: AreaConnection) => (
    <Connection value={connection}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(start));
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
  if (found === null) throw new Error('Missing image table');
  return found;
}

function actions() {
  return table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons() ?? [];
}

/** The header's action `name`. A disabled one holds its reason beside its name. */
function headerAction(name: string) {
  const action = actions().find((each) => {
    const element = each.getElement();
    return (element.getAttribute('aria-label') ?? element.textContent).startsWith(name);
  });
  if (action === undefined) throw new Error(`Missing ${name}`);
  return action;
}

const isOwnScope = () => scopes().findSelectedSegment()?.getElement().textContent === 'My images';

/** The cell of the column headed `column` in the row of image `id`. */
function cell(id: string, column: string) {
  const headers = table().findColumnHeaders();
  const at = headers.findIndex((header) => header.getElement().textContent === column);
  const found = table().findBodyCell(ids().indexOf(id) + 1, at + 1);
  if (found === null) throw new Error(`Missing ${column} of ${id}`);
  return found;
}

function ids() {
  const at = table()
    .findColumnHeaders()
    .findIndex((header) => header.getElement().textContent === 'Image ID');
  return table()
    .findRows()
    .map(
      (_, index) =>
        table()
          .findBodyCell(index + 1, at + 1)
          ?.getElement().textContent ?? '',
    );
}

async function expectIds(expected: string[]) {
  await waitFor(() => expect(ids()).toEqual(expected));
}

function scopes() {
  const control = page.findSegmentedControl();
  if (control === null) throw new Error('Missing scope');
  return control;
}

const chooseScope = (id: 'all' | 'self') => act(() => scopes().findSegmentById(id)?.click());
const filterText = () => table().findFilterSlot()?.findTextFilter()?.findInput();
const filterBy = (value: string) => act(() => filterText()?.setInputValue(value));
const empty = () => table().findEmptySlot();
const lastRead = () => vi.mocked(listImageCatalogue).mock.lastCall?.slice(0, 3);

function pageButton(direction: 'next' | 'previous') {
  const pagination = table().findPagination();
  if (pagination === null) throw new Error('Missing pagination');
  return direction === 'next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
}

function dialog() {
  const modal = page.findModal();
  if (modal === null) throw new Error('Missing dialog');
  return modal;
}

function dialogAction(name: 'Cancel' | 'Deregister image' | 'Deregistering image') {
  const action = dialog().findFooter()?.findAllButtons()[name === 'Cancel' ? 0 : 1];
  if (action === undefined) throw new Error(`Missing ${name}`);
  expect(action.getElement()).toHaveTextContent(name);
  return action;
}

const typed = () => dialog().findContent().findInput();
const type = (value: string) => act(() => typed()?.setInputValue(value));

async function select(id: string) {
  await waitFor(() => expect(ids()).toContain(id));
  act(() =>
    table()
      .findRowSelectionArea(ids().indexOf(id) + 1)
      ?.click(),
  );
}

async function askToDeregister(id: string) {
  await select(id);
  act(() => headerAction('Deregister image').click());
  await waitFor(() => expect(dialog().findHeader().getElement()).toHaveTextContent('Deregister image?'));
}

function successText() {
  return page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement().textContent;
}

/** The images the chooser on "Launch instance" offers when it is opened now. */
async function offeredImages(router: ReturnType<typeof open>['router']) {
  await act(() => router.navigate('/aws/ec2/instances/launch'));
  const chooser = await waitFor(() => {
    const found = page
      .findAllFormFields()
      .find((field) => field.findLabel()?.getElement().textContent === 'Image')
      ?.findControl()
      ?.findSelect();
    if (found == null) throw new Error('Missing image chooser');
    return found;
  });
  const reads = vi.mocked(listImageChoices).mock.calls.length;
  act(() => chooser.openDropdown());
  await waitFor(() => expect(vi.mocked(listImageChoices).mock.calls.length).toBeGreaterThan(reads));
  await waitFor(() => expect(chooser.findDropdown().findOptions().length).toBeGreaterThan(0));
  const names = chooser
    .findDropdown()
    .findOptions()
    .map((option) => option.findLabel().getElement().textContent);
  act(() => chooser.closeDropdown());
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
  vi.mocked(listImageCatalogue).mockImplementation((_endpoint, { owner }) =>
    Promise.resolve({ items: owner === 'self' ? [own, other] : [shared, own] }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('image catalogue', () => {
  it('opens on all images, saying it loads and then that there are none', async () => {
    const read = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
    vi.mocked(listImageCatalogue).mockReturnValueOnce(read.promise);
    open();
    await waitFor(() => expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading images…'));
    expect(isOwnScope()).toBe(false);
    expect(table().findHeaderSlot()?.getElement()).toHaveTextContent('Use * to match any number of characters.');
    expect(listImageCatalogue).toHaveBeenCalledExactlyOnceWith(endpoint, {}, undefined, signal);
    await act(async () => read.resolve({ items: [] }));
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('No images found.'));
    expect(headerAction('Register image').getElement()).toHaveAttribute('href', `${list}/register`);
    expect(headerAction('Create image from an instance').getElement()).toHaveAttribute('href', `${list}/create`);
  });

  it.each<[string, 'all' | 'self', string, ImageScope]>([
    ['all images', 'all', '', {}],
    ['all images by name', 'all', 'Web-S', { name: '*Web-S*' }],
    ['my images', 'self', '', { owner: 'self' }],
    ['my images by name', 'self', 'Web-S', { owner: 'self', name: '*Web-S*' }],
  ])('asks for %s, then for the next page of the same with its token', async (_name, scope, text, sent) => {
    vi.mocked(listImageCatalogue).mockImplementation((_endpoint, _scope, token) =>
      Promise.resolve(token === undefined ? { items: [own], next: 'page-two' } : { items: [other] }),
    );
    open();
    await expectIds([own.id]);
    if (scope === 'self') chooseScope('self');
    if (text !== '') filterBy(text);
    await waitFor(() => expect(lastRead()).toEqual([endpoint, sent, undefined]));
    await expectIds([own.id]);
    act(() => pageButton('next').click());
    await expectIds([other.id]);
    expect(lastRead()).toEqual([endpoint, sent, 'page-two']);
    expect(pageButton('next').getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => pageButton('previous').click());
    await expectIds([own.id]);
    expect(lastRead()).toEqual([endpoint, sent, undefined]);
  });

  it('starts at the first page with nothing selected after a change of scope or filter', async () => {
    vi.mocked(listImageCatalogue).mockImplementation((_endpoint, _scope, token) =>
      Promise.resolve(token === undefined ? { items: [other], next: 'page-two' } : { items: [own] }),
    );
    open(mine);
    const toSecondPage = async () => {
      await expectIds([other.id]);
      act(() => pageButton('next').click());
      await expectIds([own.id]);
    };
    await toSecondPage();
    await select(own.id);
    expect(headerAction('Deregister image').getElement()).not.toHaveAttribute('aria-disabled');
    filterBy('web');
    await waitFor(() => expect(lastRead()).toEqual([endpoint, { owner: 'self', name: '*web*' }, undefined]));
    await toSecondPage();
    expect(headerAction('Deregister image').getElement()).toHaveAttribute('aria-disabled', 'true');
    await select(own.id);
    chooseScope('all');
    await waitFor(() => expect(lastRead()).toEqual([endpoint, { name: '*web*' }, undefined]));
    await expectIds([other.id]);
    chooseScope('self');
    await toSecondPage();
    expect(headerAction('Deregister image').getElement()).toHaveAttribute('aria-disabled', 'true');
  });

  it('says no image has the name, and Clear filter brings the scope back', async () => {
    vi.mocked(listImageCatalogue).mockImplementation((_endpoint, { name }) =>
      Promise.resolve({ items: name === undefined ? [own] : [] }),
    );
    open(mine);
    await expectIds([own.id]);
    filterBy('WEB');
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('No images match this name.'));
    expect(empty()?.findButton()?.getElement()).toHaveTextContent('Clear filter');
    act(() => empty()?.findButton()?.click());
    await expectIds([own.id]);
    expect(filterText()?.getInputValue()).toBe('');
    expect(lastRead()).toEqual([endpoint, { owner: 'self' }, undefined]);
  });

  it('shows what was returned for an image made outside, as text, and marks what was not returned', async () => {
    open();
    await expectIds([shared.id, own.id]);
    const values = (id: string) =>
      ['Name', 'State', 'Owner', 'Architecture', 'Visibility', 'Root device type'].map(
        (column) => cell(id, column).getElement().textContent,
      );
    expect(values(own.id)).toEqual(['web-Server', 'pending', '000000000000', 'arm64', 'Private', 'ebs']);
    expect(values(shared.id)).toEqual([
      'al2023',
      'available',
      '137112412989amazon',
      'x86_64',
      'Public',
      'instance-store',
    ]);
    const details = cell(own.id, 'More').findExpandableSection();
    act(() => details?.findExpandButton().click());
    const pairs = details?.findExpandedContent()?.findKeyValuePairs()?.findItems() ?? [];
    expect(
      pairs.map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
    ).toEqual([
      ['Description', '<b>made</b> outside'],
      ['Root device name', '/dev/xvda'],
      ['Source instance', 'i-source'],
      ['Backing snapshots', 'snap-datasnap-root'],
      ['Tags', 'env = <i>dev</i>keep'],
    ]);
    chooseScope('self');
    await expectIds([own.id, other.id]);
    expect(values(other.id)).toEqual(['web-other', 'available', '-', '-', '-', '-']);
  });

  it.each(['all', 'self'] as const)(
    'puts the details of each image first in its row among %s images',
    async (scope) => {
      open(scope === 'self' ? mine : list);
      await waitFor(() => expect(ids()).toContain(own.id));
      const headers = table()
        .findColumnHeaders()
        .map((header) => header.getElement().textContent);
      expect(headers.slice(scope === 'self' ? 1 : 0)).toEqual([
        'More',
        'Name',
        'Image ID',
        'State',
        'Owner',
        'Architecture',
        'Visibility',
        'Root device type',
      ]);
      const details = cell(own.id, 'More').findExpandableSection();
      expect(details?.findExpandButton().getElement()).toHaveAccessibleName(`Details of ${own.id}`);
    },
  );

  it('shows the state a refresh returns', async () => {
    open(mine);
    await waitFor(() => expect(cell(own.id, 'State').getElement()).toHaveTextContent('pending'));
    vi.mocked(listImageCatalogue).mockResolvedValue({ items: [{ ...own, state: 'available' }] });
    act(() => headerAction('Refresh').click());
    await waitFor(() => expect(cell(own.id, 'State').getElement()).toHaveTextContent('available'));
    expect(lastRead()).toEqual([endpoint, { owner: 'self' }, undefined]);
  });

  it('offers no deregistration among all images, own ones included', async () => {
    open();
    await expectIds([shared.id, own.id]);
    expect(table().findRowSelectionArea(2)).toBeNull();
    expect(() => headerAction('Deregister image')).toThrow('Missing');
    chooseScope('self');
    await expectIds([own.id, other.id]);
    expect(headerAction('Deregister image').getElement()).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the newer list when an earlier read answers late', async () => {
    const early = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
    vi.mocked(listImageCatalogue).mockReturnValueOnce(early.promise);
    open();
    await waitFor(() => expect(listImageCatalogue).toHaveBeenCalledTimes(1));
    chooseScope('self');
    await expectIds([own.id, other.id]);
    await act(async () => early.resolve({ items: [shared] }));
    expect(ids()).toEqual([own.id, other.id]);
  });

  it('reads the list again by itself once the emulator is connected again', async () => {
    const { connect } = open(mine);
    await expectIds([own.id, other.id]);
    vi.mocked(listImageCatalogue).mockResolvedValue({ items: [] });
    connect({ engineOrigin: endpoint, result: { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: 9311 } });
    connect(connected);
    await waitFor(() => expect(empty()?.getElement()).toHaveTextContent('No images found.'));
  });

  it.each<[string, RequestFailure, string[]]>([
    [
      'a refusal',
      { kind: 'other', operation: 'DescribeImages', code: 'InternalError', message: '<b>broken</b>' },
      ['Could not load images.', 'InternalError: <b>broken</b>'],
    ],
    [
      'an access refusal',
      { kind: 'access-denied', operation: 'DescribeImages', message: 'not allowed' },
      ['Access denied', 'DescribeImages was refused: not allowed'],
    ],
    [
      'a silent engine',
      { kind: 'engine-did-not-answer', operation: 'DescribeImages' },
      [`The EmuForge engine at ${endpoint} did not answer`],
    ],
    [
      'a silent emulator',
      { kind: 'emulator-did-not-answer', operation: 'DescribeImages', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
    ],
  ])('says what stopped the read after %s and shows the images on Retry', async (_name, failure, texts) => {
    vi.mocked(listImageCatalogue).mockRejectedValueOnce(refusal(failure));
    open();
    await waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));
    for (const text of texts) expect(empty()?.getElement()).toHaveTextContent(text);
    expect(headerAction('Refresh').isDisabled()).toBe(false);
    expect(filterText()?.isDisabled()).toBe(false);
    act(() => empty()?.findButton()?.click());
    await expectIds([shared.id, own.id]);
  });

  const lacksImages = () => refusal({ kind: 'not-implemented', operation: 'DescribeImages' });
  const refusedList = () => waitFor(() => expect(empty()?.findButton()?.getElement()).toHaveTextContent('Retry'));

  /** Every control that would ask for images again is unavailable and, used, sends nothing. */
  async function expectNoMoreReads() {
    const reads = vi.mocked(listImageCatalogue).mock.calls.length;
    const scope = isOwnScope();
    const text = filterText()?.getInputValue();
    const reason = '501 Not Implemented for DescribeImages';
    expect(empty()?.findStatusIndicator()?.getElement()).toHaveTextContent('Not implemented by the emulator');
    expect(empty()?.getElement()).toHaveTextContent(reason);
    const retry = empty()?.findButton();
    expect(retry?.getElement()).toHaveTextContent('Retry');
    for (const button of [retry, headerAction('Refresh')]) {
      expect(button?.isDisabled()).toBe(true);
      act(() => button?.focus());
      expect(button?.findDisabledReason()?.getElement()).toHaveTextContent(reason);
      act(() => button?.click());
    }
    for (const id of ['all', 'self'] as const) {
      const segment = scopes().findSegmentById(id);
      expect(segment?.getElement()).toHaveAttribute('aria-disabled', 'true');
      act(() => segment?.focus());
      expect(segment?.findDisabledReason()?.getElement()).toHaveTextContent(reason);
      chooseScope(id);
    }
    expect(filterText()?.isDisabled()).toBe(true);
    for (const direction of ['previous', 'next'] as const) {
      expect(pageButton(direction).getElement()).toHaveAttribute('aria-disabled', 'true');
      act(() => pageButton(direction).click());
    }
    await act(() => Promise.resolve());
    expect(listImageCatalogue).toHaveBeenCalledTimes(reads);
    expect(isOwnScope()).toBe(scope);
    expect(filterText()?.getInputValue()).toBe(text);
  }

  it.each([
    ['all images', list, {}],
    ['my images', mine, { owner: 'self' }],
  ])('names DescribeImages answered 501 for %s and makes every control that reads unavailable', async (_, at, sent) => {
    vi.mocked(listImageCatalogue).mockRejectedValue(lacksImages());
    open(at);
    await refusedList();
    await expectNoMoreReads();
    expect(listImageCatalogue).toHaveBeenCalledExactlyOnceWith(endpoint, sent, undefined, signal);
    expect(headerAction('Register image').isDisabled()).toBe(false);
    expect(headerAction('Create image from an instance').isDisabled()).toBe(false);
  });

  it.each<[string, () => void, unknown[]]>([
    ['another scope', () => chooseScope('self'), [endpoint, { owner: 'self' }, undefined]],
    ['a name', () => filterBy('web'), [endpoint, { name: '*web*' }, undefined]],
    ['a further page', () => act(() => pageButton('next').click()), [endpoint, {}, 'page-two']],
    ['a refresh', () => act(() => headerAction('Refresh').click()), [endpoint, {}, undefined]],
  ])('does the same when %s is answered 501', async (_name, change, sent) => {
    vi.mocked(listImageCatalogue)
      .mockResolvedValueOnce({ items: [own], next: 'page-two' })
      .mockRejectedValue(lacksImages());
    open();
    await expectIds([own.id]);
    change();
    await refusedList();
    await expectNoMoreReads();
    expect(listImageCatalogue).toHaveBeenCalledTimes(2);
    expect(lastRead()).toEqual(sent);
  });

  it('sends no name that was still being typed when the 501 arrived', async () => {
    const read = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
    vi.mocked(listImageCatalogue).mockReturnValueOnce(read.promise);
    open();
    await waitFor(() => expect(listImageCatalogue).toHaveBeenCalledOnce());
    filterBy('web');
    await act(async () => read.reject(lacksImages()));
    await refusedList();
    expect(filterText()?.getInputValue()).toBe('web');
    // The field reports a typed text after a pause; the text goes back once it has.
    await waitFor(() => expect(filterText()?.getInputValue()).toBe(''));
    await expectNoMoreReads();
    expect(listImageCatalogue).toHaveBeenCalledOnce();
  });

  it('does not read a 501 again when the connection is first known, but does after a lost one', async () => {
    vi.mocked(listImageCatalogue).mockRejectedValue(lacksImages());
    const { connect } = open(mine, { engineOrigin: endpoint, result: undefined });
    await refusedList();
    connect(connected);
    await expectNoMoreReads();
    expect(listImageCatalogue).toHaveBeenCalledOnce();
    vi.mocked(listImageCatalogue).mockResolvedValue({ items: [own] });
    connect({ engineOrigin: endpoint, result: { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: 9311 } });
    expect(listImageCatalogue).toHaveBeenCalledOnce();
    connect(connected);
    await expectIds([own.id]);
    expect(headerAction('Refresh').isDisabled()).toBe(false);
    expect(filterText()?.isDisabled()).toBe(false);
    chooseScope('all');
    await waitFor(() => expect(lastRead()).toEqual([endpoint, {}, undefined]));
  });
});

describe('deregister image', () => {
  it('says the snapshots stay, and sends nothing until the whole ID is typed or when cancelled', async () => {
    open(mine);
    await askToDeregister(own.id);
    expect(dialog().findContent().getElement()).toHaveTextContent('Deregister this image and keep its snapshots.');
    for (const value of ['', 'ami-ow', 'AMI-OWN', other.id]) {
      type(value);
      expect(dialogAction('Deregister image').getElement()).toBeDisabled();
      act(() => dialogAction('Deregister image').click());
    }
    type(own.id);
    expect(dialogAction('Deregister image').getElement()).toBeEnabled();
    act(() => dialogAction('Cancel').click());
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(deregisterImage).not.toHaveBeenCalled();
    expect(ids()).toEqual([own.id, other.id]);
  });

  it('names the snapshots that will be kept, and what will no longer offer the image', async () => {
    open(mine);
    await askToDeregister(own.id);
    const content = () => dialog().findContent().getElement();
    expect(content()).toHaveTextContent(
      'After deregistration, the image lists and the launch form will no longer offer web-Server (ami-own).',
    );
    expect(content()).toHaveTextContent(/Snapshots that will be kept:\s*snap-data\s*snap-root/);
    act(() => dialogAction('Cancel').click());
    await waitFor(() => expect(page.findModal()).toBeNull());
    await askToDeregister(other.id);
    expect(content()).toHaveTextContent('Deregister this image and keep its snapshots.');
    expect(content()).not.toHaveTextContent('Snapshots that will be kept');
  });

  it.each(['at once', 'after the result is shown'])(
    'sends the image ID alone once, and keeps the result when the list answers %s',
    async (timing) => {
      const write = deferred<undefined>();
      const reread = deferred<Awaited<ReturnType<typeof listImageCatalogue>>>();
      vi.mocked(deregisterImage).mockReturnValueOnce(write.promise);
      vi.mocked(listImageCatalogue)
        .mockResolvedValueOnce({ items: [own, other] })
        .mockReturnValueOnce(reread.promise);
      if (timing === 'at once') reread.resolve({ items: [other] });
      open(mine);
      await askToDeregister(own.id);
      type(own.id);
      act(() => dialogAction('Deregister image').click());
      expect(dialogAction('Deregistering image').getElement()).toBeDisabled();
      expect(dialogAction('Cancel').getElement()).toBeDisabled();
      act(() => dialogAction('Deregistering image').click());
      expect(successText()).toBeUndefined();
      expect(ids()).toEqual([own.id, other.id]);

      await act(async () => write.resolve(undefined));
      await waitFor(() => expect(successText()).toBe(`Deregistered image ${own.id}.`));
      await act(async () => reread.resolve({ items: [other] }));
      await expectIds([other.id]);
      expect(page.findModal()).toBeNull();
      expect(successText()).toBe(`Deregistered image ${own.id}.`);
      expect(deregisterImage).toHaveBeenCalledExactlyOnceWith(endpoint, own.id, signal);
    },
  );

  it('no longer shows the image among all images or offers it on Launch instance', async () => {
    let held = [own, other];
    vi.mocked(listImageCatalogue).mockImplementation(() => Promise.resolve({ items: held }));
    vi.mocked(listImageChoices).mockImplementation(() => Promise.resolve({ choices: held }));
    vi.mocked(deregisterImage).mockImplementation((_endpoint, id) => {
      held = held.filter((image) => image.id !== id);
      return Promise.resolve();
    });
    const { router } = open();
    await expectIds([own.id, other.id]);
    expect(await offeredImages(router)).toEqual([own.name, other.name]);
    await act(() => router.navigate(mine));
    await askToDeregister(own.id);
    type(own.id);
    act(() => dialogAction('Deregister image').click());
    await expectIds([other.id]);
    chooseScope('all');
    await waitFor(() => expect(lastRead()).toEqual([endpoint, {}, undefined]));
    await expectIds([other.id]);
    expect(await offeredImages(router)).toEqual([other.name]);
  });

  it.each<[string, RequestFailure, string[]]>([
    [
      'the image is already gone',
      { kind: 'other', operation: 'DeregisterImage', code: 'InvalidAMIID.Unavailable', message: '<b>ami-own</b> gone' },
      ['Deregister image failed', 'InvalidAMIID.Unavailable: <b>ami-own</b> gone'],
    ],
    [
      'access is refused',
      { kind: 'access-denied', operation: 'DeregisterImage', message: 'not allowed' },
      ['Access denied', 'DeregisterImage was refused: not allowed'],
    ],
    [
      'the engine is silent',
      { kind: 'engine-did-not-answer', operation: 'DeregisterImage' },
      [`The EmuForge engine at ${endpoint} did not answer`],
    ],
    [
      'the emulator is silent',
      { kind: 'emulator-did-not-answer', operation: 'DeregisterImage', message: 'timed out' },
      ['The emulator did not answer', 'timed out'],
    ],
  ])('keeps the dialog, the typed ID and the image when %s', async (_name, failure, texts) => {
    vi.mocked(deregisterImage).mockRejectedValueOnce(refusal(failure));
    open(mine);
    await askToDeregister(own.id);
    type(own.id);
    act(() => dialogAction('Deregister image').click());
    for (const text of texts) {
      await waitFor(() => expect(dialog().findContent().getElement()).toHaveTextContent(text));
    }
    expect(typed()?.getInputValue()).toBe(own.id);
    expect(dialogAction('Deregister image').getElement()).toBeEnabled();
    expect(ids()).toEqual([own.id, other.id]);
    expect(deregisterImage).toHaveBeenCalledTimes(1);
    expect(successText()).toBeUndefined();
  });

  it('names DeregisterImage and makes the action unavailable on a 501', async () => {
    vi.mocked(deregisterImage).mockRejectedValueOnce(
      refusal({ kind: 'not-implemented', operation: 'DeregisterImage' }),
    );
    open(mine);
    await askToDeregister(own.id);
    type(own.id);
    act(() => dialogAction('Deregister image').click());
    await waitFor(() =>
      expect(page.findFlashbar()?.findItemsByType('info')[0]?.getElement()).toHaveTextContent(
        '501 Not Implemented for DeregisterImage',
      ),
    );
    expect(page.findModal()).toBeNull();
    expect(ids()).toEqual([own.id, other.id]);
    const action = headerAction('Deregister image');
    expect(action.getElement()).toHaveAttribute('aria-disabled', 'true');
    act(() => action.click());
    expect(page.findModal()).toBeNull();
    expect(deregisterImage).toHaveBeenCalledOnce();
  });
});
