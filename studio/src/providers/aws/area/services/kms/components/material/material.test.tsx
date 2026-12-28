import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { creationDateText } from '../../../../components/format-date';
import AwsArea from '../../../../index';
import { MATERIAL_PAGE_SIZE } from '../../material-api';
import { keyPath } from '../../paths';
import { useCustomerKeys } from '../../queries';

// The page of an external key in WEST. DescribeKey and the material records are two answers of the emulator, which the
// tests let disagree, arrive in either order and fail on their own.

const WEST = 'us-west-2';
const KEY = '1234abcd-12ab-34cd-56ef-1234567890ab';
const OTHER_KEY = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const M1 = 'material-one';
const M2 = 'material-two';
const M3 = 'material-three';
const DELETE = 'Delete imported key material';
const REQUESTED = 'Material deletion requested.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';
const EXPIRY = 1_796_000_000;
const ROTATED = 1_795_500_000;
const PAGE = createWrapper(document.body);
let nextPort = 9120;

type Row = Record<string, unknown>;
interface Sent {
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;
/** What the emulator holds of the key. */
interface World {
  metadata: Row;
  materials: Row[];
  completed: Row[];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const missing = () => refusal('NotFoundException', 'No such key.');
const regionsAnswer = () =>
  new Response(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo><item><regionName>${WEST}</regionName><optInStatus>opted-in</optInStatus></item></regionInfo></DescribeRegionsResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

const row = (id: string | undefined, state: string, extra: Row = {}): Row => ({
  ...(id === undefined ? {} : { KeyMaterialId: id }),
  KeyMaterialState: state,
  ImportState: 'IMPORTED',
  ...extra,
});
const world = (metadata: Row = {}, materials: Row[] = [], completed: Row[] = []): World => ({
  metadata: {
    Origin: 'EXTERNAL',
    CurrentKeyMaterialId: M1,
    ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE',
    ...metadata,
  },
  materials,
  completed,
});
/** An external key without material. */
const EMPTY = { CurrentKeyMaterialId: undefined, ExpirationModel: undefined };

const described = (held: World, keyId: unknown = KEY) => ({
  KeyMetadata: {
    KeyId: keyId,
    Arn: `arn:aws:kms:${WEST}:000000000000:key/${String(keyId)}`,
    KeyManager: 'CUSTOMER',
    KeyState: 'Enabled',
    KeySpec: 'SYMMETRIC_DEFAULT',
    KeyUsage: 'ENCRYPT_DECRYPT',
    Description: `Key ${String(keyId)}`,
    CreationDate: 1_795_000_000,
    ...held.metadata,
  },
});

/** A page of `rows` as KMS cuts it, by the request's own limit and marker. */
function paged(rows: Row[], { Limit, Marker }: Sent['input']) {
  const start = Marker === undefined ? 0 : Number(String(Marker).replace('after-', ''));
  const end = start + Number(Limit ?? 100);
  return {
    Rotations: rows.slice(start, end),
    Truncated: end < rows.length,
    ...(end < rows.length ? { NextMarker: `after-${String(end)}` } : {}),
  };
}

const isRecords = ({ operation, input }: Sent) => operation === 'ListKeyRotations' && 'IncludeKeyMaterial' in input;

function heldAnswer(held: World, sent: Sent): unknown {
  switch (sent.operation) {
    case 'DescribeRegions':
      return regionsAnswer();
    case 'DescribeKey':
      return described(held, sent.input.KeyId);
    case 'ListKeyRotations':
      return paged(isRecords(sent) ? held.materials : held.completed, sent.input);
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

/** Reads the key list beside the page, so an invalidation of it is a read of its own. */
function ListObserver({ endpoint }: { endpoint: string }) {
  useCustomerKeys(endpoint, true, 0, WEST);
  return null;
}

function open(held: World, answer: Answer = () => undefined) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9330, endpoint: 'https://127.0.0.1:9330' };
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
    return given instanceof Response ? given : json(given);
  });
  function Frame() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, count: 0 });
    const latest = pathname === visit.pathname ? visit : { pathname, count: visit.count + 1 };
    if (latest !== visit) setVisit(latest);
    return (
      <AwsArea
        headerSelector="#top-bar"
        connection={{ engineOrigin, result: { kind: 'connected', checkedAt: 0, emulator } }}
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
      <ListObserver endpoint={engineOrigin} />
    </QueryClientProvider>,
  );
  return {
    calls: (operation: string) => sent.filter((call) => call.operation === operation),
    records: () => sent.filter(isRecords),
    go: (to: string) => act(() => router.navigate(to)),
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
const isUsable = (button: HTMLElement) =>
  !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true';
const pageButton = (name: string) => within(content().getElement()).getByRole('button', { name });
const submitButton = () => within(dialog().getElement()).getByRole('button', { name: DELETE });
const typedField = () => within(dialog().getElement()).getByRole('textbox', { name: `Type ${KEY} to confirm.` });
const type = (value: string) => fireEvent.change(typedField(), { target: { value } });

const table = () =>
  content()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.getElement().textContent?.includes('Key material'));
/** The rows of the records: ID, description, material state with the import state, expiration and rotation. */
const rows = () =>
  (table()?.findRows() ?? []).map((_, index) =>
    [1, 2, 3, 4, 5].map(
      (column) =>
        table()
          ?.findBodyCell(index + 1, column)
          ?.getElement().textContent,
    ),
  );
const ids = () => rows().map(([id]) => id);

/** The state shown under Key metadata. */
function status() {
  const field = content()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === 'Status');
  return field?.findValue()?.getElement().textContent;
}

async function openDialog() {
  await waitFor(() => expect(isUsable(pageButton(DELETE))).toBe(true));
  fireEvent.click(pageButton(DELETE));
  await waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
  await waitFor(() => expect(typedField()).toBeVisible());
}

function choices() {
  const select = dialog().findContent().findSelect();
  if (!select) throw new Error('Missing versions');
  return select;
}

async function readOptions() {
  act(() => choices().openDropdown());
  await waitFor(() => expect(choices().findDropdown().findOptions().length).toBeGreaterThan(0));
  return choices()
    .findDropdown()
    .findOptions()
    .map((option) => [
      option.findLabel().getElement().textContent,
      option.findDescription()?.getElement().textContent ?? '',
    ]);
}

const closeChoices = () => act(() => choices().closeDropdown());

async function choose(id: string) {
  await readOptions();
  act(() => choices().selectOptionByValue(id));
}

async function submit() {
  await waitFor(() => expect(isUsable(submitButton())).toBe(true));
  fireEvent.click(submitButton());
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the material records of a key', () => {
  it('asks a symmetric external key for every kind of record, a page at a time by the returned markers', async () => {
    const held = world({ CurrentKeyMaterialId: M2 }, [
      row(M1, 'NON_CURRENT', { KeyMaterialDescription: 'First' }),
      row(M2, 'CURRENT', {
        KeyMaterialDescription: 'Second',
        ExpirationModel: 'KEY_MATERIAL_EXPIRES',
        ValidTo: EXPIRY,
        RotationType: 'ON_DEMAND',
        RotationDate: ROTATED,
      }),
      row(M3, 'PENDING_ROTATION', { ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE' }),
    ]);
    const { records, calls } = open(held);
    await waitFor(() =>
      expect(rows()).toEqual([
        [M1, 'First', 'NON_CURRENTIMPORTED', '–', '–'],
        [
          M2,
          'Second',
          'CURRENTIMPORTED',
          `KEY_MATERIAL_EXPIRES${creationDateText(new Date(EXPIRY * 1000))}`,
          `ON_DEMAND${creationDateText(new Date(ROTATED * 1000))}`,
        ],
      ]),
    );
    fireEvent.click(pageButton('Next page of key material'));
    await waitFor(() =>
      expect(rows()).toEqual([[M3, '–', 'PENDING_ROTATIONIMPORTED', 'KEY_MATERIAL_DOES_NOT_EXPIRE', '–']]),
    );
    const asked = { KeyId: KEY, IncludeKeyMaterial: 'ALL_KEY_MATERIAL', Limit: MATERIAL_PAGE_SIZE };
    expect(records()).toEqual([
      { region: WEST, operation: 'ListKeyRotations', input: asked },
      { region: WEST, operation: 'ListKeyRotations', input: { ...asked, Marker: 'after-2' } },
    ]);
    expect(calls('ListKeyRotations')).toHaveLength(2);

    // The completed rotations are a list of their own.
    held.completed = [{ KeyMaterialId: M2, RotationType: 'ON_DEMAND', RotationDate: ROTATED }];
    fireEvent.click(within(content().getElement()).getByRole('tab', { name: 'Rotation' }));
    await waitFor(() => expect(text()).toContain('On-demand'));
    expect(calls('ListKeyRotations').filter((call) => !isRecords(call))[0]?.input).toEqual({ KeyId: KEY });
  });

  it.each([
    { kind: 'a generated key', metadata: { Origin: 'AWS_KMS' }, shown: false },
    { kind: 'an external RSA key', metadata: { KeySpec: 'RSA_2048' }, shown: true },
    { kind: 'an external HMAC key', metadata: { KeySpec: 'HMAC_256', CurrentKeyMaterialId: undefined }, shown: true },
  ])('asks nothing of the records of $kind', async ({ metadata, shown }) => {
    const { records } = open(world(metadata, [row(M1, 'CURRENT')]));
    await waitFor(() => expect(status()).toBe('Enabled'));
    expect(text().includes('KMS keeps no material records for this key spec.')).toBe(shown);
    expect(within(content().getElement()).queryAllByRole('button', { name: DELETE })).toHaveLength(shown ? 1 : 0);
    expect(records()).toHaveLength(0);
  });

  it.each([
    { spec: 'ML_DSA_44', usage: 'SIGN_VERIFY' },
    { spec: 'ML_KEM_768', usage: 'ENCAPSULATE_DECAPSULATE' },
  ])('says on the page that the emulator imports no material for $spec', async ({ spec, usage }) => {
    open(world({ ...EMPTY, KeyState: 'PendingImport', KeySpec: spec, KeyUsage: usage }));
    await waitFor(() => expect(status()).toBe('PendingImport'));
    const panel = content()
      .findAllContainers()
      .find((each) => each.findHeader()?.getElement().textContent?.includes('Key material'))
      ?.findContent()
      .getElement();
    // The words are in the panel itself, not only in the reason of its disabled button.
    expect(panel).toBeVisible();
    expect(panel).toHaveTextContent('ImportKeyMaterial — Not implemented by the emulator.');
    expect(panel).toHaveTextContent(
      `The emulator imports no material for the key spec ${spec}, so this key cannot get any.`,
    );
    expect(text()).not.toContain('what it returns of the imported material');
  });

  it.each([
    { visibleWidth: 348, scrollWidth: 720, compact: true, overflows: true },
    { visibleWidth: 348, scrollWidth: 348, compact: true, overflows: false },
    { visibleWidth: 949, scrollWidth: 1100, compact: false, overflows: true },
    { visibleWidth: 949, scrollWidth: 949, compact: false, overflows: false },
  ])(
    'keeps the state in sight at table width $visibleWidth/$scrollWidth and says when columns are out of it',
    async ({ visibleWidth, scrollWidth, compact, overflows }) => {
      const widthOf = (width: number) =>
        function (this: Element) {
          return this.querySelector(':scope > table') ? width : 0;
        };
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(widthOf(visibleWidth));
      vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(widthOf(scrollWidth));
      open(world({}, [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION')]));

      const first = () => rows().map((cells) => cells[0]);
      await waitFor(() =>
        expect(first()).toEqual(compact ? [`${M1}CURRENTIMPORTED`, `${M2}PENDING_ROTATIONIMPORTED`] : [M1, M2]),
      );
      expect(
        table()
          ?.findColumnHeaders()
          .map((header) => header.getElement().textContent),
      ).toEqual(
        compact
          ? ['Material ID and state', 'Description', 'Expiration', 'Rotation']
          : ['Material ID', 'Description', 'State', 'Expiration', 'Rotation'],
      );
      const hint = 'Scroll sideways to see all columns.';
      expect(table()?.findHeaderSlot()?.getElement().textContent?.includes(hint)).toBe(overflows);
      expect(screen.getByRole('table', { name: /^Key material/ })).toHaveAccessibleName(
        overflows ? `Key material. ${hint}` : 'Key material',
      );
    },
  );

  it('says when no record was returned', async () => {
    open(world({ ...EMPTY, KeyState: 'PendingImport' }));
    await waitFor(() => expect(table()?.getElement()).toHaveTextContent('No material records returned.'));
    expect(table()?.getElement()).toHaveTextContent('Material records and key status are reported separately.');
  });

  it('names a failed read and reads the records again on Retry', async () => {
    let failing = true;
    const { records } = open(world({}, [row(M1, 'CURRENT')]), (sent) =>
      failing && isRecords(sent) ? refusal('KMSInternalException', 'Not ready.') : undefined,
    );
    await waitFor(() => expect(table()?.getElement()).toHaveTextContent('Not ready.'));
    expect(table()?.getElement()).toHaveTextContent('ListKeyRotations');
    expect(text()).not.toContain('No material records returned.');
    expect(status()).toBe('Enabled');

    failing = false;
    fireEvent.click(within(table()?.getElement() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(ids()).toEqual([M1]));
    expect(records()).toHaveLength(2);
  });

  it.each([
    {
      what: 'repeated rows',
      metadata: {},
      materials: [row(M1, 'CURRENT'), row(M1, 'CURRENT')],
      shown: [
        [M1, 'CURRENTIMPORTED'],
        [M1, 'CURRENTIMPORTED'],
      ],
    },
    {
      what: 'a row without an ID',
      metadata: { ...EMPTY, KeyState: 'PendingImport' },
      materials: [row(undefined, 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' })],
      shown: [['–', 'NON_CURRENTPENDING_IMPORT']],
    },
    {
      what: 'expired material that is still listed as current',
      metadata: {
        KeyState: 'PendingImport',
        CurrentKeyMaterialId: undefined,
        ExpirationModel: 'KEY_MATERIAL_EXPIRES',
        ValidTo: 1_700_000_000,
      },
      materials: [row(M1, 'CURRENT', { ExpirationModel: 'KEY_MATERIAL_EXPIRES', ValidTo: 1_700_000_000 })],
      shown: [[M1, 'CURRENTIMPORTED']],
    },
  ])('shows $what as returned and the state DescribeKey gives', async ({ metadata, materials, shown }) => {
    open(world(metadata, materials));
    await waitFor(() => expect(rows().map(([id, , state]) => [id, state])).toEqual(shown));
    expect(status()).toBe('KeyState' in metadata ? metadata.KeyState : 'Enabled');
  });
});

describe('what can be deleted', () => {
  it.each(['Enabled', 'Disabled'])(
    'offers the fresh current and older versions of a key that is %s',
    async (KeyState) => {
      const held = world({ KeyState, CurrentKeyMaterialId: M1 }, [row(M1, 'CURRENT')]);
      const { records } = open(held);
      await waitFor(() => expect(ids()).toEqual([M1]));
      held.metadata.CurrentKeyMaterialId = M2;
      held.materials = [
        row(M1, 'NON_CURRENT', { KeyMaterialDescription: 'First' }),
        row(M2, 'CURRENT', { KeyMaterialDescription: 'Second' }),
        row(M2, 'PENDING_ROTATION'),
        row(M3, 'PENDING_ROTATION'),
        row(undefined, 'NON_CURRENT'),
        row('never-imported', 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' }),
      ];
      const before = records().length;
      await openDialog();
      // Three pages of two, each asked for with the limit of the table.
      expect(
        records()
          .slice(before)
          .map(({ input }) => [input.Limit, input.Marker]),
      ).toEqual([
        [MATERIAL_PAGE_SIZE, undefined],
        [MATERIAL_PAGE_SIZE, 'after-2'],
        [MATERIAL_PAGE_SIZE, 'after-4'],
      ]);
      expect(choices().findTrigger().getElement()).toHaveTextContent('Choose a version');
      type(KEY);
      expect(isUsable(submitButton())).toBe(false);
      expect(await readOptions()).toEqual([
        [M1, 'NON_CURRENT · First'],
        [M2, 'CURRENT · Second'],
      ]);
      expect(records().length).toBeGreaterThan(before + 3);
    },
  );

  it.each([
    { what: 'an enabled key without material', metadata: EMPTY, materials: [row(undefined, 'NON_CURRENT')] },
    {
      what: 'an enabled HMAC key without material',
      metadata: { ...EMPTY, KeySpec: 'HMAC_256' },
      materials: [],
    },
    { what: 'a key that waits for its import', metadata: { ...EMPTY, KeyState: 'PendingImport' }, materials: [] },
    { what: 'a key about to be deleted', metadata: { KeyState: 'PendingDeletion' }, materials: [row(M1, 'CURRENT')] },
    { what: 'an updating key', metadata: { KeyState: 'Updating' }, materials: [row(M1, 'CURRENT')] },
  ])('offers no deletion on $what', async ({ metadata, materials }) => {
    const { calls } = open(world(metadata, materials));
    await waitFor(() => expect(status()).toBeDefined());
    expect(isUsable(pageButton(DELETE))).toBe(false);
    fireEvent.click(pageButton(DELETE));
    expect(PAGE.findModal()).toBeNull();
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });

  it.each(['Enabled', 'Disabled'])(
    'deletes an older version by its ID from a key that is %s and names no current one',
    async (KeyState) => {
      const materials = [
        row(M3, 'PENDING_ROTATION'),
        row(undefined, 'NON_CURRENT'),
        // On the second page, which the table does not show.
        row(M1, 'NON_CURRENT', { KeyMaterialDescription: 'First' }),
      ];
      const { calls } = open(world({ ...EMPTY, KeyState }, materials));
      await openDialog();
      expect(await readOptions()).toEqual([[M1, 'NON_CURRENT · First']]);
      closeChoices();
      type(KEY);
      await submit();
      await waitFor(() => expect(flashText()).toContain(REQUESTED));
      expect(calls('DeleteImportedKeyMaterial')).toEqual([
        { region: WEST, operation: 'DeleteImportedKeyMaterial', input: { KeyId: KEY, KeyMaterialId: M1 } },
      ]);
    },
  );

  it.each([
    { what: 'nothing', materials: [] },
    { what: 'only pending versions', materials: [row(M2, 'PENDING_ROTATION'), row(M3, 'PENDING_ROTATION')] },
    { what: 'only a version without an ID', materials: [row(undefined, 'CURRENT')] },
    {
      what: 'only a version that was not imported',
      materials: [row(M1, 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' })],
    },
  ])('offers no deletion on a key that names no current version and lists $what', async ({ materials }) => {
    const reading = deferred();
    const { calls } = open(world(EMPTY, materials), (sent) =>
      isRecords(sent) ? reading.promise.then(() => undefined) : undefined,
    );
    await waitFor(() => expect(status()).toBe('Enabled'));
    expect(pageButton(DELETE)).toHaveAccessibleDescription('Wait for Studio to read the key material.');
    await reading.resolve(undefined);
    await waitFor(() =>
      expect(pageButton(DELETE)).toHaveAccessibleDescription('KMS returns no imported material for this key.'),
    );
    expect(isUsable(pageButton(DELETE))).toBe(false);
    fireEvent.click(pageButton(DELETE));
    expect(PAGE.findModal()).toBeNull();
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });

  it('never falls back to the key alone when the versions of a key without a current one are gone', async () => {
    const held = world(EMPTY, [row(M1, 'NON_CURRENT'), row(M2, 'NON_CURRENT')]);
    const { calls } = open(held);
    await waitFor(() => expect(isUsable(pageButton(DELETE))).toBe(true));
    // The dialog reads the records afresh as it opens.
    held.materials = [row(M3, 'PENDING_ROTATION')];
    await openDialog();
    type(KEY);
    await waitFor(() => expect(dialogText()).toContain('KMS returns no imported material for this key.'));
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });

  it('lets the records of a key without a current version be read again in the dialog', async () => {
    let failing = true;
    const held = world(EMPTY, [row(undefined, 'NON_CURRENT'), row(undefined, 'NON_CURRENT'), row(M1, 'NON_CURRENT')]);
    const { calls } = open(held, (sent) =>
      failing && isRecords(sent) && sent.input.Marker !== undefined
        ? refusal('KMSInternalException', 'Later.')
        : undefined,
    );
    await waitFor(() => expect(isUsable(pageButton(DELETE))).toBe(true));
    fireEvent.click(pageButton(DELETE));
    await waitFor(() => expect(dialogText()).toContain('Later.'));
    expect(isUsable(submitButton())).toBe(false);
    failing = false;
    fireEvent.click(within(dialog().getElement()).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(typedField()).toBeVisible());
    expect(await readOptions()).toEqual([[M1, 'NON_CURRENT']]);
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });

  it.each([
    {
      what: 'a later page fails',
      later: () => refusal('KMSInternalException', 'Later.'),
    },
    { what: 'the list goes on without a marker', later: () => ({ Rotations: [], Truncated: true }) },
    {
      what: 'the list repeats its marker',
      later: () => ({ Rotations: [], Truncated: true, NextMarker: 'after-2' }),
    },
  ])('decides nothing while $what, and reads again on Retry', async ({ later }) => {
    let failing = true;
    const held = world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT'), row(M3, 'NON_CURRENT')]);
    const { calls } = open(held, (sent) =>
      failing && isRecords(sent) && sent.input.Marker !== undefined ? later() : undefined,
    );
    await waitFor(() => expect(ids()).toEqual([M1, M2]));
    fireEvent.click(pageButton(DELETE));
    await waitFor(() => expect(dialogText()).toContain('ListKeyRotations'));
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(dialog().findContent().findSelect()).toBeNull();

    failing = false;
    fireEvent.click(within(dialog().getElement()).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(typedField()).toBeVisible());
    expect(await readOptions()).toHaveLength(3);
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });

  it('withdraws a chosen version that is no longer listed and puts no other in its place', async () => {
    const held = world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')]);
    const { calls } = open(held);
    await openDialog();
    await choose(M2);
    type(KEY);
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    held.materials = [row(M1, 'CURRENT')];
    await readOptions();
    closeChoices();
    await waitFor(() => expect(dialogText()).toContain('This version is no longer listed as current or non-current.'));
    expect(choices().findTrigger().getElement()).toHaveTextContent(M2);
    expect(isUsable(submitButton())).toBe(false);
    fireEvent.click(submitButton());
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
  });
});

describe('deleting imported material', () => {
  it.each([
    {
      what: 'the chosen older version',
      held: () => world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')]),
      pick: M2,
      input: { KeyId: KEY, KeyMaterialId: M2 },
      removes: 'This removes the selected material from',
    },
    {
      what: 'the only version',
      held: () => world({}, [row(M1, 'CURRENT')]),
      pick: undefined,
      input: { KeyId: KEY, KeyMaterialId: M1 },
      removes: 'This removes the selected material from',
    },
    {
      what: 'the key alone when no record has an ID',
      held: () => world({}, [row(undefined, 'CURRENT')]),
      pick: undefined,
      input: { KeyId: KEY },
      removes: 'This removes the imported key material from',
    },
    {
      what: 'the key alone for HMAC material',
      held: () => world({ KeySpec: 'HMAC_256', CurrentKeyMaterialId: undefined }),
      pick: undefined,
      input: { KeyId: KEY },
      removes: 'This removes the imported key material from',
    },
  ])('sends $what once, after the exact key ID', async ({ held, pick, input, removes }) => {
    const write = deferred();
    const { calls } = open(held(), ({ operation }) =>
      operation === 'DeleteImportedKeyMaterial' ? write.promise : undefined,
    );
    await openDialog();
    if (pick !== undefined) await choose(pick);
    expect(dialogText()).toContain(
      `${removes} ${KEY} in ${WEST}. You may need the same material to use this key again.`,
    );
    for (const wrong of ['', KEY.toUpperCase(), `${KEY} `, KEY.slice(1)]) {
      type(wrong);
      expect(isUsable(submitButton())).toBe(false);
      fireEvent.click(submitButton());
    }
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);

    type(KEY);
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    const button = submitButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(calls('DeleteImportedKeyMaterial')).toHaveLength(1));
    await write.resolve({});
    await waitFor(() => expect(flashText()).toContain(REQUESTED));
    expect(PAGE.findModal()).toBeNull();
    expect(calls('DeleteImportedKeyMaterial')).toEqual([
      { region: WEST, operation: 'DeleteImportedKeyMaterial', input },
    ]);
  });

  it('shows the whole ID of the chosen version below the field', async () => {
    const long = 'c0de'.repeat(16);
    open(world({}, [row(M1, 'CURRENT'), row(long, 'NON_CURRENT', { KeyMaterialDescription: 'Older' })]));
    await openDialog();
    const selected = () => within(dialog().getElement()).queryByRole('group', { name: 'Selected version' });
    expect(selected()).toBeNull();
    await choose(long);
    expect(within(selected() as HTMLElement).getByText(long)).toBeVisible();
    expect(selected()).toHaveTextContent('NON_CURRENT · Older');
    await choose(M1);
    expect(selected()).toHaveTextContent(M1);
    expect(selected()).not.toHaveTextContent(long);
  });

  it('writes nothing on Cancel', async () => {
    const { calls } = open(world({}, [row(M1, 'CURRENT')]));
    await openDialog();
    type(KEY);
    fireEvent.click(within(dialog().getElement()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    await openDialog();
    expect(typedField()).toHaveValue('');
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(0);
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
      said: 'DeleteImportedKeyMaterial was refused: Not you.',
    },
    {
      kind: '501',
      given: () => refusal('NotImplemented', 'No.', 501),
      said: '501 Not Implemented for DeleteImportedKeyMaterial',
    },
  ])('keeps the choice and the typed ID after a $kind', async ({ kind, given, said }) => {
    const { calls } = open(world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')]), ({ operation }) =>
      operation === 'DeleteImportedKeyMaterial' ? given() : undefined,
    );
    await openDialog();
    await choose(M2);
    type(KEY);
    await submit();
    await waitFor(() => expect(dialogText()).toContain(said));
    expect(choices().findTrigger().getElement()).toHaveTextContent(M2);
    expect(typedField()).toHaveValue(KEY);
    expect(notice()).toBeNull();
    // Only a 501 makes the same kind of version unavailable, and only that kind.
    expect(isUsable(submitButton())).toBe(kind !== '501');
    await choose(M1);
    await waitFor(() => expect(isUsable(submitButton())).toBe(true));
    expect(calls('DeleteImportedKeyMaterial')).toHaveLength(1);
    expect(isUsable(pageButton('Schedule key deletion'))).toBe(true);
  });

  it('keeps the action of a key without records visible and unavailable after a 501', async () => {
    open(world({ KeySpec: 'HMAC_256', CurrentKeyMaterialId: undefined }), ({ operation }) =>
      operation === 'DeleteImportedKeyMaterial' ? refusal('NotImplemented', 'No.', 501) : undefined,
    );
    await openDialog();
    type(KEY);
    await submit();
    await waitFor(() => expect(dialogText()).toContain('Not implemented by the emulator (DeleteImportedKeyMaterial)'));
    fireEvent.click(within(dialog().getElement()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(isUsable(pageButton(DELETE))).toBe(false);
    expect(pageButton(DELETE)).toHaveAccessibleDescription(
      'Not implemented by the emulator (DeleteImportedKeyMaterial).',
    );
  });
});

/** Deletes M1, which leaves the emulator holding `after`, with every later read of the key held back. */
async function deleteWithHeldReads(after: Partial<World>) {
  const reads: { key: ReturnType<typeof deferred>[]; records: ReturnType<typeof deferred>[] } = {
    key: [],
    records: [],
  };
  const held = world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')]);
  let holding = false;
  const page = open(held, (sent) => {
    if (sent.operation === 'DeleteImportedKeyMaterial') {
      Object.assign(held, after);
      holding = true;
      return {};
    }
    const kind = sent.operation === 'DescribeKey' ? 'key' : isRecords(sent) ? 'records' : undefined;
    if (!holding || kind === undefined) return undefined;
    const read = deferred();
    reads[kind].push(read);
    return read.promise.then((given) => given ?? heldAnswer(held, sent));
  });
  await waitFor(() => expect(ids()).toEqual([M1, M2]));
  await openDialog();
  await choose(M1);
  type(KEY);
  const lists = page.calls('ListKeys').length;
  await submit();
  await waitFor(() => expect(noticeText()).toContain(REQUESTED));
  await waitFor(() => expect([reads.key.length, reads.records.length]).toEqual([1, 1]));
  /** Answers every held read of one kind, and lets later ones through once both kinds are released. */
  const release = async (kind: keyof typeof reads, given?: () => unknown) => {
    for (const read of reads[kind].splice(0)) await read.resolve(given?.());
  };
  return {
    ...page,
    held,
    lists,
    release,
    letThrough: () => {
      holding = false;
    },
  };
}

describe('the reads after an accepted deletion', () => {
  const PENDING_IMPORT = {
    metadata: { Origin: 'EXTERNAL', KeyState: 'PendingImport' },
    materials: [row(undefined, 'NON_CURRENT', { ImportState: 'PENDING_IMPORT' })],
  };
  const STILL_ENABLED = {
    metadata: { Origin: 'EXTERNAL', CurrentKeyMaterialId: M2, ExpirationModel: 'KEY_MATERIAL_DOES_NOT_EXPIRE' },
    materials: [row(M2, 'CURRENT'), row(M2, 'CURRENT')],
  };
  const results = [
    { name: 'PendingImport', after: PENDING_IMPORT, state: 'PendingImport', left: ['–'] },
    { name: 'still Enabled with repeated rows', after: STILL_ENABLED, state: 'Enabled', left: [M2, M2] },
  ];
  const orders = [
    { order: 'the key first', kinds: ['key', 'records'] as const },
    { order: 'the records first', kinds: ['records', 'key'] as const },
  ];

  it.each(results.flatMap((result) => orders.map((order) => ({ ...result, ...order }))))(
    'show the key $name, with $order',
    async ({ after, state, left, kinds }) => {
      const page = await deleteWithHeldReads(after);
      expect(isUsable(pageButton(DELETE))).toBe(false);
      await page.release(kinds[0]);
      expect(flashText()).not.toContain(REQUESTED);
      page.letThrough();
      await page.release(kinds[1]);

      await waitFor(() => expect(flashText()).toContain(`${REQUESTED} KMS returns the key as ${state}.`));
      await waitFor(() => expect(status()).toBe(state));
      await waitFor(() => expect(ids()).toEqual(left));
      expect(notice()).toBeNull();
      await waitFor(() => expect(page.calls('ListKeys').length).toBeGreaterThan(page.lists));
      expect(page.calls('DeleteImportedKeyMaterial')).toHaveLength(1);
    },
  );

  it.each([
    { what: 'the key', kind: 'key', other: 'records', operation: 'DescribeKey' },
    { what: 'the records', kind: 'records', other: 'key', operation: 'ListKeyRotations' },
  ] as const)('leave the deletion unverified when $what cannot be read, and recover without it', async (failed) => {
    const page = await deleteWithHeldReads(PENDING_IMPORT);
    page.letThrough();
    await page.release(failed.other);
    await page.release(failed.kind, () => refusal('KMSInternalException', 'Later.'));
    await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
    expect(noticeText()).toContain(REQUESTED);
    expect(noticeText()).toContain(`${failed.operation} in ${WEST}`);
    expect(flashText()).not.toContain('KMS returns the key as');
    expect(isUsable(pageButton(DELETE))).toBe(false);

    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(flashText()).toContain('KMS returns the key as PendingImport.'));
    expect(notice()).toBeNull();
    await waitFor(() => expect(ids()).toEqual(['–']));
    expect(page.calls('DeleteImportedKeyMaterial')).toHaveLength(1);
  });

  it('start the records again from their first page', async () => {
    const held = world({}, [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT'), row(M3, 'NON_CURRENT')]);
    open(held, ({ operation }) => {
      if (operation === 'DeleteImportedKeyMaterial') held.materials = [row(M1, 'CURRENT'), row(M2, 'NON_CURRENT')];
      return undefined;
    });
    await waitFor(() => expect(ids()).toEqual([M1, M2]));
    fireEvent.click(pageButton('Next page of key material'));
    await waitFor(() => expect(ids()).toEqual([M3]));
    await openDialog();
    await choose(M3);
    type(KEY);
    await submit();
    await waitFor(() => expect(flashText()).toContain(REQUESTED));
    await waitFor(() => expect(ids()).toEqual([M1, M2]));
  });

  it('say nothing on the page of another key', async () => {
    const page = await deleteWithHeldReads(PENDING_IMPORT);
    page.letThrough();
    page.held.metadata = { Origin: 'AWS_KMS' };
    await page.go(keyPath(OTHER_KEY, WEST));
    await waitFor(() => expect(text()).toContain(`Key ${OTHER_KEY}`));
    await page.release('key', () => missing());
    await page.release('records');
    expect(notice()).toBeNull();
    expect(flashText()).not.toContain(REQUESTED);
    expect(status()).toBe('Enabled');
    expect(page.calls('DeleteImportedKeyMaterial')).toHaveLength(1);
  });
});
