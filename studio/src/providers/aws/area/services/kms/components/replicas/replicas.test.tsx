import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AwsArea from '../../../../index';
import { keyPath } from '../../paths';
import { useCustomerKeys } from '../../queries';
import { READBACK } from '../../reconcile';

// Related keys share one ID, so every request is told apart by the Region it was signed for. The page opened is the
// key in WEST; what each Region holds is the test's own and changes as KMS would change it.

const HOME = 'us-east-1';
const WEST = 'us-west-2';
const CAPE = 'af-south-1';
const REGIONS = [
  [HOME, 'opt-in-not-required'],
  [WEST, 'opt-in-not-required'],
  [CAPE, 'not-opted-in'],
] as const;
const KEY = 'mrk-1234567890abcdef1234567890abcdef';
const POLICY = '{"Version":"2012-10-17","Statement":[]}';
const CREATE = 'Create replica';
const CHANGE = 'Change primary Region';
const PENDING = 'The change is still pending. Refresh to check its status.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';
const PAGE = createWrapper(document.body);
let nextPort = 9020;

interface Sent {
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;
type Metadata = Record<string, unknown>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const missing = () => refusal('NotFoundException', 'No such key.');
const regionsAnswer = (regions: readonly (readonly [string, string])[] = REGIONS) =>
  new Response(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo>${regions
      .map(([name, status]) => `<item><regionName>${name}</regionName><optInStatus>${status}</optInStatus></item>`)
      .join('')}</regionInfo></DescribeRegionsResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

const refusedRegions = () =>
  new Response('<Response><Errors><Error><Code>InternalError</Code></Error></Errors></Response>', {
    status: 400,
    headers: { 'content-type': 'text/xml' },
  });

const arnIn = (region: string) => `arn:aws:kms:${region}:000000000000:key/${KEY}`;
const named = (region: string) => ({ Arn: arnIn(region), Region: region });

/** The key in `region` of the relationship of `primary` and `replicas`, as DescribeKey returns it there. */
function related(region: string, primary: string, replicas: readonly string[], extra: Metadata = {}) {
  return {
    KeyMetadata: {
      KeyId: KEY,
      Arn: arnIn(region),
      KeyManager: 'CUSTOMER',
      KeyState: 'Enabled',
      KeySpec: 'SYMMETRIC_DEFAULT',
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      Description: `Key in ${region}`,
      CreationDate: 1_795_000_000,
      MultiRegion: true,
      MultiRegionConfiguration: {
        MultiRegionKeyType: region === primary ? 'PRIMARY' : 'REPLICA',
        PrimaryKey: named(primary),
        ReplicaKeys: replicas.map(named),
      },
      ...extra,
    },
  };
}

/** What the emulator holds: the relationship, and what differs in one Region. */
interface World {
  primary: string;
  replicas: string[];
  extra: Record<string, Metadata>;
}
const world = (replicas: string[] = [], extra: World['extra'] = {}, primary = WEST): World => ({
  primary,
  replicas,
  extra,
});

function describeIn(held: World, region: string) {
  return [held.primary, ...held.replicas].includes(region)
    ? related(region, held.primary, held.replicas, held.extra[region])
    : missing();
}

/** Reads the key list of a Region beside the page, so an invalidation of it is a read of its own. */
function ListObserver({ endpoint, region }: { endpoint: string; region: string }) {
  useCustomerKeys(endpoint, true, 0, region);
  return null;
}

function open(held: World, answer: Answer = () => undefined, observeLists = false) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9329, endpoint: 'https://127.0.0.1:9329' };
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (target: RequestInfo | URL, init?: RequestInit) => {
    const request = target instanceof Request ? target : new Request(target, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return json({ token: 'test-session' });
    const [, region = ''] = /Credential=[^/]+\/\d{8}\/([^/]+)\//.exec(request.headers.get('authorization') ?? '') ?? [];
    const body = await request.text();
    const target_ = request.headers.get('x-amz-target')?.split('.').at(-1);
    const call: Sent = {
      region,
      operation: target_ ?? new URLSearchParams(body).get('Action') ?? '',
      input: target_ === undefined ? {} : (JSON.parse(body) as Record<string, unknown>),
    };
    sent.push(call);
    const given = (await answer(call)) ?? defaultAnswer(call);
    return given instanceof Response ? given : json(given);
  });
  function defaultAnswer({ operation, region }: Sent): unknown {
    switch (operation) {
      case 'DescribeRegions':
        return regionsAnswer();
      case 'DescribeKey':
        return describeIn(held, region);
      case 'ListKeys':
        return { Keys: [], Truncated: false };
      case 'ListAliases':
        return { Aliases: [], Truncated: false };
      case 'ListResourceTags':
        return { Tags: [], Truncated: false };
      default:
        return {};
    }
  }
  let setLost: ((lost: boolean) => void) | undefined;
  function Frame() {
    const { pathname } = useLocation();
    const [lost, showLost] = useState(false);
    useEffect(() => {
      setLost = showLost;
    }, []);
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const latest = pathname === visit.pathname ? visit : { pathname, count: visit.count + 1 };
    if (latest !== visit) setVisit(latest);
    return (
      <AwsArea
        headerSelector="#top-bar"
        connection={{
          engineOrigin,
          result: lost
            ? { kind: 'engine-unreachable', checkedAt: 1, lastEmulatorPort: emulator.port }
            : { kind: 'connected', checkedAt: 0, emulator },
        }}
        targetGeneration={0}
        routeChanges={latest.count}
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
      />
    );
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  const router = createMemoryRouter([{ path: '/aws/*', Component: Frame }], { initialEntries: [keyPath(KEY, WEST)] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      {observeLists &&
        [WEST, CAPE].map((region) => <ListObserver key={region} endpoint={engineOrigin} region={region} />)}
    </QueryClientProvider>,
  );
  return {
    calls: (operation: string, region?: string) =>
      sent.filter((call) => call.operation === operation && (region === undefined || call.region === region)),
    address: () => router.state.location.pathname + router.state.location.search,
    go: (to: string) => act(() => router.navigate(to)),
    /** What the frame's next check of the connection says. */
    loseConnection: () => act(async () => setLost?.(true)),
    reconnect: () => act(async () => setLost?.(false)),
  };
}

function deferred() {
  let resolve!: (answer: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve: (answer: unknown) => act(async () => resolve(answer)) };
}

// An observer of attributes would run a check again for the mark Cloudscape's own finders leave on an element.
const waitFor = (check: () => void) =>
  waitForDom(check, { mutationObserverOptions: { subtree: true, childList: true, characterData: true } });

function content() {
  const region = PAGE.findAppLayout()?.findContentRegion();
  if (!region) throw new Error('Missing content region');
  return region;
}

function dialog() {
  const modal = PAGE.findModal();
  if (!modal) throw new Error('Missing dialog');
  return modal;
}

const text = () => content().getElement().textContent ?? '';
const flashText = () => content().findFlashbar()?.getElement().textContent ?? '';
const dialogText = () => dialog().getElement().textContent ?? '';
const notice = () => screen.queryByRole('group', { name: 'Requested change' });
const noticeText = () => notice()?.textContent ?? '';
// The Labels tab keeps tables of its own beside the panel's.
const panel = () =>
  content()
    .findAllTables()
    .find((table) => table.findHeaderSlot()?.getElement().textContent?.includes('Related keys'));
const isUsable = (button: HTMLElement) =>
  !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true';
const pageButton = (name: string) => within(content().getElement()).getByRole('button', { name });
const submitButton = (name: string) => within(dialog().getElement()).getByRole('button', { name });

/** The rows of the panel: Region, role and status, a link's address after its Region. */
const rows = () =>
  (panel()?.findRows() ?? []).map((_, index) =>
    [1, 2, 3].map((column) => {
      const cell = panel()
        ?.findBodyCell(index + 1, column)
        ?.getElement();
      const link = cell?.querySelector('a')?.getAttribute('href');
      return `${cell?.textContent ?? ''}${link ? ` ${link}` : ''}`;
    }),
  );

async function openPanel() {
  await waitFor(() => expect(panel()?.getElement()).toHaveTextContent('Related keys'));
}

async function openDialog(name: typeof CREATE | typeof CHANGE) {
  await waitFor(() => expect(isUsable(pageButton(name))).toBe(true));
  fireEvent.click(pageButton(name));
  await waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
}

async function cancel() {
  fireEvent.click(submitButton('Cancel'));
  await waitFor(() => expect(PAGE.findModal()).toBeNull());
}

function choices() {
  const select = dialog().findContent().findSelect();
  if (!select) throw new Error('Missing choices');
  return select;
}

/** Opens the choices, and gives each option's value, description and whether it can be chosen. */
async function readOptions() {
  act(() => choices().openDropdown());
  await waitFor(() => expect(choices().findDropdown().findOptions().length).toBeGreaterThan(0));
  return choices()
    .findDropdown()
    .findOptions()
    .map((option) => [
      option.findLabel().getElement().textContent,
      option.findDescription()?.getElement().textContent ?? '',
      !option.isDisabled(),
    ]);
}

const closeChoices = () => act(() => choices().closeDropdown());

async function choose(region: string) {
  await readOptions();
  act(() => choices().selectOptionByValue(region));
}

function dialogField(label: string) {
  const field = dialog()
    .findContent()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === label);
  const control = field?.findControl()?.findTextarea()?.findNativeTextarea().getElement();
  if (!control) throw new Error(`Missing ${label} field`);
  return control;
}

const enter = (label: string, value: string) => fireEvent.change(dialogField(label), { target: { value } });

function addTag(key: string, value: string) {
  fireEvent.click(submitButton('Add tag'));
  const last = (name: string) => within(dialog().getElement()).getAllByRole('textbox', { name }).at(-1) as HTMLElement;
  fireEvent.change(last('Key'), { target: { value: key } });
  fireEvent.change(last('Value - optional'), { target: { value } });
}

function customPolicy(document: string, bypass = false) {
  const custom = dialog().findContent().findRadioGroup()?.findInputByValue('custom')?.getElement();
  if (!custom) throw new Error('Missing custom policy choice');
  fireEvent.click(custom);
  enter('Policy document', document);
  if (bypass) {
    fireEvent.click(within(dialog().getElement()).getByRole('checkbox', { name: 'Bypass policy lockout check' }));
  }
}

/** The live region of the dialog, found before what it is to say, so that it is known to be mounted by then. */
const liveRegion = () => within(dialog().getElement()).getByRole('status');
const retries = () => within(liveRegion()).queryAllByRole('button', { name: 'Retry' });

/** Presses Retry with the keyboard's focus on it. */
function pressRetry() {
  const button = within(liveRegion()).getByRole('button', { name: 'Retry' });
  button.focus();
  expect(button).toHaveFocus();
  fireEvent.click(button);
  return button;
}

/** The focus is on an element of the dialog, which hears Escape. */
function expectFocusInDialog() {
  expect(dialog().findContent().getElement()).toContainElement(document.activeElement as HTMLElement);
}

/** The fields of the dialog under one name, which take the focus once a Retry has succeeded. */
const form = (name: string) => within(dialog().getElement()).getByRole('group', { name: `${name} form` });

/** What became of the last read, which holds the focus of a Retry that went. */
const status = (name: string) => within(liveRegion()).getByRole('group', { name: `${name} status` });

function expectFocusOnStatus(name: string) {
  expect(status(name)).toHaveFocus();
  expect(status(name).style.outlineStyle).toBe('solid');
  expect(form(name).style.outlineStyle).toBe('');
}

function expectFocusOnForm(name: string) {
  expect(form(name)).toHaveFocus();
  expect(form(name).style.outlineStyle).toBe('solid');
  expect(status(name).style.outlineStyle).toBe('');
}

async function escape() {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', keyCode: 27 });
  await waitFor(() => expect(PAGE.findModal()).toBeNull());
}

async function submit(name: string) {
  await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
  fireEvent.click(submitButton(name));
}

/** The two writes of the panel, each from its dialog to CAPE, and how KMS changes what it holds. */
const ACTIONS = [
  {
    name: CREATE,
    operation: 'ReplicateKey',
    requested: 'Replica creation requested.',
    confirmed: `Replica created in ${CAPE}.`,
    before: () => world(),
    input: { KeyId: KEY, ReplicaRegion: CAPE },
    accept: (held: World) => Object.assign(held, world([CAPE], { [CAPE]: { KeyState: 'Creating' } })),
    settle: (held: World) => Object.assign(held, world([CAPE])),
    observed: `${CAPE} is Creating.`,
  },
  {
    name: CHANGE,
    operation: 'UpdatePrimaryRegion',
    requested: 'Primary Region change requested.',
    confirmed: `${CAPE} is now the primary Region.`,
    before: () => world([CAPE]),
    input: { KeyId: KEY, PrimaryRegion: CAPE },
    accept: (held: World) =>
      Object.assign(held, world([CAPE], { [WEST]: { KeyState: 'Updating' }, [CAPE]: { KeyState: 'Updating' } })),
    settle: (held: World) => Object.assign(held, world([WEST], {}, CAPE)),
    observed: `${WEST} is Updating. ${CAPE} is Updating.`,
  },
] as const;
type Action = (typeof ACTIONS)[number];

/** Opens the page and sends the action's write, accepted by an emulator that has not settled it. */
async function request(action: Action, answer: Answer = () => undefined, observeLists = false) {
  const held: World = action.before();
  const page = open(
    held,
    (sent) => {
      if (sent.operation === action.operation) action.accept(held);
      return answer(sent);
    },
    observeLists,
  );
  await openPanel();
  await openDialog(action.name);
  await choose(CAPE);
  await submit(action.name);
  await waitFor(() => expect(noticeText()).toContain(action.requested));
  return { ...page, held };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the related keys of a regional key', () => {
  it('shows none for a single-Region key', async () => {
    open(world([], { [WEST]: { MultiRegion: false, MultiRegionConfiguration: undefined } }));
    await waitFor(() => expect(text()).toContain('Single-Region'));
    expect(panel()).toBeUndefined();
    expect(text()).not.toContain('No replicas yet.');
    expect(within(content().getElement()).queryByRole('button', { name: CREATE })).toBeNull();
  });

  it('says that a lone primary has no replicas and offers its changes', async () => {
    const { calls } = open(world());
    await openPanel();
    expect(rows()).toEqual([]);
    expect(panel()?.getElement()).toHaveTextContent('No replicas yet.');
    expect(isUsable(pageButton(CREATE))).toBe(true);
    expect(isUsable(pageButton(CHANGE))).toBe(true);
    expect(calls('DescribeKey')).toHaveLength(1);
  });

  it('shows each regional key once with the state and address of its own Region', async () => {
    const configuration = {
      MultiRegionKeyType: 'PRIMARY',
      PrimaryKey: named(WEST),
      ReplicaKeys: [CAPE, WEST, CAPE, HOME].map(named),
    };
    const held = world([CAPE, HOME], {
      [WEST]: { MultiRegionConfiguration: configuration },
      [CAPE]: { KeyState: 'Creating' },
      [HOME]: { KeyState: 'PendingDeletion' },
    });
    const { calls } = open(held);
    await openPanel();
    await waitFor(() =>
      expect(rows()).toEqual([
        [`${WEST}This key`, 'Primary', 'Enabled'],
        [`${CAPE} ${keyPath(KEY, CAPE)}`, 'Replica', 'Creating'],
        [`${HOME} ${keyPath(KEY, HOME)}`, 'Replica', 'PendingDeletion'],
      ]),
    );
    for (const region of [WEST, CAPE, HOME]) {
      expect(panel()?.getElement()).toHaveTextContent(arnIn(region));
      expect(calls('DescribeKey', region).map(({ input }) => input)).toEqual([{ KeyId: KEY }]);
    }
  });

  it.each([
    { what: 'wider than its view', scrollWidth: 700, overflows: true },
    { what: 'as wide as its view', scrollWidth: 300, overflows: false },
  ])('keeps whole ARNs and says when a table $what scrolls', async ({ scrollWidth, overflows }) => {
    const widthOf = (width: number) =>
      function (this: Element) {
        return this.querySelector(':scope > table') ? width : 0;
      };
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(widthOf(300));
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(widthOf(scrollWidth));
    open(world([CAPE]));
    await openPanel();
    const hint = 'Scroll sideways to see all columns.';
    expect(panel()?.findHeaderSlot()?.getElement().textContent?.includes(hint)).toBe(overflows);
    expect(screen.getByRole('table', { name: /^Related keys/ })).toHaveAccessibleName(
      overflows ? `Related keys. ${hint}` : 'Related keys',
    );
    for (const region of [WEST, CAPE]) expect(panel()?.getElement()).toHaveTextContent(arnIn(region));
  });

  it('links a replica to its primary and leaves the changes to it', async () => {
    const page = open(world([WEST, HOME], {}, CAPE));
    await openPanel();
    await waitFor(() =>
      expect(rows()).toEqual([
        [`${CAPE} ${keyPath(KEY, CAPE)}`, 'Primary', 'Enabled'],
        [`${WEST}This key`, 'Replica', 'Enabled'],
        [`${HOME} ${keyPath(KEY, HOME)}`, 'Replica', 'Enabled'],
      ]),
    );
    for (const name of [CREATE, CHANGE]) {
      expect(isUsable(pageButton(name))).toBe(false);
      fireEvent.click(pageButton(name));
    }
    expect(PAGE.findModal()).toBeNull();

    fireEvent.click(within(content().getElement()).getByRole('link', { name: CAPE }));
    await waitFor(() => expect(page.address()).toBe(keyPath(KEY, CAPE)));
    await waitFor(() => expect(isUsable(pageButton(CREATE))).toBe(true));
  });

  it.each(['Disabled', 'PendingImport', 'PendingDeletion', 'Creating', 'Updating'])(
    'offers no change on a primary that is %s',
    async (KeyState) => {
      open(world([CAPE], { [WEST]: { KeyState } }));
      await openPanel();
      expect(isUsable(pageButton(CREATE))).toBe(false);
      expect(isUsable(pageButton(CHANGE))).toBe(false);
    },
  );

  it('names a failed read by operation and Region, and reads that Region again', async () => {
    let failing = true;
    const { calls } = open(world([CAPE, HOME]), ({ operation, region }) =>
      failing && operation === 'DescribeKey' && region === CAPE
        ? refusal('KMSInternalException', 'Not ready.')
        : undefined,
    );
    await openPanel();
    await waitFor(() => expect(rows()[1]?.[2]).toContain(`DescribeKey in ${CAPE}`));
    expect(rows()[1]?.[2]).toContain('Not ready.');
    await waitFor(() => expect(rows()[2]?.[2]).toBe('Enabled'));

    failing = false;
    fireEvent.click(pageButton(`Retry DescribeKey in ${CAPE}`));
    await waitFor(() => expect(rows()[1]?.[2]).toBe('Enabled'));
    expect(calls('DescribeKey', CAPE)).toHaveLength(2);
    expect(calls('DescribeKey', HOME)).toHaveLength(1);
  });
});

describe('creating a replica', () => {
  it('reads the relationship and every Region again on each opening', async () => {
    const held = world([HOME]);
    const { calls } = open(held);
    await openPanel();
    await openDialog(CREATE);
    expect(dialogText()).toContain('The replica has its own description, tags and policy.');
    expect((await readOptions()).map(([name, status]) => [name, status])).toEqual([
      [CAPE, expect.stringContaining('not-opted-in')],
    ]);
    closeChoices();
    await cancel();

    held.replicas = [];
    await openDialog(CREATE);
    expect((await readOptions()).map(([name]) => name)).toEqual([HOME, CAPE]);
    closeChoices();
    held.replicas = [HOME, CAPE];
    act(() => choices().openDropdown());
    await waitFor(() => expect(dialogText()).toContain('No other Regions available.'));
    expect(calls('DescribeRegions').length).toBeGreaterThanOrEqual(4);
    closeChoices();
    await cancel();
    expect(rows()).toHaveLength(3);
    expect(calls('ReplicateKey')).toHaveLength(0);
  });

  it('says why the Regions could not be read and reads them again', async () => {
    let failing = false;
    open(world(), ({ operation }) =>
      failing && operation === 'DescribeRegions'
        ? new Response('<Response><Errors><Error><Code>InternalError</Code></Error></Errors></Response>', {
            status: 400,
            headers: { 'content-type': 'text/xml' },
          })
        : undefined,
    );
    await openPanel();
    await openDialog(CREATE);
    failing = true;
    act(() => choices().openDropdown());
    await waitFor(() => expect(dialogText()).toContain('The Regions could not be loaded: InternalError'));
    failing = false;
    act(() => choices().findErrorRecoveryButton()?.click());
    await waitFor(() => expect(choices().findDropdown().findOptions()).toHaveLength(2));
  });

  it.each([
    { given: 'the destination alone', fill: () => undefined, settings: {} },
    {
      given: 'a description',
      fill: () => enter('Description - optional', 'Cape copy'),
      settings: { Description: 'Cape copy' },
    },
    {
      given: 'tags, one with no value',
      fill: () => {
        addTag('team', 'payments');
        addTag('blank', '');
      },
      settings: {
        Tags: [
          { TagKey: 'team', TagValue: 'payments' },
          { TagKey: 'blank', TagValue: '' },
        ],
      },
    },
    { given: 'a policy', fill: () => customPolicy(POLICY), settings: { Policy: POLICY } },
    {
      given: 'a policy past the lockout check',
      fill: () => customPolicy(POLICY, true),
      settings: { Policy: POLICY, BypassPolicyLockoutSafetyCheck: true },
    },
  ])('sends the source and $given', async ({ fill, settings }) => {
    const { calls } = open(world());
    await openPanel();
    await openDialog(CREATE);
    expect(dialogField('Description - optional')).toHaveValue('');
    await choose(CAPE);
    fill();
    await submit(CREATE);
    await waitFor(() => expect(calls('ReplicateKey')).toHaveLength(1));
    expect(calls('ReplicateKey')).toEqual([
      { operation: 'ReplicateKey', region: WEST, input: { KeyId: KEY, ReplicaRegion: CAPE, ...settings } },
    ]);
  });

  it('sends nothing until the Region and every setting is valid', async () => {
    const { calls } = open(world());
    await openPanel();
    await openDialog(CREATE);
    await submit(CREATE);
    await waitFor(() => expect(dialogText()).toContain('Choose a Region for the replica.'));
    await choose(CAPE);

    enter('Description - optional', 'x'.repeat(8193));
    await submit(CREATE);
    await waitFor(() => expect(dialogText()).toContain('The description can have up to 8192 characters.'));
    enter('Description - optional', '');

    addTag('aws:team', 'x');
    await submit(CREATE);
    const key = within(dialog().getElement()).getByRole('textbox', { name: /^Key/ });
    await waitFor(() => expect(key).toHaveFocus());
    fireEvent.change(key, { target: { value: 'team' } });

    customPolicy('{');
    await submit(CREATE);
    await waitFor(() => expect(dialogText()).toContain('Invalid JSON.'));
    expect(calls('ReplicateKey')).toHaveLength(0);
  });

  it('says which material the replica of an EXTERNAL primary waits for', async () => {
    const { calls } = open(world([], { [WEST]: { Origin: 'EXTERNAL' } }));
    await openPanel();
    await openDialog(CREATE);
    const note = `The replica starts in PendingImport. To use it, import the same key material as the primary in ${WEST}, wrapped for `;
    expect(dialogText()).toContain(`${note}the replica's Region.`);
    await choose(CAPE);
    await waitFor(() => expect(dialogText()).toContain(`${note}${CAPE}.`));
    expect(calls('ReplicateKey')).toHaveLength(0);
  });

  it.each(['AWS_KMS', undefined])('says nothing of an import for a primary of origin %s', async (Origin) => {
    open(world([], { [WEST]: { Origin } }));
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    expect(dialogText()).not.toContain('PendingImport');
    expect(dialogText()).not.toContain('key material');
  });

  it('holds a chosen Region while the Regions could not be read again', async () => {
    let failing = false;
    const { calls } = open(world(), ({ operation }) =>
      failing && operation === 'DescribeRegions'
        ? new Response('<Response><Errors><Error><Code>InternalError</Code></Error></Errors></Response>', {
            status: 400,
            headers: { 'content-type': 'text/xml' },
          })
        : undefined,
    );
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    failing = true;
    act(() => choices().openDropdown());
    await waitFor(() => expect(dialogText()).toContain('InternalError'));
    closeChoices();
    await waitFor(() => expect(submitButton('Retry')).toBeVisible());
    expect(isUsable(submitButton(CREATE))).toBe(false);
    fireEvent.click(submitButton(CREATE));
    expect(calls('ReplicateKey')).toHaveLength(0);

    failing = false;
    fireEvent.click(submitButton('Retry'));
    await submit(CREATE);
    await waitFor(() => expect(calls('ReplicateKey')).toHaveLength(1));
  });

  it.each([
    { first: 'DescribeRegions', last: 'DescribeKey' },
    { first: 'DescribeKey', last: 'DescribeRegions' },
  ] as const)('names the key when both reads fail, $first before $last', async ({ first, last }) => {
    const refusals = { DescribeKey: () => refusal('KMSInternalException', 'Later.'), DescribeRegions: refusedRegions };
    const replies: Partial<Record<string, () => unknown>> = {};
    open(world(), ({ operation }) => replies[operation]?.());
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    replies.DescribeRegions = refusedRegions;
    act(() => choices().openDropdown());
    await waitFor(() => expect(liveRegion()).toHaveTextContent('The Regions (DescribeRegions) could not be read'));
    closeChoices();

    const held = { DescribeKey: deferred(), DescribeRegions: deferred() };
    replies.DescribeKey = () => held.DescribeKey.promise;
    replies.DescribeRegions = () => held.DescribeRegions.promise;
    pressRetry();
    await waitFor(() => expect(liveRegion()).toHaveTextContent('Reading the Regions again…'));
    expect(retries()).toHaveLength(0);
    await held[first].resolve(refusals[first]());
    // The Regions alone say nothing yet of the key, which is told of first.
    if (first === 'DescribeRegions') expect(liveRegion()).toHaveTextContent('Reading the Regions again…');
    await held[last].resolve(refusals[last]());
    await waitFor(() => expect(retries()).toHaveLength(1));
    expect(liveRegion()).toHaveTextContent('The key (DescribeKey) could not be read');
  });

  it('names the key when its read alone fails after the one of the Regions did', async () => {
    const replies: Partial<Record<string, () => unknown>> = {};
    open(world(), ({ operation }) => replies[operation]?.());
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    replies.DescribeRegions = refusedRegions;
    act(() => choices().openDropdown());
    await waitFor(() => expect(liveRegion()).toHaveTextContent('The Regions (DescribeRegions) could not be read'));
    closeChoices();

    const key = deferred();
    replies.DescribeKey = () => key.promise;
    delete replies.DescribeRegions;
    pressRetry();
    await waitFor(() => expect(liveRegion()).toHaveTextContent('Reading the Regions again…'));
    await key.resolve(refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(retries()).toHaveLength(1));
    expect(liveRegion()).toHaveTextContent('The key (DescribeKey) could not be read');
  });

  it.each([{ read: 'the list opened again' }, { read: 'a Retry after a failure' }])(
    'holds a destination that $read no longer lists back from the submit until another Region is chosen',
    async ({ read }) => {
      let regions: (() => unknown) | undefined;
      const { calls } = open(world(), ({ operation }) => (operation === 'DescribeRegions' ? regions?.() : undefined));
      await openPanel();
      await openDialog(CREATE);
      await choose(CAPE);
      enter('Description - optional', 'Cape copy');
      await waitFor(() => expect(isUsable(submitButton(CREATE))).toBe(true));

      const without = () => regionsAnswer(REGIONS.filter(([name]) => name !== CAPE));
      if (read === 'the list opened again') {
        regions = without;
        expect((await readOptions()).map(([name]) => name)).toEqual([HOME]);
        closeChoices();
      } else {
        regions = refusedRegions;
        act(() => choices().openDropdown());
        await waitFor(() => expect(retries()).toHaveLength(1));
        closeChoices();
        regions = without;
        pressRetry();
        await waitFor(() => expect(retries()).toHaveLength(0));
      }
      await waitFor(() => expect(dialogText()).toContain(`${CAPE} is no longer listed. Choose another Region.`));
      await waitFor(() => expect(liveRegion()).toHaveTextContent(''));
      expect(isUsable(submitButton(CREATE))).toBe(false);
      fireEvent.click(submitButton(CREATE));
      expect(calls('ReplicateKey')).toHaveLength(0);
      // The choice and the draft are kept, so that only the Region is left to change.
      expect(choices().findTrigger().getElement()).toHaveTextContent(CAPE);
      expect(dialogField('Description - optional')).toHaveValue('Cape copy');

      await choose(HOME);
      await waitFor(() => expect(dialogText()).not.toContain('is no longer listed'));
      await submit(CREATE);
      await waitFor(() => expect(calls('ReplicateKey')).toHaveLength(1));
      expect(calls('ReplicateKey')[0]?.input).toEqual({
        KeyId: KEY,
        ReplicaRegion: HOME,
        Description: 'Cape copy',
      });
    },
  );

  it('holds an occupied destination back from the submit until another Region is chosen', async () => {
    const held = world();
    const { calls } = open(held);
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    await waitFor(() => expect(isUsable(submitButton(CREATE))).toBe(true));
    held.replicas = [CAPE];
    await readOptions();
    closeChoices();
    await waitFor(() => expect(dialogText()).toContain(`A related key is already in ${CAPE}. Choose another Region.`));
    expect(isUsable(submitButton(CREATE))).toBe(false);
    fireEvent.click(submitButton(CREATE));
    expect(calls('ReplicateKey')).toHaveLength(0);

    await choose(HOME);
    await submit(CREATE);
    await waitFor(() => expect(calls('ReplicateKey')).toHaveLength(1));
    expect(calls('ReplicateKey')[0]?.input).toEqual({ KeyId: KEY, ReplicaRegion: HOME });
  });

  it('takes no Region that a related key took after it was chosen', async () => {
    const held = world();
    const { calls } = open(held);
    await openPanel();
    await openDialog(CREATE);
    await choose(CAPE);
    held.replicas = [CAPE];
    await readOptions();
    closeChoices();
    await waitFor(() => expect(dialogText()).toContain(`A related key is already in ${CAPE}.`));
    fireEvent.click(submitButton(CREATE));
    expect(calls('ReplicateKey')).toHaveLength(0);
  });
});

describe('changing the primary Region', () => {
  it('reads the replicas again on each opening and lets only an Enabled one be chosen', async () => {
    const held = world([CAPE, HOME], { [CAPE]: { KeyState: 'Disabled' } });
    const { calls, address } = open(held);
    await openPanel();
    await openDialog(CHANGE);
    expect(await readOptions()).toEqual([
      [CAPE, `Disabled · ${arnIn(CAPE)}`, false],
      [HOME, `Enabled · ${arnIn(HOME)}`, true],
    ]);
    act(() => choices().selectOptionByValue(HOME));
    await waitFor(() => expect(dialogText()).toContain(`Make ${HOME} the primary and ${WEST} a replica?`));
    await cancel();

    held.extra = { [HOME]: { KeyState: 'PendingDeletion' } };
    await openDialog(CHANGE);
    expect(await readOptions()).toEqual([
      [CAPE, `Enabled · ${arnIn(CAPE)}`, true],
      [HOME, `PendingDeletion · ${arnIn(HOME)}`, false],
    ]);
    closeChoices();
    held.extra = { [HOME]: { KeyState: 'Disabled' }, [CAPE]: { KeyState: 'Creating' } };
    act(() => choices().openDropdown());
    await waitFor(() => expect(dialogText()).toContain('No enabled replicas available.'));
    closeChoices();
    expect(isUsable(submitButton(CHANGE))).toBe(false);
    await cancel();
    expect(calls('UpdatePrimaryRegion')).toHaveLength(0);
    expect(address()).toBe(keyPath(KEY, WEST));
  });

  it('never takes a failed read for a replica that is not there', async () => {
    let failing = false;
    open(world([CAPE]), ({ operation, region }) =>
      failing && operation === 'DescribeKey' && region === CAPE ? refusal('KMSInternalException', 'Later.') : undefined,
    );
    await openPanel();
    await openDialog(CHANGE);
    failing = true;
    act(() => choices().openDropdown());
    await waitFor(() =>
      expect(dialogText()).toContain('The replicas could not be loaded: KMSInternalException: Later.'),
    );
    expect(dialogText()).not.toContain('No enabled replicas available.');
  });

  it('holds a chosen replica that could not be read while another one could', async () => {
    let failing = false;
    const { calls } = open(world([CAPE, HOME]), ({ operation, region }) =>
      failing && operation === 'DescribeKey' && region === CAPE ? refusal('KMSInternalException', 'Later.') : undefined,
    );
    await openPanel();
    await openDialog(CHANGE);
    await choose(CAPE);
    failing = true;
    await readOptions();
    closeChoices();
    await waitFor(() => expect(submitButton('Retry')).toBeVisible());
    expect(dialogText()).not.toContain('is no longer Enabled.');
    fireEvent.click(submitButton(CHANGE));
    expect(calls('UpdatePrimaryRegion')).toHaveLength(0);

    failing = false;
    fireEvent.click(submitButton('Retry'));
    await submit(CHANGE);
    await waitFor(() => expect(calls('UpdatePrimaryRegion')).toHaveLength(1));
  });

  it('tells of replicas that could not be read, with Retry, before any was chosen', async () => {
    let given: (() => unknown) | undefined;
    open(world([CAPE]), ({ operation, region }) =>
      operation === 'DescribeKey' && region === CAPE ? given?.() : undefined,
    );
    await openPanel();
    await openDialog(CHANGE);
    await waitFor(() => expect(liveRegion()).toHaveTextContent('Choose an Enabled replica.'));
    const first = deferred();
    given = () => first.promise;
    act(() => choices().openDropdown());
    await waitFor(() => expect(dialogText()).toContain('Loading replicas'));
    // The list alone tells of its first read.
    expect(liveRegion()).toHaveTextContent('Choose an Enabled replica.');
    await first.resolve(refusal('KMSInternalException', 'Later.'));
    closeChoices();
    await waitFor(() => expect(liveRegion()).toHaveTextContent('KMSInternalException: Later.'));
    expect(retries()).toHaveLength(1);
    expect(dialogText()).not.toContain('Choose an Enabled replica.');
    expect(isUsable(submitButton(CHANGE))).toBe(false);

    const again = deferred();
    given = () => again.promise;
    pressRetry();
    await waitFor(() => expect(liveRegion()).toHaveTextContent('Reading the replicas again…'));
    expect(retries()).toHaveLength(0);
    await again.resolve(describeIn(world([CAPE]), CAPE));
    await waitFor(() => expect(liveRegion()).toHaveTextContent('Choose an Enabled replica.'));
    expect(retries()).toHaveLength(0);
    expectFocusInDialog();
  });

  it('tells a replica that could not be read from one that is not Enabled', async () => {
    let failing = true;
    open(world([CAPE, HOME, 'eu-west-1'], { [HOME]: { KeyState: 'Disabled' } }), ({ operation, region }) =>
      failing && operation === 'DescribeKey' && region === CAPE ? refusal('KMSInternalException', 'Later.') : undefined,
    );
    await openPanel();
    await openDialog(CHANGE);
    const reasons = async () => {
      const options = await readOptions();
      return options.map(([region, , usable], index) => {
        // One tooltip serves the list, so only a disabled option is asked for its reason.
        if (usable) return [region, 'usable'];
        const option = choices()
          .findDropdown()
          .findOption(index + 1);
        act(() => option?.fireEvent(new MouseEvent('mousemove', { bubbles: true })));
        return [region, option?.findDisabledReason()?.getElement().textContent];
      });
    };
    expect(await reasons()).toEqual([
      [CAPE, 'Its state could not be read. Open the list again to retry.'],
      [HOME, 'Only an Enabled replica can be the primary.'],
      ['eu-west-1', 'usable'],
    ]);
    act(() => choices().selectOptionByValue(CAPE));
    expect(dialogText()).not.toContain(`Make ${CAPE} the primary`);
    closeChoices();
    await waitFor(() => expect(choices().findDropdown().findOptions()).toHaveLength(0));

    failing = false;
    expect(await reasons()).toEqual([
      [CAPE, 'usable'],
      [HOME, 'Only an Enabled replica can be the primary.'],
      ['eu-west-1', 'usable'],
    ]);
  });

  it('says that the read of a chosen replica failed, and that it goes on again', async () => {
    let given: (() => unknown) | undefined;
    open(world([CAPE, HOME]), ({ operation, region }) =>
      operation === 'DescribeKey' && region === CAPE ? given?.() : undefined,
    );
    await openPanel();
    await openDialog(CHANGE);
    await choose(CAPE);
    const live = liveRegion();
    given = () => refusal('KMSInternalException', 'Later.');
    await readOptions();
    closeChoices();
    await waitFor(() => expect(live).toHaveTextContent('KMSInternalException: Later.'));
    const again = deferred();
    given = () => again.promise;
    pressRetry();
    await waitFor(() => expect(live).toHaveTextContent('Reading the replicas again…'));
    // What failed before is not told of beside the read that replaces it, and nothing is confirmed on it.
    expect(live).not.toHaveTextContent('Later.');
    expect(dialogText()).not.toContain(`Make ${CAPE} the primary`);
    expectFocusInDialog();
    await again.resolve(describeIn(world([CAPE, HOME]), CAPE));
    await waitFor(() => expect(isUsable(submitButton(CHANGE))).toBe(true));
    expect(liveRegion()).toBe(live);
    expectFocusInDialog();
  });

  it('asks once for another replica when the chosen one is lost', async () => {
    const held = world([CAPE, HOME]);
    const { calls } = open(held);
    await openPanel();
    await openDialog(CHANGE);
    await choose(CAPE);
    held.extra = { [CAPE]: { KeyState: 'Disabled' } };
    await readOptions();
    closeChoices();
    await waitFor(() =>
      expect(dialogText()).toContain(`The replica in ${CAPE} is no longer Enabled. Choose another Region.`),
    );
    await waitFor(() => expect(liveRegion()).toHaveTextContent(/^$/));
    expect(dialogText()).not.toContain('Choose an Enabled replica.');
    expect(isUsable(submitButton(CHANGE))).toBe(false);
    fireEvent.click(submitButton(CHANGE));
    expect(calls('UpdatePrimaryRegion')).toHaveLength(0);
    await choose(HOME);
    await waitFor(() => expect(isUsable(submitButton(CHANGE))).toBe(true));
  });

  it('withdraws a chosen replica that is no longer Enabled', async () => {
    const held = world([CAPE, HOME]);
    const { calls } = open(held);
    await openPanel();
    await openDialog(CHANGE);
    await choose(CAPE);
    await waitFor(() => expect(isUsable(submitButton(CHANGE))).toBe(true));
    held.extra = { [CAPE]: { KeyState: 'Disabled' } };
    await readOptions();
    closeChoices();
    await waitFor(() => expect(dialogText()).toContain(`The replica in ${CAPE} is no longer Enabled.`));
    fireEvent.click(submitButton(CHANGE));
    expect(calls('UpdatePrimaryRegion')).toHaveLength(0);
  });
});

describe.each(ACTIONS)('$operation', (action) => {
  const { name, operation, requested, confirmed, input } = action;

  it.each([
    {
      what: 'is Disabled',
      change: (held: World) => Object.assign(held, { extra: { [WEST]: { KeyState: 'Disabled' } } }),
      said: 'The primary key must be Enabled. It is Disabled.',
    },
    {
      what: 'is a replica',
      change: (held: World) => Object.assign(held, world([WEST, ...held.replicas], {}, HOME)),
      said: `Only the primary key takes this action. Open the key in ${HOME}.`,
    },
  ])('stays blocked when the choices found that the key $what and the opening read answers last', async (late) => {
    const opening = deferred();
    const held: World = action.before();
    const before = describeIn(held, WEST);
    let described = 0;
    const { calls } = open(held, (sent) => {
      if (sent.operation !== 'DescribeKey' || sent.region !== WEST) return undefined;
      described += 1;
      // The page asked first, the dialog as it opened second and its choices third.
      return described === 2 ? opening.promise : undefined;
    });
    await openPanel();
    await openDialog(name);
    late.change(held);
    await choose(CAPE);
    await waitFor(() => expect(isUsable(pageButton(name))).toBe(false));
    expect(calls('DescribeKey', WEST).length).toBeGreaterThanOrEqual(3);
    expect(dialogText()).toContain('Reading the key again…');

    await opening.resolve(before);

    await waitFor(() => expect(dialogText()).not.toContain('Reading the key again…'));
    expect(dialogText()).toContain(late.said);
    expect(isUsable(submitButton(name))).toBe(false);
    fireEvent.click(submitButton(name));
    expect(calls(operation)).toHaveLength(0);
  });

  /** Opens the action's dialog with CAPE chosen and submittable. `next` answers each later description of the key. */
  async function chosen(held: World = action.before()) {
    const next: { answer?: () => unknown } = {};
    const page = open(held, (sent) =>
      sent.operation === 'DescribeKey' && sent.region === WEST ? next.answer?.() : undefined,
    );
    await openPanel();
    await openDialog(name);
    await choose(CAPE);
    if (name === CREATE) enter('Description - optional', 'Cape copy');
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    const reopen = async (answer: () => unknown) => {
      next.answer = answer;
      const reads = page.calls('DescribeKey', WEST).length;
      act(() => choices().openDropdown());
      await waitFor(() => expect(page.calls('DescribeKey', WEST).length).toBeGreaterThan(reads));
      closeChoices();
    };
    const expectHeld = () => {
      expect(isUsable(submitButton(name))).toBe(false);
      fireEvent.click(submitButton(name));
      expect(page.calls(operation)).toHaveLength(0);
      expect(choices().findTrigger().getElement()).toHaveTextContent(CAPE);
      if (name === CREATE) expect(dialogField('Description - optional')).toHaveValue('Cape copy');
    };
    const expectSent = async () => {
      await submit(name);
      await waitFor(() => expect(page.calls(operation)).toHaveLength(1));
      expect(page.calls(operation)[0]?.input).toEqual(
        name === CREATE ? { ...input, Description: 'Cape copy' } : { ...input },
      );
    };
    return { ...page, held, next, reopen, expectHeld, expectSent };
  }

  it('holds a choice while its reopened read is pending and submits it once that read allows it', async () => {
    const { held, reopen, expectHeld, expectSent } = await chosen();
    const pending = deferred();
    await reopen(() => pending.promise);
    await waitFor(() => expect(dialogText()).toMatch(/Reading the (Regions|replicas) again…/));
    expectHeld();

    await pending.resolve(describeIn(held, WEST));
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    await expectSent();
  });

  it('holds a choice whose reopened read failed until the read is done again', async () => {
    const { next, reopen, expectHeld, expectSent } = await chosen();
    await reopen(() => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(dialogText()).toContain('KMSInternalException'));
    expectHeld();

    // A read that goes on is no permission either.
    const again = deferred();
    next.answer = () => again.promise;
    fireEvent.click(submitButton('Retry'));
    await waitFor(() => expect(dialogText()).toMatch(/Reading the (Regions|replicas) again…/));
    expectHeld();
    await again.resolve(refusal('KMSInternalException', 'Still not.'));
    await waitFor(() => expect(dialogText()).toContain('Still not.'));
    expectHeld();

    delete next.answer;
    fireEvent.click(submitButton('Retry'));
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    await expectSent();
  });

  it.each([
    { ends: 'fails again', succeeds: false },
    { ends: 'succeeds', succeeds: true },
  ])('says each read of the choices and keeps the focus when the read of Retry $ends', async ({ succeeds }) => {
    const { held, next, reopen } = await chosen();
    const live = liveRegion();
    await reopen(() => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(live).toHaveTextContent('KMSInternalException: Later.'));

    const again = deferred();
    next.answer = () => again.promise;
    const pressed = pressRetry();
    await waitFor(() => expect(pressed).not.toBeInTheDocument());
    expect(document.activeElement).toHaveTextContent(/^Reading the (Regions|replicas) again…$/);
    expectFocusInDialog();

    await again.resolve(succeeds ? describeIn(held, WEST) : refusal('KMSInternalException', 'Still not.'));
    if (succeeds) {
      await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    } else {
      await waitFor(() => expect(live).toHaveTextContent('KMSInternalException: Still not.'));
      // The next Tab is the next Retry.
      const [button] = retries();
      const place = document.activeElement?.compareDocumentPosition(button as HTMLElement) ?? 0;
      expect(place & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    }
    expect(liveRegion()).toBe(live);
    expectFocusInDialog();
    await escape();
  });

  it.each([
    { ends: 'fails again', succeeds: false },
    { ends: 'succeeds', succeeds: true },
  ])('says that the key could not be read and keeps the focus when the read of Retry $ends', async ({ succeeds }) => {
    const held: World = action.before();
    let given: (() => unknown) | undefined;
    open(held, (sent) => (sent.operation === 'DescribeKey' && sent.region === WEST ? given?.() : undefined));
    await openPanel();
    const opening = deferred();
    given = () => opening.promise;
    await openDialog(name);
    const live = liveRegion();
    expect(live).toHaveTextContent('Reading the key again…');
    await opening.resolve(refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(live).toHaveTextContent('KMSInternalException: Later.'));

    const again = deferred();
    given = () => again.promise;
    const pressed = pressRetry();
    await waitFor(() => expect(pressed).not.toBeInTheDocument());
    expect(document.activeElement).toHaveTextContent(/^Reading the key again…$/);
    await again.resolve(succeeds ? describeIn(held, WEST) : refusal('KMSInternalException', 'Still not.'));
    await waitFor(() => expect(live).not.toHaveTextContent('Reading the key again…'));
    if (!succeeds) expect(live).toHaveTextContent('KMSInternalException: Still not.');
    expect(retries()).toHaveLength(succeeds ? 0 : 1);
    expect(liveRegion()).toBe(live);
    expectFocusInDialog();
    await escape();
  });

  it.each([{ read: 'the choices' }, { read: 'the key as the dialog opens' }])(
    'resumes before the fields, named and visible, once Retry has read $read',
    async ({ read }) => {
      const held: World = action.before();
      let given: (() => unknown) | undefined;
      open(held, (sent) => (sent.operation === 'DescribeKey' && sent.region === WEST ? given?.() : undefined));
      const refuse = () => refusal('KMSInternalException', 'Later.');
      await openPanel();
      await waitFor(() => expect(isUsable(pageButton(name))).toBe(true));
      if (read === 'the choices') {
        await openDialog(name);
        await choose(CAPE);
        given = refuse;
        act(() => choices().openDropdown());
        await waitFor(() => expect(dialogText()).toContain('could not be loaded'));
        closeChoices();
      } else {
        given = refuse;
        await openDialog(name);
      }
      await waitFor(() => expect(retries()).toHaveLength(1));

      // A Retry that fails again leaves the focus by the next one.
      const again = deferred();
      given = () => again.promise;
      const pressed = pressRetry();
      await waitFor(() => expect(pressed).not.toBeInTheDocument());
      await again.resolve(refuse());
      await waitFor(() => expect(retries()).toHaveLength(1));
      expect(liveRegion()).toContainElement(document.activeElement as HTMLElement);
      expect(form(name)).not.toHaveAttribute('tabindex');

      given = undefined;
      pressRetry();
      await waitFor(() => expect(form(name)).toHaveFocus());
      expect(form(name).style.outlineStyle).toBe('solid');
      const trigger = choices().findTrigger().getElement();
      expect(form(name)).toContainElement(trigger);

      act(() => trigger.focus());
      expect(form(name).style.outlineStyle).toBe('');
      expect(form(name)).not.toHaveAttribute('tabindex');
      act(() => trigger.blur());
      // Nothing is left behind that a later read would move the focus for.
      await readOptions();
      closeChoices();
      expect(form(name)).not.toHaveFocus();
    },
  );

  it('leaves the focus where it was moved while Retry reads, and never takes it without a Retry', async () => {
    const { held, next, reopen } = await chosen();
    await reopen(() => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(retries()).toHaveLength(1));
    const again = deferred();
    next.answer = () => again.promise;
    pressRetry();
    await waitFor(() => expect(retries()).toHaveLength(0));
    act(() => submitButton('Cancel').focus());
    await again.resolve(describeIn(held, WEST));
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    expect(submitButton('Cancel')).toHaveFocus();

    // The status line can be given the focus by a press on it, which is no Retry.
    const line = liveRegion().querySelector<HTMLElement>('[tabindex="-1"]');
    const later = deferred();
    await reopen(() => later.promise);
    act(() => line?.focus());
    await later.resolve(describeIn(held, WEST));
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    expect(line).toHaveFocus();
  });

  it('asks once for the key and the choices that both failed, and reads both again', async () => {
    const held: World = action.before();
    let failing = false;
    const { calls } = open(held, (sent) =>
      failing && sent.operation === 'DescribeKey' && sent.region === WEST
        ? refusal('KMSInternalException', 'Later.')
        : undefined,
    );
    await openPanel();
    // The dialog's own read of the key fails, then its choices give one, then their next read fails too.
    await waitFor(() => expect(isUsable(pageButton(name))).toBe(true));
    failing = true;
    await openDialog(name);
    await waitFor(() => expect(retries()).toHaveLength(1));
    failing = false;
    await choose(CAPE);
    failing = true;
    const before = calls('DescribeKey', WEST).length;
    act(() => choices().openDropdown());
    await waitFor(() => expect(calls('DescribeKey', WEST).length).toBeGreaterThan(before));
    await waitFor(() => expect(dialogText()).toMatch(/The (Regions|replicas) could not be loaded/));
    closeChoices();
    expect(retries()).toHaveLength(1);
    expect(isUsable(submitButton(name))).toBe(false);

    failing = false;
    pressRetry();
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    expect(retries()).toHaveLength(0);
    expectFocusInDialog();
  });

  it('takes no permission from an earlier read of the choices that answers after a failed one', async () => {
    const { held, reopen, expectHeld } = await chosen();
    const earlier = deferred();
    await reopen(() => earlier.promise);
    await reopen(() => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(dialogText()).toContain('KMSInternalException'));
    await earlier.resolve(describeIn(held, WEST));
    expect(dialogText()).toContain('KMSInternalException');
    expectHeld();
  });

  it.each([
    { first: 'the viewed key', gone: WEST, other: CAPE },
    { first: 'the other key', gone: CAPE, other: WEST },
  ])('warns at once when $first is missing and ignores the late answer in a retry', async ({ gone, other }) => {
    let step: 'before' | 'missing' | 'retried' = 'before';
    const late = deferred();
    const retried: Record<string, ReturnType<typeof deferred>> = { [gone]: deferred(), [other]: deferred() };
    const { held, calls } = await request(action, (sent) => {
      if (sent.operation === operation) step = 'missing';
      if (step === 'before' || sent.operation !== 'DescribeKey') return undefined;
      if (step === 'retried') return retried[sent.region]?.promise;
      return sent.region === gone ? missing() : late.promise;
    });
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(requested);
    expect(noticeText()).toContain(`DescribeKey in ${gone}: the key was not found`);
    expect(noticeText()).not.toContain(`DescribeKey in ${other}`);
    const settled: World = action.before();
    action.settle(settled);

    step = 'retried';
    const before = calls('DescribeKey', gone).length;
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls('DescribeKey', gone).length).toBeGreaterThan(before));
    // The retry reads the key that was missing, which is there now, before the answer of the first round arrives.
    await retried[gone]?.resolve(describeIn(settled, gone));
    await late.resolve(describeIn(settled, other));
    expect(notice()).not.toBeNull();
    expect(noticeText()).toContain('Confirming the change…');
    expect(flashText()).not.toContain(confirmed);

    action.settle(held);
    await retried[other]?.resolve(describeIn(held, other));
    await waitFor(() => expect(flashText()).toContain(confirmed));
    expect(notice()).toBeNull();
    expect(calls(operation)).toHaveLength(1);
  });

  it.each([
    {
      kind: 'refusal',
      given: () => refusal('KMSInvalidStateException', 'Not in this state.'),
      said: 'Not in this state.',
    },
    {
      kind: 'access failure',
      given: () => refusal('AccessDeniedException', 'Not you.'),
      said: `${operation} was refused: Not you.`,
    },
    { kind: '501', given: () => refusal('NotImplemented', 'No.', 501), said: `501 Not Implemented for ${operation}` },
  ])('keeps the edits after a $kind and sends one request for two presses', async ({ kind, given, said }) => {
    const write = deferred();
    const held = action.before();
    held.replicas = [...held.replicas, HOME].filter((region) => name === CHANGE || region !== HOME);
    const { calls } = open(held, (sent) => (sent.operation === operation ? write.promise : undefined));
    await openPanel();
    await openDialog(name);
    await choose(CAPE);
    if (name === CREATE) enter('Description - optional', 'Cape copy');
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    const button = submitButton(name);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(calls(operation)).toHaveLength(1));

    await write.resolve(given());

    await waitFor(() => expect(dialogText()).toContain(said));
    expect(choices().findTrigger().getElement()).toHaveTextContent(CAPE);
    if (name === CREATE) expect(dialogField('Description - optional')).toHaveValue('Cape copy');
    expect(notice()).toBeNull();
    // Only a 501 makes the same choices unavailable, and only those.
    expect(isUsable(submitButton(name))).toBe(kind !== '501');
    await choose(HOME);
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    expect(calls(operation)).toHaveLength(1);
  });

  it.each([
    { order: 'the source first', regions: [WEST, CAPE] },
    { order: 'the other key first', regions: [CAPE, WEST] },
  ])('says it was requested, then confirms the settled pair with $order', async ({ regions }) => {
    const reads: Record<string, ReturnType<typeof deferred>[]> = { [WEST]: [], [CAPE]: [] };
    let holding = false;
    const page = await request(
      action,
      (sent) => {
        if (sent.operation === operation) holding = true;
        if (!holding || sent.operation !== 'DescribeKey') return undefined;
        const read = deferred();
        reads[sent.region]?.push(read);
        return read.promise;
      },
      true,
    );
    const { held, calls } = page;
    expect(calls(operation)).toEqual([{ operation, region: WEST, input }]);
    expect(flashText()).not.toContain(confirmed);
    const lists = [WEST, CAPE].map((region) => calls('ListKeys', region).length);
    /** Answers every read asked so far, one Region after the other. */
    const answerAll = async () => {
      for (const region of regions) {
        for (const read of reads[region]?.splice(0) ?? []) await read.resolve(describeIn(held, region));
      }
    };

    await waitFor(() => expect([reads[WEST]?.length, reads[CAPE]?.length]).toEqual([1, expect.any(Number)]));
    await waitFor(() => expect(reads[CAPE]?.length).toBeGreaterThan(0));
    await answerAll();
    await waitFor(() => expect(noticeText()).toContain(action.observed));
    expect(flashText()).not.toContain(confirmed);
    expect(isUsable(pageButton(CREATE))).toBe(false);

    action.settle(held);
    await waitFor(() => expect(Math.min(reads[WEST]?.length ?? 0, reads[CAPE]?.length ?? 0)).toBeGreaterThan(0));
    await answerAll();
    holding = false;
    await waitFor(() => expect(flashText()).toContain(confirmed));
    await answerAll();

    expect(notice()).toBeNull();
    await waitFor(() =>
      expect(rows().map(([, role, state]) => [role, state])).toEqual([
        ['Primary', 'Enabled'],
        ['Replica', 'Enabled'],
      ]),
    );
    await waitFor(() => {
      expect(calls('ListKeys', WEST).length).toBeGreaterThan(lists[0] ?? 0);
      expect(calls('ListKeys', CAPE).length).toBeGreaterThan(lists[1] ?? 0);
    });
    expect(calls(operation)).toHaveLength(1);
    expect(page.address()).toBe(keyPath(KEY, WEST));
  });

  it('leaves an unsettled change pending after its rounds and reads it again on Refresh', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { held, calls } = await request(action);
    for (let round = 0; round < READBACK.rounds; round += 1) {
      await act(() => vi.advanceTimersByTimeAsync(READBACK.intervalMs));
    }
    await waitFor(() => expect(noticeText()).toContain(PENDING));
    expect(noticeText()).toContain(requested);
    expect(noticeText()).toContain(action.observed);
    expect(flashText()).not.toContain(confirmed);
    const reads = calls('DescribeKey', WEST).length;
    await act(() => vi.advanceTimersByTimeAsync(READBACK.intervalMs * 4));
    expect(calls('DescribeKey', WEST)).toHaveLength(reads);

    action.settle(held);
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(flashText()).toContain(confirmed));
    expect(notice()).toBeNull();
    expect(calls(operation)).toHaveLength(1);
  });

  it.each([
    {
      what: 'the viewed key is missing',
      region: WEST,
      given: missing,
      said: `DescribeKey in ${WEST}: the key was not found`,
    },
    {
      what: 'the other key is missing',
      region: CAPE,
      given: missing,
      said: `DescribeKey in ${CAPE}: the key was not found`,
    },
    {
      what: 'the other key cannot be read',
      region: CAPE,
      given: () => refusal('KMSInternalException', 'Later.'),
      said: `DescribeKey in ${CAPE}`,
    },
  ])('keeps the request and a warning while $what, and recovers with reads alone', async ({ region, given, said }) => {
    let accepted = false;
    let failing = true;
    const { held, calls } = await request(action, (sent) => {
      if (sent.operation === operation) accepted = true;
      return accepted && failing && sent.operation === 'DescribeKey' && sent.region === region ? given() : undefined;
    });
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(requested);
    expect(noticeText()).toContain(said);
    if (region === WEST) await waitFor(() => expect(text()).toContain('Key not found'));
    const retry = () => within(notice() as HTMLElement).getByRole('button', { name: 'Retry' });

    // A failure that goes on is still no confirmation.
    const before = [WEST, CAPE].map((each) => calls('DescribeKey', each).length);
    fireEvent.click(retry());
    await waitFor(() => {
      expect(calls('DescribeKey', WEST).length).toBeGreaterThan(before[0] ?? 0);
      expect(calls('DescribeKey', CAPE).length).toBeGreaterThan(before[1] ?? 0);
    });
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));

    failing = false;
    fireEvent.click(retry());
    await waitFor(() => expect(noticeText()).toContain(action.observed));
    expect(flashText()).not.toContain(confirmed);
    action.settle(held);
    await waitFor(() => expect(flashText()).toContain(confirmed));
    expect(notice()).toBeNull();
    expect(text()).not.toContain('Key not found');
    await openPanel();
    expect(calls(operation)).toHaveLength(1);
  });

  it('shows nothing of the change on the page of another key', async () => {
    const late = deferred();
    let holding = false;
    const page = await request(action, (sent) => {
      if (sent.operation === operation) holding = true;
      return holding && sent.operation === 'DescribeKey' && sent.region === WEST ? late.promise : undefined;
    });
    action.settle(page.held);
    await page.go(keyPath(KEY, CAPE));
    await waitFor(() => expect(text()).toContain(`Key in ${CAPE}`));
    await late.resolve(describeIn(page.held, WEST));

    expect(notice()).toBeNull();
    expect(flashText()).not.toContain(confirmed);
    expect(text()).toContain(`Key in ${CAPE}`);
    expect(page.calls(operation)).toHaveLength(1);
  });
});

const STAGE = 'Stage replica material';
const RECONNECT = 'Reconnect to the emulator to use this action.';
const refuse = () => refusal('KMSInternalException', 'Later.');

/** The dialog that stages the primary's next version, opened while the replica cannot be read unless it `reads`. */
async function stage({ reads = false } = {}) {
  const external = { Origin: 'EXTERNAL', CurrentKeyMaterialId: 'material-one' };
  const held = world([WEST], { [HOME]: external, [WEST]: external }, HOME);
  const next: { answer?: () => unknown } = {};
  const material = (KeyMaterialId: string, KeyMaterialState: string) => ({
    KeyMaterialId,
    KeyMaterialState,
    ImportState: 'IMPORTED',
  });
  const page = open(held, ({ operation, region }) => {
    if (operation === 'DescribeKey' && region === WEST) return next.answer?.();
    if (operation !== 'ListKeyRotations') return undefined;
    const current = material('material-one', 'CURRENT');
    return {
      Rotations: region === HOME ? [current, material('material-two', 'PENDING_ROTATION')] : [current],
      Truncated: false,
    };
  });
  await waitFor(() => expect(isUsable(pageButton(STAGE))).toBe(true));
  if (!reads) next.answer = refuse;
  fireEvent.click(pageButton(STAGE));
  await waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
  if (reads) await waitFor(() => expect(form(STAGE)).toHaveTextContent('material-two'));
  else await waitFor(() => expect(retries()).toHaveLength(1));
  return { ...page, held, next };
}

describe('the focus of a Retry while the connection is lost', () => {
  it.each(ACTIONS)('waits on the reason in "$name" and resumes on the form after reconnection', async (action) => {
    const { name } = action;
    const held: World = action.before();
    let given: (() => unknown) | undefined;
    const page = open(held, (sent) =>
      sent.operation === 'DescribeKey' && sent.region === WEST ? given?.() : undefined,
    );
    await openPanel();
    await waitFor(() => expect(isUsable(pageButton(name))).toBe(true));
    given = refuse;
    await openDialog(name);
    await waitFor(() => expect(retries()).toHaveLength(1));

    const again = deferred();
    given = () => again.promise;
    pressRetry();
    await waitFor(() => expect(retries()).toHaveLength(0));
    expectFocusOnStatus(name);
    await page.loseConnection();
    await again.resolve(refuse());
    await waitFor(() => expect(retries()).toHaveLength(1));
    // The focus is on what failed, and the next Tab is in it.
    expectFocusOnStatus(name);
    expect(status(name)).toHaveTextContent('is not answering');
    expect(status(name)).toContainElement(retries()[0] as HTMLElement);

    const last = deferred();
    given = () => last.promise;
    pressRetry();
    await waitFor(() => expect(status(name)).toHaveTextContent('Reading the key again…'));
    const reveal = vi.fn();
    status(name).scrollIntoView = reveal;
    await last.resolve(describeIn(held, WEST));
    await waitFor(() => expect(status(name)).toHaveTextContent(RECONNECT));
    expectFocusOnStatus(name);
    // The answer can bring fields above it.
    expect(reveal).toHaveBeenCalled();
    await page.reconnect();
    await waitFor(() => expect(form(name)).toHaveFocus());
    expectFocusOnForm(name);
    await escape();
  });

  it('never resumes on a form whose reads were turned off, and does once they have answered', async () => {
    const { next, loseConnection, reconnect } = await stage();
    const again = deferred();
    next.answer = () => again.promise;
    pressRetry();
    await waitFor(() => expect(retries()).toHaveLength(0));
    await loseConnection();
    await again.resolve(refuse());
    await waitFor(() => expect(status(STAGE)).toHaveTextContent(RECONNECT));
    expect(form(STAGE)).toHaveTextContent('');
    expect(form(STAGE)).not.toHaveAttribute('tabindex');
    expectFocusOnStatus(STAGE);

    // The connection alone is no recovery: its new read goes on, fails and has a Retry of its own.
    const reread = deferred();
    // The page reads the key again too, and each reader takes an answer of its own.
    next.answer = () => reread.promise.then(refuse);
    await reconnect();
    await waitFor(() => expect(status(STAGE)).toHaveTextContent('Reading the key again…'));
    expectFocusOnStatus(STAGE);
    await reread.resolve(undefined);
    await waitFor(() => expect(status(STAGE)).toHaveTextContent('KMSInternalException: Later.'));
    expectFocusOnStatus(STAGE);

    delete next.answer;
    pressRetry();
    await waitFor(() => expect(form(STAGE)).toHaveFocus());
    expectFocusOnForm(STAGE);
    expect(form(STAGE)).toHaveTextContent('material-two');
    await escape();
  });

  it('resumes by itself when the read that a reconnection starts answers', async () => {
    const { next, loseConnection, reconnect } = await stage();
    // The Retry that has the focus goes with the connection, without a press.
    const [button] = retries();
    act(() => button?.focus());
    await loseConnection();
    await waitFor(() => expect(status(STAGE)).toHaveTextContent(RECONNECT));
    expectFocusOnStatus(STAGE);
    delete next.answer;
    await reconnect();
    await waitFor(() => expect(form(STAGE)).toHaveFocus());
    expectFocusOnForm(STAGE);
  });

  it('resumes at the start of the dialog, with the ring clear of the fields by a spacing token', async () => {
    const { next } = await stage();
    const scroller = form(STAGE).closest('[role="dialog"]') as HTMLElement;
    scroller.scrollTop = 300;
    delete next.answer;
    pressRetry();
    await waitFor(() => expect(form(STAGE)).toHaveFocus());
    expectFocusOnForm(STAGE);
    expect(scroller.scrollTop).toBe(0);
    expect(form(STAGE).style.outlineOffset).toMatch(/^var\(--space-/);
  });

  it('leaves the focus where it was moved while the connection was lost', async () => {
    const { next, loseConnection, reconnect } = await stage();
    act(() => retries()[0]?.focus());
    await loseConnection();
    await waitFor(() => expect(status(STAGE)).toHaveFocus());
    act(() => submitButton('Cancel').focus());
    expect(status(STAGE).style.outlineStyle).toBe('');
    delete next.answer;
    await reconnect();
    await waitFor(() => expect(form(STAGE)).toHaveTextContent('material-two'));
    expect(submitButton('Cancel')).toHaveFocus();
  });

  it('stays on the reason when the answer leaves the form without fields', async () => {
    const { held, next } = await stage();
    held.extra[WEST] = { ...held.extra[WEST], KeyState: 'Disabled' };
    delete next.answer;
    pressRetry();
    await waitFor(() => expect(status(STAGE)).toHaveTextContent('What this replica takes has changed.'));
    expect(form(STAGE)).toHaveTextContent('');
    expectFocusOnStatus(STAGE);
    await escape();
  });

  it('shows no focus for a press on the text of the status', async () => {
    await stage();
    act(() => status(STAGE).focus());
    expect(status(STAGE).style.outlineStyle).toBe('');
  });
});

describe('the submit while the connection is lost', () => {
  const INSTRUCTION = 'Not connected. Reconnect to submit.';
  /** The instruction of the footer, not what describes the submit. */
  const instruction = () =>
    within(dialog().getElement())
      .queryAllByText(INSTRUCTION)
      .find((each) => !each.closest('button, [role="tooltip"]'));

  /** The submit keeps the focus, and neither a press nor a key sends anything. */
  function expectHeldBack(name: string) {
    const button = submitButton(name);
    expect(button).toHaveFocus();
    expect(isUsable(button)).toBe(false);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: 'Enter', keyCode: 13 });
    expect(button).toHaveFocus();
  }

  /** Opens the dialog, makes its choice and puts the focus on its submit. */
  async function ready(action: (typeof ACTIONS)[number]) {
    const page = open(action.before());
    await openPanel();
    await openDialog(action.name);
    await choose(CAPE);
    await waitFor(() => expect(isUsable(submitButton(action.name))).toBe(true));
    act(() => submitButton(action.name).focus());
    return page;
  }

  it.each(ACTIONS)('keeps the focus on the submit of "$name" and sends only after reconnection', async (action) => {
    const { name, operation } = action;
    const page = await ready(action);
    await page.loseConnection();
    await waitFor(() => expect(instruction()).toBeVisible());
    expectHeldBack(name);
    expect(submitButton(name)).toHaveAccessibleDescription(INSTRUCTION);
    expect(status(name)).toHaveTextContent(RECONNECT);
    expect(page.calls(operation)).toHaveLength(0);

    await page.reconnect();
    await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
    expect(instruction()).toBeUndefined();
    expect(submitButton(name)).toHaveFocus();
    expect(page.calls(operation)).toHaveLength(0);
    fireEvent.click(submitButton(name));
    await waitFor(() => expect(page.calls(operation)).toHaveLength(1));
  });

  it.each(ACTIONS)('closes "$name" on Escape from the submit while disconnected', async (action) => {
    const page = await ready(action);
    await page.loseConnection();
    await waitFor(() => expect(instruction()).toBeVisible());
    expect(submitButton(action.name)).toHaveFocus();
    await escape();
    expect(page.calls(action.operation)).toHaveLength(0);
  });

  it('keeps the focus on the submit over the read that a reconnection starts, and over its failure', async () => {
    const { calls, next, loseConnection, reconnect } = await stage({ reads: true });
    await waitFor(() => expect(isUsable(submitButton(STAGE))).toBe(true));
    act(() => submitButton(STAGE).focus());
    await loseConnection();
    await waitFor(() => expect(instruction()).toBeVisible());
    expectHeldBack(STAGE);

    const reread = deferred();
    next.answer = () => reread.promise.then(refuse);
    await reconnect();
    await waitFor(() => expect(status(STAGE)).toHaveTextContent('Reading the key again…'));
    expect(instruction()).toBeUndefined();
    expectHeldBack(STAGE);
    await reread.resolve(undefined);
    await waitFor(() => expect(retries()).toHaveLength(1));
    expectHeldBack(STAGE);

    // The Retry that is pressed resumes on the form, as without a lost connection.
    delete next.answer;
    pressRetry();
    await waitFor(() => expect(form(STAGE)).toHaveFocus());
    expectFocusOnForm(STAGE);
    expect(isUsable(submitButton(STAGE))).toBe(true);
    expect(calls('ImportKeyMaterial')).toHaveLength(0);
    await escape();
  });

  it('says why in the footer and leaves the field in use alone', async () => {
    const { loseConnection, reconnect } = await stage({ reads: true });
    const field = within(form(STAGE)).getByRole('textbox', { name: 'Material description - optional' });
    act(() => field.focus());
    fireEvent.change(field, { target: { value: 'second' } });
    const reveal = vi.fn();
    for (const each of [field, form(STAGE), status(STAGE)]) each.scrollIntoView = reveal;

    await loseConnection();
    await waitFor(() => expect(instruction()).toBeVisible());
    expect(dialog().findFooter()?.getElement()).toContainElement(instruction() as HTMLElement);
    // The status alone announces it.
    expect(instruction()?.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(liveRegion()).toHaveTextContent(RECONNECT);
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'second version' } });

    await reconnect();
    await waitFor(() => expect(isUsable(submitButton(STAGE))).toBe(true));
    expect(instruction()).toBeUndefined();
    expect(field).toHaveFocus();
    expect(field).toHaveValue('second version');
    expect(reveal).not.toHaveBeenCalled();
    await escape();
  });
});

describe('confirming a relationship', () => {
  it('takes a replica that waits for its own import as created', async () => {
    const action = ACTIONS[0];
    const external = { Origin: 'EXTERNAL' };
    const { held, calls } = await request({
      ...action,
      before: () => world([], { [WEST]: external }),
      accept: (current: World) =>
        Object.assign(current, world([CAPE], { [WEST]: external, [CAPE]: { ...external, KeyState: 'Creating' } })),
    } as unknown as Action);
    await waitFor(() => expect(noticeText()).toContain(action.observed));
    held.extra = { [WEST]: external, [CAPE]: { ...external, KeyState: 'PendingImport' } };
    await waitFor(() => expect(flashText()).toContain(action.confirmed));
    await waitFor(() => expect(rows()[1]?.[2]).toBe('PendingImport'));
    expect(calls('ReplicateKey')).toHaveLength(1);
  });

  it('waits while only one of the two names the other or both keep their old roles', async () => {
    const action = ACTIONS[1];
    let destination: Metadata | undefined;
    const { held } = await request(action, (sent) =>
      sent.operation === 'DescribeKey' && sent.region === CAPE && destination !== undefined
        ? related(CAPE, WEST, [CAPE], destination)
        : undefined,
    );
    // Both Enabled with the roles of before.
    held.extra = {};
    destination = {};
    await waitFor(() => expect(noticeText()).not.toContain('is Updating.'));
    // The former primary already names the new one, which does not know yet.
    action.settle(held);
    await waitFor(() => expect(text()).toContain('REPLICA'));
    expect(notice()).not.toBeNull();
    expect(flashText()).not.toContain(action.confirmed);
    destination = undefined;
    await waitFor(() => expect(flashText()).toContain(action.confirmed));
  });

  it('reads the other related keys again after a change of the primary', async () => {
    const action = ACTIONS[1];
    const { held, calls } = await request({
      ...action,
      before: () => world([CAPE, HOME]),
      accept: (current: World) => Object.assign(current, { extra: { [HOME]: { KeyState: 'Disabled' } } }),
    } as unknown as Action);
    const before = calls('DescribeKey', HOME).length;
    Object.assign(held, world([WEST, HOME], { [HOME]: { KeyState: 'Disabled' } }, CAPE));
    await waitFor(() => expect(flashText()).toContain(action.confirmed));
    await waitFor(() => expect(rows().find(([region]) => region?.startsWith(HOME))?.[2]).toBe('Disabled'));
    expect(calls('DescribeKey', HOME).length).toBeGreaterThan(before);
  });
});
