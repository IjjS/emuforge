import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AwsArea from '../../../../index';
import { KEY_LIST_PATH, keyPath, regionalPath } from '../../paths';
import { useCustomerKeys } from '../../queries';

// Importing a prepared package on the page of an external key in WEST. The files are made up here; what the emulator
// is said to answer repeats them, so anything of an answer that reached the screen would show.

const WEST = 'us-west-2';
const EAST = 'us-east-1';
const KEY = '1234abcd-12ab-34cd-56ef-1234567890ab';
const OTHER_KEY = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const M1 = 'material-one';
const M2 = 'material-two';
const M3 = 'material-three';
const IMPORT = 'Import key material';
const REQUESTED = 'Import requested.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';
const NOT_IMPLEMENTED = 'ImportKeyMaterial — Not implemented by the emulator';
const AGAIN = 'Select both files again to retry.';
const RANGE = 'Choose a future time within 365 days, in UTC.';
const TOKEN = 'throwaway-import-token';
const WRAPPED = 'throwaway-wrapped-material';
const UPSTREAM = 'upstream-words';
const NOW = Date.UTC(2026, 11, 28, 10, 20, 30);
const DAY = 24 * 60 * 60 * 1000;
const PAGE = createWrapper(document.body);
let nextPort = 9420;

type Row = Record<string, unknown>;
interface Sent {
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;
interface World {
  metadata: Row;
  materials: Row[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const missing = () => refusal('NotFoundException', 'No such key.');
const regionsAnswer = () =>
  new Response(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo>${[EAST, WEST].map((name) => `<item><regionName>${name}</regionName><optInStatus>opted-in</optInStatus></item>`).join('')}</regionInfo></DescribeRegionsResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

const row = (id: string | undefined, state: string, extra: Row = {}): Row => ({
  ...(id === undefined ? {} : { KeyMaterialId: id }),
  KeyMaterialState: state,
  ImportState: 'IMPORTED',
  ...extra,
});
const NEVER = { ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE' };
const expiring = (at: number) => ({ ExpirationModel: 'KEY_MATERIAL_EXPIRES', ValidTo: at / 1000 });
/** An external key that waits for its first import. */
const waiting = (metadata: Row = {}): World => ({
  metadata: { KeyState: 'PendingImport', ...metadata },
  materials: [],
});
/** An enabled external key with the versions `materials`, the first of them current. */
const holding = (materials: Row[], metadata: Row = {}): World => ({
  metadata: { CurrentKeyMaterialId: materials[0]?.KeyMaterialId, ...NEVER, ...metadata },
  materials,
});
const arn = (region: string) => `arn:aws:kms:${region}:000000000000:key/${KEY}`;
const related = (MultiRegionKeyType: 'PRIMARY' | 'REPLICA') => {
  const [primary, replica] = MultiRegionKeyType === 'PRIMARY' ? [WEST, EAST] : [EAST, WEST];
  return {
    MultiRegion: true,
    MultiRegionConfiguration: {
      MultiRegionKeyType,
      PrimaryKey: { Arn: arn(primary), Region: primary },
      ReplicaKeys: [{ Arn: arn(replica), Region: replica }],
    },
  };
};
const REPLICA = related('REPLICA');
const PRIMARY = related('PRIMARY');

const described = (held: World, keyId: unknown) => ({
  KeyMetadata: {
    KeyId: keyId,
    Arn: `arn:aws:kms:${WEST}:000000000000:key/${String(keyId)}`,
    KeyManager: 'CUSTOMER',
    KeyState: 'Enabled',
    KeySpec: 'SYMMETRIC_DEFAULT',
    KeyUsage: 'ENCRYPT_DECRYPT',
    Origin: 'EXTERNAL',
    Description: `Key ${String(keyId)}`,
    CreationDate: 1_795_000_000,
    ...held.metadata,
  },
});

const isRecords = ({ operation, input }: Sent) => operation === 'ListKeyRotations' && 'IncludeKeyMaterial' in input;

function heldAnswer(held: World, sent: Sent): unknown {
  switch (sent.operation) {
    case 'DescribeRegions':
      return regionsAnswer();
    case 'DescribeKey':
      return described(held, sent.input.KeyId);
    case 'ListKeyRotations': {
      if (!isRecords(sent)) return { Rotations: [], Truncated: false };
      const start = Number(String(sent.input.Marker ?? 'after-0').replace('after-', ''));
      const end = start + Number(sent.input.Limit);
      const more = end < held.materials.length;
      return {
        Rotations: held.materials.slice(start, end),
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

/** Reads the key list beside the page, so an invalidation of it is a read of its own. */
function ListObserver({ endpoint }: { endpoint: string }) {
  useCustomerKeys(endpoint, true, 0, WEST);
  return null;
}

function open(held: World, answer: Answer = () => undefined) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9331, endpoint: 'https://127.0.0.1:9331' };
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
    const [generation, setGeneration] = useState(0);
    const latest = pathname === visit.pathname ? visit : { pathname, count: visit.count + 1 };
    if (latest !== visit) setVisit(latest);
    return (
      <>
        <button onClick={() => setGeneration((current) => current + 1)}>Another target</button>
        <AwsArea
          headerSelector="#top-bar"
          connection={{ engineOrigin, result: { kind: 'connected', checkedAt: 0, emulator } }}
          targetGeneration={generation}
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
      <ListObserver endpoint={engineOrigin} />
    </QueryClientProvider>,
  );
  const calls = (operation: string) => sent.filter((call) => call.operation === operation);
  return {
    held,
    client,
    router,
    calls,
    imports: () => calls('ImportKeyMaterial'),
    records: () => sent.filter(isRecords),
    go: (to: string) => act(() => router.navigate(to)),
    retarget: () => fireEvent.click(screen.getByText('Another target')),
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
const submitButton = () => inDialog().getByRole('button', { name: IMPORT });
const cancel = () => fireEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
const field = (name: string) => inDialog().getByRole('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const DATE = 'Expiration date in UTC';
const TIME = 'Expiration time in UTC';
const DESCRIPTION = 'Material description - optional';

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

async function openDialog() {
  await waitFor(() => expect(isUsable(pageButton(IMPORT))).toBe(true));
  fireEvent.click(pageButton(IMPORT));
  await waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
  await waitFor(() => expect(inDialog().getByRole('radio', { name: /Does not expire/ })).toBeVisible());
}

const TYPES = ['Default import', 'New material', 'Existing material'];
const offeredTypes = () =>
  TYPES.filter((name) => inDialog().queryByRole('radio', { name: new RegExp(`^${name}`) }) !== null);
const OPTIONS = {
  default: 'Default import',
  new: 'New material',
  existing: 'Existing material',
  never: 'Does not expire',
  expires: 'Expires',
};
type Option = keyof typeof OPTIONS;

/** The option of the value `value`, which also reads as it should. */
function radio(value: Option) {
  const [input] = dialog()
    .findContent()
    .findAllRadioGroups()
    .flatMap((group) => group.findInputByValue(value)?.getElement() ?? []);
  if (!input) throw new Error(`Missing option ${value}`);
  expect(input).toHaveAccessibleName(expect.stringMatching(new RegExp(`^${OPTIONS[value]}`)));
  return input;
}
const settled = () => waitFor(() => expect(dialogText()).not.toContain('Reading the key again…'));

async function chooseType(value: Exclude<Option, 'never' | 'expires'>) {
  fireEvent.click(radio(value));
  await settled();
}

function versions() {
  const select = dialog().findContent().findSelect();
  if (!select) throw new Error('Missing versions');
  return select;
}

async function readVersions() {
  act(() => versions().openDropdown());
  await waitFor(() => expect(versions().findDropdown().findOptions().length).toBeGreaterThan(0));
  await settled();
  return versions()
    .findDropdown()
    .findOptions()
    .map((option) => [
      option.findLabel().getElement().textContent,
      option.findDescription()?.getElement().textContent ?? '',
    ]);
}

async function chooseVersion(id: string) {
  await readVersions();
  act(() => versions().selectOptionByValue(id));
}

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

async function submit() {
  await waitFor(() => expect(isUsable(submitButton())).toBe(true));
  fireEvent.click(submitButton());
}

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
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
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
  vi.useRealTimers();
});

describe('which keys take an import', () => {
  it.each([
    { what: 'a symmetric key that waits for its import', held: waiting(), types: ['Default import', 'New material'] },
    { what: 'an enabled symmetric key', held: holding([row(M1, 'CURRENT')]), types: TYPES },
    { what: 'an enabled symmetric primary', held: holding([row(M1, 'CURRENT')], PRIMARY), types: TYPES },
    {
      what: 'an enabled symmetric key whose versions have no ID',
      held: holding([row(undefined, 'CURRENT')]),
      types: ['Default import', 'New material'],
    },
    { what: 'an RSA key that waits', held: waiting({ KeySpec: 'RSA_2048' }), types: [] },
    { what: 'an enabled HMAC key', held: holding([], { KeySpec: 'HMAC_256' }), types: [] },
    { what: 'an enabled SM2 key', held: holding([], { KeySpec: 'SM2' }), types: [] },
    { what: 'a symmetric replica that waits', held: waiting(REPLICA), types: [] },
    {
      what: 'a symmetric replica that waits again after its material was removed',
      held: { ...waiting(REPLICA), materials: [row(undefined, 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' })] },
      types: [],
    },
    { what: 'an ECC replica that waits', held: waiting({ KeySpec: 'ECC_NIST_P256', ...REPLICA }), types: [] },
    { what: 'an enabled RSA replica', held: holding([], { KeySpec: 'RSA_2048', ...REPLICA }), types: [] },
  ])('offers $what its import types and says how to prepare the files', async ({ held, types }) => {
    const { calls, imports } = open(held);
    await openDialog();
    expect(offeredTypes()).toEqual(types);
    if (types.length > 0) expect(radio('default').checked).toBe(true);
    expect(dialogText()).toContain(
      `Prepare the import token and wrapped key material outside Studio using GetParametersForImport for this key in ${WEST}. Select both binary files. Never select an unwrapped key.`,
    );
    expect(calls('GetParametersForImport')).toHaveLength(0);
    expect(imports()).toHaveLength(0);
  });

  it.each([
    ...['ML_DSA_44', 'ML_DSA_65', 'ML_DSA_87', 'ML_KEM_512', 'ML_KEM_768', 'ML_KEM_1024'].map((KeySpec) => ({
      what: `an ${KeySpec} key`,
      metadata: { KeyState: 'PendingImport', KeySpec },
      reason: `${NOT_IMPLEMENTED}.`,
    })),
    ...['Disabled', 'PendingDeletion', 'Creating', 'Updating', 'Unavailable'].flatMap((KeyState) =>
      [{}, REPLICA, { KeySpec: 'RSA_2048', ...REPLICA }].map((kind, index) => ({
        what: `a key of kind ${String(index)} that is ${KeyState}`,
        metadata: { KeyState, ...kind },
        reason: `The key must be PendingImport or Enabled. It is ${KeyState}.`,
      })),
    ),
    {
      what: 'an enabled symmetric replica',
      metadata: { CurrentKeyMaterialId: M1, ...REPLICA },
      reason: 'An Enabled symmetric replica takes only the material its primary selects.',
    },
  ])('shows the import of $what unavailable with the reason', async ({ metadata, reason }) => {
    const { imports } = open({ metadata, materials: [] });
    await waitFor(() => expect(status()).toBeDefined());
    expect(isUsable(pageButton(IMPORT))).toBe(false);
    expect(pageButton(IMPORT)).toHaveAccessibleDescription(reason);
    fireEvent.click(pageButton(IMPORT));
    expect(PAGE.findModal()).toBeNull();
    expect(imports()).toHaveLength(0);
  });

  it('offers no import on a generated key', async () => {
    open({ metadata: { Origin: 'AWS_KMS' }, materials: [] });
    await waitFor(() => expect(status()).toBe('Enabled'));
    expect(within(content().getElement()).queryByRole('button', { name: IMPORT })).toBeNull();
  });
});

describe('what the import is of', () => {
  const VALID_TO = NOW + 30 * DAY;

  it('starts an update on the current version and follows what changes outside', async () => {
    const { held, records } = open(
      holding([row(M1, 'CURRENT', { KeyMaterialDescription: 'First', ...expiring(VALID_TO) }), row(M2, 'NON_CURRENT')]),
    );
    await openDialog();
    held.materials[0] = row(M1, 'CURRENT', { KeyMaterialDescription: 'Renamed', ...expiring(VALID_TO + DAY) });
    await chooseType('existing');
    expect(versions().findTrigger().getElement()).toHaveTextContent(M1);
    expect(field(DESCRIPTION)).toHaveValue('Renamed');
    expect(field(DATE)).toHaveValue('2027-01-28');
    expect(field(TIME)).toHaveValue('10:20:30');

    const before = records().length;
    held.materials = [
      row(M1, 'NON_CURRENT', { KeyMaterialDescription: 'Renamed' }),
      row(M3, 'CURRENT', { KeyMaterialDescription: 'Third', ...NEVER }),
      row(M3, 'PENDING_ROTATION'),
      row(M2, 'PENDING_ROTATION', { KeyMaterialDescription: 'Second' }),
      row('gone', 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' }),
    ];
    expect(await readVersions()).toEqual([
      [M1, 'NON_CURRENT · Renamed'],
      [M3, 'CURRENT · Third · KEY_MATERIAL_DOES_NOT_EXPIRE'],
      [M2, 'PENDING_ROTATION · Second'],
    ]);
    expect(records().length).toBeGreaterThan(before);
    act(() => versions().selectOptionByValue(M3));
    expect(field(DESCRIPTION)).toHaveValue('Third');
    expect(radio('never').checked).toBe(true);
  });

  it('keeps a current version that is not listed, marks it and sends nothing for it', async () => {
    const { imports } = open(holding([row(M2, 'NON_CURRENT')], { CurrentKeyMaterialId: M1 }));
    await openDialog();
    await chooseType('existing');
    chooseFiles();
    expect(versions().findTrigger().getElement()).toHaveTextContent(M1);
    expect(dialogText()).toContain("Not in the emulator's list. Choose another version.");
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(imports()).toHaveLength(0);

    await chooseVersion(M2);
    expect(dialogText()).not.toContain("Not in the emulator's list");
    await submit();
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(imports()[0]?.input.KeyMaterialId).toBe(M2);
  });

  it('withdraws a chosen version that is gone when the choices open again', async () => {
    const { held, imports } = open(holding([row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')]));
    await openDialog();
    await chooseType('existing');
    await chooseVersion(M2);
    chooseFiles();
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    held.materials = [row(M1, 'CURRENT')];
    await readVersions();
    act(() => versions().closeDropdown());
    expect(versions().findTrigger().getElement()).toHaveTextContent(M2);
    expect(dialogText()).toContain("Not in the emulator's list. Choose another version.");
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(imports()).toHaveLength(0);
  });

  it('asks for another type when the key has no version to update any more', async () => {
    const { held, imports } = open(holding([row(M1, 'CURRENT')]));
    await openDialog();
    await chooseType('existing');
    chooseFiles();
    held.metadata = { KeyState: 'PendingImport' };
    held.materials = [];
    act(() => versions().openDropdown());
    await waitFor(() =>
      expect(dialogText()).toContain('Existing material is no longer available for this key. Choose another.'),
    );
    expect(offeredTypes()).toEqual(['Default import', 'New material']);
    expect((['default', 'new'] as const).map((value) => radio(value).checked)).toEqual([false, false]);
    expect(isUsable(submitButton())).toBe(false);
    expect(imports()).toHaveLength(0);
  });

  it('clears what belongs to one version when the type changes, and keeps an entered expiration otherwise', async () => {
    open(holding([row(M1, 'CURRENT', { KeyMaterialDescription: 'First', ...expiring(VALID_TO) })]));
    await openDialog();
    fireEvent.click(radio('expires'));
    enter(DATE, '2027-03-04');
    enter(TIME, '05:06:07');
    await chooseType('new');
    expect(field(DATE)).toHaveValue('2027-03-04');
    expect(field(TIME)).toHaveValue('05:06:07');
    expect(field(DESCRIPTION)).toHaveValue('');
    enter(DESCRIPTION, 'Typed for a new version');

    await chooseType('existing');
    expect(field(DESCRIPTION)).toHaveValue('First');
    expect(field(DATE)).toHaveValue('2027-01-27');
    enter(DESCRIPTION, 'Typed for the first');
    await chooseType('new');
    expect(field(DESCRIPTION)).toHaveValue('');
    expect(radio('never').checked).toBe(true);
    await chooseType('default');
    expect(inDialog().queryByRole('textbox', { name: DESCRIPTION })).toBeNull();
  });

  it('starts a default import of an enabled key on the expiration it has', async () => {
    open(holding([row(M1, 'CURRENT')], expiring(VALID_TO)));
    await openDialog();
    expect(field(DATE)).toHaveValue('2027-01-27');
    expect(field(TIME)).toHaveValue('10:20:30');
  });

  it('asks to confirm the pending version a new one displaces, as it is now', async () => {
    const { held, imports } = open(holding([row(M1, 'CURRENT'), row(M1, 'PENDING_ROTATION')]));
    await openDialog();
    held.materials = [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION')];
    chooseFiles();
    expect(inDialog().queryByRole('checkbox')).toBeNull();
    await chooseType('new');
    const replace = () => inDialog().getByRole('checkbox', { name: `Replace pending material ${M2}` });
    expect(replace()).not.toBeChecked();
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(imports()).toHaveLength(0);
    fireEvent.click(replace());
    await submit();
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(imports()[0]?.input).toMatchObject({ ImportType: 'NEW_KEY_MATERIAL' });
  });

  it('drops the confirmation when another version is pending', async () => {
    const { held } = open(holding([row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION')]));
    await openDialog();
    await chooseType('new');
    fireEvent.click(inDialog().getByRole('checkbox'));
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    held.materials = [row(M1, 'CURRENT'), row(M3, 'PENDING_ROTATION')];
    await chooseType('default');
    await chooseType('new');
    expect(inDialog().getByRole('checkbox', { name: `Replace pending material ${M3}` })).not.toBeChecked();
    expect(isUsable(submitButton())).toBe(false);
  });

  it('has no default import left in a dialog whose replica was enabled outside', async () => {
    const { held, imports } = open(waiting(REPLICA));
    await openDialog();
    chooseFiles();
    held.metadata = { CurrentKeyMaterialId: M1, ...NEVER, ...REPLICA };
    fireEvent.click(pageButton('Refresh'));
    await waitFor(() => expect(status()).toBe('Enabled'));
    expect(isUsable(submitButton())).toBe(false);
    expect(dialogText()).toContain('An Enabled symmetric replica takes only the material its primary selects.');
    fireEvent.click(submitButton());
    expect(imports()).toHaveLength(0);
  });
});

describe('what is checked before the request', () => {
  it('asks for both files, and for files that hold something', async () => {
    const { imports } = open(waiting());
    await openDialog();
    await submit();
    expect(dialogText()).toContain('Choose the import token file.');
    expect(dialogText()).toContain('Choose the wrapped key material file.');
    chooseFile('importToken', TOKEN);
    expect(dialogText()).not.toContain('Choose the import token file.');
    chooseFile('wrappedMaterial', '');
    await submit();
    expect(dialogText()).toContain('This file is empty. Choose another.');
    expect(chosenFiles()).toBe(2);
    expect(imports()).toHaveLength(0);
  });

  it.each([
    { what: 'no date', date: '', time: '10:00:00', said: 'Enter a valid date as YYYY-MM-DD.' },
    { what: 'a part of a date', date: '2027-02', time: '10:00:00', said: 'Enter a valid date as YYYY-MM-DD.' },
    { what: 'no time', date: '2027-02-03', time: '', said: 'Enter a valid time as HH:MM:SS.' },
    { what: 'the present moment', date: '2026-12-28', time: '10:20:30', said: RANGE },
    { what: 'a past time', date: '2026-12-28', time: '10:20:29', said: RANGE },
    { what: 'a second over 365 days', date: '2027-12-28', time: '10:20:31', said: RANGE },
  ])('refuses $what and keeps the files', async ({ date, time, said }) => {
    const { imports } = open(waiting());
    await openDialog();
    fireEvent.click(radio('expires'));
    enter(DATE, date);
    enter(TIME, time);
    chooseFiles();
    await submit();
    const errors = dialog()
      .findContent()
      .findAllFormFields()
      .flatMap((each) => each.findError()?.getElement().textContent ?? []);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(said);
    expect(chosenFiles()).toBe(2);
    expect(imports()).toHaveLength(0);
  });
});

describe('the description of a version', () => {
  const RULE = 'Up to 256 characters: letters, digits, spaces and : / _ . -';
  const errorText = () =>
    dialog()
      .findContent()
      .findAllFormFields()
      .flatMap((each) => each.findError()?.getElement().textContent ?? []);

  it.each([
    { what: 'a comma', type: 'new' as const, entered: 'One, two', said: RULE },
    { what: 'a letter outside the set', type: 'new' as const, entered: 'caf\u00e9', said: RULE },
    { what: '257 characters', type: 'new' as const, entered: 'a'.repeat(257), said: RULE },
    { what: 'no text in place of the one there is', type: 'existing' as const, entered: '', said: 'not removed' },
  ])('is refused with $what before anything is sent', async ({ type, entered, said }) => {
    const { imports } = open(holding([row(M1, 'CURRENT', { KeyMaterialDescription: 'First', ...NEVER })]));
    await openDialog();
    await chooseType(type);
    expect(dialogText()).toContain(RULE);
    chooseFiles();
    enter(DESCRIPTION, entered);
    await submit();
    expect(errorText()).toHaveLength(1);
    expect(errorText()[0]).toContain(said);
    expect(chosenFiles()).toBe(2);
    expect(imports()).toHaveLength(0);

    enter(DESCRIPTION, 'a'.repeat(256));
    expect(errorText()).toEqual([]);
    await submit();
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(imports()[0]?.input.KeyMaterialDescription).toBe('a'.repeat(256));
  });

  it('is not checked when the emulator gave it and it stays', async () => {
    const { imports } = open(holding([row(M1, 'CURRENT', { KeyMaterialDescription: 'One, two', ...NEVER })]));
    await openDialog();
    await chooseType('existing');
    chooseFiles();
    await submit();
    await waitFor(() => expect(imports()).toHaveLength(1));
    expect(imports()[0]?.input).not.toHaveProperty('KeyMaterialDescription');
  });
});

it('takes no day the month does not have', async () => {
  open(waiting());
  await openDialog();
  fireEvent.click(radio('expires'));
  enter(DATE, '2027-02-30');
  expect(field(DATE)).not.toHaveValue('2027-02-30');
});

describe('the request', () => {
  const never = { ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE' };
  const asked = { KeyId: KEY, ...PACKAGE };
  const symmetric = () => holding([row(M1, 'CURRENT', { KeyMaterialDescription: 'First', ...NEVER })]);

  it.each<{ what: string; held: () => World; prepare: () => unknown; input: Row }>([
    {
      what: 'a default import',
      held: waiting,
      prepare: () => undefined,
      input: { ...asked, ...never },
    },
    {
      what: 'a default import that expires in a second',
      held: () => waiting({ KeySpec: 'RSA_2048' }),
      prepare: () => {
        fireEvent.click(radio('expires'));
        enter(DATE, '2026-12-28');
        enter(TIME, '10:20:31');
      },
      input: { ...asked, ExpirationModel: 'KEY_MATERIAL_EXPIRES', ValidTo: NOW / 1000 + 1 },
    },
    {
      what: 'a default import that expires after exactly 365 days',
      held: waiting,
      prepare: () => {
        fireEvent.click(radio('expires'));
        enter(DATE, '2027-12-28');
        enter(TIME, '10:20:30');
      },
      input: { ...asked, ExpirationModel: 'KEY_MATERIAL_EXPIRES', ValidTo: (NOW + 365 * DAY) / 1000 },
    },
    {
      what: 'a default import after a date was entered and withdrawn',
      held: waiting,
      prepare: () => {
        fireEvent.click(radio('expires'));
        enter(DATE, '2027-01-02');
        fireEvent.click(radio('never'));
      },
      input: { ...asked, ...never },
    },
    {
      what: 'a default import of a waiting replica',
      held: () => waiting(REPLICA),
      prepare: () => undefined,
      input: { ...asked, ...never },
    },
    {
      what: 'a default import of an enabled RSA replica',
      held: () => holding([], { KeySpec: 'RSA_2048', ...REPLICA }),
      prepare: () => undefined,
      input: { ...asked, ...never },
    },
    {
      what: 'a new version with a description',
      held: waiting,
      prepare: async () => {
        await chooseType('new');
        enter(DESCRIPTION, 'From the vault');
      },
      input: { ...asked, ...never, ImportType: 'NEW_KEY_MATERIAL', KeyMaterialDescription: 'From the vault' },
    },
    {
      what: 'a new version without one',
      held: symmetric,
      prepare: () => chooseType('new'),
      input: { ...asked, ...never, ImportType: 'NEW_KEY_MATERIAL' },
    },
    {
      what: 'an update that changes nothing else',
      held: symmetric,
      prepare: () => chooseType('existing'),
      input: { ...asked, ...never, ImportType: 'EXISTING_KEY_MATERIAL', KeyMaterialId: M1 },
    },
    {
      what: 'an update with another description',
      held: symmetric,
      prepare: async () => {
        await chooseType('existing');
        enter(DESCRIPTION, 'Second: a/b_c.d-e');
      },
      input: {
        ...asked,
        ...never,
        ImportType: 'EXISTING_KEY_MATERIAL',
        KeyMaterialId: M1,
        KeyMaterialDescription: 'Second: a/b_c.d-e',
      },
    },
  ])('sends $what once in the Region of the key', async ({ held, prepare, input }) => {
    const write = deferred();
    const { imports } = open(held(), ({ operation }) =>
      operation === 'ImportKeyMaterial' ? write.promise : undefined,
    );
    await openDialog();
    await prepare();
    chooseFiles();
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    const button = submitButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(chosenFiles()).toBe(0);
    await waitFor(() => expect(imports()).toHaveLength(1));
    await write.resolve({ KeyId: KEY });
    await waitFor(() => expect(flashText()).toContain(REQUESTED));
    expect(PAGE.findModal()).toBeNull();
    expect(imports()).toEqual([{ region: WEST, operation: 'ImportKeyMaterial', input }]);
  });
});

describe('where the files go', () => {
  it.each([
    { how: 'Cancel', leave: cancel },
    { how: 'the close control', leave: () => act(() => dialog().findDismissButton()?.click()) },
  ])('empties the fields on $how and changes nothing', async ({ leave }) => {
    const page = open(waiting());
    await openDialog();
    chooseFiles();
    expect(chosenFiles()).toBe(2);
    leave();
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await openDialog();
    expect(chosenFiles()).toBe(0);
    expect(page.imports()).toHaveLength(0);
    expect(status()).toBe('PendingImport');
  });

  it.each<{ how: string; move: (page: ReturnType<typeof open>) => unknown }>([
    { how: 'another key', move: ({ go }) => go(keyPath(OTHER_KEY, WEST)) },
    { how: 'another Region', move: ({ go }) => go(keyPath(KEY, EAST)) },
    { how: 'another target', move: ({ retarget }) => retarget() },
  ])('empties the fields on a move to $how', async ({ move }) => {
    const page = open(waiting());
    await openDialog();
    chooseFiles();
    await move(page);
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await openDialog();
    expect(chosenFiles()).toBe(0);
    expect(page.imports()).toHaveLength(0);
  });

  it('drops the dialog with the page', async () => {
    const page = open(waiting());
    await openDialog();
    chooseFiles();
    await page.go(regionalPath(KEY_LIST_PATH, WEST));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await page.go(keyPath(KEY, WEST));
    await openDialog();
    expect(chosenFiles()).toBe(0);
    expect(page.imports()).toHaveLength(0);
  });

  it('keeps only identifiers of an answer that repeats the package', async () => {
    const page = open(waiting(), ({ operation }) =>
      operation === 'ImportKeyMaterial'
        ? { KeyId: KEY, KeyMaterialId: M1, ...PACKAGE, message: ECHO, Echo: ECHO }
        : undefined,
    );
    await openDialog();
    chooseFiles();
    await submit();
    await waitFor(() => expect(flashText()).toContain(`${REQUESTED} KMS returned material ID ${M1}.`));
    expect(leaks(page)).toEqual([]);
  });

  it.each([
    {
      kind: 'an ordinary refusal',
      given: () => refusal('InvalidCiphertextException', ECHO),
      said: 'ImportKeyMaterial failed. Check the files, key and Region.',
    },
    {
      kind: 'a code of its own',
      given: () => refusal(UPSTREAM, ECHO, 500),
      said: 'ImportKeyMaterial failed. Check the files, key and Region.',
    },
    {
      kind: 'an answer that cannot be read',
      given: () => new Response(ECHO, { headers: { 'content-type': 'application/x-amz-json-1.1' } }),
      said: 'ImportKeyMaterial failed. Check the files, key and Region.',
    },
    {
      kind: 'denied access',
      given: () => refusal('AccessDeniedException', ECHO),
      said: 'Access denied for ImportKeyMaterial.',
    },
    { kind: 'a 501', given: () => refusal('NotImplemented', ECHO, 501), said: NOT_IMPLEMENTED },
    {
      kind: 'a silent emulator',
      given: () => refusal('EmulatorUnavailable', ECHO, 503),
      said: 'The emulator did not answer',
    },
    { kind: 'a silent engine', given: () => new TypeError(ECHO), said: 'The EmuForge engine at' },
  ])('says $kind in fixed words, keeps the other entries and asks for fresh files', async ({ kind, given, said }) => {
    let refusing = true;
    const page = open(holding([row(M1, 'CURRENT')]), ({ operation }) =>
      refusing && operation === 'ImportKeyMaterial' ? given() : undefined,
    );
    await openDialog();
    await chooseType('new');
    enter(DESCRIPTION, 'Kept');
    fireEvent.click(radio('expires'));
    enter(DATE, '2027-03-04');
    enter(TIME, '05:06:07');
    chooseFiles();
    await submit();
    await waitFor(() => expect(dialogText()).toContain(said));
    expect(leaks(page)).toEqual([]);
    expect(page.imports()).toHaveLength(1);
    expect(chosenFiles()).toBe(0);
    expect(notice()).toBeNull();
    expect(radio('new').checked).toBe(true);
    expect([DESCRIPTION, DATE, TIME].map((name) => (field(name) as HTMLInputElement).value)).toEqual([
      'Kept',
      '2027-03-04',
      '05:06:07',
    ]);
    const connection = kind.startsWith('a silent');
    expect(inDialog().queryAllByRole('link', { name: 'Connection status' })).toHaveLength(connection ? 1 : 0);
    if (kind === 'a 501') return;

    expect(dialogText()).toContain(AGAIN);
    await submit();
    expect(dialogText()).toContain('Choose the import token file.');
    expect(page.imports()).toHaveLength(1);
    refusing = false;
    chooseFiles();
    await submit();
    await waitFor(() => expect(flashText()).toContain(REQUESTED));
    expect(page.imports()).toHaveLength(2);
  });

  it('leaves other choices available after a 501', async () => {
    const page = open(waiting(), ({ operation }) =>
      operation === 'ImportKeyMaterial' ? refusal('NotImplemented', ECHO, 501) : undefined,
    );
    await openDialog();
    chooseFiles();
    await submit();
    await waitFor(() => expect(dialogText()).toContain(`${NOT_IMPLEMENTED} for these choices.`));
    chooseFiles();
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    await chooseType('new');
    expect(dialogText()).not.toContain(NOT_IMPLEMENTED);
    expect(isUsable(submitButton())).toBe(true);
    await chooseType('default');
    expect(isUsable(submitButton())).toBe(false);
    expect(page.imports()).toHaveLength(1);
  });

  it('says nothing of an import whose answer comes after the page was left', async () => {
    const write = deferred();
    const page = open(waiting(), ({ operation }) => (operation === 'ImportKeyMaterial' ? write.promise : undefined));
    await openDialog();
    chooseFiles();
    await submit();
    await waitFor(() => expect(page.imports()).toHaveLength(1));
    await page.go(keyPath(OTHER_KEY, WEST));
    await waitFor(() => expect(text()).toContain(`Key ${OTHER_KEY}`));
    await write.resolve(refusal('InvalidCiphertextException', ECHO));
    expect(flashText()).toBe('');
    expect(notice()).toBeNull();
    expect(leaks(page)).toEqual([]);
  });
});

/** Imports into a waiting key, which leaves the emulator holding `after`, with every later read of the key held back. */
async function importWithHeldReads(after: World) {
  const reads: Record<'key' | 'records', ReturnType<typeof deferred>[]> = { key: [], records: [] };
  let holdingBack = false;
  const page = open(waiting(), (sent) => {
    if (sent.operation === 'ImportKeyMaterial') {
      Object.assign(page.held, after);
      holdingBack = true;
      return { KeyId: KEY };
    }
    const kind = sent.operation === 'DescribeKey' ? 'key' : isRecords(sent) ? 'records' : undefined;
    if (!holdingBack || kind === undefined) return undefined;
    const read = deferred();
    reads[kind].push(read);
    return read.promise.then((given) => given ?? heldAnswer(page.held, sent));
  });
  await openDialog();
  chooseFiles();
  const lists = page.calls('ListKeys').length;
  await submit();
  await waitFor(() => expect(noticeText()).toContain(REQUESTED));
  await waitFor(() => expect([reads.key.length, reads.records.length]).toEqual([1, 1]));
  return {
    ...page,
    lists,
    release: async (kind: keyof typeof reads, given?: () => unknown) => {
      for (const read of reads[kind].splice(0)) await read.resolve(given?.());
    },
    letThrough: () => {
      holdingBack = false;
    },
  };
}

describe('the reads after an accepted import', () => {
  const VALID_TO = NOW + 10 * DAY;
  const ENABLED = holding([row(M1, 'CURRENT', expiring(VALID_TO)), row(M1, 'CURRENT')], expiring(VALID_TO));
  const STILL_WAITING: World = {
    metadata: { KeyState: 'PendingImport' },
    materials: [row(undefined, 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' })],
  };

  it.each(
    [
      { result: 'Enabled', after: ENABLED, ids: [M1, M1] },
      { result: 'PendingImport', after: STILL_WAITING, ids: ['–'] },
    ].flatMap((each) => [
      { ...each, first: 'key' as const, second: 'records' as const },
      { ...each, first: 'records' as const, second: 'key' as const },
    ]),
  )('show the key as it is, $result, with the $first answered first', async ({ result, after, ids, first, second }) => {
    const page = await importWithHeldReads(after);
    expect(isUsable(pageButton(IMPORT))).toBe(false);
    await page.release(first);
    expect(flashText()).toBe('');
    page.letThrough();
    await page.release(second);
    await waitFor(() => expect(flashText()).toContain(`${REQUESTED} KMS returns the key as ${result}.`));
    await waitFor(() => expect(status()).toBe(result));
    await waitFor(() => expect(materialIds()).toEqual(ids));
    expect(text().includes('KEY_MATERIAL_EXPIRES')).toBe(result === 'Enabled');
    expect(notice()).toBeNull();
    await waitFor(() => expect(page.calls('ListKeys').length).toBeGreaterThan(page.lists));
    expect(page.imports()).toHaveLength(1);
  });

  it.each([
    { what: 'the key cannot be read', kind: 'key', other: 'records', said: 'DescribeKey' },
    { what: 'the records cannot be read', kind: 'records', other: 'key', said: 'ListKeyRotations' },
  ] as const)('are repeated without the import when $what', async ({ kind, other, said }) => {
    const page = await importWithHeldReads(ENABLED);
    page.letThrough();
    await page.release(other);
    await page.release(kind, () => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(`${said} in ${WEST}`);
    expect(isUsable(pageButton(IMPORT))).toBe(false);
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(flashText()).toContain('KMS returns the key as Enabled.'));
    expect(notice()).toBeNull();
    expect(page.imports()).toHaveLength(1);
  });

  it('keep the acceptance beside a key that is missing before its records answer', async () => {
    const page = await importWithHeldReads(ENABLED);
    await page.release('key', missing);
    await waitFor(() => expect(text()).toContain('Key not found'));
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(REQUESTED);
    expect(PAGE.findModal()).toBeNull();
    page.letThrough();
    await page.release('records');
    expect(noticeText()).toContain(UNVERIFIED);

    const before = [page.calls('DescribeKey').length, page.records().length];
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(flashText()).toContain('KMS returns the key as Enabled.'));
    await waitFor(() => expect(materialIds()).toEqual([M1, M1]));
    expect(status()).toBe('Enabled');
    expect(page.calls('DescribeKey').length).toBeGreaterThan(before[0] ?? 0);
    expect(page.records().length).toBeGreaterThan(before[1] ?? 0);
    expect(PAGE.findModal()).toBeNull();
    expect(page.imports()).toHaveLength(1);
  });

  it('say nothing on the page of another key', async () => {
    const page = await importWithHeldReads(ENABLED);
    page.letThrough();
    page.held.metadata = { Origin: 'AWS_KMS' };
    await page.go(keyPath(OTHER_KEY, WEST));
    await waitFor(() => expect(text()).toContain(`Key ${OTHER_KEY}`));
    await page.release('key', missing);
    await page.release('records');
    expect(notice()).toBeNull();
    expect(flashText()).toBe('');
    expect(status()).toBe('Enabled');
    expect(page.imports()).toHaveLength(1);
  });
});

describe('the material of a replica that waits for its import', () => {
  const SAME = 'Use the same key material as the primary';
  const NOTE = `${SAME} in ${EAST}, wrapped for ${WEST}. Other material is refused.`;

  it.each([
    { what: 'a symmetric replica', metadata: REPLICA },
    { what: 'an HMAC replica', metadata: { KeySpec: 'HMAC_256', ...REPLICA } },
    { what: 'an RSA replica', metadata: { KeySpec: 'RSA_2048', ...REPLICA } },
  ])('is told on the page and in the dialog of $what, with the Regions returned', async ({ metadata }) => {
    open(waiting(metadata));
    await waitFor(() => expect(text()).toContain(NOTE));
    await openDialog();
    expect(dialogText()).toContain(NOTE);
  });

  it('names no Region of a primary that was not returned', async () => {
    const configuration = { ...REPLICA.MultiRegionConfiguration, PrimaryKey: undefined };
    open(waiting({ MultiRegion: true, MultiRegionConfiguration: configuration }));
    await waitFor(() => expect(text()).toContain(`${SAME}, wrapped for ${WEST}. Other material is refused.`));
  });

  it.each([
    { what: 'a key without replicas', held: waiting() },
    { what: 'a primary', held: waiting(PRIMARY) },
    { what: 'a replica with material', held: holding([], { KeySpec: 'HMAC_256', ...REPLICA }) },
    { what: 'a replica whose spec takes no import', held: waiting({ KeySpec: 'ML_DSA_44', ...REPLICA }) },
  ])('is not told of $what', async ({ held }) => {
    open(held);
    await waitFor(() => expect(status()).toBeDefined());
    expect(text()).not.toContain(SAME);
  });
});

it('says beside a 501 how long its choices stay unavailable, also when the dialog opens again', async () => {
  const HOLD =
    'These import choices stay unavailable, for other files too, until you leave this key page and open it again.';
  open(waiting({ KeySpec: 'HMAC_256' }), ({ operation }) =>
    operation === 'ImportKeyMaterial' ? refusal('NotImplemented', ECHO, 501) : undefined,
  );
  await openDialog();
  expect(dialogText()).not.toContain('stay unavailable');
  chooseFiles();
  await submit();
  await waitFor(() => expect(dialogText()).toContain(HOLD));
  expect(dialogText()).toContain(NOT_IMPLEMENTED);
  fireEvent.click(radio('expires'));
  expect(dialogText()).not.toContain(HOLD);
  cancel();
  await openDialog();
  expect(dialogText()).toContain(HOLD);
});
