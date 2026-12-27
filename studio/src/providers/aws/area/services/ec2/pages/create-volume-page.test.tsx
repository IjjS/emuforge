import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { kmsKeyChoices, type KmsKeyChoice } from '../../../components/kms-key-choices';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import AwsArea from '../../../index';
import { listAvailabilityZones } from '../../../lib/ec2-availability-zones';
import { createVolume, getVolume, listVolumeSnapshots, listVolumes } from '../volume-api';
import { VOLUME_KEYS } from '../volume-queries';

vi.mock('../../../lib/ec2-availability-zones', async (original) => ({
  ...(await original<typeof import('../../../lib/ec2-availability-zones')>()),
  listAvailabilityZones: vi.fn(),
}));

vi.mock('../volume-api', async (original) => ({
  ...(await original<typeof import('../volume-api')>()),
  createVolume: vi.fn(),
  getVolume: vi.fn(),
  listVolumes: vi.fn(),
  listVolumeSnapshots: vi.fn(),
}));

vi.mock('../../../components/kms-key-choices', () => ({ kmsKeyChoices: vi.fn() }));

const endpoint = 'http://127.0.0.1:8311';
const list = '/aws/ec2/volumes';
const id = 'vol-created';
const zones: [string, string] = ['us-east-1b', 'us-east-1a'];
const connection: AreaConnection = {
  engineOrigin: endpoint,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9311, endpoint: 'https://127.0.0.1:9311' } },
};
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
const Connection = createContext(connection);
const page = createWrapper(document.body);

function ListingObserver() {
  const query = useQuery({
    queryKey: [...VOLUME_KEYS.list, 'observer'],
    queryFn: ({ signal }) => listVolumes(endpoint, undefined, signal),
  });
  return <span>{query.isFetching ? 'Refreshing the list' : 'List current'}</span>;
}

function Area({ observe }: { observe: boolean }) {
  const { pathname } = useLocation();
  const [visit, setVisit] = useState({ pathname, count: 0 });
  if (pathname !== visit.pathname) setVisit({ pathname, count: visit.count + 1 });
  return (
    <>
      {observe && <ListingObserver />}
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

function openAt(at: AreaConnection, observe = false) {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area observe={observe} /> }], {
    initialEntries: [`${list}/create`],
  });
  const client = new QueryClient();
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

function select() {
  const control = field('zone').findControl()?.findSelect();
  if (control == null) throw new Error('Missing Availability Zone selector');
  return control;
}

async function openZoneChoices(zone: string) {
  const field = select();
  act(() => field.openDropdown());
  const dropdown = field.findDropdown();
  await waitFor(() => expect(dropdown.findOptionByValue(zone)).not.toBeNull());
  return dropdown;
}

async function chooseZone(zone = zones[0]) {
  if (zone === undefined) throw new Error('Missing test zone');
  await openZoneChoices(zone);
  act(() => select().selectOptionByValue(zone));
}

function field(name: string) {
  const label = name === 'zone' ? 'Availability Zone' : name === 'size' ? 'Size (GiB)' : name;
  const wrapper = page
    .findForm()
    ?.findContent()
    ?.findAllFormFields()
    .find((candidate) => candidate.findLabel()?.getElement().textContent?.startsWith(label));
  if (wrapper === undefined) throw new Error(`Missing ${label} field`);
  expect(wrapper.findLabel()?.getElement()).toHaveTextContent(label);
  return wrapper;
}

function choice(name: string) {
  const select = field(name).findControl()?.findSelect();
  if (select == null) throw new Error(`Missing select for ${name}`);
  return select;
}

async function choose(name: string, value: string) {
  const select = choice(name);
  act(() => select.openDropdown());
  await waitFor(() => expect(select.findDropdown().findOptionByValue(value)).not.toBeNull());
  act(() => select.selectOptionByValue(value));
}

function enter(name: string, value: string) {
  const input = field(name).findControl()?.findInput();
  if (input == null) throw new Error(`Missing input for ${name}`);
  act(() => input.setInputValue(value));
}

function sizeInput() {
  const input = field('size').findControl()?.findInput();
  if (input == null) throw new Error('Missing size input');
  return input;
}

function formAction(name: 'Cancel' | 'Create volume') {
  const index = name === 'Cancel' ? 0 : 1;
  const action = page.findForm()?.findActions()?.findAllButtons()[index];
  if (action === undefined) throw new Error(`Missing ${name} form button`);
  expect(action.getElement()).toHaveAccessibleName(name);
  return action;
}

const fillSize = (value: string) => act(() => sizeInput().setInputValue(value));
const submit = () => act(() => formAction('Create volume').click());
const cancel = () => act(() => formAction('Cancel').click());

function creationAlert() {
  return page
    .findAllAlerts()
    .find((candidate) => candidate.getElement().closest('[aria-label="Local emulator notice"]') === null);
}

function zoneReadFailure() {
  return page
    .findAllBoxes()
    .map((box) => createWrapper(box.getElement()))
    .find((box) => box.findStatusIndicator() !== null && box.findButton() !== null);
}

function expectListHeading() {
  const heading = page.findTable()?.findHeaderSlot()?.findHeader()?.findHeadingText().getElement();
  expect(heading?.closest('h1')).toBeVisible();
  expect(heading).toHaveTextContent(/^Volumes$/);
}

async function answerDiscard(answer: 'Keep editing' | 'Discard') {
  await waitFor(() =>
    expect(page.findModal()?.findHeader().getElement()).toHaveTextContent('Discard what you entered?'),
  );
  const index = answer === 'Keep editing' ? 0 : 1;
  const button = page.findModal()?.findFooter()?.findAllButtons()[index];
  if (button === undefined) throw new Error(`Missing discard dialog action ${answer}`);
  expect(button.getElement()).toHaveAccessibleName(answer);
  act(() => button.click());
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

function expectCreatedVolume() {
  const result = page.findFlashbar()?.findItemsByType('success')[0]?.findContent()?.getElement();
  expect(result).toHaveTextContent(`Volume ${id} created.`);
  const details = page.findKeyValuePairs()?.findItems();
  expect(
    details?.map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
  ).toEqual([
    ['Volume ID', id],
    ['Size', '8 GiB'],
    ['Type', 'gp2'],
    ['Availability Zone', 'us-east-1b'],
    ['State', 'available'],
    ['Encrypted', '-'],
    ['KMS key', '-'],
    ['Source snapshot', '-'],
  ]);
}

function expectVolumeHeading() {
  const heading = page.findContentLayout()?.findHeader()?.findHeader()?.findHeadingText().getElement();
  expect(heading?.closest('h1')).toBeVisible();
  expect(heading?.textContent).toBe(id);
}

const volumeKey: KmsKeyChoice = { id: 'key-1', arn: 'arn:key-1', aliases: ['alias/volume-key'] };
const readKeys = vi.fn<ChoiceSource<KmsKeyChoice>['read']>();
const encrypt = () => fireEvent.click(screen.getByRole('checkbox', { name: 'Encrypt the volume' }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(listAvailabilityZones).mockImplementation(async (_endpoint, _signal, details) => {
    details?.([
      { name: 'us-east-1b', id: 'use1-az2' },
      { name: 'us-east-1a', id: 'use1-az1' },
    ]);
    return zones;
  });
  vi.mocked(listVolumeSnapshots).mockResolvedValue({
    items: [
      { id: 'snap-3', size: 3, state: 'completed', volumeId: 'vol-1', description: 'Base image' },
      { id: 'snap-large', size: 2000 },
    ],
  });
  readKeys.mockResolvedValue({ items: [volumeKey] });
  vi.mocked(kmsKeyChoices).mockImplementation((at) => ({
    key: ['test-kms'],
    endpoint: at,
    operation: 'ListKeys',
    readAgainOnOpen: true,
    read: readKeys,
    optionOf: (key) => ({ value: key.arn, label: key.aliases[0] ?? key.id }),
  }));
  vi.mocked(createVolume).mockResolvedValue(id);
  vi.mocked(listVolumes).mockResolvedValue({ items: [] });
  vi.mocked(getVolume).mockResolvedValue({
    found: true,
    volume: { id, size: 8, zone: 'us-east-1b', type: 'gp2', state: 'available', attachments: [] },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('create volume', () => {
  it('opens on gp2; describes each type and zone and shows the type’s size range', async () => {
    open();
    const type = choice('Volume type');
    expect(type.findTrigger().getElement()).toHaveTextContent('gp2');
    expect(field('size').findConstraint()?.getElement()).toHaveTextContent('Enter a whole number from 1 to 16384.');
    act(() => type.openDropdown());
    const dropdown = type.findDropdown();
    const descriptions = [
      ['standard', '1 to 1024 GiB. IOPS and throughput cannot be set.'],
      ['gp2', '1 to 16384 GiB. IOPS and throughput cannot be set.'],
      ['gp3', '1 to 65536 GiB. 3000 IOPS and 125 MiB/s unless you set them.'],
      ['io1', '4 to 16384 GiB. IOPS must be set.'],
      ['io2', '4 to 65536 GiB. IOPS must be set.'],
      ['st1', '125 to 16384 GiB. IOPS and throughput cannot be set.'],
      ['sc1', '125 to 16384 GiB. IOPS and throughput cannot be set.'],
    ] as const;
    expect(dropdown.findOptions().length).toBe(descriptions.length);
    for (const [value, description] of descriptions) {
      const option = dropdown.findOptionByValue(value);
      expect(option?.findLabel().getElement().textContent).toBe(value);
      expect(option?.findDescription()?.getElement().textContent).toBe(description);
    }
    act(() => type.closeDropdown());
    const zone = await openZoneChoices('us-east-1b');
    expect(zone.findOptionByValue('us-east-1b')?.getElement()).toHaveTextContent('use1-az2');
  });

  it('changes the IOPS and throughput fields with the volume type and drops hidden entries', async () => {
    open();
    await choose('Volume type', 'io1');
    expect(field('IOPS').findLabel()?.getElement()).toHaveTextContent(/^IOPS$/);
    expect(field('IOPS').findConstraint()?.getElement()).toHaveTextContent('100 to 64000');
    await choose('Volume type', 'gp3');
    expect(field('IOPS').findLabel()?.getElement()).toHaveTextContent('IOPS - optional');
    expect(field('Throughput (MiB/s)').findLabel()?.getElement()).toHaveTextContent('Throughput (MiB/s) - optional');
    enter('IOPS', '4000');
    enter('Throughput (MiB/s)', '250');
    await choose('Volume type', 'sc1');
    expect(screen.queryByText(/^IOPS/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Throughput/)).not.toBeInTheDocument();
    await choose('Volume type', 'gp3');
    expect(field('IOPS').findControl()?.findInput()?.getInputValue()).toBe('');
    expect(field('Throughput (MiB/s)').findControl()?.findInput()?.getInputValue()).toBe('');
  });

  it('describes the empty and inherited snapshot choices and shows why a small snapshot needs a size', async () => {
    open();
    const snapshot = choice('Snapshot');
    expect(field('Snapshot').findLabel()?.getElement()).toHaveTextContent('Snapshot - optional');
    expect(snapshot.findTrigger().getElement()).toHaveTextContent('No snapshot');
    expect(snapshot.findTrigger().getElement()).toHaveTextContent('The volume starts empty.');
    await choose('Snapshot', 'snap-3');
    expect(field('size').findConstraint()?.getElement()).toHaveTextContent("Leave empty to use the snapshot's 3 GiB.");
    await choose('Volume type', 'sc1');
    expect(field('size').findConstraint()?.getElement()).toHaveTextContent(
      "The snapshot's 3 GiB is under sc1's minimum: enter a size.",
    );
  });

  it('explains encryption and preselects the described default key option', () => {
    open();
    const encryption = screen.getByRole('checkbox', { name: 'Encrypt the volume' });
    expect(encryption).toHaveAccessibleDescription('The emulator reports the volume as encrypted.');
    fireEvent.click(encryption);
    const key = within(choice('KMS key').findTrigger().getElement());
    expect(key.getByText('Chosen by the emulator')).toBeVisible();
    expect(key.getByText('No key is sent. The emulator reports the volume as encrypted, with no key.')).toBeVisible();
  });

  it('blocks a snapshot larger than the selected type and accepts it after a compatible type is chosen', async () => {
    open();
    await chooseZone();
    await choose('Volume type', 'standard');
    await choose('Snapshot', 'snap-large');
    expect(field('Volume type').findError()?.getElement()).toHaveTextContent(
      "The snapshot's 2000 GiB is over standard's maximum: choose another volume type.",
    );
    submit();
    expect(createVolume).not.toHaveBeenCalled();
    await choose('Volume type', 'gp2');
    expect(field('Volume type').findError()).toBeNull();
    submit();
    await waitFor(expectVolumeHeading);
    expect(createVolume).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { zone: zones[0], type: 'gp2', snapshotId: 'snap-large' },
      expect.any(AbortSignal),
    );
  });

  it('shows the snapshot read’s 501 in the field', async () => {
    vi.mocked(listVolumeSnapshots).mockRejectedValueOnce(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeSnapshots' }),
    );
    open();
    act(() => choice('Snapshot').openDropdown());
    await waitFor(() =>
      expect(field('Snapshot').findControl()?.findStatusIndicator()?.getElement()).toHaveTextContent(
        'Not implemented by the emulator',
      ),
    );
    act(() => choice('Snapshot').closeDropdown());
    expect(field('Snapshot').getElement()).toHaveTextContent('501 Not Implemented for DescribeSnapshots');
    act(() => choice('Snapshot').openDropdown());
    expect(choice('Snapshot').findDropdown().findOptions()).toHaveLength(1);
    expect(listVolumeSnapshots).toHaveBeenCalledTimes(1);
  });

  it('submits all chosen settings once and keeps them after refusal', async () => {
    vi.mocked(createVolume).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'CreateVolume', code: 'InvalidSnapshot.NotFound' }),
    );
    open();
    await chooseZone();
    await choose('Volume type', 'gp3');
    await choose('Snapshot', 'snap-3');
    enter('size', '8');
    enter('IOPS', '4000');
    enter('Throughput (MiB/s)', '250');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Encrypt the volume' }));
    await choose('KMS key', 'arn:key-1');
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    enter('Key', 'team');
    enter('Value - optional', 'core');
    submit();
    expect(await screen.findByText(/InvalidSnapshot.NotFound/)).toBeVisible();
    expect(createVolume).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      {
        zone: zones[0],
        type: 'gp3',
        snapshotId: 'snap-3',
        size: 8,
        iops: 4000,
        throughput: 250,
        encrypted: true,
        kmsKeyId: 'arn:key-1',
        tags: [{ key: 'team', value: 'core' }],
      },
      expect.any(AbortSignal),
    );
    for (const [name, selected] of [
      ['zone', zones[0]],
      ['Volume type', 'gp3'],
      ['Snapshot', 'snap-3'],
      ['KMS key', 'alias/volume-key'],
    ] as const) {
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(selected);
    }
    for (const [name, value] of [
      ['size', '8'],
      ['IOPS', '4000'],
      ['Throughput (MiB/s)', '250'],
      ['Key', 'team'],
      ['Value - optional', 'core'],
    ] as const) {
      expect(field(name).findControl()?.findInput()?.getInputValue()).toBe(value);
    }
    expect(screen.getByRole('checkbox', { name: 'Encrypt the volume' })).toBeChecked();
  });

  it('requires a zone after choices load even when the size is valid', async () => {
    open();
    select().findTrigger().getElement().focus();
    await openZoneChoices('us-east-1b');
    act(() => select().closeDropdown());
    expect(select().findTrigger().getElement()).toHaveAttribute('aria-expanded', 'false');
    expect(select().findPlaceholder()?.getElement()).toHaveTextContent('Choose an Availability Zone');

    fillSize('8');
    submit();
    expect(field('zone').findError()?.getElement()).toHaveTextContent('Choose an Availability Zone.');
    expect(field('size').findError()).toBeNull();
    expect(createVolume).not.toHaveBeenCalled();
  });

  it('requires a whole size between 1 and 16384 GiB when a zone is selected', async () => {
    open();
    await chooseZone();
    for (const size of ['', '1.5', '0', '16385']) {
      fillSize(size);
      submit();
      expect(field('size').findError()?.getElement()).toHaveTextContent(
        size === '' ? 'Enter a size.' : 'Enter a whole number from 1 to 16384 for gp2.',
      );
      expect(createVolume).not.toHaveBeenCalled();
    }
  });

  it.each([1, 16384])('accepts the allowed boundary of %s GiB', async (size) => {
    open();
    await chooseZone();
    fillSize(String(size));
    submit();
    await waitFor(expectVolumeHeading);
    expect(createVolume).toHaveBeenCalledExactlyOnceWith(
      endpoint,
      { zone: zones[0], size, type: 'gp2' },
      expect.any(AbortSignal),
    );
  });

  it('shows a 501 at Availability Zone and leaves the required zone unavailable', async () => {
    vi.mocked(listAvailabilityZones).mockRejectedValueOnce(
      new RequestError({ kind: 'not-implemented', operation: 'DescribeAvailabilityZones' }),
    );
    open();
    await screen.findByText('Not implemented by the emulator');
    const zone = field('zone');
    expect(zone.findConstraint()?.getElement().textContent).toContain('Not implemented by the emulator');
    expect(zone.findConstraint()?.getElement().textContent).toContain(
      'The emulator answered 501 Not Implemented for DescribeAvailabilityZones',
    );
    expect(select().isDisabled()).toBe(true);
    expect(formAction('Create volume').getElement().hasAttribute('disabled')).toBe(true);
    expect(screen.queryAllByRole('button', { name: 'Retry' }).length).toBe(0);
  });

  it('retries a failed zone read and offers the returned choices in order', async () => {
    vi.mocked(listAvailabilityZones).mockRejectedValueOnce(
      new RequestError({ kind: 'other', operation: 'DescribeAvailabilityZones', code: 'InternalError' }),
    );
    open();
    await waitFor(() => expect(zoneReadFailure()?.getElement()).toHaveTextContent('InternalError'));
    expect(zoneReadFailure()?.getElement()).toHaveTextContent('The Availability Zones could not be read');
    const retry = zoneReadFailure()?.findButton();
    if (retry == null) throw new Error('Missing availability zone retry action');
    expect(retry.getElement()).toHaveAccessibleName('Retry');
    act(() => retry.click());

    const dropdown = await openZoneChoices('us-east-1b');
    expect(dropdown.findOptions().map((option) => option.findLabel().getElement().textContent)).toEqual(zones);
    act(() => select().selectOptionByValue('us-east-1a'));
    expect(zoneReadFailure()).toBeUndefined();
    expect(select().findTrigger().getElement()).toHaveTextContent('us-east-1a');
  });

  it('shows the emulator refusal and preserves the form values', async () => {
    vi.mocked(createVolume).mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'CreateVolume',
        code: 'InvalidParameterValue',
        message: 'The requested zone is invalid.',
      }),
    );
    open();
    await chooseZone();
    fillSize('8');
    submit();

    await waitFor(() =>
      expect(creationAlert()?.findHeader()?.getElement()).toHaveTextContent('Creating volume failed'),
    );
    const refusal = creationAlert()?.findContent().getElement();
    expect(refusal).toHaveTextContent('InvalidParameterValue');
    expect(refusal).toHaveTextContent('The requested zone is invalid.');
    expect(select().findTrigger().getElement()).toHaveTextContent('us-east-1b');
    expect(sizeInput().getInputValue()).toBe('8');
    expect(formAction('Create volume').getElement()).toBeEnabled();
  });

  it('keeps success and the volume details visible after the slower list refresh completes', async () => {
    const router = open(true);
    await screen.findByText('List current');
    const refresh = deferred<Awaited<ReturnType<typeof listVolumes>>>();
    vi.mocked(listVolumes).mockReturnValueOnce(refresh.promise);
    await chooseZone();
    fillSize('8');
    submit();

    await waitFor(expectVolumeHeading);
    expect(router.state.location.pathname).toBe(`${list}/volume/${id}`);
    expect(screen.getByText('Refreshing the list')).toBeInTheDocument();
    await waitFor(expectCreatedVolume);
    expect(getVolume).toHaveBeenCalledWith(endpoint, id, expect.any(AbortSignal));

    refresh.resolve({ items: [{ id, size: 8, attachments: [] }] });
    await screen.findByText('List current');
    expectCreatedVolume();
  });

  it('prevents cancellation while CreateVolume is awaiting a reply', async () => {
    const submission = deferred<string>();
    vi.mocked(createVolume).mockReturnValueOnce(submission.promise);
    const router = open();
    await chooseZone();
    fillSize('8');
    submit();

    expect(createVolume).toHaveBeenCalledTimes(1);
    expect(formAction('Cancel').getElement()).toBeDisabled();
    cancel();
    expect(page.findModal()).toBeNull();
    expect(router.state.location.pathname).toBe(`${list}/create`);

    submission.resolve(id);
    await waitFor(expectCreatedVolume);
    expect(router.state.location.pathname).toBe(`${list}/volume/${id}`);
  });

  it('returns to the list on clean cancel without submitting', async () => {
    const router = open();
    cancel();
    await waitFor(expectListHeading);
    expect(router.state.location.pathname).toBe(list);
    expect(createVolume).not.toHaveBeenCalled();
  });

  it('keeps both edits or discards them after confirmation', async () => {
    const router = open();
    await chooseZone();
    fillSize('8');
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(select().findTrigger().getElement()).toHaveTextContent('us-east-1b');
    expect(sizeInput().getInputValue()).toBe('8');
    expect(formAction('Cancel').getElement()).toHaveFocus();
    cancel();
    await answerDiscard('Discard');
    await waitFor(expectListHeading);
    expect(router.state.location.pathname).toBe(list);
    expect(createVolume).not.toHaveBeenCalled();
  });

  it('keeps CreateVolume unavailable after a 501 and allows cancellation', async () => {
    vi.mocked(createVolume).mockRejectedValueOnce(
      new RequestError({ kind: 'not-implemented', operation: 'CreateVolume' }),
    );
    open();
    await chooseZone();
    fillSize('8');
    submit();
    await waitFor(() =>
      expect(creationAlert()?.findHeader()?.getElement()).toHaveTextContent('Not implemented by the emulator'),
    );
    expect(creationAlert()?.findContent().getElement()).toHaveTextContent('501 Not Implemented for CreateVolume');
    expect(formAction('Create volume').getElement()).toBeDisabled();
    cancel();
    await answerDiscard('Discard');
    await waitFor(expectListHeading);
    expect(createVolume).toHaveBeenCalledTimes(1);
  });
});

describe('create volume without a connection', () => {
  const CONNECT = 'Connect to the emulator to create a volume.';

  function expectOutage(reason: string, fields: [string, string][]) {
    const alert = creationAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent(CONNECT);
    expect(alert?.findContent().getElement()).toHaveTextContent(reason);
    expect(alert?.findContent().getElement()).toHaveTextContent(
      'This page reconnects automatically. While you stay here, the form keeps what you typed. ' +
        'It checks your Availability Zone, snapshot and KMS key again and clears any choice that is no longer ' +
        'available. Leaving this page discards the form.',
    );
    expect(alert?.findContent().findLink()?.getElement()).toHaveTextContent('Connection status');
    expect(alert?.findContent().findLink()?.getElement()).toHaveAttribute('href', '/');
    expect(frameStatusLink()).toHaveAttribute('href', '/');
    for (const [name, things] of fields) {
      expect(field(name).findConstraint()?.getElement()).toHaveTextContent(reason);
      expect(field(name).findConstraint()?.getElement()).toHaveTextContent(`The ${things} could not be read.`);
      const control = field(name).findControl()?.findSelect();
      expect(control?.isDisabled()).toBe(true);
      act(() => control?.openDropdown());
      expect(control?.findDropdown().findOpenDropdown()).toBeNull();
    }
    expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(formAction('Create volume').getElement()).toHaveAttribute('aria-disabled', 'true');
    submit();
    const form = page.findForm()?.getElement().closest('form');
    if (form == null) throw new Error('Missing form');
    fireEvent.submit(form);
    expect(createVolume).not.toHaveBeenCalled();
  }

  const required: [string, string][] = [
    ['zone', 'Availability Zones'],
    ['Snapshot', 'snapshots'],
  ];
  const withKey: [string, string][] = [...required, ['KMS key', 'KMS keys']];
  const checking: AreaConnection = { engineOrigin: endpoint, result: undefined };

  function failureText(name: string) {
    return choice(name).findDropdown().findFooterRegion()?.getElement();
  }

  it('explains the outage on direct entry, then each later state in its own words, and still cancels', async () => {
    const { router, connect } = openAt(notStarted);
    expectOutage('Not started on port 9311', required);
    encrypt();
    expectOutage('Not started on port 9311', withKey);
    for (const [result, reason] of losses) {
      connect({ engineOrigin: endpoint, result });
      expectOutage(reason, withKey);
      expect(screen.queryByText(/Not started/)).not.toBeInTheDocument();
    }
    expect(listAvailabilityZones).not.toHaveBeenCalled();
    expect(listVolumeSnapshots).not.toHaveBeenCalled();
    expect(readKeys).not.toHaveBeenCalled();
    encrypt();
    cancel();
    await waitFor(expectListHeading);
    expect(router.state.location.pathname).toBe(list);
  });

  it('ends a zone read that is under way', async () => {
    const early = deferred<string[]>();
    vi.mocked(listAvailabilityZones).mockReturnValueOnce(early.promise);
    const { connect } = openAt(connection);
    connect(notStarted);
    expectOutage('Not started on port 9311', required);
    await act(async () => early.resolve(['late-zone']));
    expectOutage('Not started on port 9311', required);
    connect(connection);
    const dropdown = await openZoneChoices('us-east-1b');
    expect(dropdown.findOptionByValue('late-zone')).toBeNull();
  });

  type SnapshotPage = Awaited<ReturnType<typeof listVolumeSnapshots>>;
  type KeyPage = Awaited<ReturnType<typeof readKeys>>;

  const typed = [
    ['size', '8'],
    ['IOPS', '4000'],
    ['Throughput (MiB/s)', '250'],
    ['Key', 'team'],
    ['Value - optional', 'core'],
  ] as const;

  async function fillForm() {
    await chooseZone();
    await choose('Volume type', 'gp3');
    await choose('Snapshot', 'snap-3');
    encrypt();
    await choose('KMS key', 'arn:key-1');
    fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    for (const [name, value] of typed) enter(name, value);
  }

  function expectTyped() {
    expect(choice('Volume type').findTrigger().getElement()).toHaveTextContent('gp3');
    for (const [name, value] of typed) {
      expect(field(name).findControl()?.findInput()?.getInputValue()).toBe(value);
    }
    expect(screen.getByRole('checkbox', { name: 'Encrypt the volume' })).toBeChecked();
  }

  /** Forget what was asked, so every later call is one of the new connection. */
  function answerAfresh() {
    vi.mocked(listAvailabilityZones).mockReset().mockResolvedValue(zones);
    vi.mocked(listVolumeSnapshots)
      .mockReset()
      .mockResolvedValue({ items: [{ id: 'snap-3', size: 3 }] });
    readKeys.mockReset().mockResolvedValue({ items: [volumeKey] });
  }

  function checkStatus(thing: string) {
    return screen.queryByText(`Checking the previous ${thing}`);
  }

  function expectBlocked() {
    expect(formAction('Create volume').getElement()).toHaveAttribute('aria-disabled', 'true');
    const form = page.findForm()?.getElement().closest('form');
    if (form == null) throw new Error('Missing form');
    fireEvent.submit(form);
    expect(createVolume).not.toHaveBeenCalled();
  }

  function creationReady() {
    const button = formAction('Create volume').getElement();
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-disabled', 'true');
  }

  // Not for a wait: the wrapper marks the document to find it, which a wait answers by asking again without end.
  function warning(name: string) {
    return field(name).findWarning()?.getElement().textContent;
  }

  const CLEARED = {
    zone: 'The previous Availability Zone is no longer available. Choose another one.',
    snapshot:
      'The previous snapshot is no longer available. Unless you choose another one, the new volume will be empty.',
    snapshotWithoutSize:
      'The previous snapshot is no longer available. Enter a size to create an empty volume, or choose another snapshot.',
    key: 'The previous KMS key is no longer available. Unless you choose another one, no key is sent.',
  };

  /** What the warning at the end of the form, next to its actions, says of the cleared choices. */
  function expectCleared(...lines: string[]) {
    const alerts = page.findForm()?.findContent()?.findAllAlerts() ?? [];
    expect(alerts.map((alert) => alert.findContent().getElement().textContent)).toEqual(
      lines.length === 0 ? [] : [lines.join('')],
    );
    if (alerts[0] === undefined) return;
    expect(alerts[0].findHeader()?.getElement()).toHaveTextContent(
      'Check the cleared choices before you create the volume',
    );
    const addTag = screen.getByRole('button', { name: 'Add tag' });
    expect(addTag.compareDocumentPosition(alerts[0].getElement())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  }

  /** The failed read of a field's choices, beside its form field. */
  function checkFailure(things: string) {
    return page
      .findAllBoxes()
      .map((box) => createWrapper(box.getElement()))
      .find((box) => box.findButton() !== null && box.getElement().textContent?.includes(`The ${things} could not be`));
  }

  it.each(['Snapshot', 'KMS key'])(
    'keeps what was entered when the connection is lost with %s open and checks each choice from the first page',
    async (name) => {
      const { connect } = openAt(connection);
      await fillForm();
      const oldSnapshots = deferred<SnapshotPage>();
      const oldKeys = deferred<KeyPage>();
      vi.mocked(listVolumeSnapshots).mockReturnValueOnce(oldSnapshots.promise);
      readKeys.mockReturnValueOnce(oldKeys.promise);
      const opened = name === 'Snapshot' ? vi.mocked(listVolumeSnapshots) : readKeys;
      act(() => choice(name).closeDropdown());
      const before = opened.mock.calls.length;
      act(() => choice(name).openDropdown());
      await waitFor(() => expect(opened).toHaveBeenCalledTimes(before + 1));

      connect(notStarted);
      expectOutage('Not started on port 9311', withKey);
      expectTyped();
      expect(field('size').findConstraint()?.getElement()).not.toHaveTextContent("the snapshot's 3 GiB");

      answerAfresh();
      const freshZones = deferred<string[]>();
      const lastSnapshots = deferred<SnapshotPage>();
      const lastKeys = deferred<KeyPage>();
      vi.mocked(listAvailabilityZones).mockReturnValueOnce(freshZones.promise);
      vi.mocked(listVolumeSnapshots)
        .mockResolvedValueOnce({ items: [{ id: 'snap-new', size: 4 }], next: 'snapshots-2' })
        .mockReturnValueOnce(lastSnapshots.promise);
      readKeys
        .mockResolvedValueOnce({ items: [{ id: 'key-2', arn: 'arn:key-2', aliases: [] }], next: 'keys-2' })
        .mockReturnValueOnce(lastKeys.promise);
      connect(connection);
      expect(creationAlert()).toBeUndefined();
      expectTyped();
      for (const thing of ['Availability Zone', 'snapshot', 'KMS key']) expect(checkStatus(thing)).toBeVisible();
      expectBlocked();
      await waitFor(() => expect(listVolumeSnapshots).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(readKeys).toHaveBeenCalledTimes(2));
      expect(vi.mocked(listVolumeSnapshots).mock.calls.map(([, token]) => token)).toEqual([undefined, 'snapshots-2']);
      expect(readKeys.mock.calls.map(([, , token]) => token)).toEqual([undefined, 'keys-2']);

      // The answers of the earlier connection hold the choices and settle nothing.
      await act(async () => {
        oldSnapshots.resolve({ items: [{ id: 'snap-3', size: 3 }] });
        oldKeys.resolve({ items: [volumeKey] });
      });
      await act(async () => freshZones.resolve(zones));
      await waitFor(() => expect(checkStatus('Availability Zone')).not.toBeInTheDocument());
      expectBlocked();
      await act(async () => lastSnapshots.resolve({ items: [{ id: 'snap-3', size: 5 }], next: 'snapshots-3' }));
      await waitFor(() => expect(checkStatus('snapshot')).not.toBeInTheDocument());
      expect(field('size').findConstraint()?.getElement()).toHaveTextContent("the snapshot's 5 GiB");
      expectBlocked();
      await act(async () => lastKeys.resolve({ items: [{ ...volumeKey, aliases: ['alias/renamed'] }] }));
      await waitFor(creationReady);
      expect(choice('KMS key').findTrigger().getElement()).toHaveTextContent('alias/renamed');
      expect(select().findTrigger().getElement()).toHaveTextContent('us-east-1b');
      for (const each of ['zone', 'Snapshot', 'KMS key']) expect(warning(each)).toBeUndefined();
      expectCleared();
      expect(listVolumeSnapshots).toHaveBeenCalledTimes(2);
      expect(readKeys).toHaveBeenCalledTimes(2);
      expectTyped();

      submit();
      await waitFor(expectVolumeHeading);
      expect(createVolume).toHaveBeenCalledExactlyOnceWith(
        endpoint,
        {
          zone: 'us-east-1b',
          type: 'gp3',
          size: 8,
          iops: 4000,
          throughput: 250,
          snapshotId: 'snap-3',
          encrypted: true,
          kmsKeyId: 'arn:key-1',
          tags: [{ key: 'team', value: 'core' }],
        },
        expect.any(AbortSignal),
      );
    },
  );

  it('keeps entries made during the outage, and reads no optional choice that was not made', async () => {
    const { connect } = openAt(connection);
    await chooseZone();
    connect(notStarted);
    fillSize('9');
    encrypt();
    answerAfresh();
    connect(connection);
    await waitFor(creationReady);
    expect(sizeInput().getInputValue()).toBe('9');
    expect(listVolumeSnapshots).not.toHaveBeenCalled();
    expect(readKeys).not.toHaveBeenCalled();
    await choose('Snapshot', 'snap-3');
    expect(listVolumeSnapshots).toHaveBeenCalledExactlyOnceWith(endpoint, undefined, expect.any(AbortSignal));
  });

  it('clears each choice the fresh reads no longer hold and says so at its field and by the actions', async () => {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    answerAfresh();
    vi.mocked(listAvailabilityZones).mockResolvedValue(['us-east-1c']);
    vi.mocked(listVolumeSnapshots)
      .mockResolvedValueOnce({ items: [{ id: 'snap-new', size: 4 }], next: 'more' })
      .mockResolvedValueOnce({ items: [], next: 'more' });
    readKeys.mockResolvedValue({ items: [{ id: 'key-2', arn: 'arn:key-2', aliases: [] }] });
    connect(connection);
    await waitFor(() => expect(screen.queryAllByText(/^Checking the previous/)).toHaveLength(0));
    expect(warning('zone')).toBe('The previous Availability Zone is no longer available.');
    expect(warning('Snapshot')).toBe('The previous snapshot is no longer available.');
    expect(warning('KMS key')).toBe('The previous KMS key is no longer available.');
    expectCleared(CLEARED.zone, CLEARED.snapshot, CLEARED.key);
    expect(listVolumeSnapshots).toHaveBeenCalledTimes(2);
    expect(select().findPlaceholder()?.getElement()).toHaveTextContent('Choose an Availability Zone');
    expect(choice('Snapshot').findTrigger().getElement()).toHaveTextContent('No snapshot');
    expect(choice('KMS key').findTrigger().getElement()).toHaveTextContent('Chosen by the emulator');
    expectTyped();
    submit();
    expect(field('zone').findError()?.getElement()).toHaveTextContent('Choose an Availability Zone.');
    expect(createVolume).not.toHaveBeenCalled();

    await chooseZone('us-east-1c');
    await choose('KMS key', 'arn:key-2');
    expect(warning('zone')).toBeUndefined();
    expect(warning('KMS key')).toBeUndefined();
    expectCleared(CLEARED.snapshot);
    creationReady();
    submit();
    await waitFor(expectVolumeHeading);
    const sent = vi.mocked(createVolume).mock.calls[0]?.[1];
    expect(sent).toMatchObject({ zone: 'us-east-1c', size: 8, kmsKeyId: 'arn:key-2' });
    expect(sent).not.toHaveProperty('snapshotId');
  });

  it('warns by the actions only while a cleared choice stands and the form can be sent', async () => {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    expectCleared();
    answerAfresh();
    vi.mocked(listVolumeSnapshots).mockResolvedValue({ items: [{ id: 'snap-new', size: 4 }] });
    readKeys.mockResolvedValue({ items: [] });
    connect(connection);
    await waitFor(creationReady);
    expectCleared(CLEARED.snapshot, CLEARED.key);
    encrypt();
    expectCleared(CLEARED.snapshot);

    connect(notStarted);
    expectCleared();
    connect(connection);
    await waitFor(creationReady);
    expectCleared(CLEARED.snapshot);
    await choose('Snapshot', 'snap-new');
    expect(warning('Snapshot')).toBeUndefined();
    expectCleared();
  });

  it('asks for a size or another snapshot when the cleared snapshot gave the size', async () => {
    const { connect } = openAt(connection);
    await chooseZone();
    await choose('Snapshot', 'snap-3');
    connect(notStarted);
    answerAfresh();
    vi.mocked(listVolumeSnapshots).mockResolvedValue({ items: [] });
    connect(connection);
    await waitFor(creationReady);
    expect(warning('Snapshot')).toBe('The previous snapshot is no longer available.');
    expectCleared(CLEARED.snapshotWithoutSize);
    const announced = screen.getByText(CLEARED.snapshotWithoutSize, { selector: '[aria-live] span' });
    submit();
    expect(field('size').findError()?.getElement()).toHaveTextContent('Enter a size.');
    expect(createVolume).not.toHaveBeenCalled();

    fillSize('8');
    expectCleared(CLEARED.snapshot);
    // The entry is not interrupted by another announcement.
    expect(announced).toBeInTheDocument();
    submit();
    await waitFor(expectVolumeHeading);
    const sent = vi.mocked(createVolume).mock.calls[0]?.[1];
    expect(sent).toMatchObject({ size: 8 });
    expect(sent).not.toHaveProperty('snapshotId');
  });

  it('offers Retry where a check fails, claims no absence and never submits the unchecked choice', async () => {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    answerAfresh();
    const failed = (operation: string) => new RequestError({ kind: 'other', operation, code: 'InternalError' });
    vi.mocked(listAvailabilityZones).mockRejectedValueOnce(failed('DescribeAvailabilityZones'));
    vi.mocked(listVolumeSnapshots).mockRejectedValueOnce(failed('DescribeSnapshots'));
    readKeys.mockRejectedValueOnce(failed('ListKeys'));
    connect(connection);
    for (const [name, things, shown] of [
      ['zone', 'Availability Zones', 'us-east-1b'],
      ['Snapshot', 'snapshots', 'snap-3'],
      ['KMS key', 'KMS keys', 'alias/volume-key'],
    ] as const) {
      await waitFor(() => expect(checkFailure(things)?.getElement()).toHaveTextContent('InternalError'));
      expect(warning(name)).toBeUndefined();
      expectCleared();
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(shown);
      expectBlocked();
      act(() => checkFailure(things)?.findButton()?.click());
      await waitFor(() => expect(checkFailure(things) === undefined).toBe(true));
    }
    await waitFor(creationReady);
    expect(listVolumeSnapshots).toHaveBeenCalledTimes(2);
    expect(readKeys).toHaveBeenCalledTimes(2);
    expectTyped();
  });

  it('lets another choice replace one whose check failed', async () => {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    answerAfresh();
    vi.mocked(listVolumeSnapshots).mockRejectedValueOnce(
      new RequestError({ kind: 'access-denied', operation: 'DescribeSnapshots', message: 'not allowed' }),
    );
    connect(connection);
    await waitFor(() => expect(checkFailure('snapshots')?.getElement()).toHaveTextContent('not allowed'));
    await choose('Snapshot', '');
    expect(checkFailure('snapshots') === undefined).toBe(true);
    await waitFor(creationReady);
  });

  it.each([
    ['Snapshot', 'DescribeSnapshots', 'snap-3', 'No snapshot'],
    ['KMS key', 'DescribeKey', 'alias/volume-key', 'Chosen by the emulator'],
  ])(
    'makes %s unavailable when its check is answered 501, leaving its first choice',
    async (name, operation, shown, fixed) => {
      const { connect } = openAt(connection);
      await fillForm();
      connect(notStarted);
      answerAfresh();
      const read = name === 'Snapshot' ? vi.mocked(listVolumeSnapshots) : readKeys;
      read.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation }));
      connect(connection);
      await screen.findByText(new RegExp(`501 Not Implemented for ${operation}`));
      expect(field(name).findConstraint()?.getElement()).toHaveTextContent(`501 Not Implemented for ${operation}`);
      expect(field(name).findConstraint()?.getElement()).toHaveTextContent('Not implemented by the emulator');
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(shown);
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      expectBlocked();
      act(() => choice(name).openDropdown());
      expect(choice(name).findDropdown().findOptions()).toHaveLength(1);
      act(() => choice(name).selectOptionByValue(''));
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(fixed);
      await waitFor(creationReady);
      expect(field(name).findConstraint()?.getElement()).toHaveTextContent(operation);
      expect(read).toHaveBeenCalledTimes(1);
    },
  );

  const refusals = [
    ['Snapshot', 'snapshots', 'DescribeSnapshots', 'snap-3', 'No snapshot'],
    ['KMS key', 'KMS keys', 'DescribeKey', 'alias/volume-key', 'Chosen by the emulator'],
  ] as const;

  /** Both optional choices made, the connection lost, and what the reads of `name` answer from then on. */
  async function loseChoices(name: string) {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    answerAfresh();
    return { connect, read: name === 'Snapshot' ? vi.mocked(listVolumeSnapshots) : readKeys };
  }

  /** The list of `name` was refused: nothing asks for it again and the unchecked choice can only be cleared. */
  async function expectListRefused(name: string, things: string, operation: string, shown: string) {
    const refusal = `501 Not Implemented for ${operation}`;
    await waitFor(() =>
      expect(field(name).findControl()?.findStatusIndicator()?.getElement()).toHaveTextContent(
        'Not implemented by the emulator',
      ),
    );
    expect(field(name).findControl()?.getElement()).toHaveTextContent(refusal);
    expect(checkFailure(things) === undefined).toBe(true);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(choice(name).findErrorRecoveryButton()).toBeNull();
    expect(choice(name).findTrigger().getElement()).toHaveTextContent(shown);
    expect(warning(name)).toBeUndefined();
    expectBlocked();
  }

  it.each(refusals)(
    'ends the Retry of a failed check of %s once its list is answered 501, until the next connection',
    async (name, things, operation, shown, fixed) => {
      const { connect, read } = await loseChoices(name);
      read
        .mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code: 'InternalError' }))
        .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
      connect(connection);
      await waitFor(() => expect(checkFailure(things)?.findButton()?.getElement()).toHaveTextContent('Retry'));
      act(() => choice(name).openDropdown());
      await expectListRefused(name, things, operation, shown);
      act(() => choice(name).closeDropdown());
      act(() => choice(name).openDropdown());
      expect(choice(name).findDropdown().findOptions()).toHaveLength(1);
      act(() => choice(name).selectOptionByValue(''));
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(fixed);
      await waitFor(creationReady);
      expect(field(name).getElement()).toHaveTextContent(`501 Not Implemented for ${operation}`);
      expect(read).toHaveBeenCalledTimes(2);

      connect(notStarted);
      connect(connection);
      await choose(name, name === 'Snapshot' ? 'snap-3' : 'arn:key-1');
      expect(field(name).getElement()).not.toHaveTextContent('Not implemented');
      await waitFor(creationReady);
      expect(read).toHaveBeenCalledTimes(3);
    },
  );

  it.each(refusals)(
    'reads no further page for the check of %s once its list is answered 501',
    async (name, things, operation, shown) => {
      const { connect, read } = await loseChoices(name);
      const check = deferred<{ items: never[]; next: string }>();
      read
        .mockReturnValueOnce(check.promise)
        .mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
      connect(connection);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      act(() => choice(name).openDropdown());
      await expectListRefused(name, things, operation, shown);
      await act(async () => check.resolve({ items: [], next: 'page-2' }));
      await expectListRefused(name, things, operation, shown);
      expect(checkStatus(name === 'Snapshot' ? 'snapshot' : 'KMS key')).not.toBeInTheDocument();
      expect(read).toHaveBeenCalledTimes(2);
    },
  );

  it.each(refusals)(
    'closes the list of %s that is being read once the check is answered 501',
    async (name, _things, operation, shown, fixed) => {
      const { connect, read } = await loseChoices(name);
      const check = deferred<never>();
      const listed = deferred<{ items: never[]; next: string }>();
      read.mockReturnValueOnce(check.promise).mockReturnValueOnce(listed.promise);
      connect(connection);
      await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
      act(() => choice(name).openDropdown());
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await act(async () => check.reject(new RequestError({ kind: 'not-implemented', operation })));
      // Attributes are not observed: the wrapper marks one to find the constraint, and the wait would never end.
      await waitFor(
        () =>
          expect(field(name).findConstraint()?.getElement()).toHaveTextContent(`501 Not Implemented for ${operation}`),
        { mutationObserverOptions: { childList: true, characterData: true, subtree: true } },
      );
      await act(async () => listed.resolve({ items: [], next: 'page-2' }));
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(shown);
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      expectBlocked();
      act(() => choice(name).openDropdown());
      expect(choice(name).findDropdown().findOptions()).toHaveLength(1);
      act(() => choice(name).selectOptionByValue(''));
      expect(choice(name).findTrigger().getElement()).toHaveTextContent(fixed);
      await waitFor(creationReady);
      expect(read).toHaveBeenCalledTimes(2);
    },
  );

  it('keeps the KMS keys unavailable after a 501 on a later page, also when encryption is chosen again', async () => {
    const readNext = vi
      .fn<() => Promise<KeyPage>>()
      .mockRejectedValue(new RequestError({ kind: 'not-implemented', operation: 'DescribeKey' }));
    readKeys.mockResolvedValue({ items: [volumeKey], next: 'keys-2', readNext });
    openAt(connection);
    encrypt();
    act(() => choice('KMS key').openDropdown());
    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(field('KMS key').getElement()).toHaveTextContent('501 Not Implemented for DescribeKey'));
    act(() => choice('KMS key').closeDropdown());
    act(() => choice('KMS key').openDropdown());
    await waitFor(() => expect(choice('KMS key').findDropdown().findOptionByValue('arn:key-1')).not.toBeNull());
    encrypt();
    encrypt();
    expect(field('KMS key').findConstraint()?.getElement()).toHaveTextContent('501 Not Implemented for DescribeKey');
    act(() => choice('KMS key').openDropdown());
    expect(choice('KMS key').findDropdown().findOptions()).toHaveLength(1);
    expect(readKeys).toHaveBeenCalledTimes(1);
    expect(readNext).toHaveBeenCalledTimes(1);
  });

  it('drops a check the next outage interrupts and checks again after it', async () => {
    const { connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    answerAfresh();
    const interrupted = deferred<SnapshotPage>();
    vi.mocked(listVolumeSnapshots).mockReturnValueOnce(interrupted.promise);
    connect(connection);
    await waitFor(() => expect(listVolumeSnapshots).toHaveBeenCalledTimes(1));
    connect(notStarted);
    expectOutage('Not started on port 9311', withKey);
    expect(checkStatus('snapshot')).not.toBeInTheDocument();
    const second = deferred<SnapshotPage>();
    vi.mocked(listVolumeSnapshots).mockReturnValueOnce(second.promise);
    connect(connection);
    await waitFor(() => expect(listVolumeSnapshots).toHaveBeenCalledTimes(2));
    await act(async () => interrupted.resolve({ items: [] }));
    expect(checkStatus('snapshot')).toBeVisible();
    expect(warning('Snapshot')).toBeUndefined();
    await act(async () => second.resolve({ items: [{ id: 'snap-3', size: 3 }] }));
    await waitFor(creationReady);
    expect(choice('Snapshot').findTrigger().getElement()).toHaveTextContent('snap-3');
  });

  it('starts a fresh form after leaving, whatever an outage kept', async () => {
    const { router, connect } = openAt(connection);
    await fillForm();
    connect(notStarted);
    cancel();
    await answerDiscard('Discard');
    await waitFor(expectListHeading);
    connect(connection);
    await act(() => router.navigate(`${list}/create`));
    await openZoneChoices('us-east-1b');
    expect(select().findPlaceholder()?.getElement()).toHaveTextContent('Choose an Availability Zone');
    expect(choice('Volume type').findTrigger().getElement()).toHaveTextContent('gp2');
    expect(sizeInput().getInputValue()).toBe('');
    expect(choice('Snapshot').findTrigger().getElement()).toHaveTextContent('No snapshot');
    expect(screen.getByRole('checkbox', { name: 'Encrypt the volume' })).not.toBeChecked();
    expect(page.findForm()?.findContent()?.getElement()).not.toHaveTextContent('Value - optional');
  });

  it.each<[string, AreaConnection, RequestFailure, string]>([
    [
      'access denied before the first status answer',
      checking,
      { kind: 'access-denied', operation: 'DescribeAvailabilityZones', message: 'not allowed' },
      'DescribeAvailabilityZones was refused: not allowed',
    ],
    [
      'no answer while connected',
      connection,
      { kind: 'emulator-did-not-answer', operation: 'DescribeAvailabilityZones', message: 'connection refused' },
      'connection refused',
    ],
  ])('explains %s with the zones and shows the answer of a Retry', async (_name, at, failure, reason) => {
    vi.mocked(listAvailabilityZones).mockRejectedValueOnce(new RequestError(failure));
    openAt(at);
    await waitFor(() => expect(zoneReadFailure()?.getElement()).toHaveTextContent(reason));
    expect(zoneReadFailure()?.getElement()).toHaveTextContent('The Availability Zones could not be read.');
    act(() => select().openDropdown());
    expect(screen.queryByText('No Availability Zones')).not.toBeInTheDocument();
    act(() => select().closeDropdown());
    act(() => zoneReadFailure()?.findButton()?.click());
    await chooseZone();
    expect(zoneReadFailure()).toBeUndefined();
  });

  it.each([
    ['Snapshot', 'snapshots', 'DescribeSnapshots', 'snap-3'],
    ['KMS key', 'KMS keys', 'DescribeKey', 'arn:key-1'],
  ])('reads %s again after a failure in its list', async (name, things, operation, value) => {
    const denied = new RequestError({ kind: 'access-denied', operation, message: 'not allowed' });
    vi.mocked(listVolumeSnapshots).mockRejectedValueOnce(denied);
    readKeys.mockRejectedValueOnce(denied);
    openAt(checking);
    if (name === 'KMS key') encrypt();
    act(() => choice(name).openDropdown());
    await waitFor(() =>
      expect(failureText(name)).toHaveTextContent(
        `The ${things} could not be loaded: Access denied. ${operation} was refused: not allowed`,
      ),
    );
    act(() => choice(name).findErrorRecoveryButton()?.click());
    await waitFor(() => expect(choice(name).findDropdown().findOptionByValue(value)).not.toBeNull());
  });

  it.each(['ListAliases', 'ListKeys', 'DescribeKey'])(
    'stops asking for KMS keys after a 501 of %s',
    async (operation) => {
      readKeys.mockRejectedValue(new RequestError({ kind: 'not-implemented', operation }));
      open();
      encrypt();
      act(() => choice('KMS key').openDropdown());
      await waitFor(() =>
        expect(field('KMS key').findControl()?.findStatusIndicator()?.getElement()).toHaveTextContent(
          'Not implemented by the emulator',
        ),
      );
      act(() => choice('KMS key').closeDropdown());
      expect(field('KMS key').getElement()).toHaveTextContent(`501 Not Implemented for ${operation}`);
      act(() => choice('KMS key').openDropdown());
      expect(choice('KMS key').findErrorRecoveryButton()).toBeNull();
      expect(readKeys).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['success', 'failure'])('ignores the late %s of a creation sent before the outage', async (outcome) => {
    const submission = deferred<string>();
    vi.mocked(createVolume).mockReturnValueOnce(submission.promise);
    const { router, connect } = openAt(connection);
    await chooseZone();
    fillSize('8');
    submit();
    expect(createVolume).toHaveBeenCalledTimes(1);
    connect(notStarted);
    connect(connection);
    await openZoneChoices('us-east-1b');

    await act(async () => {
      if (outcome === 'success') submission.resolve(id);
      else submission.reject(new RequestError({ kind: 'other', operation: 'CreateVolume', code: 'LateRefusal' }));
    });
    expect(router.state.location.pathname).toBe(`${list}/create`);
    expect(creationAlert()).toBeUndefined();
    expect(page.findFlashbar()?.findItemsByType('success') ?? []).toHaveLength(0);
    expect(sizeInput().getInputValue()).toBe('8');
    expect(select().findTrigger().getElement()).toHaveTextContent('us-east-1b');
    expect(formAction('Create volume').getElement()).toBeEnabled();
    expect(createVolume).toHaveBeenCalledTimes(1);
    expect(getVolume).not.toHaveBeenCalled();
    expect(listVolumes).not.toHaveBeenCalled();
  });
});
