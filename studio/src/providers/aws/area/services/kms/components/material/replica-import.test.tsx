import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AwsArea from '../../../../index';
import { keyPath } from '../../paths';

// Material of an Enabled symmetric replica in WEST, whose primary is in EAST unless a case moves it. Both keys are held
// here by Region, so what a request of one Region changes shows only there.

const WEST = 'us-west-2';
const EAST = 'us-east-1';
const CAPE = 'af-south-1';
const KEY = 'mrk-1234abcd12ab34cd56ef1234567890ab';
const OTHER_KEY = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const M1 = 'material-one';
const M2 = 'material-two';
const M3 = 'material-three';
const M9 = 'material-nine';
const STAGE = 'Stage replica material';
const SYNC = 'Sync replica material';
const IMPORT = 'Import key material';
const ACTIONS = [STAGE, SYNC, IMPORT];
const REQUESTED = 'Import requested.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';
const NOT_PENDING = 'Could not verify the selected material as pending on this replica.';
const NOT_SYNCED = 'Could not verify that this replica uses the current material of its primary.';
const NO_TARGET = 'No unique material target available.';
const DIFFERS = 'Differs from the primary';
const HOLD =
  'These import choices stay unavailable, for other files too, until you leave this key page and open it again.';
const NOT_IMPLEMENTED = 'ImportKeyMaterial — Not implemented by the emulator';
const CHANGED = 'What this replica takes has changed.';
const AGAIN = 'Select both files again to retry.';
const TOKEN = 'throwaway-import-token';
const WRAPPED = 'throwaway-wrapped-material';
const UPSTREAM = 'upstream-words';
const PAGE = createWrapper(document.body);
let nextPort = 9620;

type Row = Record<string, unknown>;
interface Sent {
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;
interface Regional {
  metadata: Row;
  materials: Row[];
}
interface World {
  primary: string;
  keys: Record<string, Regional>;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const missing = () => refusal('NotFoundException', 'No such key.');
const regionsAnswer = () =>
  new Response(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo>${[EAST, WEST, CAPE].map((name) => `<item><regionName>${name}</regionName><optInStatus>opted-in</optInStatus></item>`).join('')}</regionInfo></DescribeRegionsResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

const row = (id: string | undefined, state: string, extra: Row = {}): Row => ({
  ...(id === undefined ? {} : { KeyMaterialId: id }),
  KeyMaterialState: state,
  ImportState: 'IMPORTED',
  ...extra,
});
const current = (id: string) => row(id, 'CURRENT');
const pending = (id: string) => row(id, 'PENDING_ROTATION');
const older = (id: string) => row(id, 'NON_CURRENT');
/** A key that uses the version `id`, with its records. */
const using = (id: string | undefined, materials: Row[], metadata: Row = {}): Regional => ({
  metadata: { CurrentKeyMaterialId: id, ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE', ...metadata },
  materials,
});
const pair = (replica: Regional, primary: Regional): World => ({
  primary: EAST,
  keys: { [WEST]: replica, [EAST]: primary },
});
const both = () => pair(using(M1, [current(M1)]), using(M1, [current(M1)]));
const nextPending = (local: Row[] = []) =>
  pair(using(M1, [current(M1), ...local]), using(M1, [current(M1), pending(M2)]));
const behind = (local: Row[] = []) =>
  pair(using(M1, [current(M1), ...local]), using(M2, [older(M1), current(M2), pending(M3)]));

function regionalOf(held: World, region: string): Regional {
  const found = held.keys[region];
  if (!found) throw new Error(`No key in ${region}`);
  return found;
}
const arn = (region: string, keyId = KEY) => `arn:aws:kms:${region}:000000000000:key/${keyId}`;
const named = (region: string) => ({ Arn: arn(region), Region: region });

const described = (held: World, region: string, keyId: string) => ({
  KeyMetadata: {
    KeyId: keyId,
    Arn: arn(region, keyId),
    KeyManager: 'CUSTOMER',
    KeyState: 'Enabled',
    KeySpec: 'SYMMETRIC_DEFAULT',
    KeyUsage: 'ENCRYPT_DECRYPT',
    Origin: 'EXTERNAL',
    Description: `Key ${keyId}`,
    CreationDate: 1_795_000_000,
    MultiRegion: true,
    MultiRegionConfiguration: {
      MultiRegionKeyType: region === held.primary ? 'PRIMARY' : 'REPLICA',
      PrimaryKey: named(held.primary),
      ReplicaKeys: Object.keys(held.keys)
        .filter((each) => each !== held.primary)
        .map(named),
    },
    ...held.keys[region]?.metadata,
  },
});

const isRecords = ({ operation, input }: Sent) => operation === 'ListKeyRotations' && 'IncludeKeyMaterial' in input;

function heldAnswer(held: World, sent: Sent): unknown {
  const { region, operation, input } = sent;
  switch (operation) {
    case 'DescribeRegions':
      return regionsAnswer();
    case 'DescribeKey':
      return held.keys[region] === undefined ? missing() : described(held, region, String(input.KeyId));
    case 'ListKeyRotations': {
      if (!isRecords(sent)) return { Rotations: [], Truncated: false };
      const { materials } = regionalOf(held, region);
      const start = Number(String(input.Marker ?? 'after-0').replace('after-', ''));
      const end = start + Number(input.Limit);
      const more = end < materials.length;
      return {
        Rotations: materials.slice(start, end),
        Truncated: more,
        ...(more ? { NextMarker: `after-${String(end)}` } : {}),
      };
    }
    case 'ListKeys':
      return { Keys: [], Truncated: false };
    default:
      return {};
  }
}

function open(held: World, answer: Answer = () => undefined) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9332, endpoint: 'https://127.0.0.1:9332' };
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (target: RequestInfo | URL, init?: RequestInit) => {
    const request = target instanceof Request ? target : new Request(target, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return json({ token: 'test-session' });
    const [, region = ''] = /Credential=[^/]+\/\d{8}\/([^/]+)\//.exec(request.headers.get('authorization') ?? '') ?? [];
    const body = await request.text();
    const named = request.headers.get('x-amz-target')?.split('.').at(-1);
    const call: Sent = {
      region,
      operation: named ?? new URLSearchParams(body).get('Action') ?? '',
      input: named === undefined ? {} : (JSON.parse(body) as Record<string, unknown>),
    };
    sent.push(call);
    const given = (await answer(call)) ?? heldAnswer(held, call);
    if (given instanceof Error) throw given;
    return given instanceof Response ? given : json(given);
  });
  function Frame() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const latest = pathname === visit.pathname ? visit : { pathname, count: visit.count + 1 };
    if (latest !== visit) setVisit(latest);
    return (
      <>
        <AwsArea
          headerSelector="#top-bar"
          connection={{ engineOrigin, result: { kind: 'connected', checkedAt: 0, emulator } }}
          routeChanges={latest.count}
          onPageTitle={() => undefined}
          onContentTarget={() => undefined}
        />
      </>
    );
  }
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } },
  });
  const router = createMemoryRouter([{ path: '/aws/*', Component: Frame }], { initialEntries: [keyPath(KEY, WEST)] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const calls = (operation: string) => sent.filter((call) => call.operation === operation);
  return {
    held,
    client,
    router,
    calls,
    imports: () => calls('ImportKeyMaterial'),
    /** The reads that decide: each regional description and each inventory read from its first page. */
    reads: () => sent.filter((call) => readOf(call) !== undefined).length,
    go: (to: string) => act(() => router.navigate(to)),
  };
}

function deferred() {
  let resolve!: (answer: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve: (answer?: unknown) => act(async () => resolve(answer)) };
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

const inDialog = () => within(dialog().getElement());
const text = () => content().getElement().textContent ?? '';
const flashText = () => content().findFlashbar()?.getElement().textContent ?? '';
const dialogText = () => dialog().getElement().textContent ?? '';
const notice = () => screen.queryByRole('group', { name: 'Requested change' });
const noticeText = () => notice()?.textContent ?? '';
const isUsable = (button: HTMLElement) =>
  !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true';
const pageButton = (name: string) => within(content().getElement()).getByRole('button', { name });
const submitButton = (name: string) => inDialog().getByRole('button', { name });
const field = (name: string) => inDialog().getByRole<HTMLInputElement>('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const DESCRIPTION = 'Material description - optional';

/** The option of the expiration that holds `value`. */
function expiration(value: 'never' | 'expires') {
  const input = dialog().findContent().findRadioGroup()?.findInputByValue(value);
  if (!input) throw new Error(`No expiration option ${value}`);
  return input.getElement();
}

const panel = () => {
  const container = content()
    .findAllContainers()
    .find((each) => each.findHeader()?.getElement().textContent?.includes('Material from the primary'));
  return container?.getElement().textContent ?? '';
};
const materialNotice = () => screen.queryByRole('group', { name: 'Requested material' });
/** The replica's records as the notice lists them. */
const listed = () => {
  const list = screen.queryByRole('list', { name: 'Material records: This replica' });
  return list === null ? [] : [...list.children].map((item) => item.textContent);
};

function status() {
  const item = content()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((each) => each.findLabel()?.getElement().textContent === 'Status');
  return item?.findValue()?.getElement().textContent;
}

const materialIds = () => {
  const table = content()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.getElement().textContent?.includes('Key material'));
  return (table?.findRows() ?? []).map((_, index) => table?.findBodyCell(index + 1, 1)?.getElement().textContent);
};

/** The import actions the page shows, and which of them can be used. */
function actions() {
  const shown = (name: string) => within(content().getElement()).queryByRole('button', { name });
  return ACTIONS.flatMap((name) => {
    const button = shown(name);
    return button === null ? [] : [`${name}${isUsable(button) ? '' : ' (unavailable)'}`];
  });
}
const offers = (name: string) => waitFor(() => expect(actions()).toEqual([name]));

async function openDialog(name: string) {
  await offers(name);
  fireEvent.click(pageButton(name));
  await waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
  await waitFor(() => expect(inDialog().getByRole('radio', { name: /Does not expire/ })).toBeVisible());
  await settled();
}
const settled = () => waitFor(() => expect(dialogText()).not.toContain('Reading the key again…'));

const fileFields = () => {
  const [importToken, wrappedMaterial] = dialog().findContent().findAllFileUploads();
  if (!importToken || !wrappedMaterial) throw new Error('Missing file fields');
  return { importToken, wrappedMaterial };
};
type FileField = keyof ReturnType<typeof fileFields>;

function chooseFile(name: FileField, body: string) {
  const input = fileFields()[name].findNativeInput().getElement();
  Object.defineProperty(input, 'files', { value: [new File([body], `${name}.bin`)], configurable: true });
  fireEvent.change(input);
}

function chooseFiles() {
  chooseFile('importToken', TOKEN);
  chooseFile('wrappedMaterial', WRAPPED);
}

const chosenFiles = () => Object.values(fileFields()).flatMap((each) => each.findFileTokens()).length;

async function submit(name: string) {
  await waitFor(() => expect(isUsable(submitButton(name))).toBe(true));
  fireEvent.click(submitButton(name));
}

/** Which of the four deciding reads a request is, `undefined` for any other. */
function readOf(sent: Sent): string | undefined {
  if (sent.operation === 'DescribeKey') return `key ${sent.region}`;
  return isRecords(sent) && !('Marker' in sent.input) ? `records ${sent.region}` : undefined;
}
const FOUR = [`key ${WEST}`, `key ${EAST}`, `records ${WEST}`, `records ${EAST}`];

const PACKAGE = { ImportToken: btoa(TOKEN), EncryptedKeyMaterial: btoa(WRAPPED) };
const ECHO = `${UPSTREAM} ${TOKEN} ${WRAPPED} ${PACKAGE.ImportToken} ${PACKAGE.EncryptedKeyMaterial}`;
const logged: unknown[][] = [];

/** Every secret or upstream word found where Studio shows, stores or logs something. */
function leaks({ client, router }: Pick<ReturnType<typeof open>, 'client' | 'router'>) {
  const values = [...document.querySelectorAll<HTMLInputElement>('input, textarea')].map(({ value }) => value);
  const queries = client.getQueryCache().getAll();
  const places = {
    page: document.documentElement.outerHTML + values.join(' '),
    address: JSON.stringify(router.state.location) + window.location.href,
    storage: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    queries: JSON.stringify(queries.map(({ queryKey, state }) => [queryKey, state.data, String(state.error)])),
    mutations: JSON.stringify(client.getMutationCache().getAll()),
    log: logged.flat().map(String).join(' '),
  };
  const secrets = [TOKEN, WRAPPED, PACKAGE.ImportToken, PACKAGE.EncryptedKeyMaterial, UPSTREAM];
  return Object.entries(places).flatMap(([place, held]) =>
    secrets.filter((secret) => held.includes(secret)).map((secret) => `${secret} in ${place}`),
  );
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  logged.length = 0;
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...given: unknown[]) => void logged.push(given));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('what the primary selects', () => {
  it.each([
    {
      what: 'the next version of an aligned primary',
      held: nextPending(),
      action: STAGE,
      id: M2,
      state: 'PENDING_ROTATION',
    },
    { what: 'the current version before the next one', held: behind(), action: STAGE, id: M2, state: 'CURRENT' },
    {
      what: 'the current version that is pending here',
      held: behind([pending(M2)]),
      action: SYNC,
      id: M2,
      state: 'CURRENT',
    },
    { what: 'the version both use', held: both(), action: IMPORT, id: M1, state: 'CURRENT' },
  ])('is $what', async ({ held, action, id, state }) => {
    const { calls, imports } = open(held);
    await offers(action);
    expect(panel()).toContain(`Primary Region${EAST}`);
    expect(panel()).toContain(`Selected material ID${id}`);
    expect(panel()).toContain(`State in the primary${state}`);
    const before = [WEST, EAST].map((region) => calls('DescribeKey').filter((call) => call.region === region).length);
    await openDialog(action);
    expect(dialogText()).toContain(`Primary Region${EAST}`);
    expect(dialogText()).toContain(`Selected material ID${id}`);
    expect(dialogText()).toContain(`State in the primary${state}`);
    const after = [WEST, EAST].map((region) => calls('DescribeKey').filter((call) => call.region === region).length);
    expect(after.every((count, index) => count > (before[index] ?? 0))).toBe(true);
    expect(inDialog().queryByRole('radio', { name: /import|material/i })).toBeNull();
    expect(imports()).toHaveLength(0);
    expect(calls('RotateKeyOnDemand')).toHaveLength(0);
  });

  it('is waited for once its next version is pending here too', async () => {
    open(nextPending([pending(M2)]));
    await offers(`${STAGE} (unavailable)`);
    await waitFor(() => expect(pageButton(STAGE)).toHaveAccessibleDescription(`${M2} is already pending in ${WEST}.`));
    expect(panel()).toContain(`Rotate the primary in ${EAST}, then sync this replica.`);
    fireEvent.click(pageButton(STAGE));
    expect(PAGE.findModal()).toBeNull();
  });

  it('is the material both use while a synced version is listed twice', async () => {
    open(pair(using(M2, [current(M2), pending(M2)]), using(M2, [older(M1), current(M2)])));
    await offers(IMPORT);
    expect(materialIds()).toEqual([M2, M2]);
  });

  it('is read to the last page of both inventories', async () => {
    open(
      pair(
        using(M1, [older('a'), older('b'), older('c'), current(M1)]),
        using(M1, [older('a'), older('b'), older('c'), current(M1), pending(M2)]),
      ),
    );
    await offers(STAGE);
    expect(panel()).toContain(`Selected material ID${M2}`);
  });

  it.each<{ what: string; held: World }>([
    {
      what: 'only the replica has a pending version',
      held: pair(using(M1, [current(M1), pending(M9)]), using(M1, [current(M1)])),
    },
    {
      what: 'the primary has two pending versions',
      held: pair(using(M1, [current(M1)]), using(M1, [current(M1), pending(M2), pending(M3)])),
    },
    {
      what: 'a pending version of the primary has no ID',
      held: pair(using(M1, [current(M1)]), using(M1, [current(M1), row(undefined, 'PENDING_ROTATION')])),
    },
    {
      what: 'the primary is Disabled',
      held: pair(using(M1, [current(M1)]), using(M1, [current(M1), pending(M2)], { KeyState: 'Disabled' })),
    },
    {
      what: 'the primary is Updating',
      held: pair(using(M1, [current(M1)]), using(M1, [current(M1)], { KeyState: 'Updating' })),
    },
    {
      what: 'the primary returns no current ID',
      held: pair(using(M1, [current(M1)]), using(undefined, [pending(M2)])),
    },
    {
      what: 'the replica returns no current ID',
      held: pair(using(undefined, []), using(M1, [current(M1), pending(M2)])),
    },
    {
      what: 'the primary lists another current version',
      held: pair(using(M1, [current(M1)]), using(M2, [current(M1), current(M2)])),
    },
    { what: 'the primary lists no current version', held: pair(using(M1, [current(M1)]), using(M2, [older(M1)])) },
    {
      what: 'the named primary says it is a replica',
      held: pair(
        using(M1, [current(M1)]),
        using(M1, [current(M1)], {
          MultiRegionConfiguration: { MultiRegionKeyType: 'REPLICA', PrimaryKey: named(CAPE) },
        }),
      ),
    },
  ])('is nothing when $what', async ({ held }) => {
    const { imports } = open(held);
    await waitFor(() => expect(panel()).toContain(NO_TARGET));
    expect(actions()).toEqual([`${IMPORT} (unavailable)`]);
    fireEvent.click(pageButton(IMPORT));
    expect(PAGE.findModal()).toBeNull();
    expect(imports()).toHaveLength(0);
  });

  it.each([
    ...[`key ${EAST}`, `records ${WEST}`, `records ${EAST}`].map((read) => ({
      read,
      how: 'fails',
      given: () => refusal('KMSInternalException', 'Later.'),
    })),
    { read: `key ${EAST}`, how: 'finds no key', given: missing },
    { read: `records ${EAST}`, how: 'is not implemented', given: () => refusal('NotImplemented', 'No.', 501) },
    {
      read: `records ${EAST}`,
      how: 'goes on without a marker',
      given: () => json({ Rotations: [current(M1)], Truncated: true }),
    },
  ])('is unknown while the read "$read" $how, until Retry', async ({ read, given }) => {
    let failing = true;
    const { imports } = open(nextPending(), (sent) => (failing && readOf(sent) === read ? given() : undefined));
    const [kind, region] = read.split(' ');
    const said = `${kind === 'key' ? 'DescribeKey' : 'ListKeyRotations'} in ${String(region)}: `;
    await waitFor(() => expect(panel()).toContain(said));
    expect(actions()).toEqual([`${IMPORT} (unavailable)`]);
    expect(panel()).not.toContain('Selected material ID');
    failing = false;
    fireEvent.click(pageButton('Read both Regions again'));
    await offers(STAGE);
    expect(imports()).toHaveLength(0);
  });

  it('comes from the new primary once the role has moved', async () => {
    const held = nextPending();
    const { calls } = open(held);
    await offers(STAGE);
    held.keys[CAPE] = using(M1, [current(M1)]);
    held.primary = CAPE;
    fireEvent.click(pageButton('Refresh'));
    await offers(IMPORT);
    expect(panel()).toContain(`Primary Region${CAPE}`);
    expect(calls('DescribeKey').some(({ region }) => region === CAPE)).toBe(true);
  });

  it('is no matter of a replica of another kind or state', async () => {
    const { calls } = open(pair(using(undefined, [], { KeySpec: 'RSA_2048' }), using(undefined, [])));
    await offers(IMPORT);
    expect(panel()).toBe('');
    expect(calls('ListKeyRotations').filter(({ region }) => region === EAST)).toHaveLength(0);
  });
});

const NEVER = { ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE' };
const ASKED = { KeyId: KEY, ...PACKAGE, ...NEVER };
const FLOWS = [
  {
    action: STAGE,
    held: () => nextPending(),
    settle: (held: World) => regionalOf(held, WEST).materials.push(pending(M2)),
    input: { ...ASKED, ImportType: 'NEW_KEY_MATERIAL' },
    said: `${REQUESTED} Material ${M2} is pending on this replica.`,
    then: `${STAGE} (unavailable)`,
  },
  {
    action: SYNC,
    held: () => behind([pending(M2)]),
    settle: (held: World) => {
      held.keys[WEST] = using(M2, [older(M1), current(M2), pending(M2)]);
    },
    input: ASKED,
    said: `${REQUESTED} This replica and its primary now use material ${M2}.`,
    then: STAGE,
  },
  {
    action: IMPORT,
    held: both,
    settle: () => undefined,
    input: ASKED,
    said: `${REQUESTED} KMS returns the key as Enabled.`,
    then: IMPORT,
  },
];

/** Submits `action` for a key the emulator holds as `held`, which `settle` changes as the import is accepted. */
async function importInto(
  held: World,
  action: string,
  settle: (held: World) => unknown,
  answer: Answer = () => undefined,
) {
  const page = open(held, (sent) => {
    const given = answer(sent);
    if (given === undefined && sent.operation === 'ImportKeyMaterial') settle(held);
    return given;
  });
  await openDialog(action);
  chooseFiles();
  await submit(action);
  await waitFor(() => expect(page.imports()).toHaveLength(1));
  return page;
}

describe('the import', () => {
  it.each(FLOWS)('$action sends its package once, in the Region of the replica', async (flow) => {
    const write = deferred();
    const held = flow.held();
    const { calls, imports } = open(held, ({ operation }) => {
      if (operation !== 'ImportKeyMaterial') return undefined;
      return write.promise.then((given) => {
        flow.settle(held);
        return given;
      });
    });
    await openDialog(flow.action);
    chooseFiles();
    const button = submitButton(flow.action);
    await waitFor(() => expect(isUsable(button)).toBe(true));
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(chosenFiles()).toBe(0);
    fireEvent.click(submitButton(flow.action));
    await write.resolve({ KeyId: KEY });
    await waitFor(() => expect(flashText()).toContain(flow.said));
    expect(imports()).toEqual([{ region: WEST, operation: 'ImportKeyMaterial', input: flow.input }]);
    expect(materialNotice()).toBeNull();
    await offers(flow.then);
    expect(calls('RotateKeyOnDemand')).toHaveLength(0);
  });

  it.each(FLOWS)('$action says how to prepare the files and never breaks a Region', async ({ action, held }) => {
    open(held());
    await offers(action);
    const whole = (part: HTMLElement) =>
      [...part.querySelectorAll('p .aws-area-value-whole')].map((each) => each.textContent);
    const guidance = whole(content().getElement());
    expect(guidance).toContain(WEST);
    await openDialog(action);
    const inside = whole(dialog().getElement());
    expect(inside.slice(0, guidance.length)).toEqual(guidance);
    expect(inside).toContain('RSAES_PKCS1_V1_5');
    expect(dialogText()).toContain(`GetParametersForImport for this key in ${WEST}.`);
    expect(dialogText()).toContain('Wrapping algorithms that import');
    expect(inDialog().getByRole('button', { name: 'Copy Key ID' })).toBeVisible();
  });

  it.each(FLOWS)('$action has its fields before what to prepare, for the spec of the key alone', async (flow) => {
    open(flow.held());
    await openDialog(flow.action);
    const before = (first: Element, second: Element) =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const algorithms = inDialog().getByRole('button', { name: 'Wrapping algorithms that import' });
    const files = [...dialog().getElement().querySelectorAll('input[type=file]')];
    expect(files).toHaveLength(2);
    expect(files.every((each) => before(each, algorithms))).toBe(true);
    expect(before(algorithms, submitButton(flow.action))).toBe(true);
    expect(algorithms).toHaveAttribute('aria-expanded', 'false');
    expect(dialogText()).toContain('Symmetric key, 32 bytes');
    expect(dialogText()).not.toContain('RSA private key');
    expect(dialogText()).toContain('Never select an unwrapped key.');
  });

  it.each([
    { what: 'to stage', held: () => behind(), action: STAGE, differs: true },
    { what: 'to sync', held: () => behind([pending(M2)]), action: SYNC, differs: true },
    { what: 'the next version', held: () => nextPending(), action: STAGE, differs: false },
    { what: 'the same material', held: both, action: IMPORT, differs: false },
  ])('says whether the current material differs from the primary: $what', async ({ held, action, differs }) => {
    open(held());
    await offers(action);
    expect(panel().includes(DIFFERS)).toBe(differs);
    await openDialog(action);
    expect(dialogText().includes(DIFFERS)).toBe(differs);
  });

  it('stages with a description and offers none for a default import', async () => {
    const { imports } = open(nextPending());
    await openDialog(STAGE);
    enter(DESCRIPTION, 'Next, in west');
    chooseFiles();
    await submit(STAGE);
    expect(dialogText()).toContain('Up to 256 characters');
    expect(imports()).toHaveLength(0);
    enter(DESCRIPTION, 'Next in west');
    await submit(STAGE);
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(imports()[0]?.input).toEqual({
      ...ASKED,
      ImportType: 'NEW_KEY_MATERIAL',
      KeyMaterialDescription: 'Next in west',
    });
  });

  it.each(FLOWS.slice(1))('$action asks for no type, version or description', async ({ action, held }) => {
    open(held());
    await openDialog(action);
    expect(inDialog().queryByRole('textbox', { name: DESCRIPTION })).toBeNull();
    expect(inDialog().getAllByRole('radio')).toHaveLength(2);
    if (action === SYNC) {
      expect(dialogText()).toContain(`Use the current material from ${EAST} wrapped for ${WEST}.`);
    }
  });

  it('replaces another pending version only once both IDs are confirmed', async () => {
    const { imports } = open(nextPending([pending(M9)]));
    await openDialog(STAGE);
    chooseFiles();
    const replace = () => inDialog().getByRole('checkbox', { name: `Replace pending material ${M9} with ${M2}` });
    expect(isUsable(submitButton(STAGE))).toBe(false);
    fireEvent.click(submitButton(STAGE));
    expect(imports()).toHaveLength(0);
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(imports()).toHaveLength(0);

    await openDialog(STAGE);
    expect(chosenFiles()).toBe(0);
    expect(replace()).not.toBeChecked();
    fireEvent.click(replace());
    chooseFiles();
    await submit(STAGE);
    await waitFor(() => expect(imports()).toHaveLength(1));
  });
});

describe('a choice that changes outside', () => {
  const rotated = (held: World) => {
    held.keys[EAST] = using(M2, [older(M1), current(M2)]);
  };
  const displacing = (held: World) => {
    held.keys[EAST] = using(M1, [current(M1), pending(M3)]);
  };

  it.each([
    { what: 'the primary has staged another version', flow: FLOWS[0], change: displacing, then: STAGE },
    {
      what: 'the replica has it pending by now',
      flow: FLOWS[0],
      change: (held: World) => FLOWS[0]?.settle(held),
      then: `${STAGE} (unavailable)`,
    },
    { what: 'both keys were synced', flow: FLOWS[1], change: (held: World) => FLOWS[1]?.settle(held), then: STAGE },
    { what: 'the primary has a next version', flow: FLOWS[2], change: displacing, then: STAGE },
    { what: 'the primary was rotated', flow: FLOWS[2], change: rotated, then: STAGE },
    {
      what: 'the primary Region moved',
      flow: FLOWS[0],
      change: (held: World) => {
        held.keys[CAPE] = using(M1, [current(M1), pending(M2)]);
        held.primary = CAPE;
      },
      then: STAGE,
    },
  ])('withdraws an open dialog and its files when $what', async ({ flow, change, then }) => {
    if (!flow) throw new Error('Missing flow');
    const held = flow.held();
    const { imports } = open(held);
    await openDialog(flow.action);
    chooseFiles();
    await waitFor(() => expect(isUsable(submitButton(flow.action))).toBe(true));
    change(held);
    // Nothing on the page has said so yet: the read before the submission finds it.
    fireEvent.click(submitButton(flow.action));
    await waitFor(() => expect(dialogText()).toContain(CHANGED));
    await settled();
    expect(isUsable(submitButton(flow.action))).toBe(false);
    expect(dialog().findContent().findAllFileUploads()).toHaveLength(0);
    fireEvent.click(submitButton(flow.action));
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await offers(then);
    expect(imports()).toHaveLength(0);
  });

  it('withdraws the dialog on a refresh of the page too', async () => {
    const held = both();
    const { imports } = open(held);
    await openDialog(IMPORT);
    chooseFiles();
    displacing(held);
    fireEvent.click(pageButton('Refresh'));
    await waitFor(() => expect(dialogText()).toContain(CHANGED));
    expect(isUsable(submitButton(IMPORT))).toBe(false);
    expect(imports()).toHaveLength(0);
  });

  it('opens on what the primary selects at that moment', async () => {
    const held = nextPending();
    const { imports } = open(held);
    await offers(STAGE);
    displacing(held);
    await openDialog(STAGE);
    expect(dialogText()).toContain(`Selected material ID${M3}`);
    fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());

    held.keys[EAST] = using(M1, [current(M1)]);
    fireEvent.click(pageButton(STAGE));
    await waitFor(() => expect(dialogText()).toContain(CHANGED));
    expect(isUsable(submitButton(STAGE))).toBe(false);
    expect(imports()).toHaveLength(0);
  });

  it('asks again when another version would be displaced', async () => {
    const held = nextPending();
    const { imports } = open(held);
    await openDialog(STAGE);
    chooseFiles();
    await waitFor(() => expect(isUsable(submitButton(STAGE))).toBe(true));
    regionalOf(held, WEST).materials.push(pending(M9));
    fireEvent.click(submitButton(STAGE));
    await waitFor(() => expect(dialogText()).toContain(`Confirm the replacement of ${M9}.`));
    expect(imports()).toHaveLength(0);
    expect(isUsable(submitButton(STAGE))).toBe(false);
  });

  it('sends nothing when the pair cannot be read before the submission', async () => {
    let failing = false;
    const { imports } = open(both(), (sent) =>
      failing && readOf(sent) === `records ${EAST}` ? refusal('KMSInternalException', 'Later.') : undefined,
    );
    await openDialog(IMPORT);
    chooseFiles();
    await waitFor(() => expect(isUsable(submitButton(IMPORT))).toBe(true));
    failing = true;
    fireEvent.click(submitButton(IMPORT));
    await waitFor(() => expect(dialogText()).toContain('Later.'));
    expect(imports()).toHaveLength(0);
    failing = false;
    fireEvent.click(inDialog().getByRole('button', { name: 'Retry' }));
    await submit(IMPORT);
    await waitFor(() => expect(imports()).toHaveLength(1));
  });
});

describe('a refused import', () => {
  it.each(
    [
      {
        kind: 'an ordinary refusal',
        given: () => refusal('IncorrectKeyMaterialException', ECHO),
        said: 'ImportKeyMaterial failed. Check the files, key and Region.',
      },
      {
        kind: 'denied access',
        given: () => refusal('AccessDeniedException', ECHO),
        said: 'Access denied for ImportKeyMaterial.',
      },
      {
        kind: 'a silent emulator',
        given: () => refusal('EmulatorUnavailable', ECHO, 503),
        said: 'The emulator did not answer',
      },
      { kind: 'a silent engine', given: () => new TypeError(ECHO), said: 'The EmuForge engine at' },
    ].flatMap((refused) => FLOWS.map((flow) => ({ ...refused, flow, action: flow.action }))),
  )('says $kind of "$action" in fixed words and asks for fresh files', async ({ given, said, flow }) => {
    let refusing = true;
    const held = flow.held();
    const page = open(held, ({ operation }) => {
      if (operation !== 'ImportKeyMaterial') return undefined;
      if (refusing) return given();
      flow.settle(held);
      return undefined;
    });
    await openDialog(flow.action);
    if (flow.action === STAGE) enter(DESCRIPTION, 'Kept');
    chooseFiles();
    await submit(flow.action);
    await waitFor(() => expect(dialogText()).toContain(said));
    expect(dialogText()).toContain(AGAIN);
    expect(chosenFiles()).toBe(0);
    expect(leaks(page)).toEqual([]);
    if (flow.action === STAGE) expect(field(DESCRIPTION)).toHaveValue('Kept');
    await submit(flow.action);
    expect(dialogText()).toContain('Choose the import token file.');
    expect(page.imports()).toHaveLength(1);
    refusing = false;
    chooseFiles();
    await submit(flow.action);
    await waitFor(() => expect(flashText()).toContain(flow.said));
    expect(page.imports()).toHaveLength(2);
  });

  it.each(FLOWS)('leaves other choices of "$action" available after a 501', async ({ action, held }) => {
    const page = open(held(), ({ operation }) =>
      operation === 'ImportKeyMaterial' ? refusal('NotImplemented', ECHO, 501) : undefined,
    );
    await openDialog(action);
    chooseFiles();
    await submit(action);
    await waitFor(() => expect(dialogText()).toContain(`${NOT_IMPLEMENTED} for these choices.`));
    expect(dialogText()).toContain(HOLD);
    chooseFiles();
    expect(isUsable(submitButton(action))).toBe(false);
    const expires = expiration('expires');
    expect(inDialog().getByRole('radio', { name: /^Expires/ })).toBe(expires);
    fireEvent.click(expires);
    expect(expires).toBeChecked();
    expect(dialogText()).not.toContain(HOLD);
    expect(isUsable(submitButton(action))).toBe(true);
    expect(leaks(page)).toEqual([]);
    expect(page.imports()).toHaveLength(1);
  });

  it('says nothing of an answer that comes after the page was left', async () => {
    const write = deferred();
    const page = await importInto(
      nextPending(),
      STAGE,
      () => undefined,
      ({ operation }) => (operation === 'ImportKeyMaterial' ? write.promise : undefined),
    );
    await page.go(keyPath(OTHER_KEY, WEST));
    await waitFor(() => expect(text()).toContain(`Key ${OTHER_KEY}`));
    await write.resolve({ KeyId: KEY });
    expect(flashText()).toBe('');
    expect(notice()).toBeNull();
    expect(materialNotice()).toBeNull();
    expect(page.imports()).toHaveLength(1);
  });
});

/** Imports with every deciding read after the acceptance held back, to be answered in an order of the case's own. */
async function importWithHeldReads(flow: (typeof FLOWS)[number], settle: (held: World) => unknown = flow.settle) {
  const waiting = new Map<string, ReturnType<typeof deferred>[]>();
  let holding = false;
  const held = flow.held();
  const page = await importInto(held, flow.action, settle, (sent) => {
    if (sent.operation === 'ImportKeyMaterial') holding = true;
    const read = holding ? readOf(sent) : undefined;
    if (read === undefined) return undefined;
    const answer = deferred();
    waiting.set(read, [...(waiting.get(read) ?? []), answer]);
    return answer.promise.then((given) => given ?? heldAnswer(held, sent));
  });
  await waitFor(() => expect(noticeText()).toContain(REQUESTED));
  await waitFor(() => expect([...waiting.keys()].sort()).toEqual([...FOUR].sort()));
  return {
    ...page,
    held,
    release: async (read: string, given?: () => unknown) => {
      for (const answer of waiting.get(read)?.splice(0) ?? []) await answer.resolve(given?.());
    },
    letThrough: () => {
      holding = false;
    },
  };
}

describe('the reads after an accepted import', () => {
  it.each(
    FLOWS.flatMap((flow) =>
      [FOUR, [...FOUR].reverse(), [`key ${EAST}`, `records ${WEST}`, `key ${WEST}`, `records ${EAST}`]].map(
        (order) => ({
          flow,
          order,
          action: flow.action,
          first: order.join(', '),
        }),
      ),
    ),
  )('withhold every action after "$action" until all four answered: $first', async ({ flow, order }) => {
    const page = await importWithHeldReads(flow);
    for (const read of order.slice(0, -1)) {
      await page.release(read);
      expect(flashText()).toBe('');
      expect(actions().every((each) => each.endsWith('(unavailable)'))).toBe(true);
    }
    page.letThrough();
    await page.release(String(order.at(-1)));
    await waitFor(() => expect(flashText()).toContain(flow.said));
    await offers(flow.then);
    expect(notice()).toBeNull();
    expect(page.imports()).toHaveLength(1);
  });

  it('replace the default import with Stage when the primary staged a version meanwhile', async () => {
    const [, , reimport] = FLOWS;
    if (!reimport) throw new Error('Missing flow');
    const page = await importWithHeldReads(reimport, (held) => {
      held.keys[EAST] = using(M1, [current(M1), pending(M3)]);
    });
    for (const read of FOUR.slice(0, 3)) await page.release(read);
    expect(actions()).toEqual([`${IMPORT} (unavailable)`]);
    page.letThrough();
    await page.release(`records ${EAST}`);
    await offers(STAGE);
    expect(panel()).toContain(`Selected material ID${M3}`);
  });

  it.each([
    {
      what: 'another version was staged',
      action: STAGE,
      held: nextPending,
      settle: (held: World) => regionalOf(held, WEST).materials.push(pending(M9)),
      warning: NOT_PENDING,
      rows: [`${M1} CURRENT`, `${M9} PENDING_ROTATION`],
      then: STAGE,
    },
    {
      what: 'nothing is pending',
      action: STAGE,
      held: nextPending,
      settle: () => undefined,
      warning: NOT_PENDING,
      rows: [`${M1} CURRENT`],
      then: STAGE,
    },
    {
      what: 'the primary selects another version',
      action: STAGE,
      held: nextPending,
      settle: (held: World) => {
        regionalOf(held, WEST).materials.push(pending(M2));
        held.keys[EAST] = using(M3, [older(M1), current(M3)]);
      },
      warning: NOT_PENDING,
      rows: [`${M1} CURRENT`, `${M2} PENDING_ROTATION`],
      then: STAGE,
    },
    {
      what: 'another Region is the primary',
      action: STAGE,
      held: nextPending,
      settle: (held: World) => {
        regionalOf(held, WEST).materials.push(pending(M2));
        held.keys[CAPE] = using(M2, [older(M1), current(M2)]);
        held.primary = CAPE;
      },
      warning: NOT_PENDING,
      rows: [`${M1} CURRENT`, `${M2} PENDING_ROTATION`],
      then: SYNC,
    },
    {
      what: 'the current IDs still differ',
      action: SYNC,
      held: () => behind([pending(M2)]),
      settle: () => undefined,
      warning: NOT_SYNCED,
      rows: [`${M1} CURRENT`, `${M2} PENDING_ROTATION`],
      then: SYNC,
    },
  ])(
    'warn with the actual rows when $what, and decide again',
    async ({ action, held, settle, warning, rows, then }) => {
      const page = await importInto(held(), action, settle);
      await waitFor(() => expect(materialNotice()).not.toBeNull());
      await waitFor(() => expect(listed()).toEqual(rows));
      expect(materialNotice()).toHaveTextContent(warning);
      expect(flashText()).toContain(REQUESTED);
      expect(text()).not.toContain('is pending on this replica');
      expect(text()).not.toContain('now use material');
      await offers(then);
      expect(page.imports()).toHaveLength(1);
    },
  );

  it('confirm on Refresh what they could not show at first, without another import', async () => {
    const held = nextPending();
    const page = await importInto(held, STAGE, () => undefined);
    await waitFor(() => expect(materialNotice()).toHaveTextContent(NOT_PENDING));
    regionalOf(held, WEST).materials.push(pending(M2));
    const before = page.reads();
    const refresh = () => within(materialNotice() as HTMLElement).getByRole('button', { name: 'Refresh' });
    await waitFor(() => expect(isUsable(refresh())).toBe(true));
    fireEvent.click(refresh());
    await waitFor(() => expect(materialNotice()).toHaveTextContent(`Material ${M2} is pending on this replica.`));
    expect(materialNotice()).not.toHaveTextContent(NOT_PENDING);
    expect(page.reads()).toBeGreaterThanOrEqual(before + 4);
    await offers(`${STAGE} (unavailable)`);
    expect(page.imports()).toHaveLength(1);
  });

  it.each(
    FLOWS.flatMap((flow) => [
      ...[`key ${WEST}`, `key ${EAST}`].map((read) => ({ flow, read, how: 'finds no key', given: missing })),
      ...FOUR.map((read) => ({ flow, read, how: 'fails', given: () => refusal('KMSInternalException', 'Later.') })),
    ]).map((each) => ({ ...each, action: each.flow.action })),
  )('keep the acceptance of "$action" when "$read" $how, and Retry only reads', async ({ flow, read, given }) => {
    const page = await importWithHeldReads(flow);
    await page.release(read, given);
    page.letThrough();
    for (const other of FOUR) if (other !== read) await page.release(other);
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(REQUESTED);
    const [kind, region] = read.split(' ');
    expect(noticeText()).toContain(`${kind === 'key' ? 'DescribeKey' : 'ListKeyRotations'} in ${String(region)}`);
    expect(actions().every((each) => each.endsWith('(unavailable)'))).toBe(true);
    expect(flashText()).toBe('');

    const before = page.reads();
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(flashText()).toContain(flow.said));
    expect(page.reads()).toBeGreaterThanOrEqual(before + 4);
    await offers(flow.then);
    expect(status()).toBe('Enabled');
    expect(page.imports()).toHaveLength(1);
  });

  it('keep the warning beside a key that is missing later', async () => {
    const held = nextPending();
    const page = await importInto(held, STAGE, () => undefined);
    await waitFor(() => expect(materialNotice()).toHaveTextContent(NOT_PENDING));
    await offers(STAGE);
    const refresh = () => within(materialNotice() as HTMLElement).getByRole('button', { name: 'Refresh' });
    const key = regionalOf(held, WEST);
    held.keys = { [EAST]: regionalOf(held, EAST) };
    fireEvent.click(refresh());
    await waitFor(() => expect(text()).toContain('Key not found'));
    expect(materialNotice()).toHaveTextContent(NOT_PENDING);
    held.keys[WEST] = { ...key, materials: [current(M1), pending(M2)] };
    await waitFor(() => expect(isUsable(refresh())).toBe(true));
    fireEvent.click(refresh());
    await waitFor(() => expect(materialNotice()).toHaveTextContent(`Material ${M2} is pending on this replica.`));
    expect(page.imports()).toHaveLength(1);
  });
});
