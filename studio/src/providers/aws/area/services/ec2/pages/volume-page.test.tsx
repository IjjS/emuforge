import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import AwsArea from '../../../index';
import * as instances from '../api';
import { EC2_KEYS } from '../queries';
import * as api from '../volume-api';
import { ATTACHMENT_CONFIRMATION_MS, VOLUME_KEYS, useVolumeListing } from '../volume-queries';

vi.mock('../volume-api', async (original) => ({
  ...(await original<typeof api>()),
  getVolume: vi.fn(),
  listVolumeInstances: vi.fn(),
  attachVolume: vi.fn(),
  detachVolume: vi.fn(),
  deleteVolume: vi.fn(),
  listVolumes: vi.fn(),
}));

vi.mock('../api', async (original) => ({
  ...(await original<typeof instances>()),
  listInstances: vi.fn(),
}));

// S2 wires the production routes. Register the detail and a listing observer in the area for this unit.
vi.mock('../screens', async () => {
  const [{ VolumePage }, { INSTANCES_NAVIGATION }, paths] = await Promise.all([
    import('./volume-page'),
    import('../navigation'),
    import('../volume-format'),
  ]);
  return {
    SCREENS: [
      {
        paths: [paths.VOLUME_PATTERN],
        title: 'Volume',
        crumbs: [{ text: 'Volumes', href: paths.VOLUMES_PATH }, { text: 'Volume' }],
        navigation: INSTANCES_NAVIGATION,
        Page: VolumePage,
      },
      {
        paths: [paths.VOLUMES_PATH],
        title: 'Volumes',
        crumbs: [{ text: 'Volumes' }],
        navigation: INSTANCES_NAVIGATION,
        Page: TestVolumeList,
      },
    ],
  };
});

const ID = 'vol-42';
const TARGET = { instanceId: 'i-42', device: '/dev/sdf' };
const PATH = '/aws/ec2/volumes';
const ENDPOINT = 'http://127.0.0.1:8311';
const connection: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
const emulator = { port: 9311, endpoint: 'https://127.0.0.1:9311' };
const notStarted: AreaConnection = {
  engineOrigin: ENDPOINT,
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
const Connection = createContext(connection);
const available: api.VolumeRead = {
  found: true,
  volume: { id: ID, size: 8, type: 'gp2', zone: 'us-east-1a', state: 'available', attachments: [] },
};
const attached: api.VolumeRead = {
  found: true,
  volume: { ...available.volume, state: 'in-use', attachments: [{ ...TARGET, state: 'attached' }] },
};
const attaching: api.VolumeRead = {
  found: true,
  volume: { ...attached.volume, attachments: [{ ...TARGET, state: 'attaching' }] },
};
const missing: api.VolumeRead = { found: false };

function instance(id: string, zone: string, state: string): instances.Instance {
  return { id, zone, state, tags: [], groups: [], volumes: [] };
}

function refuse(operation: string, code: string, message: string) {
  return new RequestError({ kind: 'other', operation, code, message });
}

function unimplemented(operation: string) {
  return new RequestError({ kind: 'not-implemented', operation });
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

function TestVolumeList() {
  const list = useVolumeListing(ENDPOINT);
  return (
    <>
      <h1>Volumes</h1>
      <p>{list.items === undefined ? 'Loading volumes' : 'List refreshed'}</p>
    </>
  );
}

function Area({ observe }: { observe: boolean }) {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ path: pathname, count: 0 });
  if (pathname !== visit.path) setVisit({ path: pathname, count: visit.count + 1 });
  return (
    <>
      {observe && <RefreshObservers />}
      <AwsArea
        headerSelector="#top-bar"
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
        routeChanges={visit.count}
        connection={useContext(Connection)}
      />
    </>
  );
}

function RefreshObservers() {
  const list = useQuery({
    queryKey: [...VOLUME_KEYS.list, 'observer'],
    queryFn: ({ signal }) => api.listVolumes(ENDPOINT, undefined, signal),
  });
  const listInstances = useQuery({
    queryKey: [...EC2_KEYS.instances(), 'observer'],
    queryFn: ({ signal }) => instances.listInstances(ENDPOINT, {}, undefined, signal),
  });
  return (
    <>
      <span>{list.isFetching ? 'Refreshing volume list' : 'Volume list current'}</span>
      <span>{listInstances.isFetching ? 'Refreshing instance list' : 'Instance list current'}</span>
    </>
  );
}

function openAt(at: AreaConnection, observe = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area observe={observe} /> }], {
    initialEntries: [`${PATH}/volume/${ID}`],
  });
  const tree = (current: AreaConnection) => (
    <Connection value={current}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(at));
  return { router, connect: (current: AreaConnection) => view.rerender(tree(current)) };
}

function open(observe = false) {
  return openAt(connection, observe).router;
}

function frameStatusLink() {
  return within(screen.getByRole('group', { name: 'Local emulator, not AWS' })).getByRole('link', {
    name: 'Connection status',
  });
}

const page = createWrapper(document.body);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(api.getVolume).mockResolvedValue(available);
  vi.mocked(api.attachVolume).mockResolvedValue(undefined);
  vi.mocked(api.detachVolume).mockResolvedValue(undefined);
  vi.mocked(api.deleteVolume).mockResolvedValue(undefined);
  vi.mocked(api.listVolumes).mockResolvedValue({ items: [] });
  vi.mocked(api.listVolumeInstances).mockResolvedValue({
    items: [{ id: TARGET.instanceId, state: 'running', type: 't3.micro', devices: [] }],
  });
  vi.mocked(instances.listInstances).mockResolvedValue({
    instances: [instance(TARGET.instanceId, 'us-east-1a', 'running')],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function pageHeader() {
  return page.findContentLayout()?.findHeader()?.findHeader();
}

function detailContainer() {
  return page.findContentLayout()?.findContent().findContainer();
}

function detailHeading() {
  return detailContainer()?.findHeader()?.findHeader()?.findHeadingText().getElement();
}

function detailStatus() {
  return detailContainer()?.findContent().findStatusIndicator()?.getElement();
}

function detailMessage() {
  const box = detailContainer()?.findContent().findBox()?.getElement();
  return box === undefined ? undefined : createWrapper(box).findBox()?.getElement();
}

function expectVolumeState(expected: string) {
  const state = detailContainer()?.findContent().findKeyValuePairs()?.findItems()[4];
  const value = state?.findValue()?.getElement();
  expect(state?.findLabel()?.getElement()).toHaveTextContent('State');
  expect(value).toBeVisible();
  expect(value?.textContent).toBe(expected);
}

function button(name: 'Refresh' | 'Attach volume' | 'Delete volume') {
  const index = { Refresh: 0, 'Attach volume': 1, 'Delete volume': 2 }[name];
  const control = pageHeader()?.findActions()?.findAllButtons()[index]?.getElement();
  if (control === undefined) throw new Error(`Missing ${name} action`);
  expect(control).toHaveAccessibleName(name);
  return control;
}

function attachmentCell(column: number) {
  return page.findTable()?.findBodyCell(1, column)?.getElement();
}

function attachmentLink() {
  const cell = attachmentCell(1);
  return cell === undefined ? undefined : createWrapper(cell).findLink()?.getElement();
}

function expectAttachment(state: string) {
  const link = attachmentLink();
  expect(link).toBeVisible();
  expect(link).toHaveAccessibleName(TARGET.instanceId);
  const device = attachmentCell(2);
  expect(device).toBeVisible();
  expect(device?.textContent).toBe(TARGET.device);
  const attachmentState = attachmentCell(3);
  expect(attachmentState).toBeVisible();
  expect(attachmentState?.textContent).toBe(state);
}

function expectNoAttachments() {
  const empty = page.findTable()?.findEmptySlot()?.getElement();
  expect(empty).toBeVisible();
  expect(empty).toHaveTextContent('No attachments');
}

function detachButton() {
  const control = page.findTable()?.findBodyCell(1, 1)?.findButton()?.getElement();
  if (control === undefined) throw new Error('Missing attachment action');
  expect(control).toHaveAccessibleName('Detach volume');
  return control;
}

async function openDialog(name: 'Attach volume' | 'Detach volume' | 'Delete volume') {
  const trigger = await waitFor(() => (name === 'Detach volume' ? detachButton() : button(name)));
  fireEvent.click(trigger);
  const modal = await waitFor(() => {
    const wrapper = page.findModal();
    if (wrapper === null || !wrapper.isVisible()) throw new Error('Missing open volume dialog');
    return wrapper;
  });
  const content = modal.findContent();
  return {
    content,
    input: () => {
      const input = content.findInput()?.findNativeInput().getElement();
      if (input === undefined) throw new Error('Missing volume dialog input');
      return input;
    },
    button: (label: typeof name | 'Cancel') => {
      const control = modal.findFooter()?.findAllButtons()[label === 'Cancel' ? 0 : 1]?.getElement();
      if (control === undefined) throw new Error('Missing volume dialog action');
      expect(control).toHaveAccessibleName(label);
      return control;
    },
  };
}

async function expectDialogAlert(dialog: Awaited<ReturnType<typeof openDialog>>, message: string, header?: string) {
  await waitFor(() => {
    const alert = dialog.content.findAlert();
    const body = alert?.findContent().getElement();
    expect(body).toBeVisible();
    expect(body).toHaveTextContent(message);
    if (header !== undefined) {
      const title = alert?.findHeader()?.getElement();
      expect(title).toBeVisible();
      expect(title).toHaveTextContent(header);
    }
  });
}

function instanceSelect() {
  const select = page.findModal()?.findContent().findSelect();
  if (select == null) throw new Error('Missing instance selector in the attach dialog');
  return select;
}

function flashItem(type: 'success' | 'info') {
  return page.findFlashbar()?.findItemsByType(type)[0];
}

function expectAcknowledgment(text: string) {
  const content = flashItem('success')?.findContent()?.getElement();
  expect(content).toBeVisible();
  expect(content?.textContent).toBe(text);
}

function openChoices() {
  const select = instanceSelect();
  act(() => {
    select.openDropdown();
  });
  return select.findDropdown();
}

function selectInstance(id: string) {
  act(() => {
    instanceSelect().selectOptionByValue(id);
  });
}

async function chooseInstance(id = TARGET.instanceId) {
  const dropdown = openChoices();
  await waitFor(() => {
    expect(dropdown.findOptionByValue(id)).not.toBeNull();
  });
  selectInstance(id);
}

async function fillAttachDialog() {
  const dialog = await openDialog('Attach volume');
  await chooseInstance();
  const device = dialog.input();
  expect(device).toHaveAccessibleName('Device name');
  fireEvent.change(device, { target: { value: TARGET.device } });
  return dialog;
}

function confirmDelete(dialog: Awaited<ReturnType<typeof openDialog>>) {
  fireEvent.change(dialog.input(), { target: { value: ID } });
  fireEvent.click(dialog.button('Delete volume'));
}

describe('volume detail', () => {
  it('shows the ID, returned volume values and linked attachment', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    open();
    const heading = pageHeader()?.findHeadingText().getElement();
    expect(heading).toBeVisible();
    expect(heading?.textContent).toBe(ID);
    expect(heading?.closest('h1')).toBeVisible();
    await waitFor(() => {
      expect(detailHeading()).toBeVisible();
      expect(detailHeading()?.textContent).toBe('Volume details');
    });
    const details = page
      .findKeyValuePairs()
      ?.findItems()
      .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]);
    expect(details).toEqual([
      ['Volume ID', ID],
      ['Size', '8 GiB'],
      ['Type', 'gp2'],
      ['Availability Zone', 'us-east-1a'],
      ['State', 'in-use'],
      ['Encrypted', '-'],
      ['KMS key', '-'],
      ['Source snapshot', '-'],
    ]);
    expectAttachment('attached');
    expect(attachmentLink()).toHaveAttribute('href', `/aws/ec2/instances/instance/${TARGET.instanceId}`);
  });

  it('shows encryption, key, source snapshot and exact tags as returned, and replaces them on a fresh read', async () => {
    const kmsKeyId = 'arn:aws:kms:us-east-1:000000000000:key/1234abcd-12ab-34cd-56ef-1234567890ab';
    const full: api.VolumeRead = {
      found: true,
      volume: {
        ...available.volume,
        encrypted: true,
        kmsKeyId,
        snapshotId: 'snap-0a1b2c3d4e5f60718',
        tags: [
          { key: 'team', value: 'core' },
          { key: 'note', value: '' },
        ],
      },
    };
    vi.mocked(api.getVolume)
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce({ found: true, volume: { ...available.volume, encrypted: false, tags: [] } });
    open();
    const values = () =>
      Object.fromEntries(
        (page.findKeyValuePairs()?.findItems() ?? []).map((item) => [
          item.findLabel()?.getElement().textContent,
          item.findValue()?.getElement().textContent,
        ]),
      );
    const tags = () => within(screen.getByRole('table', { name: 'Tags' }));
    await waitFor(() =>
      expect(values()).toMatchObject({
        Encrypted: 'Yes',
        'KMS key': kmsKeyId,
        'Source snapshot': 'snap-0a1b2c3d4e5f60718',
      }),
    );
    expect(
      tags()
        .getAllByRole('row')
        .map((row) => row.textContent),
    ).toEqual(['KeyValue', 'teamcore', 'noteEmpty value']);
    expect(tags().queryAllByRole('button')).toHaveLength(0);

    fireEvent.click(button('Refresh'));
    await waitFor(() => expect(values()).toMatchObject({ Encrypted: 'No', 'KMS key': '-', 'Source snapshot': '-' }));
    expect(tags().getByText('No tags')).toBeVisible();
    expect(api.getVolume).toHaveBeenCalledTimes(2);
  });

  it('says why an in-use volume cannot be attached', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    open();
    await waitFor(() => expectVolumeState('in-use'));
    const attach = button('Attach volume');
    expect(attach).toHaveAttribute('aria-disabled', 'true');
    expect(attach).toHaveAccessibleDescription(
      'Only an available volume can be attached. The state of this volume is in-use.',
    );
    fireEvent.click(attach);
    expect(page.findModal()).toBeNull();
  });

  it('links back to volumes for a missing ID', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(missing);
    open();
    await waitFor(() => {
      expect(detailMessage()).toBeVisible();
      expect(detailMessage()?.textContent).toBe('Volume not found');
    });
    const link = detailContainer()?.findContent().findLink()?.getElement();
    expect(link).toHaveAccessibleName('View volumes');
    expect(link).toHaveAttribute('href', PATH);
  });

  it('replaces a failed read with details on Retry', async () => {
    vi.mocked(api.getVolume).mockRejectedValueOnce(refuse('DescribeVolumes', 'InvalidParameterValue', 'Cannot read.'));
    open();
    await waitFor(() => {
      expect(detailMessage()).toBeVisible();
      expect(detailMessage()).toHaveTextContent('InvalidParameterValue');
    });
    const retry = detailContainer()?.findContent().findButton()?.getElement();
    if (retry === undefined) throw new Error('Missing detail retry action');
    expect(retry).toHaveAccessibleName('Retry');
    fireEvent.click(retry);
    await waitFor(() => {
      expect(detailHeading()).toBeVisible();
      expect(detailHeading()?.textContent).toBe('Volume details');
    });
    expect(detailContainer()?.findContent().getElement()).not.toHaveTextContent('InvalidParameterValue');
  });

  it('shows a detail 501 as unimplemented', async () => {
    vi.mocked(api.getVolume).mockRejectedValue(unimplemented('DescribeVolumes'));
    open();
    await waitFor(() => {
      expect(detailStatus()).toBeVisible();
      expect(detailStatus()).toHaveTextContent('Not implemented by the emulator');
      expect(detailMessage()).toBeVisible();
      expect(detailMessage()).toHaveTextContent('501 Not Implemented for DescribeVolumes');
    });
    const retry = detailContainer()?.findContent().findButton()?.getElement();
    if (retry === undefined) throw new Error('Missing detail retry action');
    for (const control of [retry, button('Refresh')]) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(control);
    }
    expect(api.getVolume).toHaveBeenCalledTimes(1);
  });
});

describe('attach volume', () => {
  it('pages through instances in the volume zone and requires an instance and device', async () => {
    vi.mocked(api.listVolumeInstances)
      .mockResolvedValueOnce({
        items: [{ id: 'i-first', name: 'First worker', state: 'running', type: 't3.micro', devices: [] }],
        next: 'second',
      })
      .mockResolvedValueOnce({ items: [{ id: 'i-second', state: 'stopped', type: 't3.nano', devices: [] }] });
    open();
    const dialog = await openDialog('Attach volume');
    const submit = dialog.button('Attach volume');
    const device = dialog.input();
    expect(device).toHaveAccessibleName('Device name');
    expect(submit).toBeDisabled();
    fireEvent.change(device, { target: { value: TARGET.device } });
    expect(submit).toBeDisabled();

    const dropdown = openChoices();
    const zone = dialog.content.findFormField()?.findDescription()?.getElement();
    expect(zone).toBeVisible();
    expect(zone).toHaveTextContent('Choose an instance in us-east-1a, the volume’s Availability Zone.');
    await waitFor(() => {
      expect(dropdown.findOptionByValue('i-first')?.getElement()).toHaveTextContent(
        /First worker.*running · t3\.micro/,
      );
    });
    const more = instanceSelect().findDropdownFooter()?.findButton()?.getElement();
    if (more === undefined) throw new Error('Missing instance chooser load-more action');
    expect(more).toHaveAccessibleName('Load more');
    fireEvent.click(more);
    await waitFor(() => {
      expect(dropdown.findOptionByValue('i-second')?.getElement()).toHaveTextContent(/i-second.*stopped · t3\.nano/);
    });
    expect(api.listVolumeInstances).toHaveBeenNthCalledWith(
      1,
      ENDPOINT,
      'us-east-1a',
      undefined,
      expect.any(AbortSignal),
    );
    expect(api.listVolumeInstances).toHaveBeenLastCalledWith(ENDPOINT, 'us-east-1a', 'second', expect.any(AbortSignal));
    fireEvent.change(device, { target: { value: '   ' } });
    selectInstance('i-second');
    expect(submit).toBeDisabled();
    fireEvent.change(device, { target: { value: TARGET.device } });
    expect(submit).toBeEnabled();
    expect(api.attachVolume).not.toHaveBeenCalled();
  });

  it('keeps a failed attachment usable and shows the emulator refusal', async () => {
    // The offered instance can terminate between reading the choices and attempting the attachment.
    vi.mocked(api.attachVolume).mockRejectedValue(
      refuse('AttachVolume', 'IncorrectInstanceState', 'The instance is terminated.'),
    );
    open();
    const dialog = await fillAttachDialog();
    const submit = dialog.button('Attach volume');
    fireEvent.click(submit);
    await expectDialogAlert(dialog, 'IncorrectInstanceState: The instance is terminated.');
    expect(dialog.input()).toHaveValue(TARGET.device);
    expect(submit).toBeEnabled();
  });

  // Bound: Allow two real three-second polls plus dialog and query rendering on a busy runner.
  it('preserves the acknowledgment and polls past unchanged and attaching reads while both lists refresh', async () => {
    const list = deferred<{ items: api.Volume[] }>();
    const instanceList = deferred<instances.InstancePage>();
    open(true);
    await screen.findByText('Volume list current');
    await screen.findByText('Instance list current');
    const dialog = await fillAttachDialog();
    expect(instanceSelect().findTrigger().getElement()).toHaveTextContent(TARGET.instanceId);
    expect(dialog.input()).toHaveValue(TARGET.device);
    vi.mocked(api.getVolume)
      .mockResolvedValueOnce(available)
      .mockResolvedValueOnce(attaching)
      .mockResolvedValue(attached);
    vi.mocked(api.listVolumes).mockReturnValue(list.promise);
    vi.mocked(instances.listInstances).mockReturnValue(instanceList.promise);

    fireEvent.click(dialog.button('Attach volume'));
    const acknowledgment = `Attachment requested for ${ID}.`;
    await waitFor(() => expectAcknowledgment(acknowledgment));
    expect(api.attachVolume).toHaveBeenCalledWith(ENDPOINT, ID, TARGET, expect.any(AbortSignal));
    await waitFor(() => {
      expect(api.getVolume).toHaveBeenCalledTimes(2);
    });
    expectVolumeState('available');
    expect(await screen.findByText('Refreshing volume list')).toBeVisible();
    expect(await screen.findByText('Refreshing instance list')).toBeVisible();

    await waitFor(() => expectAttachment('attaching'), { timeout: 4500 });
    await waitFor(
      () => {
        expectAttachment('attached');
        expectVolumeState('in-use');
      },
      { timeout: 4500 },
    );
    expect(screen.getByText('Refreshing volume list')).toBeVisible();
    expect(screen.getByText('Refreshing instance list')).toBeVisible();
    expectAcknowledgment(acknowledgment);

    list.resolve({ items: [] });
    expect(await screen.findByText('Volume list current')).toBeVisible();
    expect(screen.getByText('Refreshing instance list')).toBeVisible();
    instanceList.resolve({ instances: [] });
    expect(await screen.findByText('Instance list current')).toBeVisible();
    expectAttachment('attached');
    expectVolumeState('in-use');
    expectAcknowledgment(acknowledgment);
  }, 10000);

  it('restores allowed actions when an accepted attach is externally detached before Studio sees it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    const dialog = await fillAttachDialog();
    // An external detach has already returned the volume to available when the first fresh read arrives.
    fireEvent.click(dialog.button('Attach volume'));
    const acknowledgment = `Attachment requested for ${ID}.`;
    await waitFor(() => {
      expectAcknowledgment(acknowledgment);
      expect(api.getVolume).toHaveBeenCalledTimes(2);
    });
    expect(button('Attach volume')).toBeDisabled();
    expect(button('Delete volume')).toBeDisabled();
    expectVolumeState('available');
    expectNoAttachments();

    fireEvent.click(button('Refresh'));
    await waitFor(() => {
      expect(api.getVolume).toHaveBeenCalledTimes(3);
      expectVolumeState('available');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ATTACHMENT_CONFIRMATION_MS);
    });
    const warning = page.findContentLayout()?.findContent().findAlert();
    const heading = warning?.findHeader()?.getElement();
    const message = warning?.findContent().getElement();
    expect(heading).toBeVisible();
    expect(heading).toHaveTextContent('Attachment confirmation timed out');
    expect(message).toBeVisible();
    expect(message).toHaveTextContent('The details below show the latest state reported by the emulator.');
    expectVolumeState('available');
    expectNoAttachments();
    expect(button('Attach volume')).toBeEnabled();
    expect(button('Delete volume')).toBeEnabled();
    expectAcknowledgment(acknowledgment);
    // A repeated read or render keeps the existing announcement node. A new timeout replaces it.
    const liveTimeout = () =>
      [...document.querySelectorAll('.aws-area-announcer[aria-live="polite"][aria-atomic="true"] > span')].find(
        (element) => element.textContent === `${heading?.textContent}. ${message?.textContent}`,
      );
    const firstAnnouncement = liveTimeout();
    expect(firstAnnouncement).toBeInTheDocument();

    fireEvent.click(button('Refresh'));
    await waitFor(() => expectVolumeState('available'));
    expect(liveTimeout()).toBe(firstAnnouncement);
    expectAcknowledgment(acknowledgment);

    const deleteDialog = await openDialog('Delete volume');
    fireEvent.click(deleteDialog.button('Cancel'));
    expect(api.deleteVolume).not.toHaveBeenCalled();
    expect(liveTimeout()).toBe(firstAnnouncement);

    const nextAttach = await fillAttachDialog();
    fireEvent.click(nextAttach.button('Attach volume'));
    await waitFor(() => {
      expectAcknowledgment(acknowledgment);
      expect(button('Attach volume')).toBeDisabled();
    });
    expect(liveTimeout()).toBe(firstAnnouncement);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ATTACHMENT_CONFIRMATION_MS);
    });
    expect(liveTimeout()).toBeInTheDocument();
    expect(liveTimeout()).not.toBe(firstAnnouncement);
    expect(firstAnnouncement).not.toBeInTheDocument();
    expectAcknowledgment(acknowledgment);
    expect(button('Attach volume')).toBeEnabled();
    expect(button('Delete volume')).toBeEnabled();
  });

  it('retries a failed instance choice read and offers fresh results', async () => {
    vi.mocked(api.listVolumeInstances).mockRejectedValueOnce(
      refuse('DescribeInstances', 'InvalidParameterValue', 'Could not list instances.'),
    );
    open();
    await openDialog('Attach volume');
    const dropdown = openChoices();
    const retry = await waitFor(() => {
      const element = instanceSelect().findErrorRecoveryButton()?.getElement();
      expect(element).toHaveAccessibleName('Retry');
      if (element === undefined) throw new Error('Missing instance chooser retry button');
      return element;
    });
    fireEvent.click(retry);
    await waitFor(() => {
      expect(dropdown.findOptionByValue(TARGET.instanceId)).not.toBeNull();
    });
    selectInstance(TARGET.instanceId);
    expect(instanceSelect().findTrigger().getElement()).toHaveTextContent(TARGET.instanceId);
  });

  it('names AttachVolume on 501 and keeps the action unavailable after dismissal', async () => {
    vi.mocked(api.attachVolume).mockRejectedValue(unimplemented('AttachVolume'));
    open();
    const dialog = await fillAttachDialog();
    const submit = dialog.button('Attach volume');
    fireEvent.click(submit);
    await expectDialogAlert(dialog, '501 Not Implemented for AttachVolume', 'Not implemented by the emulator');
    expect(
      within(dialog.content.getElement()).getByRole('group', {
        name: 'Info Not implemented by the emulator The emulator answered 501 Not Implemented for AttachVolume.',
      }),
    ).toHaveFocus();
    expect(submit).toBeDisabled();
    fireEvent.click(dialog.button('Cancel'));
    await waitFor(() => {
      expect(page.findModal()).toBeNull();
    });
    expect(button('Attach volume')).toBeDisabled();
    expect(button('Delete volume')).toBeEnabled();
  });
});

describe('detach volume', () => {
  it('identifies the attachment and preserves the acknowledgment while detail finishes last', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    const detail = deferred<api.VolumeRead>();
    open(true);
    await screen.findByText('Volume list current');
    await screen.findByText('Instance list current');
    const dialog = await openDialog('Detach volume');
    const pairs = dialog.content.findKeyValuePairs()?.findItems();
    expect(pairs?.map((pair) => pair.findLabel()?.getElement().textContent)).toEqual([
      'Volume ID',
      'Instance ID',
      'Device',
    ]);
    for (const [index, value] of [ID, TARGET.instanceId, TARGET.device].entries()) {
      const shown = pairs?.[index]?.findValue()?.getElement();
      expect(shown).toBeVisible();
      expect(shown?.textContent).toBe(value);
    }
    vi.mocked(api.getVolume).mockReturnValue(detail.promise);
    fireEvent.click(dialog.button('Detach volume'));
    const acknowledgment = `Detachment requested for ${ID}.`;
    await waitFor(() => expectAcknowledgment(acknowledgment));
    await waitFor(() => {
      expect(api.listVolumes).toHaveBeenCalledTimes(2);
      expect(api.getVolume).toHaveBeenCalledTimes(2);
      expect(instances.listInstances).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText('Volume list current')).toBeVisible();
    expect(screen.getByText('Instance list current')).toBeVisible();
    expect(attachmentCell(3)).toBeVisible();
    expect(attachmentCell(3)?.textContent).toBe('attached');
    expect(api.detachVolume).toHaveBeenCalledWith(ENDPOINT, ID, TARGET, expect.any(AbortSignal));
    detail.resolve(available);
    await waitFor(expectNoAttachments);
    expectVolumeState('available');
    expectAcknowledgment(acknowledgment);
  });

  it('displays IncorrectState for a refusal after an external detach', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    vi.mocked(api.detachVolume).mockRejectedValue(
      refuse('DetachVolume', 'IncorrectState', 'The volume is already available.'),
    );
    open();
    const dialog = await openDialog('Detach volume');
    const submit = dialog.button('Detach volume');
    fireEvent.click(submit);
    await expectDialogAlert(dialog, 'IncorrectState: The volume is already available.');
    expect(submit).toBeEnabled();
    expect(flashItem('success')).toBeUndefined();
  });

  it('cancels without changing the attachment', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    open();
    const dialog = await openDialog('Detach volume');
    fireEvent.click(dialog.button('Cancel'));
    await waitFor(() => {
      expect(page.findModal()).toBeNull();
    });
    expect(attachmentLink()).toBeVisible();
    expect(attachmentLink()).toHaveAccessibleName(TARGET.instanceId);
    expect(api.detachVolume).not.toHaveBeenCalled();
  });

  it('names DetachVolume on 501 and disables the visible action after dismissal', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    vi.mocked(api.detachVolume).mockRejectedValue(unimplemented('DetachVolume'));
    open();
    const dialog = await openDialog('Detach volume');
    fireEvent.click(dialog.button('Detach volume'));
    await expectDialogAlert(dialog, '501 Not Implemented for DetachVolume', 'Not implemented by the emulator');
    expect(
      within(dialog.content.getElement()).getByRole('group', {
        name: 'Info Not implemented by the emulator The emulator answered 501 Not Implemented for DetachVolume.',
      }),
    ).toHaveFocus();
    fireEvent.click(dialog.button('Cancel'));
    await waitFor(() => {
      expect(page.findModal()).toBeNull();
    });
    expect(detachButton()).toBeDisabled();
  });
});

describe('delete volume', () => {
  it('requires the exact volume ID and sends nothing on cancel', async () => {
    open();
    const dialog = await openDialog('Delete volume');
    const warning = dialog.content.findBox()?.getElement();
    expect(warning).toBeVisible();
    expect(warning).toHaveTextContent('Type the volume ID to confirm.');
    const submit = dialog.button('Delete volume');
    const input = dialog.input();
    for (const value of ['', 'vol-4', 'vol-43']) {
      fireEvent.change(input, { target: { value } });
      expect(submit).toBeDisabled();
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    fireEvent.change(input, { target: { value: ID } });
    expect(submit).toBeEnabled();
    fireEvent.click(dialog.button('Cancel'));
    await waitFor(() => {
      expect(page.findModal()).toBeNull();
    });
    expect(api.deleteVolume).not.toHaveBeenCalled();
  });

  it('hands over the success while a missing detail returns ahead of the refreshed list', async () => {
    const list = deferred<{ items: api.Volume[] }>();
    open();
    const dialog = await openDialog('Delete volume');
    vi.mocked(api.getVolume).mockResolvedValue(missing);
    vi.mocked(api.listVolumes).mockReturnValue(list.promise);
    confirmDelete(dialog);

    expect(await screen.findByRole('heading', { level: 1, name: 'Volumes' })).toBeVisible();
    await waitFor(() => {
      expect(api.getVolume).toHaveReturnedTimes(2);
    });
    expect(page.findModal()).toBeNull();
    const acknowledgment = `Volume ${ID} deleted.`;
    expectAcknowledgment(acknowledgment);
    expect(screen.getByText('Loading volumes')).toBeVisible();
    list.resolve({ items: [] });
    expect(await screen.findByText('List refreshed')).toBeVisible();
    expectAcknowledgment(acknowledgment);
    expect(api.deleteVolume).toHaveBeenCalledWith(ENDPOINT, ID, expect.any(AbortSignal));
  });

  it('shows VolumeInUse and keeps the typed confirmation usable', async () => {
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    vi.mocked(api.deleteVolume).mockRejectedValue(refuse('DeleteVolume', 'VolumeInUse', 'The volume is attached.'));
    open();
    const dialog = await openDialog('Delete volume');
    confirmDelete(dialog);
    await waitFor(() => {
      const warning = dialog.content.findBox()?.getElement();
      expect(dialog.content.findStatusIndicator()?.getElement()).toBeVisible();
      if (warning === undefined) throw new Error('Missing delete confirmation warning');
      const alert = within(warning).getByRole('group', { name: /Delete volume failed/ });
      expect(alert).toBeVisible();
      expect(alert).toHaveTextContent('VolumeInUse: The volume is attached.');
    });
    expect(dialog.input()).toHaveValue(ID);
    expect(dialog.button('Delete volume')).toBeEnabled();
  });

  it('closes confirmation on 501, disables the trigger for pointer and keyboard, and allows return', async () => {
    vi.mocked(api.deleteVolume).mockRejectedValue(unimplemented('DeleteVolume'));
    const router = open();
    const dialog = await openDialog('Delete volume');
    confirmDelete(dialog);
    await waitFor(() => {
      const info = flashItem('info');
      const header = info?.findHeader()?.getElement();
      const content = info?.findContent()?.getElement();
      expect(header).toBeVisible();
      expect(header).toHaveTextContent('Not implemented by the emulator');
      expect(content).toBeVisible();
      expect(content).toHaveTextContent('The emulator answered 501 Not Implemented for DeleteVolume.');
    });
    expect(page.findModal()).toBeNull();
    const trigger = button('Delete volume');
    expect(trigger).toBeDisabled();
    const user = userEvent.setup();
    await user.click(trigger);
    trigger.focus();
    await user.keyboard('{Enter} ');
    expect(page.findModal()).toBeNull();
    expect(api.deleteVolume).toHaveBeenCalledTimes(1);

    const dismiss = flashItem('info')?.findDismissButton()?.getElement();
    if (dismiss === undefined) throw new Error('Missing DeleteVolume flash dismissal');
    expect(dismiss).toHaveAccessibleName('Dismiss');
    fireEvent.click(dismiss);
    expect(flashItem('info')).toBeUndefined();
    await act(async () => {
      const volumes = page.findBreadcrumbGroup()?.findBreadcrumbLink(4)?.getElement();
      if (volumes === undefined) throw new Error('Missing Volumes breadcrumb');
      expect(volumes).toHaveAccessibleName('Volumes');
      fireEvent.click(volumes);
    });
    expect(router.state.location.pathname).toBe(PATH);
  });
});

describe('volume detail without a connection', () => {
  function expectOutage(reason: string) {
    const content = detailContainer()?.findContent();
    expect(detailStatus()).toHaveTextContent(reason);
    expect(content?.getElement()).toHaveTextContent('The volume could not be read.');
    expect(content?.findLink()?.getElement()).toHaveTextContent('Connection status');
    expect(content?.findLink()?.getElement()).toHaveAttribute('href', '/');
    expect(frameStatusLink()).toHaveAttribute('href', '/');
    expect(content?.findButton()).toBeNull();
    expect(page.findModal()).toBeNull();
    expect(page.findKeyValuePairs()).toBeNull();
    expect(screen.queryByText('Loading volume')).not.toBeInTheDocument();
    expect(screen.queryByText('Volume not found')).not.toBeInTheDocument();
    expect(pageHeader()?.findHeadingText().getElement()).toHaveTextContent(ID);
    expect(pageHeader()?.findActions()?.findAllButtons()).toHaveLength(1);
    expect(button('Refresh')).toBeDisabled();
  }

  const denied: RequestFailure = { kind: 'access-denied', operation: 'DescribeVolumes', message: 'not allowed' };
  const silent: RequestFailure = {
    kind: 'emulator-did-not-answer',
    operation: 'DescribeVolumes',
    message: 'connection refused',
  };
  const checking: AreaConnection = { engineOrigin: ENDPOINT, result: undefined };

  it.each<[string, AreaConnection, RequestFailure, string]>([
    ['access denied before the first status answer', checking, denied, 'DescribeVolumes was refused: not allowed'],
    ['access denied while connected', connection, denied, 'DescribeVolumes was refused: not allowed'],
    ['no answer before the first status answer', checking, silent, 'connection refused'],
    ['no answer while connected', connection, silent, 'connection refused'],
  ])('explains %s and shows the answer of a Retry', async (_name, at, failure, reason) => {
    vi.mocked(api.getVolume).mockRejectedValueOnce(new RequestError(failure));
    openAt(at);
    expect(detailStatus()).toHaveTextContent('Loading volume');
    await waitFor(() => expect(detailContainer()?.findContent().getElement()).toHaveTextContent(reason));
    act(() => detailContainer()?.findContent().findButton()?.click());
    await waitFor(() => expectVolumeState('available'));
  });

  it('explains a stopped emulator on direct entry, then each later state in its own words', () => {
    const { connect } = openAt(notStarted);
    expectOutage('Not started on port 9311');
    for (const [result, reason] of losses) {
      connect({ engineOrigin: ENDPOINT, result });
      expectOutage(reason);
      expect(detailStatus()).not.toHaveTextContent('Not started');
    }
    expect(api.getVolume).not.toHaveBeenCalled();
  });

  it('ends a read that is under way and never shows its late answer', async () => {
    const early = deferred<api.VolumeRead>();
    vi.mocked(api.getVolume).mockReturnValueOnce(early.promise);
    const { connect } = openAt(connection);
    expect(detailStatus()).toHaveTextContent('Loading volume');
    connect(notStarted);
    expectOutage('Not started on port 9311');
    vi.mocked(api.getVolume).mockResolvedValue(attached);
    connect(connection);
    await waitFor(() => expectVolumeState('in-use'));
    await act(async () => early.resolve(available));
    expectVolumeState('in-use');
  });

  it.each([
    ['its current detail', attached],
    ['that it is gone', missing],
  ])('closes the dialog, drops the volume and reads the URL again to show %s', async (_name, answer) => {
    const { connect } = openAt(connection);
    await openDialog('Delete volume');
    connect(notStarted);
    expectOutage('Not started on port 9311');

    vi.mocked(api.getVolume).mockReset().mockResolvedValue(answer);
    connect(connection);
    await waitFor(() => {
      if (answer.found) expectVolumeState('in-use');
      else expect(detailMessage()?.textContent).toBe('Volume not found');
    });
    expect(api.getVolume).toHaveBeenCalledExactlyOnceWith(ENDPOINT, ID, expect.any(AbortSignal));
    expect(page.findModal()).toBeNull();
  });

  it.each(['success', 'failure'])('ignores the late %s of an action begun before the outage', async (outcome) => {
    const removal = deferred<undefined>();
    vi.mocked(api.deleteVolume).mockReturnValueOnce(removal.promise);
    const { router, connect } = openAt(connection);
    confirmDelete(await openDialog('Delete volume'));
    expect(api.deleteVolume).toHaveBeenCalledTimes(1);
    connect(notStarted);
    expectOutage('Not started on port 9311');
    connect(connection);
    await waitFor(() => expectVolumeState('available'));
    const reads = vi.mocked(api.getVolume).mock.calls.length;

    await act(async () => {
      if (outcome === 'success') removal.resolve(undefined);
      else removal.reject(refuse('DeleteVolume', 'VolumeInUse', 'late refusal'));
    });
    expect(router.state.location.pathname).toBe(`${PATH}/volume/${ID}`);
    expect(page.findModal()).toBeNull();
    expect(flashItem('success')).toBeUndefined();
    expect(screen.queryByText(/late refusal/)).not.toBeInTheDocument();
    expect(api.getVolume).toHaveBeenCalledTimes(reads);
    expect(api.listVolumes).not.toHaveBeenCalled();
    expectVolumeState('available');
  });
});
