import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../../lib/aws/request';
import type { AreaConnection } from '../../../components/emulator-line';
import { listSecurityGroupChoices } from '../../../components/security-group-choices';
import AwsArea from '../../../index';
import { listAvailabilityZoneDetails } from '../../../lib/ec2-availability-zones';
import { listSubnetChoices } from '../../../lib/ec2-network-choices';
import {
  getDefaultVpc,
  listImageChoices,
  listInstanceTypeChoices,
  listInstanceTypeOfferings,
  type InstanceTypeChoice,
} from '../choices-api';
import { listKeyPairs } from '../key-pair-api';
import {
  createLaunchTemplate,
  listTemplateVpcs,
  type CreatedLaunchTemplate,
  type NewLaunchTemplate,
} from '../template-create-api';
import { listLaunchTemplates, type LaunchTemplate } from '../template-list-api';

const { readProfiles } = vi.hoisted(() => ({ readProfiles: vi.fn() }));

// The screens as the service registers them, whether or not `screens.ts` already collects them.
vi.mock('../screens', async (original) => {
  const { SCREENS } = await original<typeof import('../screens')>();
  const { templateCreateScreens } = await import('../template-create-screens');
  const { templateListScreens } = await import('../template-list-screens');
  const own = [...templateListScreens, ...templateCreateScreens];
  return { SCREENS: [...SCREENS.filter((screen) => !own.includes(screen)), ...own] };
});

vi.mock('../choices-api', async (original) => ({
  ...(await original<typeof import('../choices-api')>()),
  getDefaultVpc: vi.fn(),
  listImageChoices: vi.fn(),
  listInstanceTypeChoices: vi.fn(),
  listInstanceTypeOfferings: vi.fn(),
}));

vi.mock('../../../lib/ec2-network-choices', async (original) => ({
  ...(await original<typeof import('../../../lib/ec2-network-choices')>()),
  listSubnetChoices: vi.fn(),
}));

vi.mock('../../../lib/ec2-availability-zones', async (original) => ({
  ...(await original<typeof import('../../../lib/ec2-availability-zones')>()),
  listAvailabilityZoneDetails: vi.fn(),
}));

vi.mock('../../../components/security-group-choices', async (original) => ({
  ...(await original<typeof import('../../../components/security-group-choices')>()),
  listSecurityGroupChoices: vi.fn(),
}));

vi.mock('../key-pair-api', async (original) => ({
  ...(await original<typeof import('../key-pair-api')>()),
  listKeyPairs: vi.fn(),
}));

vi.mock('../instance-profile-choices', async (original) => {
  const actual = await original<typeof import('../instance-profile-choices')>();
  return {
    ...actual,
    instanceProfileChoices: (at: string | undefined) => ({ ...actual.instanceProfileChoices(at), read: readProfiles }),
  };
});

vi.mock('../template-create-api', async (original) => ({
  ...(await original<typeof import('../template-create-api')>()),
  createLaunchTemplate: vi.fn(),
  listTemplateVpcs: vi.fn(),
}));

vi.mock('../template-list-api', async (original) => ({
  ...(await original<typeof import('../template-list-api')>()),
  listLaunchTemplates: vi.fn(),
}));

const ENDPOINT = 'http://127.0.0.1:8331';
const LIST = '/aws/ec2/launch-templates';
const ID = 'lt-new';
const CREATED = `Created launch template ${ID}.`;
const signal = expect.any(AbortSignal) as AbortSignal;
const connection: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: { kind: 'connected', checkedAt: 0, emulator: { port: 9331, endpoint: 'https://127.0.0.1:9331' } },
};

const NOT_STARTED: AreaConnection = {
  engineOrigin: ENDPOINT,
  result: {
    kind: 'emulator-unreachable',
    reason: 'not_started',
    message: 'No emulator listens there',
    checkedAt: 0,
    emulator: { port: 9331, endpoint: 'https://127.0.0.1:9331' },
  },
};

const INTEL = { id: 'ami-intel', name: 'al2023-x86', architecture: 'x86_64' };
const ARM = { id: 'ami-arm', name: 'al2023-arm', architecture: 'arm64' };
const T3: InstanceTypeChoice = { type: 't3.micro', architectures: ['x86_64'], vcpus: 2, memoryMiB: 1024 };
const M5: InstanceTypeChoice = { type: 'm5.large', architectures: ['x86_64'], vcpus: 2, memoryMiB: 8192 };
const T4G: InstanceTypeChoice = { type: 't4g.micro', architectures: ['arm64'], vcpus: 2, memoryMiB: 1024 };
const BOTH: InstanceTypeChoice = { type: 'both.large', architectures: ['x86_64', 'arm64'], vcpus: 4, memoryMiB: 4096 };
const KEY = { name: 'deploy', id: 'key-1', type: 'ed25519' };
const PROFILE = { name: 'app', arn: 'arn:aws:iam::000000000000:instance-profile/app', roleCount: 1 };
const ZONE_A = { name: 'us-east-1a', id: 'use1-az1', state: 'available' };
const ZONE_B = { name: 'us-east-1b', id: 'use1-az2', state: 'impaired' };
const SAVED: LaunchTemplate = { id: ID, name: 'web', defaultVersion: 1, latestVersion: 1, tags: [] };

const page = createWrapper(document.body);
const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

function present<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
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
      connection={useContext(Connection)}
    />
  );
}

async function openPage() {
  const router = createMemoryRouter([{ path: '/aws/*', element: <Area /> }], { initialEntries: [`${LIST}/create`] });
  const client = new QueryClient();
  const tree = (at: AreaConnection) => (
    <Connection value={at}>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Connection>
  );
  const view = render(tree(connection));
  await waitFor(() => expect(page.findForm()).not.toBeNull());
  /** The emulator stops and is found again, so what it holds may be new. */
  const reconnect = () => {
    view.rerender(tree(NOT_STARTED));
    view.rerender(tree(connection));
  };
  return { router, reconnect };
}

const open = async () => (await openPage()).router;

function field(label: string, index = 0) {
  const found = page.findAllFormFields().filter((each) => text(each.findLabel()?.getElement()) === label)[index];
  return present(found, `${label} field`);
}

const NAME = 'Template name';
const IMAGE = 'Image';
const TYPE = 'Instance type - optional';
const KEY_PAIR = 'Key pair - optional';
const PROFILES = 'IAM instance profile - optional';
const ZONE = 'Availability Zone - optional';
const GROUPS = 'Security groups - optional';
const VPC = 'VPC';
const SUBNET = 'Subnet';
const USER_DATA = 'User data - optional';

const wrapped = (label: string) => createWrapper(field(label).getElement());
const chooser = (label: string) =>
  label === GROUPS
    ? present(wrapped(label).findMultiselect(), label)
    : present(wrapped(label).findSelect(), `${label} choice`);
const input = (label: string, index = 0) =>
  present(createWrapper(field(label, index).getElement()).findInput(), `${label} input`);
const errorOf = (label: string, index = 0) => text(field(label, index).findError()?.getElement());
const shown = (label: string) => text(chooser(label).findTrigger().getElement());
const dropdown = (label: string) => text(chooser(label).findDropdown().getElement());
const option = (label: string, value: string) => chooser(label).findDropdown().findOptionByValue(value);
const enter = (label: string, value: string, index = 0) => act(() => input(label, index).setInputValue(value));
const expand = (label: string) => act(() => chooser(label).openDropdown());
const collapse = (label: string) => act(() => chooser(label).closeDropdown());

/** The values the opened choice of `label` offers, the fixed first one left out. */
function offered(label: string): string[] {
  return chooser(label)
    .findDropdown()
    .findOptions()
    .map((each) => text(each.findLabel().getElement()))
    .filter((each) => !['Chosen by the emulator', 'No key pair', 'No instance profile'].includes(each));
}

async function openOn(label: string, value: string) {
  expand(label);
  await waitFor(() => expect(option(label, value)).not.toBeNull());
}

async function choose(label: string, value: string) {
  await openOn(label, value);
  act(() => chooser(label).selectOptionByValue(value));
}

async function chooseGroups(...ids: string[]) {
  await openOn(GROUPS, ids[0] ?? '');
  for (const id of ids) act(() => chooser(GROUPS).selectOptionByValue(id));
  collapse(GROUPS);
}

/** Chooses a value of a fixed setting; the settings read nothing. */
function set(label: string, value: string) {
  expand(label);
  act(() => chooser(label).selectOptionByValue(value));
}

/** The one button at the end of a choice's list, there while more can be read. */
const moreButton = (label: string) => chooser(label).findDropdownFooter()?.findButton() ?? null;

function loadMore(label: string) {
  const more = present(moreButton(label), `${label} further page`);
  expect(text(more.getElement())).toBe('Load more');
  act(() => more.click());
}

const chosenGroups = () =>
  present(wrapped(GROUPS).findMultiselect(), GROUPS)
    .findTokens()
    .map((token) => text(token.findLabel().getElement()));

function section(title: 'Instance' | 'Network') {
  const found = page.findAllContainers().find((each) => text(each.findHeader()?.getElement()) === title);
  return present(found, `${title} section`).findContent();
}
const statuses = (title: 'Instance' | 'Network') =>
  section(title)
    .findAllStatusIndicators()
    .map((each) => text(each.getElement()));
/** Retry of the section's parent read, its only button outside the choices. */
const parentRetry = (title: 'Instance' | 'Network') =>
  section(title)
    .findAllButtons()
    .find((each) => text(each.getElement()) === 'Retry');

function find(label: string, typed: string) {
  act(() => present(chooser(label).findFilteringInput(), 'filter').setInputValue(typed));
}

const network = (mode: 'default' | 'subnet') =>
  act(() => present(page.findForm()?.findContent()?.findTiles(), 'network tiles').findInputByValue(mode)?.click());

type TagTarget = 'template' | 'instance' | 'volume';
const TARGETS: readonly TagTarget[] = ['template', 'instance', 'volume'];

function tagRows(target: TagTarget) {
  return present(page.findAllAttributeEditors()[TARGETS.indexOf(target)], `${target} tags`);
}

const tagErrors = (target: TagTarget) =>
  tagRows(target)
    .findRows()
    .map((row) => text(row.findField(1)?.findError()?.getElement()));

function addTag(target: TagTarget, key: string, value: string) {
  act(() => tagRows(target).findAddButton().click());
  const row = tagRows(target).findRows().length;
  const cell = (column: number) =>
    present(tagRows(target).findRow(row)?.findField(column)?.findControl()?.findInput(), 'tag input');
  act(() => cell(1).setInputValue(key));
  act(() => cell(2).setInputValue(value));
}

function button(name: 'Cancel' | 'Create launch template') {
  return present(page.findForm()?.findActions()?.findAllButtons()[name === 'Cancel' ? 0 : 1], name);
}

const submit = () => act(() => button('Create launch template').click());
const cancel = () => act(() => button('Cancel').click());
const sendable = () => !button('Create launch template').isDisabled();
const failureText = () => text(page.findForm()?.findContent()?.findAlert()?.getElement());
const flashText = (type: 'success' | 'warning') =>
  (page.findFlashbar()?.findItemsByType(type) ?? []).map((item) => text(item.findContent()?.getElement()));

async function answerDiscard(answer: 'Keep editing' | 'Discard') {
  await waitFor(() => expect(text(page.findModal()?.findHeader().getElement())).toContain('Discard what you entered?'));
  act(() => page.findModal()?.findFooter()?.findAllButtons()[answer === 'Discard' ? 1 : 0]?.click());
}

/** Fills what every template needs. */
async function fillRequired() {
  enter(NAME, 'web');
  await choose(IMAGE, INTEL.id);
}

/** Submits and answers what the page gave the request, less the name and image every case fills. */
async function submitted(): Promise<Omit<NewLaunchTemplate, 'name' | 'imageId'>> {
  submit();
  await waitFor(() => expect(createLaunchTemplate).toHaveBeenCalledTimes(1));
  expect(createLaunchTemplate).toHaveBeenCalledWith(ENDPOINT, expect.anything(), signal);
  const { name, imageId, ...rest } = present(vi.mocked(createLaunchTemplate).mock.calls[0], 'request')[1];
  expect({ name, imageId }).toEqual({ name: 'web', imageId: INTEL.id });
  await waitFor(() => expect(flashText('success')).toEqual([CREATED]));
  return rest;
}

const lacking = (operation: string) => new RequestError({ kind: 'not-implemented', operation });
const notImplemented = (operation: string) => `The emulator answered 501 Not Implemented for ${operation}`;

const groupsOf = (vpcId = 'vpc-default') => [
  { id: `sg-web-${vpcId}`, name: 'web', vpcId },
  { id: `sg-db-${vpcId}`, name: 'db', vpcId },
];

const FAILURES: [string, RequestFailure, string][] = [
  ['a refusal', { kind: 'other', operation: 'Op', code: 'Broken', message: '<b>gone</b>' }, 'Broken: <b>gone</b>'],
  [
    'an access refusal',
    { kind: 'access-denied', operation: 'Op', message: 'no <i>policy</i>' },
    'Op was refused: no <i>policy</i>',
  ],
  [
    'a silent engine',
    { kind: 'engine-did-not-answer', operation: 'Op' },
    `The EmuForge engine at ${ENDPOINT} did not answer`,
  ],
  [
    'a silent emulator',
    { kind: 'emulator-did-not-answer', operation: 'Op', message: 'timed out' },
    'The emulator did not answer',
  ],
  ['a 501', { kind: 'not-implemented', operation: 'Op' }, '501 Not Implemented for Op'],
];

/** What a later request may answer otherwise; a 501 is none of it. */
const RECOVERABLE = FAILURES.filter(([, { kind }]) => kind !== 'not-implemented');

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(getDefaultVpc).mockResolvedValue({ id: 'vpc-default', isDefault: true });
  vi.mocked(listImageChoices).mockResolvedValue({ choices: [INTEL, ARM] });
  vi.mocked(listInstanceTypeChoices).mockResolvedValue({ choices: [T3, M5, T4G, BOTH] });
  vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set([T3.type, T4G.type, BOTH.type]));
  vi.mocked(listKeyPairs).mockResolvedValue([KEY]);
  readProfiles.mockResolvedValue({ items: [PROFILE] });
  vi.mocked(listAvailabilityZoneDetails).mockResolvedValue([ZONE_A, ZONE_B]);
  vi.mocked(listTemplateVpcs).mockResolvedValue({
    choices: [
      { id: 'vpc-1', cidr: '10.1.0.0/16', state: 'available' },
      { id: 'vpc-2', cidr: '10.2.0.0/16', state: 'pending' },
    ],
  });
  vi.mocked(listSubnetChoices).mockImplementation(async (_at, _token, _signal, vpcId = '') => ({
    choices: [{ id: `subnet-${vpcId}`, vpcId, cidr: '10.1.1.0/24', zone: ZONE_B.name }],
  }));
  vi.mocked(listSecurityGroupChoices).mockImplementation(async (_at, { vpcId }) => ({ choices: groupsOf(vpcId) }));
  vi.mocked(createLaunchTemplate).mockResolvedValue({ id: ID, warnings: [] });
  vi.mocked(listLaunchTemplates).mockResolvedValue({ items: [SAVED] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('checks before sending', () => {
  it('shows the limits from the start and blocks a missing image or name and a malformed name', async () => {
    await open();
    expect(text(field(NAME).findConstraint()?.getElement())).toBe(
      '3 to 128 characters. Use letters, numbers, hyphens, parentheses, periods, slashes or underscores.',
    );
    expect(text(field('Version description - optional').findConstraint()?.getElement())).toBe('Up to 255 characters.');
    submit();
    expect(errorOf(NAME)).toBe('Enter a name.');
    expect(errorOf(IMAGE)).toBe('Choose an image.');
    expect(input(NAME).findNativeInput().getElement()).toHaveFocus();
    for (const [name, message] of [
      ['ab', 'A name has 3 to 128 characters.'],
      ['a'.repeat(129), 'A name has 3 to 128 characters.'],
      ['web app', 'Use only letters, numbers, hyphens, parentheses, periods, slashes or underscores.'],
      ['web#1', 'Use only letters, numbers, hyphens, parentheses, periods, slashes or underscores.'],
      ['a.b', ''],
      ['a'.repeat(128), ''],
      ['web(a).b/c_d-e', ''],
    ] as const) {
      enter(NAME, name);
      expect(errorOf(NAME)).toBe(message);
    }
    submit();
    expect(chooser(IMAGE).findTrigger().getElement()).toHaveFocus();
    expect(createLaunchTemplate).not.toHaveBeenCalled();
  });

  it('refuses a version description over 255 characters and sends one of 255', async () => {
    await open();
    await fillRequired();
    enter('Version description - optional', 'd'.repeat(256));
    submit();
    expect(errorOf('Version description - optional')).toBe('A version description can have up to 255 characters.');
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    enter('Version description - optional', 'd'.repeat(255));
    await expect(submitted()).resolves.toEqual({ versionDescription: 'd'.repeat(255) });
  });

  it('blocks a tag row without a key and a repeated key in each set of tags', async () => {
    await open();
    await fillRequired();
    for (const target of TARGETS) {
      addTag(target, '', 'value');
      submit();
      expect(tagErrors(target)).toContain('Enter a key.');
      const key = present(tagRows(target).findRow(1)?.findField(1)?.findControl()?.findInput(), 'key');
      expect(key.findNativeInput().getElement()).toHaveFocus();
      act(() => key.setInputValue('env'));
      addTag(target, 'env', '');
      submit();
      expect(tagErrors(target)).toContain('This key is already used.');
      act(() => tagRows(target).findRow(2)?.findRemoveButton()?.click());
    }
    expect(createLaunchTemplate).not.toHaveBeenCalled();
  });

  it('needs both CPU counts as whole numbers and a whole hop limit, and opens the settings to show it', async () => {
    await open();
    await fillRequired();
    const settings = () => present(page.findForm()?.findContent()?.findExpandableSection(), 'advanced settings');
    const pair = 'Enter both core count and threads per core.';
    enter('Threads per core', '1');
    expect(settings().findExpandedContent()).toBeNull();
    submit();
    expect(settings().findExpandedContent()).not.toBeNull();
    expect(errorOf('Core count')).toBe(pair);
    expect(errorOf('Threads per core')).toBe('');
    expect(input('Core count').findNativeInput().getElement()).toHaveFocus();
    enter('Core count', '2');
    enter('Threads per core', '');
    expect(errorOf('Threads per core')).toBe(pair);
    for (const value of ['1.5', 'two', '-1', ' 1']) {
      for (const label of ['Core count', 'Threads per core', 'Metadata response hop limit']) {
        enter(label, value);
        expect(errorOf(label)).toBe('Enter a whole number.');
        submit();
        enter(label, label === 'Metadata response hop limit' ? '' : '1');
      }
    }
    expect(createLaunchTemplate).not.toHaveBeenCalled();
  });
});

describe('the image and the instance type', () => {
  it('reads images without a name, then by the text typed, following each token', async () => {
    vi.mocked(listImageChoices).mockImplementation(async (_at, typed, token) => {
      const next = token === undefined ? { nextToken: `${typed ?? ''}-two` } : {};
      return { choices: [{ id: `ami${typed ?? ''}${token ?? ''}`, name: 'n', architecture: 'arm64' }], ...next };
    });
    await open();
    expect(listImageChoices).not.toHaveBeenCalled();
    await openOn(IMAGE, 'ami');
    expect(text(option(IMAGE, 'ami')?.getElement())).toContain('arm64');
    loadMore(IMAGE);
    await waitFor(() => expect(option(IMAGE, 'ami-two')).not.toBeNull());
    find(IMAGE, 'al2023');
    await waitFor(() => expect(option(IMAGE, 'amial2023')).not.toBeNull());
    loadMore(IMAGE);
    await waitFor(() => expect(option(IMAGE, 'amial2023al2023-two')).not.toBeNull());
    expect(vi.mocked(listImageChoices).mock.calls).toEqual([
      [ENDPOINT, '', undefined, signal],
      [ENDPOINT, '', '-two', signal],
      [ENDPOINT, 'al2023', undefined, signal],
      [ENDPOINT, 'al2023', 'al2023-two', signal],
    ]);
  });

  it('waits for the image, then lists the types of its architecture by CPU and memory', async () => {
    await open();
    expect(shown(TYPE)).toContain('Choose Image first');
    expect(chooser(TYPE).isDisabled()).toBe(true);
    await choose(IMAGE, ARM.id);
    expect(shown(TYPE)).toContain('Leave the instance type to the emulator.');
    await openOn(TYPE, T4G.type);
    expect(offered(TYPE)).toEqual([T4G.type, BOTH.type]);
    expect(text(option(TYPE, T4G.type)?.getElement())).toContain('2 vCPU · 1 GiB · arm64');
    expect(listInstanceTypeChoices).toHaveBeenCalledExactlyOnceWith(ENDPOINT, '', undefined, signal);
    expect(listInstanceTypeOfferings).not.toHaveBeenCalled();
  });

  it('keeps a type that fits another image and clears one that does not', async () => {
    await open();
    await choose(IMAGE, INTEL.id);
    await choose(TYPE, BOTH.type);
    await choose(IMAGE, ARM.id);
    expect(shown(TYPE)).toContain(BOTH.type);
    await choose(TYPE, T4G.type);
    await choose(IMAGE, INTEL.id);
    expect(shown(TYPE)).toContain('Chosen by the emulator');
    expect(text(field(TYPE).findWarning()?.getElement())).toContain('t4g.micro was cleared');
    enter(NAME, 'web');
    await expect(submitted()).resolves.toEqual({});
  });

  it('narrows types to the zone, and holds the request while a chosen type is checked', async () => {
    const reads = { [ZONE_A.name]: deferred<Set<string>>(), [ZONE_B.name]: deferred<Set<string>>() };
    vi.mocked(listInstanceTypeOfferings).mockImplementation((_at, zone) => present(reads[zone], zone).promise);
    await open();
    await fillRequired();
    await choose(TYPE, M5.type);
    await openOn(ZONE, ZONE_B.name);
    expect(text(option(ZONE, ZONE_B.name)?.getElement())).toContain('use1-az2 · impaired');
    act(() => chooser(ZONE).selectOptionByValue(ZONE_A.name));
    await waitFor(() => expect(listInstanceTypeOfferings).toHaveBeenCalledWith(ENDPOINT, ZONE_A.name, signal));
    expect(sendable()).toBe(false);
    expect(text(field(TYPE).getElement())).toContain('Checking instance types in us-east-1a');
    await choose(ZONE, ZONE_B.name);
    // The answer for the zone left behind, which lacks the type, comes after the change and changes nothing.
    await act(async () => reads[ZONE_A.name]?.resolve(new Set([T3.type])));
    expect(shown(TYPE)).toContain(M5.type);
    expect(sendable()).toBe(false);
    submit();
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    await act(async () => reads[ZONE_B.name]?.resolve(new Set([M5.type, T4G.type])));
    await waitFor(() => expect(sendable()).toBe(true));
    expect(shown(TYPE)).toContain(M5.type);
    await openOn(TYPE, M5.type);
    expect(offered(TYPE)).toEqual([M5.type]);
    collapse(TYPE);
    vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set([T3.type]));
    await choose(ZONE, ZONE_A.name);
    await waitFor(() => expect(shown(TYPE)).toContain('Chosen by the emulator'));
    await expect(submitted()).resolves.toEqual({ zone: ZONE_A.name });
  });

  it('says why a zone’s types are unknown and checks again on Retry', async () => {
    vi.mocked(listInstanceTypeOfferings).mockRejectedValueOnce(new RequestError(present(FAILURES[0], 'failure')[1]));
    await open();
    await fillRequired();
    await choose(TYPE, T3.type);
    await choose(ZONE, ZONE_A.name);
    const content = () => text(page.findForm()?.findContent()?.getElement());
    await waitFor(() => expect(content()).toContain('Broken: <b>gone</b>'));
    expect(sendable()).toBe(false);
    act(() => present(parentRetry('Instance'), 'Retry').click());
    await waitFor(() => expect(sendable()).toBe(true));
    expect(content()).not.toContain('Broken');
    await expect(submitted()).resolves.toEqual({ instanceType: T3.type, zone: ZONE_A.name });
  });

  it.each(RECOVERABLE)('shows %s of a zone’s types with a Retry', async (_name, failure, reason) => {
    vi.mocked(listInstanceTypeOfferings).mockRejectedValueOnce(new RequestError(failure));
    await open();
    await choose(IMAGE, INTEL.id);
    await choose(ZONE, ZONE_A.name);
    await waitFor(() => expect(text(section('Instance').getElement())).toContain(reason));
    act(() => present(parentRetry('Instance'), 'Retry').click());
    await openOn(TYPE, T3.type);
    expect(parentRetry('Instance')).toBeUndefined();
    expect(listInstanceTypeOfferings).toHaveBeenCalledTimes(2);
  });

  it('names DescribeInstanceTypeOfferings answered 501 and asks for it no more, whatever the zone', async () => {
    vi.mocked(listInstanceTypeOfferings).mockRejectedValue(lacking('DescribeInstanceTypeOfferings'));
    const { reconnect } = await openPage();
    await fillRequired();
    await choose(TYPE, T3.type);
    for (const { name } of [ZONE_A, ZONE_B]) {
      await choose(ZONE, name);
      await waitFor(() => expect(statuses('Instance')).toEqual(['Not implemented by the emulator']));
      expect(text(section('Instance').getElement())).toContain(notImplemented('DescribeInstanceTypeOfferings'));
      expect(parentRetry('Instance')).toBeUndefined();
      expect(shown(TYPE)).toContain(T3.type);
      expect(sendable()).toBe(false);
    }
    expect(listInstanceTypeOfferings).toHaveBeenCalledExactlyOnceWith(ENDPOINT, ZONE_A.name, signal);

    vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set([T3.type]));
    reconnect();
    await waitFor(() => expect(sendable()).toBe(true));
    expect(statuses('Instance')).toEqual([]);
    expect(listInstanceTypeOfferings).toHaveBeenCalledTimes(2);
    await expect(submitted()).resolves.toEqual({ instanceType: T3.type, zone: ZONE_B.name });
  });

  it('can leave the type to the emulator when a zone’s types are unavailable', async () => {
    vi.mocked(listInstanceTypeOfferings).mockRejectedValue(lacking('DescribeInstanceTypeOfferings'));
    await open();
    await fillRequired();
    await choose(TYPE, T3.type);
    await choose(ZONE, ZONE_A.name);
    await waitFor(() => expect(statuses('Instance')).toEqual(['Not implemented by the emulator']));
    await choose(TYPE, '');
    await expect(submitted()).resolves.toEqual({ zone: ZONE_A.name });
    expect(listInstanceTypeOfferings).toHaveBeenCalledTimes(1);
  });

  const RECOVERABLE_FAILURE = present(RECOVERABLE[0], 'failure')[1];
  const LACKING_OFFERINGS: RequestFailure = {
    kind: 'not-implemented',
    operation: 'DescribeInstanceTypeOfferings',
  };
  const typeWarning = () => text(field(TYPE).findWarning()?.getElement());
  const blocked = (zone: string) => `${T3.type} can’t be checked against ${zone}`;

  /** A filled form whose chosen type can't be checked against the zone of `mode`, with nothing sent for it. */
  async function uncheckedType(mode: 'default' | 'subnet', failure: RequestFailure) {
    vi.mocked(listInstanceTypeOfferings).mockRejectedValue(new RequestError(failure));
    const { reconnect } = await openPage();
    await fillRequired();
    await choose(TYPE, T3.type);
    expect(field(TYPE).findWarning()).toBeNull();
    if (mode === 'default') {
      await choose(ZONE, ZONE_A.name);
    } else {
      network('subnet');
      await choose(VPC, 'vpc-1');
      await choose(SUBNET, 'subnet-vpc-1');
    }
    // The wrapper's warning finder marks the DOM, which would start the wait again at once.
    await waitFor(() => expect(text(field(TYPE).getElement())).toContain('can’t be checked'));
    expect(shown(TYPE)).toContain(T3.type);
    expect(sendable()).toBe(false);
    submit();
    act(() => page.findForm()?.getElement().closest('form')?.requestSubmit());
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    return reconnect;
  }

  const DEFAULT_WAYS = 'choose “Chosen by the emulator” for the instance type or the Availability Zone';
  const SUBNET_WAYS = 'choose “Chosen by the emulator” for the instance type';
  const capital = (ways: string) => ways.replace(/^c/, 'C');

  it.each([
    ['default', ZONE_A.name, DEFAULT_WAYS, { zone: ZONE_A.name }],
    [
      'subnet',
      `${ZONE_B.name}, the subnet’s Availability Zone`,
      SUBNET_WAYS,
      { networkInterface: { subnetId: 'subnet-vpc-1' } },
    ],
  ] as const)(
    'names the type and the zone that block the %s network, and clears that after Retry',
    async (mode, zone, ways, sent) => {
      await uncheckedType(mode, RECOVERABLE_FAILURE);
      expect(typeWarning()).toContain(`${blocked(zone)}. Retry, or ${ways} to create the template.`);
      vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set([T3.type]));
      act(() => present(parentRetry('Instance'), 'Retry').click());
      await waitFor(() => expect(sendable()).toBe(true));
      expect(field(TYPE).findWarning()).toBeNull();
      await expect(submitted()).resolves.toEqual({ instanceType: T3.type, ...sent });
    },
  );

  it.each([
    ['default', ZONE_A.name, DEFAULT_WAYS, { zone: ZONE_A.name }],
    [
      'subnet',
      `${ZONE_B.name}, the subnet’s Availability Zone`,
      SUBNET_WAYS,
      { networkInterface: { subnetId: 'subnet-vpc-1' } },
    ],
  ] as const)(
    'offers no Retry after a 501 for the %s network, and sends once the type is left to the emulator',
    async (mode, zone, ways, sent) => {
      await uncheckedType(mode, LACKING_OFFERINGS);
      expect(typeWarning()).toContain(`${blocked(zone)}. ${capital(ways)} to create the template.`);
      expect(text(section('Instance').getElement())).not.toContain('Retry');
      await choose(TYPE, '');
      expect(field(TYPE).findWarning()).toBeNull();
      expect(sendable()).toBe(true);
      await expect(submitted()).resolves.toEqual(sent);
    },
  );

  it.each([
    ['a refusal', RECOVERABLE_FAILURE],
    ['a 501', LACKING_OFFERINGS],
  ])('keeps the type once the default network’s zone is left to the emulator after %s', async (_name, failure) => {
    await uncheckedType('default', failure);
    await choose(ZONE, '');
    expect(field(TYPE).findWarning()).toBeNull();
    expect(sendable()).toBe(true);
    await expect(submitted()).resolves.toEqual({ instanceType: T3.type });
  });

  it('checks the type again and drops the warning when a lost connection is back after a 501', async () => {
    const reconnect = await uncheckedType('subnet', LACKING_OFFERINGS);
    vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set([M5.type]));
    reconnect();
    await waitFor(() => expect(shown(TYPE)).toContain('Chosen by the emulator'));
    expect(typeWarning()).toContain(`${T3.type} was cleared`);
    expect(typeWarning()).not.toContain('can’t be checked');
    expect(sendable()).toBe(true);
  });

  it.each([
    ['without a text', ''],
    ['with a part of a type’s name', 'mic'],
  ])('follows the token past a page of types that fit the zone but not the image, %s', async (_name, typed) => {
    const X = (type: string, ...architectures: string[]): InstanceTypeChoice => ({ type, architectures });
    vi.mocked(listInstanceTypeOfferings).mockResolvedValue(new Set(['one', 'arm-a', 'arm-b', 'three']));
    vi.mocked(listInstanceTypeChoices).mockImplementation(async (_at, sent, token) => {
      if (sent !== typed) return { choices: [X('one', 'x86_64')] };
      if (token === undefined) return { choices: [X('one', 'x86_64'), X('elsewhere', 'x86_64')], nextToken: 'two' };
      if (token === 'two') return { choices: [X('arm-a', 'arm64'), X('arm-b', 'arm64')], nextToken: 'three' };
      return { choices: [X('three', 'x86_64')] };
    });
    await open();
    await fillRequired();
    await choose(ZONE, ZONE_A.name);
    await waitFor(() => expect(text(field(TYPE).getElement())).not.toContain('Checking'));
    await openOn(TYPE, 'one');
    if (typed !== '') {
      find(TYPE, typed);
      await waitFor(() => expect(listInstanceTypeChoices).toHaveBeenLastCalledWith(ENDPOINT, typed, undefined, signal));
    }
    await waitFor(() => expect(moreButton(TYPE)).not.toBeNull());
    expect(offered(TYPE)).toEqual(['one']);
    loadMore(TYPE);
    await waitFor(() => expect(offered(TYPE)).toEqual(['one', 'three']));
    expect(moreButton(TYPE)).toBeNull();
    expect(
      vi
        .mocked(listInstanceTypeChoices)
        .mock.calls.filter(([, sent]) => sent === typed)
        .map((call) => call.slice(0, 3)),
    ).toEqual([undefined, 'two', 'three'].map((token) => [ENDPOINT, typed, token]));
    act(() => chooser(TYPE).selectOptionByValue('three'));
    await expect(submitted()).resolves.toEqual({ instanceType: 'three', zone: ZONE_A.name });
  });
});

describe('the network', () => {
  it('reads the default VPC, then its groups by VPC, name and token, a short page included', async () => {
    vi.mocked(listSecurityGroupChoices).mockImplementation(async (_at, { name }, token) =>
      token === undefined
        ? { choices: [{ id: `sg-1${name ?? ''}`, name: 'web', vpcId: 'vpc-default' }], nextToken: `two${name ?? ''}` }
        : { choices: [{ id: `sg-2${name ?? ''}`, name: 'db', vpcId: 'vpc-default' }] },
    );
    await open();
    await waitFor(() => expect(getDefaultVpc).toHaveBeenCalledExactlyOnceWith(ENDPOINT, signal));
    await fillRequired();
    await openOn(GROUPS, 'sg-1');
    expect(text(option(GROUPS, 'sg-1')?.getElement())).toContain('websg-1 · vpc-default');
    loadMore(GROUPS);
    await waitFor(() => expect(option(GROUPS, 'sg-2')).not.toBeNull());
    act(() => chooser(GROUPS).selectOptionByValue('sg-2'));
    find(GROUPS, 'w');
    await waitFor(() => expect(option(GROUPS, 'sg-1w')).not.toBeNull());
    loadMore(GROUPS);
    await waitFor(() => expect(option(GROUPS, 'sg-2w')).not.toBeNull());
    const scope = { vpcId: 'vpc-default' };
    expect(vi.mocked(listSecurityGroupChoices).mock.calls).toEqual([
      [ENDPOINT, scope, undefined, signal],
      [ENDPOINT, scope, 'two', signal],
      [ENDPOINT, { ...scope, name: 'w' }, undefined, signal],
      [ENDPOINT, { ...scope, name: 'w' }, 'twow', signal],
    ]);
    collapse(GROUPS);
    await choose(ZONE, ZONE_A.name);
    expect(listAvailabilityZoneDetails).toHaveBeenCalledExactlyOnceWith(ENDPOINT, signal);
    set('Tenancy - optional', 'dedicated');
    await expect(submitted()).resolves.toEqual({
      securityGroupIds: ['sg-2'],
      zone: ZONE_A.name,
      tenancy: 'dedicated',
    });
  });

  it('offers no groups without a default VPC, and reads a failed default VPC again on Retry', async () => {
    vi.mocked(getDefaultVpc).mockRejectedValueOnce(new RequestError(present(FAILURES[0], 'failure')[1]));
    vi.mocked(getDefaultVpc).mockResolvedValueOnce(undefined);
    await open();
    const content = () => text(page.findForm()?.findContent()?.getElement());
    await waitFor(() => expect(content()).toContain('Broken: <b>gone</b>'));
    act(() => present(parentRetry('Network'), 'Retry').click());
    await waitFor(() => expect(content()).toContain('No default VPC found. Choose a subnet to use another VPC.'));
    expect(content()).not.toContain(GROUPS);
    expect(listSecurityGroupChoices).not.toHaveBeenCalled();
  });

  it.each(RECOVERABLE)('shows %s of the default VPC with a Retry', async (_name, failure, reason) => {
    vi.mocked(getDefaultVpc).mockRejectedValueOnce(new RequestError(failure));
    await open();
    await waitFor(() => expect(text(section('Network').getElement())).toContain(reason));
    act(() => present(parentRetry('Network'), 'Retry').click());
    await openOn(GROUPS, 'sg-web-vpc-default');
    expect(parentRetry('Network')).toBeUndefined();
    expect(getDefaultVpc).toHaveBeenCalledTimes(2);
  });

  it('names DescribeVpcs answered 501 for the default VPC and asks for it no more', async () => {
    vi.mocked(getDefaultVpc).mockRejectedValue(lacking('DescribeVpcs'));
    const { reconnect } = await openPage();
    await waitFor(() => expect(statuses('Network')).toEqual(['Not implemented by the emulator']));
    expect(text(section('Network').getElement())).toContain(notImplemented('DescribeVpcs'));
    expect(parentRetry('Network')).toBeUndefined();
    expand(GROUPS);
    await waitFor(() => expect(dropdown(GROUPS)).toContain('Security groups unavailable'));
    expect(chooser(GROUPS).findErrorRecoveryButton()).toBeNull();
    collapse(GROUPS);
    network('subnet');
    network('default');
    expect(statuses('Network')).toEqual(['Not implemented by the emulator']);
    expect(getDefaultVpc).toHaveBeenCalledTimes(1);
    expect(listSecurityGroupChoices).not.toHaveBeenCalled();

    vi.mocked(getDefaultVpc).mockResolvedValue({ id: 'vpc-default', isDefault: true });
    reconnect();
    await openOn(GROUPS, 'sg-web-vpc-default');
    expect(getDefaultVpc).toHaveBeenCalledTimes(2);
  });

  /** A filled form with a group of the default VPC, whose next read waits for the case's answer. */
  async function rereadWithGroup() {
    const next = deferred<Awaited<ReturnType<typeof getDefaultVpc>>>();
    const { reconnect } = await openPage();
    await fillRequired();
    await chooseGroups('sg-web-vpc-default');
    expect(sendable()).toBe(true);
    vi.mocked(getDefaultVpc).mockReturnValueOnce(next.promise);
    reconnect();
    expect(sendable()).toBe(false);
    expect(text(field(GROUPS).getElement())).toContain('Loading the default VPC');
    expect(chosenGroups()).toEqual(['web']);
    submit();
    act(() => page.findForm()?.getElement().closest('form')?.requestSubmit());
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    return next;
  }
  const CLEARED = 'The chosen security groups were cleared because the default VPC changed.';

  it('holds a chosen group while the default VPC is read again, and keeps it in the same VPC', async () => {
    const next = await rereadWithGroup();
    await act(async () => next.resolve({ id: 'vpc-default', isDefault: true }));
    await waitFor(() => expect(sendable()).toBe(true));
    expect(chosenGroups()).toEqual(['web']);
    await expect(submitted()).resolves.toEqual({ securityGroupIds: ['sg-web-vpc-default'] });
  });

  it('clears a chosen group of an earlier default VPC and offers the new one’s', async () => {
    const next = await rereadWithGroup();
    await act(async () => next.resolve({ id: 'vpc-new', isDefault: true }));
    await waitFor(() => expect(sendable()).toBe(true));
    expect(chosenGroups()).toEqual([]);
    expect(text(field(GROUPS).findWarning()?.getElement())).toContain(CLEARED);
    await chooseGroups('sg-db-vpc-new');
    expect(field(GROUPS).findWarning()).toBeNull();
    await expect(submitted()).resolves.toEqual({ securityGroupIds: ['sg-db-vpc-new'] });
  });

  it('clears a chosen group when the emulator no longer has a default VPC', async () => {
    const next = await rereadWithGroup();
    await act(async () => next.resolve(undefined));
    await waitFor(() =>
      expect(statuses('Network')).toEqual(['No default VPC found. Choose a subnet to use another VPC.']),
    );
    expect(text(section('Network').getElement())).toContain(CLEARED);
    await expect(submitted()).resolves.toEqual({});
  });

  it.each([
    ['a refusal, until Retry', present(RECOVERABLE[0], 'failure')[1]],
    ['a 501, until the group is removed', { kind: 'not-implemented', operation: 'DescribeVpcs' } as const],
  ])('holds a chosen group after the default VPC’s read ends in %s', async (_name, failure) => {
    const next = await rereadWithGroup();
    await act(async () => next.reject(new RequestError(failure)));
    const unchecked = 'These groups can’t be checked against the default VPC.';
    // The wrapper's warning finder marks the DOM, which would start the wait again at once.
    await waitFor(() => expect(text(field(GROUPS).getElement())).toContain(unchecked));
    expect(text(field(GROUPS).findWarning()?.getElement())).toContain(unchecked);
    expect(chosenGroups()).toEqual(['web']);
    expect(sendable()).toBe(false);
    submit();
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    if (failure.kind === 'not-implemented') {
      expect(parentRetry('Network')).toBeUndefined();
      act(() => present(wrapped(GROUPS).findMultiselect(), GROUPS).findToken(1)?.findDismiss().click());
      expect(chosenGroups()).toEqual([]);
      await expect(submitted()).resolves.toEqual({});
      expect(getDefaultVpc).toHaveBeenCalledTimes(2);
    } else {
      act(() => present(parentRetry('Network'), 'Retry').click());
      await waitFor(() => expect(sendable()).toBe(true));
      await expect(submitted()).resolves.toEqual({ securityGroupIds: ['sg-web-vpc-default'] });
    }
  });

  it('holds nothing for the default network’s group while a subnet is chosen instead', async () => {
    await rereadWithGroup();
    network('subnet');
    await choose(VPC, 'vpc-1');
    await choose(SUBNET, 'subnet-vpc-1');
    await waitFor(() => expect(sendable()).toBe(true));
    await expect(submitted()).resolves.toEqual({ networkInterface: { subnetId: 'subnet-vpc-1' } });
  });

  it('needs a VPC and then its subnet, and clears both children when the VPC changes', async () => {
    vi.mocked(listTemplateVpcs).mockImplementation(async (_at, token) =>
      token === undefined
        ? { choices: [{ id: 'vpc-1', cidr: '10.1.0.0/16', state: 'available' }], nextToken: 'two' }
        : { choices: [{ id: 'vpc-2', cidr: '10.2.0.0/16', state: 'pending' }] },
    );
    vi.mocked(listSubnetChoices).mockImplementation(async (_at, token, _signal, vpcId = '') =>
      token === undefined
        ? { choices: [{ id: `subnet-a-${vpcId}`, zone: ZONE_A.name, cidr: '10.1.1.0/24' }], nextToken: 'next' }
        : { choices: [{ id: `subnet-b-${vpcId}`, zone: ZONE_B.name, cidr: '10.1.2.0/24' }] },
    );
    await open();
    await fillRequired();
    network('subnet');
    expect(shown(SUBNET)).toContain('Choose VPC first');
    expect(shown(GROUPS)).toContain('Choose VPC first');
    submit();
    expect(errorOf(VPC)).toBe('Choose a VPC.');
    expect(chooser(VPC).findTrigger().getElement()).toHaveFocus();
    await openOn(VPC, 'vpc-1');
    expect(text(option(VPC, 'vpc-1')?.getElement())).toContain('10.1.0.0/16 · available');
    act(() => chooser(VPC).selectOptionByValue('vpc-1'));
    submit();
    expect(errorOf(SUBNET)).toBe('Choose a subnet.');
    await openOn(SUBNET, 'subnet-a-vpc-1');
    expect(text(option(SUBNET, 'subnet-a-vpc-1')?.getElement())).toContain('us-east-1a · 10.1.1.0/24');
    loadMore(SUBNET);
    await waitFor(() => expect(option(SUBNET, 'subnet-b-vpc-1')).not.toBeNull());
    act(() => chooser(SUBNET).selectOptionByValue('subnet-b-vpc-1'));
    await waitFor(() =>
      expect(listInstanceTypeOfferings).toHaveBeenCalledExactlyOnceWith(ENDPOINT, ZONE_B.name, signal),
    );
    await chooseGroups('sg-web-vpc-1');
    expect(vi.mocked(listSecurityGroupChoices).mock.calls).toEqual([[ENDPOINT, { vpcId: 'vpc-1' }, undefined, signal]]);

    await openOn(VPC, 'vpc-1');
    loadMore(VPC);
    await waitFor(() => expect(option(VPC, 'vpc-2')).not.toBeNull());
    act(() => chooser(VPC).selectOptionByValue('vpc-2'));
    expect(shown(SUBNET)).toContain('Choose a subnet');
    expect(chosenGroups()).toEqual([]);
    expect(createLaunchTemplate).not.toHaveBeenCalled();
    await choose(SUBNET, 'subnet-a-vpc-2');
    expect(vi.mocked(listTemplateVpcs).mock.calls).toEqual([
      [ENDPOINT, undefined, signal],
      [ENDPOINT, undefined, signal],
      [ENDPOINT, 'two', signal],
    ]);
    expect(vi.mocked(listSubnetChoices).mock.calls).toEqual([
      [ENDPOINT, undefined, signal, 'vpc-1'],
      [ENDPOINT, 'next', signal, 'vpc-1'],
      [ENDPOINT, undefined, signal, 'vpc-2'],
    ]);
    await waitFor(() => expect(sendable()).toBe(true));
    await expect(submitted()).resolves.toEqual({ networkInterface: { subnetId: 'subnet-a-vpc-2' } });
  });

  it.each([
    ['the subnet alone', [], false, {}],
    ['no public IP', [], true, { associatePublicIp: false }],
    ['groups', ['sg-web-vpc-1', 'sg-db-vpc-1'], false, { securityGroupIds: ['sg-web-vpc-1', 'sg-db-vpc-1'] }],
    [
      'groups and no public IP',
      ['sg-web-vpc-1'],
      true,
      { securityGroupIds: ['sg-web-vpc-1'], associatePublicIp: false },
    ],
  ] as const)(
    'sends one interface with %s, and nothing chosen for the default network',
    async (_name, groups, noPublicIp, sent) => {
      await open();
      await fillRequired();
      await choose(ZONE, ZONE_A.name);
      await chooseGroups('sg-web-vpc-default');
      network('subnet');
      await choose(VPC, 'vpc-1');
      await choose(SUBNET, 'subnet-vpc-1');
      if (groups.length > 0) await chooseGroups(...groups);
      if (noPublicIp) set('Public IP address', 'false');
      await expect(submitted()).resolves.toEqual({ networkInterface: { subnetId: 'subnet-vpc-1', ...sent } });
    },
  );

  it('sends no interface after switching back, and checks the type against the zone of each mode', async () => {
    vi.mocked(listInstanceTypeOfferings).mockImplementation(
      async (_at, zone) => new Set(zone === ZONE_A.name ? [T3.type, M5.type] : [T3.type]),
    );
    await open();
    await fillRequired();
    await choose(ZONE, ZONE_A.name);
    await waitFor(() => expect(text(field(TYPE).getElement())).not.toContain('Checking'));
    await choose(TYPE, M5.type);
    network('subnet');
    await choose(VPC, 'vpc-1');
    await choose(SUBNET, 'subnet-vpc-1');
    await waitFor(() => expect(shown(TYPE)).toContain('Chosen by the emulator'));
    network('default');
    expect(shown(ZONE)).toContain(ZONE_A.name);
    await expect(submitted()).resolves.toEqual({ zone: ZONE_A.name });
  });
});

describe('the settings sent', () => {
  it('sends the name and image alone when nothing else is set', async () => {
    await open();
    await fillRequired();
    await expect(submitted()).resolves.toEqual({});
  });

  it('chooses a key pair by name with its ID and type, and a profile by name with its ARN across pages', async () => {
    const far = { name: 'far', arn: 'arn:aws:iam::000000000000:instance-profile/far', roleCount: 0 };
    readProfiles.mockImplementation(async (_at: string, _text: string, marker?: string) =>
      marker === undefined ? { items: [PROFILE], next: 'marker-two' } : { items: [far] },
    );
    await open();
    await fillRequired();
    await openOn(KEY_PAIR, KEY.name);
    expect(text(option(KEY_PAIR, KEY.name)?.getElement())).toContain('key-1 · ed25519');
    expect(listKeyPairs).toHaveBeenCalledExactlyOnceWith(ENDPOINT, signal);
    act(() => chooser(KEY_PAIR).selectOptionByValue(KEY.name));
    await openOn(PROFILES, PROFILE.name);
    expect(text(option(PROFILES, PROFILE.name)?.getElement())).toContain(PROFILE.arn);
    loadMore(PROFILES);
    await waitFor(() => expect(option(PROFILES, far.name)).not.toBeNull());
    expect(readProfiles.mock.calls.map((call) => call.slice(0, 3))).toEqual([
      [ENDPOINT, '', undefined],
      [ENDPOINT, '', 'marker-two'],
    ]);
    act(() => chooser(PROFILES).selectOptionByValue(far.name));
    await expect(submitted()).resolves.toEqual({ keyName: KEY.name, instanceProfileName: far.name });
  });

  it('sends every setting together, each set of tags to its own target in order', async () => {
    await open();
    await fillRequired();
    enter('Version description - optional', 'first');
    addTag('template', 'team', 'web');
    addTag('template', 'keep', '');
    await choose(TYPE, T3.type);
    await choose(KEY_PAIR, KEY.name);
    await choose(PROFILES, PROFILE.name);
    await choose(ZONE, ZONE_A.name);
    await chooseGroups('sg-web-vpc-default');
    act(() => createWrapper(field(USER_DATA).getElement()).findTextarea()?.setTextareaValue('echo "안녕"'));
    addTag('instance', 'Name', 'web-1');
    addTag('volume', 'disk', 'root');
    for (const [label, value] of [
      ['Tenancy - optional', 'default'],
      ['Termination protection', 'true'],
      ['Stop protection', 'true'],
      ['Shutdown behavior', 'terminate'],
      ['Detailed monitoring', 'true'],
      ['EBS optimization', 'true'],
      ['CPU credits', 'standard'],
      ['Metadata tokens', 'required'],
      ['Tags in metadata', 'enabled'],
      ['Automatic recovery', 'disabled'],
      ['Hostname type', 'resource-name'],
      ['Capacity reservation', 'none'],
    ] as const) {
      set(label, value);
    }
    enter('Core count', '1');
    enter('Threads per core', '2');
    enter('Metadata response hop limit', '3');
    await waitFor(() => expect(sendable()).toBe(true));
    await expect(submitted()).resolves.toEqual({
      versionDescription: 'first',
      templateTags: [
        { key: 'team', value: 'web' },
        { key: 'keep', value: '' },
      ],
      instanceType: T3.type,
      keyName: KEY.name,
      instanceProfileName: PROFILE.name,
      securityGroupIds: ['sg-web-vpc-default'],
      zone: ZONE_A.name,
      tenancy: 'default',
      terminationProtection: true,
      stopProtection: true,
      shutdownBehavior: 'terminate',
      userData: 'echo "안녕"',
      instanceTags: [{ key: 'Name', value: 'web-1' }],
      volumeTags: [{ key: 'disk', value: 'root' }],
      monitoring: true,
      ebsOptimized: true,
      cpuCredits: 'standard',
      cpuOptions: { coreCount: 1, threadsPerCore: 2 },
      metadataTokens: 'required',
      metadataHopLimit: 3,
      metadataTags: 'enabled',
      autoRecovery: 'disabled',
      hostnameType: 'resource-name',
      capacityReservationPreference: 'none',
    });
  });

  it('sends an explicit false, told apart from leaving the setting out', async () => {
    await open();
    await fillRequired();
    const flags = ['Termination protection', 'Stop protection', 'Detailed monitoring', 'EBS optimization'];
    for (const label of flags) {
      expand(label);
      expect(dropdown(label)).toMatch(/Leave .* out of the request\..*Send true for .*Send false for /);
      act(() => chooser(label).selectOptionByValue('false'));
    }
    await expect(submitted()).resolves.toEqual({
      terminationProtection: false,
      stopProtection: false,
      monitoring: false,
      ebsOptimized: false,
    });
  });

  it.each([
    ['Purchasing option', 'spot', { marketType: 'spot' }],
    ['Enclave', 'true', { enclave: true }],
    ['Automatic recovery', 'default', { autoRecovery: 'default' }],
    ['Hostname type', 'ip-name', { hostnameType: 'ip-name' }],
    ['Capacity reservation', 'none', { capacityReservationPreference: 'none' }],
  ])('sends only %s when it alone is set', async (label, value, sent) => {
    await open();
    await fillRequired();
    set(label, value);
    await expect(submitted()).resolves.toEqual(sent);
  });

  it('leaves out settings put back to their defaults', async () => {
    await open();
    await fillRequired();
    for (const [label, value] of [
      ['Purchasing option', 'spot'],
      ['Enclave', 'true'],
      ['Automatic recovery', 'disabled'],
      ['Hostname type', 'ip-name'],
      ['Capacity reservation', 'none'],
      ['Tenancy - optional', 'dedicated'],
      ['Metadata tokens', 'optional'],
    ] as const) {
      set(label, value);
      set(label, 'unset');
    }
    await expect(submitted()).resolves.toEqual({});
  });
});

/** Each choice of the form: how it is reached, its read, and answers with no item, with one and with another. */
const SOURCES: {
  label: string;
  things: string;
  operation: string;
  /** Another value of what the choice depends on. */
  changeParent?: () => Promise<void>;
  reach?: () => Promise<void>;
  read: () => Mock;
  empty: unknown;
  answer: (id: string) => unknown;
}[] = [
  {
    label: IMAGE,
    things: 'images',
    operation: 'DescribeImages',
    read: () => vi.mocked(listImageChoices) as Mock,
    empty: { choices: [] },
    answer: (id) => ({ choices: [{ id }] }),
  },
  {
    label: TYPE,
    things: 'instance types',
    operation: 'DescribeInstanceTypes',
    changeParent: () => choose(IMAGE, ARM.id),
    reach: () => choose(IMAGE, INTEL.id),
    read: () => vi.mocked(listInstanceTypeChoices) as Mock,
    empty: { choices: [] },
    answer: (type) => ({ choices: [{ type, architectures: ['x86_64', 'arm64'] }] }),
  },
  {
    label: KEY_PAIR,
    things: 'key pairs',
    operation: 'DescribeKeyPairs',
    read: () => vi.mocked(listKeyPairs) as Mock,
    empty: [],
    answer: (name) => [{ name }],
  },
  {
    label: PROFILES,
    things: 'instance profiles',
    operation: 'ListInstanceProfiles',
    read: () => readProfiles,
    empty: { items: [] },
    answer: (name) => ({ items: [{ name, arn: 'arn', roleCount: 0 }] }),
  },
  {
    label: ZONE,
    things: 'Availability Zones',
    operation: 'DescribeAvailabilityZones',
    read: () => vi.mocked(listAvailabilityZoneDetails) as Mock,
    empty: [],
    answer: (name) => [{ name }],
  },
  {
    label: GROUPS,
    things: 'security groups',
    operation: 'DescribeSecurityGroups',
    read: () => vi.mocked(listSecurityGroupChoices) as Mock,
    empty: { choices: [] },
    answer: (id) => ({ choices: [{ id }] }),
  },
  {
    label: GROUPS,
    things: 'security groups',
    operation: 'DescribeSecurityGroups',
    reach: async () => {
      network('subnet');
      await choose(VPC, 'vpc-1');
    },
    changeParent: () => choose(VPC, 'vpc-2'),
    read: () => vi.mocked(listSecurityGroupChoices) as Mock,
    empty: { choices: [] },
    answer: (id) => ({ choices: [{ id }] }),
  },
  {
    label: VPC,
    things: 'VPCs',
    operation: 'DescribeVpcs',
    reach: async () => network('subnet'),
    read: () => vi.mocked(listTemplateVpcs) as Mock,
    empty: { choices: [] },
    answer: (id) => ({ choices: [{ id }] }),
  },
  {
    label: SUBNET,
    things: 'subnets',
    operation: 'DescribeSubnets',
    changeParent: () => choose(VPC, 'vpc-2'),
    reach: async () => {
      network('subnet');
      await choose(VPC, 'vpc-1');
    },
    read: () => vi.mocked(listSubnetChoices) as Mock,
    empty: { choices: [] },
    answer: (id) => ({ choices: [{ id }] }),
  },
];

describe('each choice', () => {
  it.each(SOURCES)(
    '$label says when it loads, is empty or failed, and is read again on every opening',
    async ({ label, things, reach, read, empty, answer }) => {
      await open();
      await waitFor(() => expect(text(field(GROUPS).getElement())).not.toContain('Loading the default VPC'));
      await reach?.();
      const first = deferred<unknown>();
      const late = deferred<unknown>();
      read().mockReturnValueOnce(first.promise).mockReturnValueOnce(late.promise);
      expand(label);
      await waitFor(() => expect(dropdown(label)).toContain(`Loading ${things}`));
      await act(async () => first.resolve(empty));
      await waitFor(() => expect(dropdown(label)).toContain(`No ${things}`));
      collapse(label);

      // An earlier opening's answer that comes last does not replace what a later opening read.
      read().mockResolvedValueOnce(answer('made-outside'));
      const reads = read().mock.calls.length;
      expand(label);
      await waitFor(() => expect(read()).toHaveBeenCalledTimes(reads + 1));
      collapse(label);
      await openOn(label, 'made-outside');
      await act(async () => late.resolve(answer('stale')));
      expect(option(label, 'stale')).toBeNull();
      expect(option(label, 'made-outside')).not.toBeNull();
      collapse(label);

      for (const [, failure, reason] of RECOVERABLE) {
        read().mockRejectedValueOnce(new RequestError(failure)).mockResolvedValueOnce(answer('<b>after</b>'));
        expand(label);
        await waitFor(() => expect(dropdown(label)).toContain(reason));
        act(() => chooser(label).findErrorRecoveryButton()?.click());
        await waitFor(() => expect(option(label, '<b>after</b>')).not.toBeNull());
        expect(text(option(label, '<b>after</b>')?.getElement())).toContain('<b>after</b>');
        collapse(label);
      }
    },
  );

  it.each(SOURCES)(
    '$label names $operation answered 501 and asks for it no more',
    async ({ label, operation, reach, changeParent, read, answer }) => {
      const { reconnect } = await openPage();
      await waitFor(() => expect(text(field(GROUPS).getElement())).not.toContain('Loading the default VPC'));
      await reach?.();
      read().mockReset().mockRejectedValue(lacking(operation));
      const close = () =>
        act(async () => {
          chooser(label).closeDropdown();
          await Promise.resolve();
        });
      const expectUnavailable = async () => {
        await waitFor(() => expect(dropdown(label)).toContain(`${notImplemented(operation)}.`));
        expect(chooser(label).findErrorRecoveryButton()).toBeNull();
        expect(moreButton(label)).toBeNull();
      };
      expand(label);
      await expectUnavailable();
      await close();
      const states = wrapped(label)
        .findAllStatusIndicators()
        .map((each) => text(each.getElement()));
      expect(states).toContain('Not implemented by the emulator');
      expect(text(field(label).getElement())).toContain(notImplemented(operation));
      expand(label);
      await expectUnavailable();
      await close();
      if (changeParent !== undefined) {
        await changeParent();
        expand(label);
        await expectUnavailable();
        await close();
      }
      expect(read()).toHaveBeenCalledTimes(1);

      read().mockResolvedValue(answer('back'));
      reconnect();
      await waitFor(() => expect(text(field(label).getElement())).not.toContain('Loading the default VPC'));
      await openOn(label, 'back');
      expect(read()).toHaveBeenCalledTimes(2);
    },
  );
});

describe('the result', () => {
  it.each([
    ['at once', []],
    ['after the result is shown', []],
    ['at once', [{ code: 'Missing.Profile', message: 'The profile <b>app</b> does not exist.' }]],
    ['after the result is shown', [{ code: 'Missing.Profile', message: 'The profile <b>app</b> does not exist.' }]],
  ])('sends once and keeps the ID and warnings when the list answers %s, warnings %o', async (timing, warnings) => {
    const write = deferred<CreatedLaunchTemplate>();
    const read = deferred<{ items: LaunchTemplate[] }>();
    vi.mocked(createLaunchTemplate).mockReturnValueOnce(write.promise);
    vi.mocked(listLaunchTemplates).mockReturnValue(read.promise);
    if (timing === 'at once') read.resolve({ items: [SAVED] });
    const router = await open();
    await fillRequired();
    await choose(TYPE, T3.type);
    await choose(PROFILES, PROFILE.name);
    submit();
    submit();
    cancel();
    expect(router.state.location.pathname).toBe(`${LIST}/create`);
    expect(flashText('success')).toEqual([]);
    expect(createLaunchTemplate).toHaveBeenCalledExactlyOnceWith(
      ENDPOINT,
      { name: 'web', imageId: INTEL.id, instanceType: T3.type, instanceProfileName: PROFILE.name },
      signal,
    );

    await act(async () => write.resolve({ id: ID, warnings }));
    const shownWarnings = warnings.map(({ code, message }) => `${code}: ${message}`);
    await waitFor(() => expect(flashText('success')).toEqual([CREATED]));
    expect(flashText('warning')).toEqual(shownWarnings);
    await act(async () => read.resolve({ items: [SAVED] }));
    await waitFor(() => expect(text(page.findTable()?.getElement())).toContain(ID));
    expect(router.state.location.pathname).toBe(LIST);
    expect(flashText('success')).toEqual([CREATED]);
    expect(flashText('warning')).toEqual(shownWarnings);
    expect(createLaunchTemplate).toHaveBeenCalledTimes(1);
  });

  it.each(['at once', 'after the result is shown'])(
    'keeps the ID and the warning of a profile that is gone at submission when the list answers %s',
    async (timing) => {
      let profiles = [PROFILE];
      readProfiles.mockImplementation(async () => ({ items: profiles }));
      vi.mocked(createLaunchTemplate).mockImplementation(async (_at, { instanceProfileName: name }) => ({
        id: ID,
        warnings: profiles.some((held) => held.name === name)
          ? []
          : [{ code: 'Missing.Profile', message: `The profile ${String(name)} does not exist.` }],
      }));
      const read = deferred<{ items: LaunchTemplate[] }>();
      vi.mocked(listLaunchTemplates).mockReturnValue(read.promise);
      if (timing === 'at once') read.resolve({ items: [SAVED] });
      const router = await open();
      await fillRequired();
      await choose(TYPE, T3.type);
      await choose(PROFILES, PROFILE.name);
      profiles = [];
      submit();
      await waitFor(() => expect(flashText('success')).toEqual([CREATED]));
      const warning = ['Missing.Profile: The profile app does not exist.'];
      expect(flashText('warning')).toEqual(warning);
      expect(createLaunchTemplate).toHaveBeenCalledExactlyOnceWith(
        ENDPOINT,
        { name: 'web', imageId: INTEL.id, instanceType: T3.type, instanceProfileName: PROFILE.name },
        signal,
      );
      await act(async () => read.resolve({ items: [SAVED] }));
      await waitFor(() => expect(text(page.findTable()?.getElement())).toContain(ID));
      expect(router.state.location.pathname).toBe(LIST);
      expect(flashText('success')).toEqual([CREATED]);
      expect(flashText('warning')).toEqual(warning);
    },
  );

  it('offers the new template when the choice on Launch instance is opened again', async () => {
    let held: LaunchTemplate[] = [{ id: 'lt-old', name: 'old', tags: [] }];
    vi.mocked(listLaunchTemplates).mockImplementation(async () => ({ items: held }));
    vi.mocked(createLaunchTemplate).mockImplementation(async () => {
      held = [...held, SAVED];
      return { id: ID, warnings: [] };
    });
    const router = await open();
    /** Opens Launch instance and its choice of templates, and answers the names offered. */
    const offeredTemplates = async (id: string) => {
      await act(() => router.navigate('/aws/ec2/instances/launch'));
      const modes = await waitFor(() =>
        present(page.findForm()?.findContent()?.findTiles()?.findInputByValue('template'), 'launch modes'),
      );
      act(() => modes.click());
      await openOn('Launch template', id);
      return offered('Launch template');
    };
    expect(await offeredTemplates('lt-old')).toEqual(['old']);
    await act(() => router.navigate(`${LIST}/create`));
    await waitFor(() => expect(field(NAME)).toBeDefined());
    await fillRequired();
    await submitted();
    expect(await offeredTemplates(ID)).toEqual(['old', 'web']);
  });

  it.each([
    [
      'a name in use',
      { kind: 'other', operation: 'CreateLaunchTemplate', code: 'AlreadyExists', message: 'web <b>exists</b>' },
      ['Create launch template failed', 'AlreadyExists: web <b>exists</b>'],
    ],
    ...FAILURES.slice(1).map(
      ([name, failure, reason]) =>
        [
          name,
          { ...failure, operation: 'CreateLaunchTemplate' },
          [reason.replace(/\bOp\b/, 'CreateLaunchTemplate')],
        ] as const,
    ),
  ] as [string, RequestFailure, string[]][])('keeps what was entered after %s', async (_name, failure, reasons) => {
    vi.mocked(createLaunchTemplate).mockRejectedValueOnce(new RequestError(failure));
    const router = await open();
    await fillRequired();
    await choose(TYPE, T3.type);
    addTag('instance', 'env', 'dev');
    set('Purchasing option', 'spot');
    submit();
    for (const reason of reasons) await waitFor(() => expect(failureText()).toContain(reason));
    expect(router.state.location.pathname).toBe(`${LIST}/create`);
    expect(input(NAME).getInputValue()).toBe('web');
    expect(shown(IMAGE)).toContain(INTEL.name);
    expect(shown(TYPE)).toContain(T3.type);
    expect(shown('Purchasing option')).toContain('Spot');
    expect(tagRows('instance').findRows()).toHaveLength(1);
    expect(sendable()).toBe(failure.kind !== 'not-implemented');
    expect(createLaunchTemplate).toHaveBeenCalledTimes(1);
    if (failure.kind === 'not-implemented') submit();
    expect(createLaunchTemplate).toHaveBeenCalledTimes(1);
  });
});

describe('cancel', () => {
  it.each(['untouched', 'edited and restored'])('returns to the list at once from a form %s', async (state) => {
    const router = await open();
    if (state !== 'untouched') {
      enter(NAME, 'draft');
      enter(NAME, '');
      set('Enclave', 'true');
      set('Enclave', 'unset');
      network('subnet');
      network('default');
      addTag('volume', 'env', 'dev');
      act(() => tagRows('volume').findRow(1)?.findRemoveButton()?.click());
    }
    cancel();
    await waitFor(() => expect(router.state.location.pathname).toBe(LIST));
    expect(page.findModal()).toBeNull();
  });

  it('asks before it discards, and keeps what was entered on Keep editing', async () => {
    const router = await open();
    await fillRequired();
    cancel();
    await answerDiscard('Keep editing');
    await waitFor(() => expect(page.findModal()).toBeNull());
    expect(input(NAME).getInputValue()).toBe('web');
    expect(shown(IMAGE)).toContain(INTEL.name);
    expect(button('Cancel').getElement()).toHaveFocus();
    cancel();
    await answerDiscard('Discard');
    await waitFor(() => expect(router.state.location.pathname).toBe(LIST));
    expect(createLaunchTemplate).not.toHaveBeenCalled();
  });
});
