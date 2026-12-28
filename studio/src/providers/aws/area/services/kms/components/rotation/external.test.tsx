import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AwsArea from '../../../../index';
import { keyPath } from '../../paths';
import { useCustomerKeys } from '../../queries';
import { READBACK } from '../../reconcile';

// Rotation of keys whose material is imported, and of replicas, on the page of the key in WEST. A rotation is asked for
// once and is complete only when the staged version is current and a completed rotation of it is listed.

const HOME = 'us-east-1';
const WEST = 'us-west-2';
const KEY = 'mrk-1234567890abcdef1234567890abcdef';
const OTHER_KEY = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const M1 = 'material-one';
const M2 = 'material-two';
const M3 = 'material-three';
const ROTATE = 'Rotate now';
const REQUESTED = 'On-demand rotation requested.';
const COMPLETED = `On-demand rotation completed. The current material is ${M2}.`;
const PENDING = 'The change is still pending. Refresh to check its status.';
const UNVERIFIED = 'Could not verify the change. Retry the read before submitting again.';
const STAGE_FIRST = 'Stage new material before rotating this key.';
const ROTATED = 1_795_500_000;
const PAGE = createWrapper(document.body);
let nextPort = 9220;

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
    case 'GetKeyRotationStatus':
      return { KeyId: sent.input.KeyId, KeyRotationEnabled: false };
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

const text = () => content().getElement().textContent ?? '';
const flashText = () => content().findFlashbar()?.getElement().textContent ?? '';
const notice = () => screen.queryByRole('group', { name: 'Requested change' });
const noticeText = () => notice()?.textContent ?? '';
const isUsable = (button: HTMLElement) =>
  !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true';
const pageButton = (name: string) => within(content().getElement()).getByRole('button', { name });

/** A key with M2 staged beside its current M1. */
const staged = (metadata: Row = {}) => world(metadata, [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION')]);
const completedRow = (id: string, date = ROTATED): Row =>
  row(id, 'CURRENT', { RotationType: 'ON_DEMAND', RotationDate: date });
/** What KMS holds once the rotation to M2 is complete. */
const settle = (held: World) =>
  Object.assign(held, {
    metadata: { ...held.metadata, CurrentKeyMaterialId: M2 },
    materials: [row(M1, 'NON_CURRENT'), completedRow(M2)],
    completed: [...held.completed, completedRow(M2)],
  });
const relationship = (role: 'PRIMARY' | 'REPLICA') => {
  const named = (region: string) => ({ Arn: `arn:aws:kms:${region}:000000000000:key/${KEY}`, Region: region });
  return {
    MultiRegion: true,
    MultiRegionConfiguration: {
      MultiRegionKeyType: role,
      PrimaryKey: named(role === 'PRIMARY' ? WEST : HOME),
      ReplicaKeys: [named(role === 'PRIMARY' ? HOME : WEST)],
    },
  };
};

const material = () => screen.queryByRole('group', { name: 'Rotation of imported material' });
const history = () =>
  content()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.getElement().textContent?.includes('Rotation history'));

async function openRotation(held: World, answer?: Answer) {
  const page = open(held, answer);
  await waitFor(() => expect(text()).toContain('Key metadata'));
  fireEvent.click(within(content().getElement()).getByRole('tab', { name: 'Rotation' }));
  await waitFor(() => expect(text()).toContain('Automatic rotation'));
  return page;
}

async function rotate() {
  await waitFor(() => expect(isUsable(pageButton(ROTATE))).toBe(true));
  fireEvent.click(pageButton(ROTATE));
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
  vi.unstubAllGlobals();
});

describe('what a role and an origin allow', () => {
  it.each([{ Origin: 'AWS_KMS' }, { Origin: 'EXTERNAL' }])(
    'leaves a replica of $Origin origin read only',
    async (origin) => {
      const { calls } = await openRotation(staged({ ...relationship('REPLICA'), ...origin }));
      const reason = `Only the primary key takes this action. Open the key in ${HOME}.`;
      await waitFor(() => expect(text()).toContain('Enable automatic rotation'));
      for (const name of ['Enable automatic rotation', ROTATE]) {
        expect(isUsable(pageButton(name))).toBe(false);
        expect(pageButton(name)).toHaveAccessibleDescription(reason);
        fireEvent.click(pageButton(name));
      }
      expect(material()).toBeNull();
      expect(history()?.getElement()).toHaveTextContent('No completed rotations');
      expect(calls('RotateKeyOnDemand')).toHaveLength(0);
      expect(calls('EnableKeyRotation')).toHaveLength(0);
    },
  );

  it('leaves a generated primary its controls', async () => {
    const { calls } = await openRotation(world({ ...relationship('PRIMARY'), Origin: 'AWS_KMS' }));
    await waitFor(() => expect(isUsable(pageButton('Enable automatic rotation'))).toBe(true));
    await rotate();
    await waitFor(() => expect(flashText()).toContain(REQUESTED));
    expect(calls('RotateKeyOnDemand')).toEqual([
      { region: WEST, operation: 'RotateKeyOnDemand', input: { KeyId: KEY } },
    ]);
    expect(notice()).toBeNull();
  });

  it.each([
    { kind: 'single-Region key', metadata: {} },
    { kind: 'primary', metadata: relationship('PRIMARY') },
  ])('rotates an external $kind to its staged version by its regional ID', async ({ metadata }) => {
    const held = staged(metadata);
    const { calls } = await openRotation(held, ({ operation }) => {
      if (operation === 'RotateKeyOnDemand') settle(held);
      return undefined;
    });
    await waitFor(() => expect(material()).toHaveTextContent(`Current material${M1}`));
    await waitFor(() => expect(material()).toHaveTextContent(`Staged material${M2}`));
    expect(isUsable(pageButton('Enable automatic rotation'))).toBe(false);
    expect(pageButton('Enable automatic rotation')).toHaveAccessibleDescription(
      'KMS rotates only material it generates. The material of this key is imported.',
    );
    await rotate();
    await waitFor(() => expect(flashText()).toContain(COMPLETED));
    expect(calls('RotateKeyOnDemand')).toEqual([
      { region: WEST, operation: 'RotateKeyOnDemand', input: { KeyId: KEY } },
    ]);
  });

  it('names each replica of an external primary, what it needs around a rotation, and the way to it', async () => {
    const IRELAND = 'eu-west-1';
    const metadata = relationship('PRIMARY');
    metadata.MultiRegionConfiguration.ReplicaKeys.push({
      Arn: `arn:aws:kms:${IRELAND}:000000000000:key/${KEY}`,
      Region: IRELAND,
    });
    await openRotation(staged(metadata));
    const replicas = screen.getByRole('group', { name: 'Imported material of the replicas' });
    expect(replicas).toHaveTextContent('Each replica keeps its own imported material.');
    expect(replicas).toHaveTextContent('import the staged version into each replica in its own Region');
    expect(replicas).toHaveTextContent('After the rotation, sync each replica');
    const links = within(replicas).getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [HOME, keyPath(KEY, HOME)],
      [IRELAND, keyPath(KEY, IRELAND)],
    ]);
  });

  it.each([
    { kind: 'an external single-Region key', metadata: {} },
    { kind: 'an external replica', metadata: relationship('REPLICA') },
    { kind: 'a generated primary', metadata: { ...relationship('PRIMARY'), Origin: 'AWS_KMS' } },
    { kind: 'an external HMAC primary', metadata: { ...relationship('PRIMARY'), KeySpec: 'HMAC_256' } },
  ])('says nothing of replicas and their material on $kind', async ({ metadata }) => {
    await openRotation(staged(metadata));
    expect(screen.queryByRole('group', { name: 'Imported material of the replicas' })).toBeNull();
  });

  it.each([
    { what: 'nothing is staged', held: () => world({}, [row(M1, 'CURRENT')]), reason: STAGE_FIRST },
    {
      what: 'the staged version is already current',
      held: () => world({}, [row(M1, 'CURRENT'), row(M1, 'PENDING_ROTATION')]),
      reason: STAGE_FIRST,
    },
    {
      what: 'the staged version has no ID',
      held: () => world({}, [row(M1, 'CURRENT'), row(undefined, 'PENDING_ROTATION')]),
      reason: STAGE_FIRST,
    },
    {
      what: 'KMS names no current version',
      held: () => staged({ CurrentKeyMaterialId: undefined }),
      reason: STAGE_FIRST,
    },
    {
      what: 'two versions are staged',
      held: () => world({}, [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION'), row(M3, 'PENDING_ROTATION')]),
      reason: 'No unique material target available.',
    },
    {
      what: 'one of two staged versions has no ID',
      held: () => world({}, [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION'), row(undefined, 'PENDING_ROTATION')]),
      reason: 'No unique material target available. Another pending version has no ID.',
    },
    {
      what: 'the key is Disabled',
      held: () => staged({ KeyState: 'Disabled' }),
      reason: 'The key must be Enabled. It is Disabled.',
    },
    {
      what: 'the key is not symmetric',
      held: () => staged({ KeySpec: 'HMAC_256' }),
      reason: 'Only a symmetric encryption key rotates imported material.',
    },
  ])('asks for no rotation while $what', async ({ held, reason }) => {
    const { calls } = await openRotation(held());
    await waitFor(() => expect(pageButton(ROTATE)).toHaveAccessibleDescription(reason));
    expect(isUsable(pageButton(ROTATE))).toBe(false);
    fireEvent.click(pageButton(ROTATE));
    expect(calls('RotateKeyOnDemand')).toHaveLength(0);
  });

  it('rotates to the staged version beside a pending row that holds no imported material', async () => {
    const unimported = row(undefined, 'PENDING_ROTATION', { ImportState: 'PENDING_IMPORT' });
    const { calls } = await openRotation(world({}, [row(M1, 'CURRENT'), unimported, row(M2, 'PENDING_ROTATION')]));
    await rotate();
    await waitFor(() => expect(calls('RotateKeyOnDemand')).toHaveLength(1));
  });

  it('asks for no rotation from a part of the records, and reads them again on Retry', async () => {
    let failing = true;
    const held = world({}, [row(M1, 'CURRENT'), row(M2, 'PENDING_ROTATION'), row(M3, 'NON_CURRENT')]);
    const { calls } = await openRotation(held, (sent) =>
      failing && isRecords(sent) && sent.input.Marker !== undefined
        ? refusal('KMSInternalException', 'Later.')
        : undefined,
    );
    await waitFor(() => expect(material()).toHaveTextContent('Later.'));
    expect(isUsable(pageButton(ROTATE))).toBe(false);
    fireEvent.click(pageButton(ROTATE));
    expect(calls('RotateKeyOnDemand')).toHaveLength(0);
    failing = false;
    fireEvent.click(within(material() as HTMLElement).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(isUsable(pageButton(ROTATE))).toBe(true));
  });
});

describe('a rotation of imported material', () => {
  it.each([
    {
      kind: 'refusal',
      given: () => refusal('UnsupportedOperationException', 'Nothing staged.'),
      said: 'Nothing staged.',
    },
    {
      kind: '501',
      given: () => refusal('NotImplemented', 'No.', 501),
      said: '501 Not Implemented for RotateKeyOnDemand',
    },
  ])('tells a $kind and sends one request for two presses', async ({ kind, given, said }) => {
    const write = deferred();
    const { calls } = await openRotation(staged(), ({ operation }) =>
      operation === 'RotateKeyOnDemand' ? write.promise : undefined,
    );
    await waitFor(() => expect(isUsable(pageButton(ROTATE))).toBe(true));
    const button = pageButton(ROTATE);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(calls('RotateKeyOnDemand')).toHaveLength(1));
    await write.resolve(given());
    await waitFor(() => expect(flashText()).toContain(said));
    expect(notice()).toBeNull();
    expect(flashText()).not.toContain(REQUESTED);
    await waitFor(() => expect(isUsable(pageButton(ROTATE))).toBe(kind !== '501'));
    expect(calls('RotateKeyOnDemand')).toHaveLength(1);
    // The 501 is about the rotation alone.
    fireEvent.click(within(content().getElement()).getByRole('tab', { name: 'Details' }));
    await waitFor(() => expect(isUsable(pageButton('Delete imported key material'))).toBe(true));
  });

  const KINDS = ['key', 'records', 'completed', 'status'] as const;
  type Kind = (typeof KINDS)[number];
  const kindOf = (sent: Sent): Kind | undefined => {
    if (sent.operation === 'DescribeKey') return 'key';
    if (sent.operation === 'GetKeyRotationStatus') return 'status';
    if (sent.operation !== 'ListKeyRotations') return undefined;
    return isRecords(sent) ? 'records' : 'completed';
  };

  /** Asks for the rotation, accepted by an emulator that has not completed it, with every later read held back. */
  async function requestWithHeldReads(held = staged()) {
    const reads: { kind: Kind; sent: Sent; read: ReturnType<typeof deferred> }[] = [];
    let holding = false;
    const page = await openRotation(held, (sent) => {
      if (sent.operation === 'RotateKeyOnDemand') holding = true;
      const kind = kindOf(sent);
      if (!holding || kind === undefined) return undefined;
      const read = deferred();
      reads.push({ kind, sent, read });
      return read.promise;
    });
    const lists = page.calls('ListKeys').length;
    await rotate();
    await waitFor(() => expect(noticeText()).toContain(REQUESTED));
    return {
      ...page,
      held,
      lists,
      waiting: (kind: Kind) => reads.filter((each) => each.kind === kind).length,
      release: async (kind: Kind, given?: () => unknown) => {
        for (const each of reads.filter((read) => read.kind === kind)) {
          reads.splice(reads.indexOf(each), 1);
          await each.read.resolve(given === undefined ? heldAnswer(held, each.sent) : given());
        }
      },
      letThrough: () => {
        holding = false;
      },
    };
  }

  it.each([
    { order: 'the key first', kinds: KINDS },
    { order: 'the key last', kinds: [...KINDS].reverse() },
    { order: 'the lists first', kinds: ['completed', 'records', 'key', 'status'] as const },
  ])('is complete only with a new current version and its completed rotation, $order', async ({ kinds }) => {
    const page = await requestWithHeldReads();
    const { held, calls } = page;
    const answerAll = async () => {
      await waitFor(() => expect(KINDS.map((kind) => page.waiting(kind) > 0)).toEqual(KINDS.map(() => true)));
      for (const kind of kinds) await page.release(kind);
    };
    // Accepted, and nothing has changed yet.
    await answerAll();
    await waitFor(() => expect(noticeText()).toContain(`The current material is ${M1}.`));
    expect(isUsable(pageButton(ROTATE))).toBe(false);

    settle(held);
    await waitFor(() => expect(KINDS.map((kind) => page.waiting(kind) > 0)).toEqual(KINDS.map(() => true)));
    page.letThrough();
    for (const kind of kinds) {
      expect(flashText()).not.toContain(COMPLETED);
      await page.release(kind);
    }
    await waitFor(() => expect(flashText()).toContain(COMPLETED));
    expect(notice()).toBeNull();
    await waitFor(() => expect(history()?.findRows()).toHaveLength(1));
    await waitFor(() => expect(material()).toHaveTextContent(`Current material${M2}`));
    await waitFor(() => expect(material()).toHaveTextContent(STAGE_FIRST));
    await waitFor(() => expect(calls('ListKeys').length).toBeGreaterThan(page.lists));
    expect(calls('RotateKeyOnDemand')).toHaveLength(1);
  });

  it('is not confirmed by an earlier rotation, by an unchanged current version or by the current version alone', async () => {
    const held = staged();
    // M2 was current once before and is staged again.
    held.completed = [completedRow(M2, ROTATED - 5000), completedRow(M1, ROTATED - 1000)];
    const { calls } = await openRotation(held);
    await rotate();
    await waitFor(() => expect(noticeText()).toContain(`The current material is ${M1}.`));

    held.metadata.CurrentKeyMaterialId = M2;
    held.materials = [row(M1, 'NON_CURRENT'), row(M2, 'CURRENT')];
    await waitFor(() => expect(noticeText()).toContain('Its completed rotation is not listed yet.'));
    expect(flashText()).not.toContain(COMPLETED);

    held.completed.push(completedRow(M2));
    await waitFor(() => expect(flashText()).toContain(COMPLETED));
    expect(calls('RotateKeyOnDemand')).toHaveLength(1);
  });

  it('stays pending after its rounds and is read again on Refresh', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const held = staged();
    const { calls } = await openRotation(held);
    await rotate();
    await waitFor(() => expect(noticeText()).toContain(REQUESTED));
    for (let round = 0; round < READBACK.rounds; round += 1) {
      await act(() => vi.advanceTimersByTimeAsync(READBACK.intervalMs));
    }
    await waitFor(() => expect(noticeText()).toContain(PENDING));
    expect(isUsable(pageButton(ROTATE))).toBe(false);
    settle(held);
    fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(flashText()).toContain(COMPLETED));
    expect(calls('RotateKeyOnDemand')).toHaveLength(1);
  });

  it.each([
    { kind: 'records', operation: 'ListKeyRotations' },
    { kind: 'completed', operation: 'ListKeyRotations' },
    { kind: 'status', operation: 'GetKeyRotationStatus' },
    { kind: 'key', operation: 'DescribeKey' },
  ] as const)(
    'is unverified when the read of the $kind fails, and recovers with reads alone',
    async ({ kind, operation }) => {
      const page = await requestWithHeldReads();
      settle(page.held);
      await waitFor(() => expect(KINDS.map((each) => page.waiting(each) > 0)).toEqual(KINDS.map(() => true)));
      page.letThrough();
      await page.release(kind, () => refusal('KMSInternalException', 'Later.'));
      for (const each of KINDS) await page.release(each);
      await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
      expect(noticeText()).toContain(REQUESTED);
      expect(noticeText()).toContain(`${operation} in ${WEST}`);
      expect(flashText()).not.toContain(COMPLETED);

      fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(flashText()).toContain(COMPLETED));
      expect(page.calls('RotateKeyOnDemand')).toHaveLength(1);
    },
  );

  it('says nothing on the page of another key', async () => {
    const page = await requestWithHeldReads();
    settle(page.held);
    page.letThrough();
    await page.go(keyPath(OTHER_KEY, WEST));
    await waitFor(() => expect(text()).toContain(`Key ${OTHER_KEY}`));
    for (const kind of KINDS) await page.release(kind);
    expect(notice()).toBeNull();
    expect(flashText()).not.toContain(COMPLETED);
    expect(page.calls('RotateKeyOnDemand')).toHaveLength(1);
  });
});

describe('a key that goes missing after an accepted change of its material', () => {
  const deletion = {
    name: 'deletion',
    operation: 'DeleteImportedKeyMaterial',
    requested: 'Material deletion requested.',
    recovered: 'KMS returns the key as Enabled.',
    ask: async () => {
      fireEvent.click(within(content().getElement()).getByRole('tab', { name: 'Details' }));
      await waitFor(() => expect(isUsable(pageButton('Delete imported key material'))).toBe(true));
      fireEvent.click(pageButton('Delete imported key material'));
      const field = await screen.findByRole('textbox', { name: `Type ${KEY} to confirm.` });
      fireEvent.change(field, { target: { value: KEY } });
      const submit = within(PAGE.findModal()?.getElement() as HTMLElement).getByRole('button', {
        name: 'Delete imported key material',
      });
      await waitFor(() => expect(isUsable(submit)).toBe(true));
      fireEvent.click(submit);
    },
    reads: ['DescribeKey', 'records'],
  };
  const rotation = {
    name: 'rotation',
    operation: 'RotateKeyOnDemand',
    requested: REQUESTED,
    recovered: COMPLETED,
    ask: rotate,
    reads: ['DescribeKey', 'records', 'ListKeyRotations', 'GetKeyRotationStatus'],
  };

  it.each([deletion, rotation])(
    'keeps the $name and its warning before the lists answer, and recovers with reads alone',
    async ({ operation, requested, recovered, ask, reads }) => {
      const held = staged();
      const lists = deferred();
      let gone = false;
      const { calls } = await openRotation(held, (sent) => {
        if (sent.operation === operation) {
          gone = true;
          return {};
        }
        if (!gone) return undefined;
        if (sent.operation === 'DescribeKey') return missing();
        return sent.operation === 'ListKeyRotations' ? lists.promise : undefined;
      });
      await ask();
      await waitFor(() => expect(noticeText()).toContain(UNVERIFIED));
      expect(noticeText()).toContain(requested);
      expect(noticeText()).toContain(`DescribeKey in ${WEST}: the key was not found`);
      await waitFor(() => expect(text()).toContain('Key not found'));
      expect(content().findTabs()?.getElement()).not.toBeVisible();

      const count = (name: string) =>
        name === 'records' ? calls('ListKeyRotations').filter(isRecords).length : calls(name).length;
      const before = reads.map(count);
      gone = false;
      if (operation === 'RotateKeyOnDemand') settle(held);
      fireEvent.click(within(notice() as HTMLElement).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(flashText()).toContain(recovered));
      expect(notice()).toBeNull();
      expect(text()).not.toContain('Key not found');
      expect(reads.map(count).every((now, index) => now > (before[index] ?? 0))).toBe(true);
      await lists.resolve({ Rotations: [], Truncated: false });
      expect(calls(operation)).toHaveLength(1);
    },
  );
});
