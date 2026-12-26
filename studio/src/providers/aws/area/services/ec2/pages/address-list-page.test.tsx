import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { createContext, use, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import {
  associateAddress,
  disassociateAddress,
  listAddresses,
  releaseAddress,
  type ElasticAddress,
} from '../address-api';
import { getInstance, getTerminationProtection, listInstances, type Instance } from '../api';
import { listInstanceSources, type InstanceSource } from '../instance-source-api';

vi.mock('../address-api', async (original) => ({
  ...(await original<typeof import('../address-api')>()),
  associateAddress: vi.fn(),
  disassociateAddress: vi.fn(),
  listAddresses: vi.fn(),
  releaseAddress: vi.fn(),
}));

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  getInstance: vi.fn(),
  getTerminationProtection: vi.fn(),
  listInstances: vi.fn(),
}));

vi.mock('../instance-source-api', async (original) => ({
  ...(await original<typeof import('../instance-source-api')>()),
  listInstanceSources: vi.fn(),
}));

// The screens as the service registers them, whether or not `screens.ts` already collects them.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { addressScreens } = await import('../address-screens');
  return { SCREENS: [...SCREENS.filter((screen) => !addressScreens.includes(screen)), ...addressScreens] };
});

const endpoint = 'http://127.0.0.1:8311';
const connection: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
/** Each state of a connection that is not connected, in the area's words. */
const LOST: [string, AreaConnection['result'], string][] = [
  [
    'the emulator not answering',
    {
      kind: 'emulator-unreachable',
      checkedAt: 1,
      emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' },
      reason: 'connect_failed',
      message: '',
    },
    'Not answering at https://127.0.0.1:9311.',
  ],
  [
    'the engine not answering',
    { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: 9311 },
    `The EmuForge engine at ${endpoint} is not answering.`,
  ],
];
const signal = expect.any(AbortSignal) as unknown as AbortSignal;

const FREE: ElasticAddress = {
  publicIp: '3.0.0.1',
  allocationId: 'eipalloc-free',
  domain: 'vpc',
  pool: 'amazon',
  borderGroup: 'us-east-1',
  tags: [{ key: 'team', value: '<b>core</b>' }],
};
const BOUND: ElasticAddress = {
  ...FREE,
  publicIp: '3.0.0.2',
  allocationId: 'eipalloc-bound',
  associationId: 'eipassoc-2',
  instanceId: 'i-running',
  interfaceId: 'eni-2',
  privateIp: '172.31.0.4',
  tags: [],
};
const RUNNING: InstanceSource = {
  id: 'i-running',
  name: 'web',
  state: 'running',
  type: 't3.micro',
  publicIp: '3.0.0.2',
  privateIp: '172.31.0.4',
  devices: [],
};
const STOPPED: InstanceSource = { id: 'i-stopped', state: 'stopped', type: 't3.nano', devices: [] };

const instance = (id: string, publicIp?: string): Instance => ({
  id,
  state: 'running',
  groups: [],
  volumes: [],
  tags: [],
  ...(publicIp === undefined ? {} : { publicIp }),
});

const page = createWrapper(document.body);

const Connection = createContext(connection);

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
      connection={use(Connection)}
    />
  );
}

function open() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], {
    initialEntries: ['/aws/ec2/addresses'],
  });
  const client = new QueryClient();
  const area = (value: AreaConnection) => (
    <Connection value={value}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(area(connection));
  /** The next connection check's answer. */
  const report = (result: AreaConnection['result']) => {
    view.rerender(area({ ...connection, result }));
  };
  return { router, report };
}

function table() {
  const found = page.findTable();
  if (found === null) throw new Error('Missing table');
  return found;
}

/** The cells of each row after its radio. */
const rows = () =>
  table()
    .findRows()
    .map((_, row) =>
      [2, 3, 4, 5, 6].map(
        (column) =>
          table()
            .findBodyCell(row + 1, column)
            ?.getElement().textContent,
      ),
    );
const freeRow = ({ publicIp, allocationId }: ElasticAddress) => [publicIp, allocationId, '-', '-', '-'];
const boundRow = ({ publicIp, allocationId, instanceId, privateIp, associationId }: ElasticAddress) => [
  publicIp,
  allocationId,
  instanceId,
  privateIp,
  associationId,
];
const expectRows = (expected: unknown[]) => waitFor(() => expect(rows()).toEqual(expected));

type ActionName = 'Refresh' | 'Associate address' | 'Disassociate address' | 'Release address';
const ACTION_ORDER: ActionName[] = ['Refresh', 'Associate address', 'Disassociate address', 'Release address'];
function action(name: ActionName) {
  const found = table().findHeaderSlot()?.findHeader()?.findActions()?.findAllButtons()[ACTION_ORDER.indexOf(name)];
  if (found === undefined) throw new Error(`Missing ${name}`);
  expect(found.getElement()).toHaveAccessibleName(name);
  return found;
}

const select = (row: number) => act(() => table().findRowSelectionArea(row)?.click());

function modal() {
  const found = page.findModal();
  if (found === null) throw new Error('Missing dialog');
  return found;
}
const modalButton = (which: 'cancel' | 'confirm') => {
  const found = modal().findFooter()?.findAllButtons()[which === 'cancel' ? 0 : 1];
  if (found === undefined) throw new Error(`Missing ${which}`);
  return found;
};
const confirm = () => act(() => modalButton('confirm').click());
const dismiss = () => act(() => modalButton('cancel').click());

async function openDialog(row: number, name: ActionName) {
  select(row);
  act(() => action(name).click());
  await waitFor(() => expect(page.findModal()).not.toBeNull());
}

function instances() {
  const found = modal().findContent().findSelect();
  if (found === null) throw new Error('Missing instance selector');
  return found;
}
async function openInstances(id: string) {
  act(() => instances().openDropdown());
  await waitFor(() => expect(instances().findDropdown().findOptionByValue(id)).not.toBeNull());
}
/** Chooses an open list's option and lets the field retire that list, as it does before a user can open it again. */
async function selectInstance(id: string) {
  await act(async () => {
    instances().selectOptionByValue(id);
    await Promise.resolve();
  });
}
async function chooseInstance(id: string) {
  await openInstances(id);
  await selectInstance(id);
}
const typeId = (value: string) => act(() => modal().findContent().findInput()?.setInputValue(value));

const success = () => page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
const expectSuccess = (words: string) => waitFor(() => expect(success()).toHaveTextContent(words));

const refusal = (operation: string, message: string) =>
  new RequestError({ kind: 'other', operation, code: 'Refused', message });

/** The four failures with a state of their own, and what each says of `operation`. */
const failuresOf = (operation: string): [RequestFailure, string[]][] => [
  [
    { kind: 'access-denied', operation, message: 'No <b>policy</b>' },
    ['Access denied', `${operation} was refused: No <b>policy</b>`],
  ],
  [{ kind: 'engine-did-not-answer', operation }, [`The EmuForge engine at ${endpoint} did not answer`]],
  [{ kind: 'emulator-did-not-answer', operation, message: 'Gone' }, ['The emulator did not answer', 'Gone']],
  [
    { kind: 'not-implemented', operation },
    ['Not implemented by the emulator', `The emulator answered 501 Not Implemented for ${operation}`],
  ],
];
const expectWords = (element: Element | undefined, words: readonly string[]) => {
  for (const word of words) expect(element).toHaveTextContent(word);
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(listAddresses).mockResolvedValue([FREE, BOUND]);
  vi.mocked(listInstanceSources).mockResolvedValue({ items: [RUNNING, STOPPED] });
  vi.mocked(getTerminationProtection).mockResolvedValue(false);
  vi.mocked(associateAddress).mockResolvedValue('eipassoc-new');
  vi.mocked(disassociateAddress).mockResolvedValue();
  vi.mocked(releaseAddress).mockResolvedValue();
});

afterEach(() => vi.unstubAllGlobals());

describe('the Elastic IP address list', () => {
  it('reads every address once and shows what the emulator gave for free and bound ones', async () => {
    open();
    expect(table().findLoadingText()?.getElement()).toHaveTextContent('Loading Elastic IP addresses…');
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    expect(listAddresses).toHaveBeenCalledExactlyOnceWith(endpoint, signal);
    const details = () =>
      Object.fromEntries(
        (page.findKeyValuePairs()?.findItems() ?? []).map((item) => [
          item.findLabel()?.getElement().textContent,
          item.findValue()?.getElement().textContent,
        ]),
      );
    select(1);
    expect(details()).toEqual({
      'Public IP address': '3.0.0.1',
      'Allocation ID': 'eipalloc-free',
      'Association ID': '-',
      'Instance ID': '-',
      'Network interface ID': '-',
      'Private IP address': '-',
      Domain: 'vpc',
      'Public IPv4 pool': 'amazon',
      'Network border group': 'us-east-1',
      Tags: 'team: <b>core</b>',
    });
    select(2);
    expect(details()).toMatchObject({
      'Association ID': 'eipassoc-2',
      'Instance ID': 'i-running',
      'Network interface ID': 'eni-2',
      'Private IP address': '172.31.0.4',
      Tags: '-',
    });
  });

  it('says there is none, and shows a refusal with Retry', async () => {
    vi.mocked(listAddresses).mockRejectedValueOnce(refusal('DescribeAddresses', '<i>No</i>'));
    vi.mocked(listAddresses).mockResolvedValueOnce([]);
    open();
    const slot = () => table().findEmptySlot();
    await waitFor(() => expect(slot()?.getElement()).toHaveTextContent('Could not load Elastic IP addresses.'));
    expect(slot()?.getElement()).toHaveTextContent('Refused: <i>No</i>');
    expect(slot()?.findButton()?.getElement()).toHaveTextContent('Retry');
    act(() => slot()?.findButton()?.click());
    await waitFor(() => expect(slot()?.getElement()).toHaveTextContent('No Elastic IP addresses found.'));
  });

  it('keeps the newer of two rereads when the earlier one answers last', async () => {
    vi.mocked(getInstance).mockResolvedValue({ found: true, instance: instance('i-running') });
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-stopped');
    const early = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValueOnce(early.promise);
    confirm();
    await expectSuccess('Associated 3.0.0.1 with i-stopped.');
    await waitFor(() => expect(page.findModal()).toBeNull());

    await openDialog(2, 'Disassociate address');
    const freed: ElasticAddress = { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] };
    vi.mocked(listAddresses).mockResolvedValueOnce([freed]);
    confirm();
    await expectRows([freeRow(freed)]);
    await act(async () => {
      early.resolve([FREE, BOUND]);
      await early.promise;
    });
    expect(rows()).toEqual([freeRow(freed)]);
    // The page's read, the one of the opened association dialog, and one after each change.
    expect(listAddresses).toHaveBeenCalledTimes(4);
  });

  it.each<[RequestFailure, string]>([
    [{ kind: 'access-denied', operation: 'DescribeAddresses', message: 'No policy' }, 'Access denied'],
    [{ kind: 'engine-did-not-answer', operation: 'DescribeAddresses' }, `engine at ${endpoint} did not answer`],
    [
      { kind: 'emulator-did-not-answer', operation: 'DescribeAddresses', message: 'Gone' },
      'The emulator did not answer',
    ],
    [{ kind: 'not-implemented', operation: 'DescribeAddresses' }, '501 Not Implemented for DescribeAddresses'],
  ])('shows a read that ends in %o as its own state', async (failure, words) => {
    vi.mocked(listAddresses).mockRejectedValue(new RequestError(failure));
    open();
    await waitFor(() => expect(table().findEmptySlot()?.getElement()).toHaveTextContent(words));
  });

  it('makes Refresh and Retry unavailable once the read is answered 501', async () => {
    vi.mocked(listAddresses).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeAddresses' }),
    );
    open();
    const retry = () => table().findEmptySlot()?.findButton();
    await waitFor(() => expect(retry()?.getElement()).toHaveTextContent('Retry'));
    expect(retry()?.isDisabled()).toBe(true);
    expect(action('Refresh').isDisabled()).toBe(true);
    act(() => retry()?.click());
    act(() => action('Refresh').click());
    expect(table().findEmptySlot()?.getElement()).toHaveTextContent('501 Not Implemented for DescribeAddresses');
    expect(listAddresses).toHaveBeenCalledOnce();
  });

  it('pages the one answer and drops the selection with its page', async () => {
    const many = Array.from({ length: 26 }, (_, index) => ({
      ...FREE,
      publicIp: `3.0.1.${String(index)}`,
      allocationId: `eipalloc-${String(index)}`,
    }));
    vi.mocked(listAddresses).mockResolvedValue(many);
    open();
    await waitFor(() => expect(rows()).toHaveLength(25));
    select(1);
    act(() => table().findPagination()?.findNextPageButton().click());
    expect(rows()).toEqual(many.slice(25).map(freeRow));
    expect(table().findSelectedRows()).toHaveLength(0);
    act(() => table().findPagination()?.findPreviousPageButton().click());
    expect(rows()).toHaveLength(25);
    expect(table().findSelectedRows()).toHaveLength(0);
    expect(listAddresses).toHaveBeenCalledOnce();
  });

  it('offers each action only where it applies and says why release is blocked', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    const disabled = () => ACTION_ORDER.slice(1).map((name) => action(name).isDisabled());
    expect(disabled()).toEqual([true, true, true]);
    select(1);
    expect(disabled()).toEqual([false, true, false]);
    select(2);
    expect(disabled()).toEqual([true, false, true]);
    expect(page.findAllContainers().at(-1)?.getElement()).toHaveTextContent(
      'Disassociate this address before releasing it.',
    );
  });
});

describe('associate an address', () => {
  it('offers every instance page by ID and warns only where an address is replaced', async () => {
    vi.mocked(listInstanceSources)
      .mockResolvedValueOnce({ items: [RUNNING], next: 'page-two' })
      .mockResolvedValueOnce({ items: [STOPPED] });
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    expect(modalButton('confirm').isDisabled()).toBe(true);
    expect(listInstanceSources).not.toHaveBeenCalled();
    await openInstances('i-running');
    const option = instances().findDropdown().findOptionByValue('i-running');
    const values = 'web · running · t3.micro · Public IP 3.0.0.2 · Private IP 172.31.0.4';
    expect(option?.getElement()).toHaveTextContent('i-running');
    expect(option?.getElement()).toHaveTextContent(values);
    const more = instances().findDropdownFooter()?.findButton();
    expect(more?.getElement()).toHaveTextContent('Load more');
    act(() => more?.click());
    await waitFor(() => expect(instances().findDropdown().findOptionByValue('i-stopped')).not.toBeNull());
    expect(vi.mocked(listInstanceSources).mock.calls).toEqual([
      [endpoint, undefined, signal],
      [endpoint, 'page-two', signal],
    ]);
    await selectInstance('i-running');
    const warning = () => modal().findContent().findAlert()?.getElement();
    expect(warning()).toHaveTextContent('Current public IP address: 3.0.0.2');
    expect(warning()).toHaveTextContent('This replaces the instance’s current public IP address.');
    vi.mocked(listInstanceSources).mockResolvedValue({ items: [RUNNING, STOPPED] });
    await chooseInstance('i-stopped');
    expect(warning()).toBeUndefined();
    dismiss();
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(associateAddress).not.toHaveBeenCalled();
  });

  it('sends the two IDs once, then shows the new and the displaced row and the instance’s new address', async () => {
    const write = deferred<string | undefined>();
    vi.mocked(associateAddress).mockReturnValue(write.promise);
    const { router } = open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    confirm();
    confirm();
    expect(associateAddress).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { allocationId: 'eipalloc-free', instanceId: 'i-running' },
      signal,
    );
    expect(success()).toBeUndefined();
    const joined = { ...BOUND, publicIp: FREE.publicIp, allocationId: FREE.allocationId } as ElasticAddress;
    const displaced: ElasticAddress = { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] };
    vi.mocked(listAddresses).mockResolvedValue([joined, displaced]);
    act(() => write.resolve('eipassoc-new'));
    await expectSuccess('Associated 3.0.0.1 with i-running.');
    expect(page.findModal()).toBeNull();
    await expectRows([boundRow(joined), freeRow(displaced)]);
    expect(success()).toHaveTextContent('Associated 3.0.0.1 with i-running.');

    vi.mocked(listInstances).mockResolvedValue({ instances: [instance('i-running', '3.0.0.1')] });
    vi.mocked(getInstance).mockResolvedValue({ found: true, instance: instance('i-running', '3.0.0.1') });
    await act(() => router.navigate('/aws/ec2/instances'));
    await waitFor(() => expect(table().findRows()[0]?.getElement()).toHaveTextContent('3.0.0.1'));
    await act(() => router.navigate('/aws/ec2/instances/instance/i-running'));
    await waitFor(() =>
      expect(
        page
          .findAllKeyValuePairs()
          .flatMap((pairs) => pairs.findItems())
          .find((item) => item.findLabel()?.getElement().textContent === 'Public IPv4')
          ?.findValue()
          ?.getElement(),
      ).toHaveTextContent('3.0.0.1'),
    );
  });

  const DISPLACES = '3.0.0.2 (eipalloc-bound) will be disassociated from it and will stay allocated.';
  const warning = () => modal().findContent().findAlert()?.getElement();

  it('names the allocation that is displaced, before as a warning and after as the reread gives it', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    expect(warning()).toHaveTextContent(`This replaces the instance’s current public IP address. ${DISPLACES}`);
    const reread = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(reread.promise);
    confirm();
    await expectSuccess('Associated 3.0.0.1 with i-running. Reading the association of 3.0.0.2 (eipalloc-bound)…');
    expect(success()).not.toHaveTextContent('stays allocated');
    const joined = { ...BOUND, publicIp: FREE.publicIp, allocationId: FREE.allocationId } as ElasticAddress;
    await act(async () => {
      reread.resolve([joined, { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] }]);
      await reread.promise;
    });
    await expectSuccess(
      'Associated 3.0.0.1 with i-running. 3.0.0.2 (eipalloc-bound) is no longer associated and stays allocated.',
    );
  });

  it.each<[string, () => Promise<ElasticAddress[]>, string]>([
    ['still bound', () => Promise.resolve([FREE, BOUND]), '3.0.0.2 (eipalloc-bound) is associated with i-running.'],
    ['gone', () => Promise.resolve([FREE]), '3.0.0.2 (eipalloc-bound) is no longer in the address list.'],
    [
      'unread',
      () => Promise.reject(refusal('DescribeAddresses', 'No')),
      'The association of 3.0.0.2 (eipalloc-bound) could not be read.',
    ],
  ])('does not claim the displacement when the reread shows the address %s', async (_, answer, words) => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    vi.mocked(listAddresses).mockImplementation(answer);
    confirm();
    await expectSuccess(`Associated 3.0.0.1 with i-running. ${words}`);
    expect(success()).not.toHaveTextContent('stays allocated');
  });

  it.each<[string, ElasticAddress]>([
    ['no listed address has the public IP', { ...BOUND, publicIp: '3.0.0.9' }],
    ['the address is bound to another instance', { ...BOUND, instanceId: 'i-other' }],
    ['the address has no association', { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] }],
  ])('keeps the replacement warning alone when %s', async (_, listed) => {
    vi.mocked(listAddresses).mockResolvedValue([FREE, listed]);
    open();
    await waitFor(() => expect(rows()).toHaveLength(2));
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    expect(warning()).toHaveTextContent(/This replaces the instance’s current public IP address\.$/);
    confirm();
    await expectSuccess('Associated 3.0.0.1 with i-running.');
    expect(success()?.textContent).toBe('Associated 3.0.0.1 with i-running.');
  });

  it('names no displaced allocation while the addresses are read again', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    vi.mocked(associateAddress).mockRejectedValue(refusal('AssociateAddress', 'Not now'));
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    expect(warning()).toHaveTextContent(DISPLACES);
    const reread = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(reread.promise);
    confirm();
    await waitFor(() => expect(modal().findContent().getElement()).toHaveTextContent('Refused: Not now'));
    expect(warning()).toHaveTextContent(/This replaces the instance’s current public IP address\.$/);
    await act(async () => {
      reread.resolve([FREE, BOUND]);
      await reread.promise;
    });
    await waitFor(() => expect(warning()).toHaveTextContent(DISPLACES));
  });

  it('reads the addresses again on opening and holds the confirmation until the answer', async () => {
    vi.mocked(listAddresses).mockResolvedValueOnce([FREE]);
    open();
    await expectRows([freeRow(FREE)]);
    const reread = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(reread.promise);
    await openDialog(1, 'Associate address');
    expect(listAddresses).toHaveBeenCalledTimes(2);
    await chooseInstance('i-running');
    const content = () => modal().findContent().getElement();
    expect(warning()).toHaveTextContent(/This replaces the instance’s current public IP address\.$/);
    expect(content()).toHaveTextContent('Reading the Elastic IP addresses again…');
    expect(modalButton('confirm').isDisabled()).toBe(true);
    confirm();
    expect(associateAddress).not.toHaveBeenCalled();
    await act(async () => {
      // Associated outside Studio after the page was read.
      reread.resolve([FREE, BOUND]);
      await reread.promise;
    });
    await waitFor(() => expect(warning()).toHaveTextContent(DISPLACES));
    expect(content()).not.toHaveTextContent('Reading the Elastic IP addresses again…');
    expect(modalButton('confirm').isDisabled()).toBe(false);
    confirm();
    await expectSuccess('Associated 3.0.0.1 with i-running. 3.0.0.2 (eipalloc-bound) is associated with i-running.');
  });

  it('holds the confirmation when that read fails, until Retry reads the addresses', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    vi.mocked(listAddresses).mockRejectedValueOnce(refusal('DescribeAddresses', '<i>No</i>'));
    await openDialog(1, 'Associate address');
    const failed = () => modal().findContent().findAlert();
    await waitFor(() => expect(failed()?.getElement()).toHaveTextContent('Could not load Elastic IP addresses.'));
    expect(failed()?.getElement()).toHaveTextContent('Refused: <i>No</i>');
    expect(failed()?.getElement().closest('[aria-live="polite"]')).not.toBeNull();
    await chooseInstance('i-stopped');
    expect(modalButton('confirm').isDisabled()).toBe(true);
    const retry = failed()?.findActionSlot()?.findButton();
    expect(retry?.getElement()).toHaveTextContent('Retry');
    retry?.focus();
    act(() => retry?.click());
    await waitFor(() => expect(modalButton('confirm').isDisabled()).toBe(false));
    expect(failed()).toBeNull();
    expect(listAddresses).toHaveBeenCalledTimes(3);
    expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    await waitFor(() => expect(instances().findTrigger().getElement()).toHaveFocus());
  });

  it('makes that Retry unavailable when the read is answered 501, and keeps the choice', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    vi.mocked(listAddresses).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeAddresses' }),
    );
    await openDialog(1, 'Associate address');
    const failed = () => modal().findContent().findAlert();
    await waitFor(() => expect(failed()?.getElement()).toHaveTextContent('501 Not Implemented for DescribeAddresses'));
    expect(failed()?.getElement()).not.toHaveTextContent('once the Elastic IP addresses are read again');
    await chooseInstance('i-stopped');
    const retry = failed()?.findActionSlot()?.findButton();
    expect(retry?.getElement()).toHaveTextContent('Retry');
    expect(retry?.isDisabled()).toBe(true);
    act(() => retry?.click());
    expect(listAddresses).toHaveBeenCalledTimes(2);
    expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    expect(modalButton('confirm').isDisabled()).toBe(true);
  });

  it.each(['the list', 'the displaced address'])('keeps its result when %s is read first', async (first) => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    const list = deferred<ElasticAddress[]>();
    const displacement = deferred<ElasticAddress[]>();
    const reads = vi.mocked(listAddresses).mock.calls.length;
    // The list on screen is read again with the answer of the write, the displaced address once its result is shown.
    vi.mocked(listAddresses).mockReturnValueOnce(list.promise).mockReturnValueOnce(displacement.promise);
    confirm();
    const READING = 'Associated 3.0.0.1 with i-running. Reading the association of 3.0.0.2 (eipalloc-bound)…';
    const READ =
      'Associated 3.0.0.1 with i-running. 3.0.0.2 (eipalloc-bound) is no longer associated and stays allocated.';
    await expectSuccess(READING);
    expect(listAddresses).toHaveBeenCalledTimes(reads + 2);
    const joined = { ...BOUND, publicIp: FREE.publicIp, allocationId: FREE.allocationId } as ElasticAddress;
    const after: ElasticAddress[] = [joined, { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] }];
    const before = [freeRow(FREE), boundRow(BOUND)];
    const now = [boundRow(joined), ['3.0.0.2', 'eipalloc-bound', '-', '-', '-']];
    if (first === 'the list') {
      await act(async () => list.resolve(after));
      await expectRows(now);
      expect(success()).toHaveTextContent(READING);
      await act(async () => displacement.resolve(after));
      await expectSuccess(READ);
    } else {
      await act(async () => displacement.resolve(after));
      await expectSuccess(READ);
      expect(rows()).toEqual(before);
      await act(async () => list.resolve(after));
    }
    await expectRows(now);
    expect(success()).toHaveTextContent(READ);
  });

  it.each([
    ...failuresOf('DescribeAddresses'),
    [refusal('DescribeAddresses', '<b>No</b>').failure, ['Refused: <b>No</b>']],
  ] satisfies [RequestFailure, string[]][])(
    'keeps its result and says why the displaced address was not read: %o',
    async (failure, words) => {
      open();
      await expectRows([freeRow(FREE), boundRow(BOUND)]);
      await openDialog(1, 'Associate address');
      await chooseInstance('i-running');
      vi.mocked(listAddresses).mockRejectedValue(new RequestError(failure));
      confirm();
      await expectSuccess(
        'Associated 3.0.0.1 with i-running. The association of 3.0.0.2 (eipalloc-bound) could not be read.',
      );
      expectWords(success(), words);
    },
  );

  it.each(LOST)('keeps its result and names %s when the displaced address was refused', async (_, lost, words) => {
    const { report } = open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    const displacement = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(displacement.promise);
    confirm();
    await expectSuccess('Associated 3.0.0.1 with i-running. Reading the association of 3.0.0.2 (eipalloc-bound)…');
    // Lost after the write was answered, while the read that follows it is still out.
    report(lost);
    await act(async () => displacement.reject(refusal('DescribeAddresses', 'No')));
    await expectSuccess(
      `Associated 3.0.0.1 with i-running. The association of 3.0.0.2 (eipalloc-bound) could not be read. ${words}`,
    );
  });

  it('announces the replacement in a region that was there before the choice', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    const regions = [...modal().findContent().getElement().querySelectorAll('[aria-live="polite"]')];
    expect(warning()).toBeUndefined();
    await chooseInstance('i-running');
    const region = warning()?.closest('[aria-live="polite"]');
    expect(regions).toContain(region);
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(region).toHaveTextContent(DISPLACES);
  });

  it('shows every value of the chosen instance in the closed field without cutting it', async () => {
    const name = 'a-long-instance-name-'.repeat(10);
    vi.mocked(listInstanceSources).mockResolvedValue({ items: [{ ...RUNNING, name }] });
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-running');
    const values = `${name} · running · t3.micro · Public IP 3.0.0.2 · Private IP 172.31.0.4`;
    const trigger = instances().findTrigger();
    expect(trigger.getElement()).toHaveTextContent('i-running');
    const details = trigger.find('[style*="overflow-wrap"]')?.getElement();
    expect(details?.textContent).toBe(values);
    expect(details).toHaveStyle({ whiteSpace: 'normal', overflowWrap: 'anywhere' });
  });

  it('keeps the choice and shows why a terminated target was refused', async () => {
    const write = deferred<string | undefined>();
    vi.mocked(associateAddress).mockReturnValue(write.promise);
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-stopped');
    confirm();
    confirm();
    dismiss();
    expect(modalButton('confirm').isDisabled()).toBe(true);
    expect(modalButton('cancel').isDisabled()).toBe(true);
    expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    expect(success()).toBeUndefined();
    await act(async () => write.reject(refusal('AssociateAddress', '<b>i-stopped</b> is terminated')));
    await waitFor(() =>
      expect(modal().findContent().findAlert()?.getElement()).toHaveTextContent(
        'Refused: <b>i-stopped</b> is terminated',
      ),
    );
    expect(associateAddress).toHaveBeenCalledOnce();
    expect(success()).toBeUndefined();
    expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    await waitFor(() => expect(modalButton('confirm').isDisabled()).toBe(false));
  });

  it('tells an empty from a refused instance read, and reads again on every opening', async () => {
    vi.mocked(listInstanceSources)
      .mockRejectedValueOnce(refusal('DescribeInstances', 'Not now'))
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValue({ items: [STOPPED] });
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    act(() => instances().openDropdown());
    const status = () => instances().findStatusIndicator()?.getElement();
    await waitFor(() => expect(status()).toHaveTextContent('Refused: Not now'));
    act(() => instances().findErrorRecoveryButton()?.click());
    await waitFor(() => expect(status()).toHaveTextContent('No instances found.'));
    act(() => instances().closeDropdown());
    await openInstances('i-stopped');
    expect(listInstanceSources).toHaveBeenCalledTimes(3);
  });
});

describe('the instance choice', () => {
  const [denied, engine, emulator, lacking] = failuresOf('DescribeInstances');

  it.each([denied, engine, emulator] as [RequestFailure, string[]][])(
    'shows %o as its own state, then the instances on Retry',
    async (failure, [state = '', reason = '']) => {
      vi.mocked(listInstanceSources).mockRejectedValueOnce(new RequestError(failure));
      open();
      await expectRows([freeRow(FREE), boundRow(BOUND)]);
      await openDialog(1, 'Associate address');
      act(() => instances().openDropdown());
      const status = () => instances().findStatusIndicator()?.getElement();
      await waitFor(() => expect(status()).toHaveTextContent(state));
      // The one-line status of a choice carries the answer's reason for a refusal alone.
      if (failure.kind === 'access-denied') {
        expect(reason).toBe('DescribeInstances was refused: No <b>policy</b>');
        expect(status()).toHaveTextContent(reason);
      }
      act(() => instances().findErrorRecoveryButton()?.click());
      await waitFor(() => expect(instances().findDropdown().findOptionByValue('i-stopped')).not.toBeNull());
      expect(listInstanceSources).toHaveBeenCalledTimes(2);
    },
  );

  it('names DescribeInstances answered 501, keeps the choice made and reads no more', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Associate address');
    await chooseInstance('i-stopped');
    vi.mocked(listInstanceSources).mockRejectedValue(new RequestError((lacking as [RequestFailure, string[]])[0]));
    act(() => instances().openDropdown());
    const words = '501 Not Implemented for DescribeInstances';
    const field = () => modal().findContent().findFormField()?.findControl()?.getElement();
    await waitFor(() => expect(field()).toHaveTextContent(`${words}, so Studio cannot show the instances.`));
    expect(instances().findErrorRecoveryButton()).toBeNull();
    await act(async () => {
      instances().closeDropdown();
      await Promise.resolve();
    });
    act(() => instances().openDropdown());
    await waitFor(() => expect(instances().findDropdown().getElement()).toHaveTextContent(words));
    expect(listInstanceSources).toHaveBeenCalledTimes(2);
    expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    expect(modalButton('confirm').isDisabled()).toBe(false);
  });
});

describe('disassociate an address', () => {
  it.each([
    ['another public IP', '3.0.0.77', 'Instance i-running has the public IP address 3.0.0.77.'],
    ['none', undefined, 'Instance i-running has no public IP address.'],
  ])('sends the association ID alone and reports the instance’s actual address: %s', async (_, publicIp, words) => {
    vi.mocked(getInstance).mockResolvedValue({ found: true, instance: instance('i-running', publicIp) });
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(2, 'Disassociate address');
    expect(modal().findContent().getElement()).toHaveTextContent('3.0.0.2');
    expect(modal().findContent().getElement()).toHaveTextContent('i-running');
    dismiss();
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(disassociateAddress).not.toHaveBeenCalled();

    act(() => action('Disassociate address').click());
    await waitFor(() => expect(page.findModal()).not.toBeNull());
    const freed: ElasticAddress = { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] };
    vi.mocked(listAddresses).mockResolvedValue([FREE, freed]);
    confirm();
    await expectSuccess('Disassociated 3.0.0.2.');
    await expectSuccess(words);
    await expectRows([freeRow(FREE), freeRow(freed)]);
    expect(disassociateAddress).toHaveBeenCalledExactlyOnceWith(endpoint, 'eipassoc-2', signal);
  });

  it('keeps the dialog with the reason of a refusal', async () => {
    const write = deferred<undefined>();
    vi.mocked(disassociateAddress).mockReturnValue(write.promise);
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(2, 'Disassociate address');
    confirm();
    confirm();
    dismiss();
    expect(modalButton('confirm').isDisabled()).toBe(true);
    expect(modalButton('cancel').isDisabled()).toBe(true);
    expect(success()).toBeUndefined();
    await act(async () => write.reject(refusal('DisassociateAddress', 'Already gone')));
    await waitFor(() =>
      expect(modal().findContent().findAlert()?.getElement()).toHaveTextContent('Refused: Already gone'),
    );
    expect(disassociateAddress).toHaveBeenCalledOnce();
    expect(modal().findContent().getElement()).toHaveTextContent('i-running');
    expect(modalButton('confirm').isDisabled()).toBe(false);
    expect(success()).toBeUndefined();
  });

  it.each(['the list', 'the instance'])('keeps its result when %s is read first', async (first) => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(2, 'Disassociate address');
    const list = deferred<ElasticAddress[]>();
    const target = deferred<Awaited<ReturnType<typeof getInstance>>>();
    vi.mocked(listAddresses).mockReturnValueOnce(list.promise);
    vi.mocked(getInstance).mockReturnValueOnce(target.promise);
    confirm();
    const READING = 'Disassociated 3.0.0.2. Reading the public IP address of i-running…';
    const READ = 'Disassociated 3.0.0.2. Instance i-running has no public IP address.';
    await expectSuccess(READING);
    await waitFor(() => expect(getInstance).toHaveBeenCalledOnce());
    const freed: ElasticAddress = { publicIp: '3.0.0.2', allocationId: 'eipalloc-bound', tags: [] };
    const now = [freeRow(FREE), freeRow(freed)];
    if (first === 'the list') {
      await act(async () => list.resolve([FREE, freed]));
      await expectRows(now);
      expect(success()).toHaveTextContent(READING);
      await act(async () => target.resolve({ found: true, instance: instance('i-running') }));
      await expectSuccess(READ);
    } else {
      await act(async () => target.resolve({ found: true, instance: instance('i-running') }));
      await expectSuccess(READ);
      expect(rows()).toEqual([freeRow(FREE), boundRow(BOUND)]);
      await act(async () => list.resolve([FREE, freed]));
    }
    await expectRows(now);
    expect(success()).toHaveTextContent(READ);
  });

  it.each([
    ...failuresOf('DescribeInstances'),
    [refusal('DescribeInstances', '<b>No</b>').failure, ['Refused: <b>No</b>']],
  ] satisfies [RequestFailure, string[]][])(
    'keeps its result and says why the instance was not read: %o',
    async (failure, words) => {
      vi.mocked(getInstance).mockRejectedValue(new RequestError(failure));
      open();
      await expectRows([freeRow(FREE), boundRow(BOUND)]);
      await openDialog(2, 'Disassociate address');
      confirm();
      await expectSuccess('Disassociated 3.0.0.2. The public IP address of i-running could not be read.');
      expectWords(success(), words);
    },
  );

  it.each(LOST)('keeps its result and names %s when the instance was refused', async (_, lost, words) => {
    const { report } = open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(2, 'Disassociate address');
    const target = deferred<Awaited<ReturnType<typeof getInstance>>>();
    vi.mocked(getInstance).mockReturnValue(target.promise);
    confirm();
    await expectSuccess('Disassociated 3.0.0.2. Reading the public IP address of i-running…');
    report(lost);
    await act(async () => target.reject(refusal('DescribeInstances', 'No')));
    await expectSuccess(`Disassociated 3.0.0.2. The public IP address of i-running could not be read. ${words}`);
  });
});

describe('release an address', () => {
  it('asks for the exact allocation ID, sends it alone and removes the row', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Release address');
    typeId('eipalloc-fre');
    expect(modalButton('confirm').isDisabled()).toBe(true);
    dismiss();
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(releaseAddress).not.toHaveBeenCalled();

    act(() => action('Release address').click());
    await waitFor(() => expect(page.findModal()).not.toBeNull());
    typeId('eipalloc-free');
    vi.mocked(listAddresses).mockResolvedValue([BOUND]);
    confirm();
    // The reread without the row answers at once, before the dialog is gone.
    await expectSuccess('Released 3.0.0.1 (eipalloc-free).');
    await expectRows([boundRow(BOUND)]);
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(success()).toHaveTextContent('Released 3.0.0.1 (eipalloc-free).');
    expect(releaseAddress).toHaveBeenCalledExactlyOnceWith(endpoint, 'eipalloc-free', signal);
  });

  it('names the ID to type once', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Release address');
    const content = modal().findContent().getElement();
    expect(content).toHaveTextContent('Releasing 3.0.0.1 gives it up for good.');
    expect(content.textContent.match(/eipalloc-free/g)).toHaveLength(1);
    expect(content).toHaveTextContent('To confirm, type “eipalloc-free” in the field.');
  });

  it('keeps its result when the reread answers after it', async () => {
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Release address');
    typeId('eipalloc-free');
    const reread = deferred<ElasticAddress[]>();
    vi.mocked(listAddresses).mockReturnValue(reread.promise);
    confirm();
    await expectSuccess('Released 3.0.0.1 (eipalloc-free).');
    await act(async () => {
      reread.resolve([BOUND]);
      await reread.promise;
    });
    await expectRows([boundRow(BOUND)]);
    expect(success()).toHaveTextContent('Released 3.0.0.1 (eipalloc-free).');
  });

  it('keeps the reason and the row of an address that became bound meanwhile', async () => {
    const write = deferred<undefined>();
    vi.mocked(releaseAddress).mockReturnValue(write.promise);
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(1, 'Release address');
    typeId('eipalloc-free');
    confirm();
    confirm();
    expect(releaseAddress).toHaveBeenCalledOnce();
    expect(modalButton('confirm').isDisabled()).toBe(true);
    const nowBound = { ...BOUND, publicIp: FREE.publicIp, allocationId: FREE.allocationId } as ElasticAddress;
    vi.mocked(listAddresses).mockResolvedValue([nowBound, BOUND]);
    act(() => write.reject(refusal('ReleaseAddress', 'In use by <b>i-running</b>')));
    await waitFor(() =>
      expect(modal().findContent().getElement()).toHaveTextContent('Refused: In use by <b>i-running</b>'),
    );
    await expectRows([boundRow(nowBound), boundRow(BOUND)]);
    expect(modal().findContent().findInput()?.findNativeInput().getElement()).toHaveValue('eipalloc-free');
    expect(success()).toBeUndefined();
  });
});

it.each([
  ['Associate address', 'AssociateAddress', 1],
  ['Disassociate address', 'DisassociateAddress', 2],
  ['Release address', 'ReleaseAddress', 1],
] as const)('%s answered as not implemented names %s and becomes unavailable', async (name, operation, row) => {
  const failure = new RequestError({ kind: 'not-implemented', operation });
  vi.mocked(associateAddress).mockRejectedValue(failure);
  vi.mocked(disassociateAddress).mockRejectedValue(failure);
  vi.mocked(releaseAddress).mockRejectedValue(failure);
  open();
  await expectRows([freeRow(FREE), boundRow(BOUND)]);
  await openDialog(row, name);
  if (name === 'Associate address') await chooseInstance('i-stopped');
  if (name === 'Release address') typeId('eipalloc-free');
  confirm();
  const info = () => page.findFlashbar()?.findItemsByType('info')[0];
  await waitFor(() => expect(info()?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'));
  expect(info()?.findContent()?.getElement()).toHaveTextContent(operation);
  expect(action(name).isDisabled()).toBe(true);
});

const WRITES = [
  ['Associate address', 'AssociateAddress', 1, associateAddress],
  ['Disassociate address', 'DisassociateAddress', 2, disassociateAddress],
  ['Release address', 'ReleaseAddress', 1, releaseAddress],
] as const;

it.each(
  WRITES.flatMap(([name, operation, row, send]) =>
    failuresOf(operation)
      .filter(([failure]) => failure.kind !== 'not-implemented')
      .map(([failure, words]) => ({ name, row, send, failure, words, kind: failure.kind })),
  ),
)(
  '$name that ends in $kind keeps its dialog and input for another try',
  async ({ name, row, send, failure, words }) => {
    vi.mocked<(...args: never[]) => Promise<unknown>>(send).mockRejectedValue(new RequestError(failure));
    open();
    await expectRows([freeRow(FREE), boundRow(BOUND)]);
    await openDialog(row, name);
    if (name === 'Associate address') await chooseInstance('i-stopped');
    if (name === 'Release address') typeId('eipalloc-free');
    confirm();
    await waitFor(() => expectWords(modal().findContent().getElement(), words));
    expect(send).toHaveBeenCalledOnce();
    expect(success()).toBeUndefined();
    if (name === 'Associate address') {
      expect(instances().findTrigger().getElement()).toHaveTextContent('i-stopped');
    }
    if (name === 'Release address') {
      expect(modal().findContent().findInput()?.findNativeInput().getElement()).toHaveValue('eipalloc-free');
    }
    await waitFor(() => expect(modalButton('confirm').isDisabled()).toBe(false));
  },
);
