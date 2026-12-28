import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { creationDateText } from '../../../components/format-date';
import AwsArea from '../../../index';
import { KEY_LIST_PATH, keyPath, regionalPath } from '../paths';
import { useCustomerKeys } from '../queries';
import { KEY_CREATE_PATH } from './create';

// Specialized keys: what the create form offers and sends, and what a key's page shows and allows from DescribeKey.

const WEST = 'us-west-2';
const CAPE = 'af-south-1';
const KEY = 'mrk-1234567890abcdef1234567890abcdef';
const OTHER = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const POLICY = '{"Version":"2012-10-17","Statement":[]}';
const SINGLE = `Create a key in ${WEST}.`;
const PRIMARY = `Create a primary key in ${WEST} that can have replicas.`;
const BYPASS = 'Bypass policy lockout check';
const PAGE = createWrapper(document.body);
let nextPort = 8920;

interface Sent {
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const regions = () =>
  new Response(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo>${[
      'us-east-1',
      WEST,
      CAPE,
    ]
      .map((name) => `<item><regionName>${name}</regionName><optInStatus>opted-in</optInStatus></item>`)
      .join('')}</regionInfo></DescribeRegionsResponse>`,
    { headers: { 'content-type': 'text/xml' } },
  );

function metadataOf(region: string, extra: Record<string, unknown> = {}) {
  return {
    KeyMetadata: {
      KeyId: KEY,
      Arn: `arn:aws:kms:${region}:000000000000:key/${KEY}`,
      KeyManager: 'CUSTOMER',
      KeyState: 'Enabled',
      KeySpec: 'SYMMETRIC_DEFAULT',
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      Description: `Key in ${region}`,
      CreationDate: 1_795_000_000,
      ...extra,
    },
  };
}

function defaultAnswer({ operation, region }: Sent): unknown {
  switch (operation) {
    case 'DescribeRegions':
      return regions();
    case 'ListKeys':
      return { Keys: [{ KeyId: KEY }], Truncated: false };
    case 'CreateKey':
    case 'DescribeKey':
      return metadataOf(region);
    case 'ListAliases':
      return { Aliases: [], Truncated: false };
    case 'ListResourceTags':
      return { Tags: [], Truncated: false };
    default:
      return {};
  }
}

/** Reads the key list beside the page, so a write's invalidation of it is a read of its own. */
function ListObserver({ endpoint }: { endpoint: string }) {
  const { items } = useCustomerKeys(endpoint, true, 0, WEST);
  return <output aria-label="List read">{(items ?? []).map(({ description }) => description).join()}</output>;
}

function open(address: string, answer: Answer = () => undefined, observeList = false) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9328, endpoint: 'https://127.0.0.1:9328' };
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
    const given = (await answer(call)) ?? defaultAnswer(call);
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
  const router = createMemoryRouter([{ path: '/aws/*', Component: Frame }], { initialEntries: [address] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      {observeList && <ListObserver endpoint={engineOrigin} />}
    </QueryClientProvider>,
  );
  return {
    calls: (operation: string) => sent.filter((call) => call.operation === operation),
    address: () => router.state.location.pathname + router.state.location.search,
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
const shows = (value: string) => waitFor(() => expect(text()).toContain(value));

function formField(label: string) {
  const field = content()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === label);
  if (!field) throw new Error(`Missing ${label} field`);
  return field;
}

function selectOf(label: string) {
  const select = formField(label).findControl()?.findSelect();
  if (!select) throw new Error(`Missing ${label} choices`);
  return select;
}

function choose(label: string, value: string) {
  const select = selectOf(label);
  act(() => select.openDropdown());
  act(() => select.selectOptionByValue(value));
}

function radios(label: string) {
  const group = formField(label).findControl()?.findRadioGroup();
  if (!group) throw new Error(`Missing ${label} options`);
  return group;
}

const radioTexts = (label: string) =>
  radios(label)
    .findButtons()
    .map((button) => {
      const description = button.findDescription()?.getElement().textContent ?? '';
      const input = button.findNativeInput().getElement();
      // The label's element holds the description too.
      return [button.findLabel().getElement().textContent?.replace(description, ''), description, input.checked];
    });

function pick(label: string, value: string) {
  const input = radios(label).findInputByValue(value);
  if (!input) throw new Error(`Missing ${value} in ${label}`);
  fireEvent.click(input.getElement());
}

function textarea(label: string) {
  const field = formField(label).findControl()?.findTextarea()?.findNativeTextarea();
  if (!field) throw new Error(`Missing ${label} text`);
  return field.getElement();
}

const enter = (label: string, value: string) => fireEvent.change(textarea(label), { target: { value } });
const checkbox = (name: string) => screen.getByRole('checkbox', { name });

function buttonNamed(name: string) {
  const modal = PAGE.findModal();
  return within(modal?.getElement() ?? content().getElement()).getByRole('button', { name });
}

const dialogOpens = () => waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
const click = (name: string) => fireEvent.click(buttonNamed(name));
const usable = (name: string) => {
  const button = buttonNamed(name);
  return !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true';
};
const press = async (name: string) => {
  await waitFor(() => expect(usable(name)).toBe(true));
  click(name);
};

function addTag(key: string, value: string) {
  click('Add tag');
  const last = (name: string) => screen.getAllByRole('textbox', { name }).at(-1) as HTMLElement;
  fireEvent.change(last('Key'), { target: { value: key } });
  fireEvent.change(last('Value - optional'), { target: { value } });
}

async function openCreate(answer?: Answer, observeList = false) {
  const page = open(regionalPath(KEY_CREATE_PATH, WEST), answer, observeList);
  await waitFor(() => expect(usable('Create key')).toBe(true));
  return page;
}

function configuration() {
  const pairs = content()
    .findAllContainers()
    .find(
      (container) =>
        container.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === 'Key configuration',
    )
    ?.findContent()
    .findKeyValuePairs();
  return Object.fromEntries(
    (pairs?.findItems() ?? []).map((item) => {
      const value = item.findValue()?.getElement();
      const lines = [...(value?.querySelectorAll('.aws-area-value') ?? [])].map((line) => line.textContent);
      return [item.findLabel()?.getElement().textContent, lines.length > 0 ? lines : [value?.textContent]];
    }),
  );
}

function status() {
  return content()
    .findAllKeyValuePairs()
    .flatMap((pairs) => pairs.findItems())
    .find((item) => item.findLabel()?.getElement().textContent === 'Status')
    ?.findValue()
    ?.getElement().textContent;
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => vi.unstubAllGlobals());

const USAGES: Record<string, string[]> = {
  SYMMETRIC_DEFAULT: ['ENCRYPT_DECRYPT'],
  RSA_2048: ['ENCRYPT_DECRYPT', 'SIGN_VERIFY'],
  RSA_3072: ['ENCRYPT_DECRYPT', 'SIGN_VERIFY'],
  RSA_4096: ['ENCRYPT_DECRYPT', 'SIGN_VERIFY'],
  ECC_NIST_P256: ['SIGN_VERIFY', 'KEY_AGREEMENT'],
  ECC_NIST_P384: ['SIGN_VERIFY', 'KEY_AGREEMENT'],
  ECC_NIST_P521: ['SIGN_VERIFY', 'KEY_AGREEMENT'],
  ECC_SECG_P256K1: ['SIGN_VERIFY'],
  ECC_NIST_EDWARDS25519: ['SIGN_VERIFY'],
  HMAC_224: ['GENERATE_VERIFY_MAC'],
  HMAC_256: ['GENERATE_VERIFY_MAC'],
  HMAC_384: ['GENERATE_VERIFY_MAC'],
  HMAC_512: ['GENERATE_VERIFY_MAC'],
  SM2: ['ENCRYPT_DECRYPT', 'SIGN_VERIFY', 'KEY_AGREEMENT'],
  ML_DSA_44: ['SIGN_VERIFY'],
  ML_DSA_65: ['SIGN_VERIFY'],
  ML_DSA_87: ['SIGN_VERIFY'],
  ML_KEM_512: ['ENCAPSULATE_DECAPSULATE'],
  ML_KEM_768: ['ENCAPSULATE_DECAPSULATE'],
  ML_KEM_1024: ['ENCAPSULATE_DECAPSULATE'],
};

const ORDERS = [{ first: 'list' }, { first: 'detail' }] as const;
const listRead = () => screen.getByRole('status', { name: 'List read' }).textContent;

/** Answers the list with another key, and holds the list and the page's key once asked to, to answer in one order. */
function heldReads(detail: () => unknown, writes: Answer = () => undefined) {
  const [list, key] = [deferred(), deferred()];
  let held = false;
  const answer: Answer = (sent) => {
    if (sent.operation === 'ListKeys') return held ? list.promise : { Keys: [{ KeyId: OTHER }], Truncated: false };
    if (sent.operation === 'DescribeKey' && sent.input.KeyId === KEY) return held ? key.promise : detail();
    return writes(sent);
  };
  const release = async (first: 'list' | 'detail') => {
    const answers = [
      async () => {
        await list.resolve({ Keys: [{ KeyId: OTHER }, { KeyId: OTHER }], Truncated: false });
        await waitFor(() => expect(listRead()).toBe(`Key in ${WEST},Key in ${WEST}`));
      },
      () => key.resolve(detail()),
    ];
    for (const next of first === 'list' ? answers : answers.reverse()) await next();
  };
  return { answer, hold: () => (held = true), release };
}

describe('the choices of a new key', () => {
  it('starts on the defaults and describes the origins, the Region modes and the policies', async () => {
    await openCreate();

    expect(selectOf('Key spec').findTrigger().getElement()).toHaveTextContent('SYMMETRIC_DEFAULT');
    expect(selectOf('Key usage').findTrigger().getElement()).toHaveTextContent('ENCRYPT_DECRYPT');
    expect(radioTexts('Key material origin')).toEqual([
      ['Generated by KMS', 'KMS creates the key material.', true],
      ['External', 'The key starts in PendingImport until you import material.', false],
    ]);
    expect(checkbox('Multi-Region key')).not.toBeChecked();
    expect(text()).toContain(SINGLE);
    expect(text()).toContain(PRIMARY);
    expect(radioTexts('Initial policy')).toEqual([
      ['Use the default key policy', 'KMS supplies the initial policy.', true],
      ['Custom key policy', 'Supply the initial policy as a JSON document.', false],
    ]);
    expect(text()).toContain('Up to 8192 characters.');
    expect(screen.queryByRole('checkbox', { name: BYPASS })).toBeNull();
  });

  it.each([
    { origin: 'AWS_KMS', multiRegion: false },
    { origin: 'AWS_KMS', multiRegion: true },
    { origin: 'EXTERNAL', multiRegion: false },
    { origin: 'EXTERNAL', multiRegion: true },
  ])('offers each spec only its usages with $origin and multi-Region $multiRegion', async ({ origin, multiRegion }) => {
    await openCreate();
    pick('Key material origin', origin);
    if (multiRegion) fireEvent.click(checkbox('Multi-Region key'));

    const offered = Object.keys(USAGES).map((spec) => {
      choose('Key spec', spec);
      const usage = selectOf('Key usage');
      act(() => usage.openDropdown());
      const options = usage.findDropdown().findOptions();
      const names = options.map((option) => option.findLabel().getElement().textContent);
      act(() => usage.closeDropdown());
      return [spec, names];
    });

    expect(Object.fromEntries(offered)).toEqual(USAGES);
  });

  it('warns only of an external key whose material the emulator never imports, and still offers it', async () => {
    const { calls } = await openCreate();
    const warned = () =>
      content()
        .findAllAlerts()
        .map((alert) => alert.getElement().textContent)
        .filter((shown) => shown?.includes('ImportKeyMaterial — Not implemented by the emulator'));
    const specs = Object.keys(USAGES);
    const warnedSpecs = () =>
      specs.filter((spec) => {
        choose('Key spec', spec);
        return warned().some((shown) => shown?.includes(`${spec} keys`));
      });

    expect(warnedSpecs()).toEqual([]);
    pick('Key material origin', 'EXTERNAL');
    expect(warnedSpecs()).toEqual(specs.filter((spec) => spec.startsWith('ML_')));
    expect(warned()[0]).toContain('would stay in PendingImport');

    pick('Key material origin', 'AWS_KMS');
    expect(warned()).toEqual([]);
    pick('Key material origin', 'EXTERNAL');
    await press('Create key');
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(calls('CreateKey')[0]?.input).toMatchObject({ KeySpec: 'ML_KEM_1024', Origin: 'EXTERNAL' });
  });

  it('keeps a usage the next spec takes and asks for another when it does not', async () => {
    const { calls } = await openCreate();
    pick('Key material origin', 'EXTERNAL');
    choose('Key spec', 'RSA_2048');
    choose('Key usage', 'SIGN_VERIFY');
    choose('Key spec', 'SM2');
    expect(selectOf('Key usage').findTrigger().getElement()).toHaveTextContent('SIGN_VERIFY');
    choose('Key usage', 'ENCRYPT_DECRYPT');
    choose('Key spec', 'ECC_NIST_P256');
    click('Create key');

    expect(formField('Key usage').findError()?.getElement()).toHaveTextContent('Choose a key usage for ECC_NIST_P256.');
    expect(calls('CreateKey')).toHaveLength(0);

    choose('Key usage', 'KEY_AGREEMENT');
    click('Create key');
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(calls('CreateKey')[0]?.input).toEqual({
      KeySpec: 'ECC_NIST_P256',
      KeyUsage: 'KEY_AGREEMENT',
      Origin: 'EXTERNAL',
    });
  });
});

describe('what a new key is created with', () => {
  it('sends the defaults alone, in the Region of the page', async () => {
    const { calls } = await openCreate();
    click('Create key');
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(calls('CreateKey')).toEqual([
      {
        operation: 'CreateKey',
        region: WEST,
        input: { KeySpec: 'SYMMETRIC_DEFAULT', KeyUsage: 'ENCRYPT_DECRYPT', Origin: 'AWS_KMS' },
      },
    ]);
  });

  it.each([false, true])('sends an external multi-Region key with a custom policy, bypass %s', async (bypass) => {
    const { calls } = await openCreate();
    pick('Key material origin', 'EXTERNAL');
    fireEvent.click(checkbox('Multi-Region key'));
    enter('Description - optional', 'Payments');
    addTag('team', 'payments');
    addTag('empty', '');
    addTag('area', 'west');
    pick('Initial policy', 'custom');
    enter('Policy document', POLICY);
    expect(checkbox(BYPASS)).not.toBeChecked();
    expect(checkbox(BYPASS)).toHaveAccessibleDescription(
      'This can allow a policy that prevents future policy updates.',
    );
    if (bypass) fireEvent.click(checkbox(BYPASS));
    click('Create key');

    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(calls('CreateKey')[0]).toEqual({
      operation: 'CreateKey',
      region: WEST,
      input: {
        KeySpec: 'SYMMETRIC_DEFAULT',
        KeyUsage: 'ENCRYPT_DECRYPT',
        Origin: 'EXTERNAL',
        MultiRegion: true,
        Description: 'Payments',
        Tags: [
          { TagKey: 'team', TagValue: 'payments' },
          { TagKey: 'empty', TagValue: '' },
          { TagKey: 'area', TagValue: 'west' },
        ],
        Policy: POLICY,
        ...(bypass ? { BypassPolicyLockoutSafetyCheck: true } : {}),
      },
    });
  });

  it.each([
    { document: '', error: 'Enter a policy document.' },
    { document: '  \n', error: 'Enter a policy document.' },
    { document: '{"Version":', error: 'Invalid JSON.' },
  ])('blocks a custom policy whose document is "$document"', async ({ document: typed, error }) => {
    const { calls } = await openCreate();
    pick('Initial policy', 'custom');
    if (typed !== '') enter('Policy document', typed);
    click('Create key');

    expect(formField('Policy document').findError()?.getElement()).toHaveTextContent(error);
    expect(textarea('Policy document')).toHaveFocus();
    expect(calls('CreateKey')).toHaveLength(0);
  });

  it('forgets the bypass and sends neither policy member after switching back to the default', async () => {
    const { calls } = await openCreate();
    pick('Initial policy', 'custom');
    enter('Policy document', POLICY);
    fireEvent.click(checkbox(BYPASS));
    pick('Initial policy', 'default');
    pick('Initial policy', 'custom');
    expect(checkbox(BYPASS)).not.toBeChecked();
    fireEvent.click(checkbox(BYPASS));
    pick('Initial policy', 'default');
    expect(screen.queryByRole('checkbox', { name: BYPASS })).toBeNull();
    click('Create key');

    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(Object.keys(calls('CreateKey')[0]?.input ?? {}).sort()).toEqual(['KeySpec', 'KeyUsage', 'Origin']);
  });

  it('takes a description of 8192 characters and refuses one more', async () => {
    const { calls } = await openCreate();
    // Characters outside the basic plane count once, as KMS counts them.
    const longest = `${'d'.repeat(8191)}😀`;
    enter('Description - optional', `${longest}d`);
    click('Create key');
    expect(formField('Description - optional').findError()?.getElement()).toHaveTextContent(
      'The description can have up to 8192 characters.',
    );
    expect(textarea('Description - optional')).toHaveFocus();
    expect(calls('CreateKey')).toHaveLength(0);

    enter('Description - optional', longest);
    expect(formField('Description - optional').findError()).toBeNull();
    click('Create key');
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));
    expect(calls('CreateKey')[0]?.input.Description).toBe(longest);
  });

  it.each([
    { keys: ['team', 'team'], error: 'This key is already used.' },
    { keys: ['team', 'aws:team'], error: 'A key cannot begin with “aws:”.' },
  ])('refuses the tag keys $keys', async ({ keys, error }) => {
    const { calls } = await openCreate();
    expect(text()).toContain('Use each key once, without the aws: prefix. A value can be empty.');
    keys.forEach((key) => addTag(key, 'x'));
    click('Create key');

    expect(text()).toContain(error);
    expect(screen.getAllByRole('textbox', { name: 'Key' })[1]).toHaveFocus();
    expect(calls('CreateKey')).toHaveLength(0);
  });
});

describe('leaving and refusing a new key', () => {
  it.each([
    { field: 'origin', change: () => pick('Key material origin', 'EXTERNAL') },
    { field: 'policy', change: () => pick('Initial policy', 'custom') },
  ])('asks before Cancel discards a changed $field, and leaves at once when it is changed back', async (each) => {
    const { address, calls } = await openCreate();
    each.change();
    click('Cancel');
    await dialogOpens();
    click('Keep editing');
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    expect(address()).toBe(regionalPath(KEY_CREATE_PATH, WEST));
    if (each.field === 'origin') {
      expect(radioTexts('Key material origin')[1]?.[2]).toBe(true);
      pick('Key material origin', 'AWS_KMS');
    } else {
      expect(textarea('Policy document')).toBeVisible();
      pick('Initial policy', 'default');
    }

    click('Cancel');
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_LIST_PATH, WEST)));
    expect(calls('CreateKey')).toHaveLength(0);
  });

  it('leaves for the list of its Region on Discard', async () => {
    const { address, calls } = await openCreate();
    pick('Key material origin', 'EXTERNAL');
    click('Cancel');
    await dialogOpens();
    click('Discard');
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_LIST_PATH, WEST)));
    expect(calls('CreateKey')).toHaveLength(0);
  });

  it('sends one request for two presses and keeps every choice when it is refused', async () => {
    const write = deferred();
    const { calls, address } = await openCreate(({ operation }) =>
      operation === 'CreateKey' ? write.promise : undefined,
    );
    pick('Key material origin', 'EXTERNAL');
    fireEvent.click(checkbox('Multi-Region key'));
    pick('Initial policy', 'custom');
    enter('Policy document', POLICY);
    fireEvent.click(checkbox(BYPASS));
    const submit = buttonNamed('Create key');
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(1));

    await write.resolve(refusal('MalformedPolicyDocumentException', 'The policy names no principal.'));

    await waitFor(() => expect(flashText()).toContain('The policy names no principal.'));
    expect(address()).toBe(regionalPath(KEY_CREATE_PATH, WEST));
    expect(radioTexts('Key material origin')[1]?.[2]).toBe(true);
    expect(checkbox('Multi-Region key')).toBeChecked();
    expect(textarea('Policy document')).toHaveValue(POLICY);
    expect(checkbox(BYPASS)).toBeChecked();
    expect(calls('CreateKey')).toHaveLength(1);
    expect(usable('Create key')).toBe(true);
  });

  it('makes only the choices a 501 answered unavailable', async () => {
    const { calls } = await openCreate(({ operation, input }) =>
      operation === 'CreateKey' && input.Origin === 'EXTERNAL' ? refusal('NotImplemented', 'No.', 501) : undefined,
    );
    pick('Key material origin', 'EXTERNAL');
    click('Create key');
    await waitFor(() => expect(flashText()).toContain('Not implemented by the emulator'));
    expect(usable('Create key')).toBe(false);
    click('Create key');
    expect(calls('CreateKey')).toHaveLength(1);

    pick('Key material origin', 'AWS_KMS');
    expect(usable('Create key')).toBe(true);
    pick('Key material origin', 'EXTERNAL');
    expect(usable('Create key')).toBe(false);
    pick('Key material origin', 'AWS_KMS');
    click('Create key');
    await waitFor(() => expect(calls('CreateKey')).toHaveLength(2));
  });

  it.each(ORDERS)('opens the returned key in its Region and keeps its result, $first first', async ({ first }) => {
    const reads = heldReads(() => metadataOf(WEST, { Origin: 'EXTERNAL', KeyState: 'PendingImport' }));
    const { address, calls } = await openCreate(reads.answer, true);
    await waitFor(() => expect(listRead()).toBe(`Key in ${WEST}`));
    reads.hold();
    pick('Key material origin', 'EXTERNAL');
    click('Create key');
    await waitFor(() => expect(address()).toBe(keyPath(KEY, WEST)));

    await reads.release(first);

    await waitFor(() => expect(status()).toContain('PendingImport'));
    expect(flashText()).toContain('Key created.');
    expect(address()).toBe(keyPath(KEY, WEST));
    expect(calls('CreateKey')).toHaveLength(1);
    expect([...calls('DescribeKey'), ...calls('ListKeys')].every(({ region }) => region === WEST)).toBe(true);
  });
});

describe('the configuration DescribeKey returns', () => {
  const EXPIRY = 1_800_000_000;
  const cases = [
    {
      usage: 'ENCRYPT_DECRYPT',
      given: { KeySpec: 'RSA_2048', EncryptionAlgorithms: ['RSAES_OAEP_SHA_1', 'RSAES_OAEP_SHA_256'] },
      shown: { 'Encryption algorithms': ['RSAES_OAEP_SHA_1', 'RSAES_OAEP_SHA_256'] },
    },
    {
      usage: 'SIGN_VERIFY',
      given: { KeySpec: 'ML_DSA_65', SigningAlgorithms: ['ML_DSA_SHAKE_256'] },
      shown: { 'Signing algorithms': ['ML_DSA_SHAKE_256'] },
    },
    {
      usage: 'GENERATE_VERIFY_MAC',
      given: { KeySpec: 'HMAC_256', MacAlgorithms: ['HMAC_SHA_256'] },
      shown: { 'MAC algorithms': ['HMAC_SHA_256'] },
    },
    {
      usage: 'KEY_AGREEMENT',
      given: { KeySpec: 'ECC_NIST_P256', KeyAgreementAlgorithms: ['ECDH'] },
      shown: { 'Key agreement algorithms': ['ECDH'] },
    },
    {
      usage: 'ENCAPSULATE_DECAPSULATE',
      given: { KeySpec: 'ML_KEM_768', EncapsulationAlgorithms: ['ML_KEM_768'] },
      shown: { 'Encapsulation algorithms': ['ML_KEM_768'] },
    },
  ];

  it.each(cases)('shows a generated single-Region $usage key as returned', async ({ usage, given, shown }) => {
    open(keyPath(KEY, WEST), ({ operation, region }) =>
      operation === 'DescribeKey' ? metadataOf(region, { KeyUsage: usage, MultiRegion: false, ...given }) : undefined,
    );
    await shows('Key configuration');
    expect(configuration()).toEqual({ ...shown, 'Region mode': ['Single-Region'] });
  });

  it.each(cases)('shows an external multi-Region $usage key as returned', async ({ usage, given, shown }) => {
    open(keyPath(KEY, WEST), ({ operation, region }) =>
      operation === 'DescribeKey'
        ? metadataOf(region, {
            KeyUsage: usage,
            Origin: 'EXTERNAL',
            MultiRegion: true,
            MultiRegionConfiguration: { MultiRegionKeyType: 'REPLICA' },
            CurrentKeyMaterialId: 'material-1',
            ExpirationModel: 'KEY_MATERIAL_EXPIRES',
            ValidTo: EXPIRY,
            ...given,
          })
        : undefined,
    );
    await shows('Key configuration');
    expect(configuration()).toEqual({
      ...shown,
      'Region mode': ['Multi-Region'],
      'Multi-Region role': ['REPLICA'],
      'Current key material ID': ['material-1'],
      'Material expiration': ['KEY_MATERIAL_EXPIRES'],
      'Material valid to': [creationDateText(new Date(EXPIRY * 1000))],
    });
  });

  it('infers nothing DescribeKey left out', async () => {
    open(keyPath(KEY, WEST), ({ operation, region }) =>
      operation === 'DescribeKey'
        ? metadataOf(region, { Origin: 'EXTERNAL', KeyState: 'PendingImport', KeySpec: 'RSA_2048' })
        : undefined,
    );
    await waitFor(() => expect(status()).toContain('PendingImport'));
    expect(text()).not.toContain('Key configuration');
  });
});

describe('the confirmations of a regional key', () => {
  const others = 'The related keys in other Regions are not changed.';

  it.each([
    { address: keyPath(KEY, WEST), region: WEST, MultiRegion: true },
    { address: keyPath(KEY), region: 'us-east-1', MultiRegion: true },
    { address: keyPath(KEY, WEST), region: WEST, MultiRegion: false },
  ])('name $region for multi-Region $MultiRegion', async ({ address, region, MultiRegion }) => {
    open(address, (sent) => (sent.operation === 'DescribeKey' ? metadataOf(sent.region, { MultiRegion }) : undefined));
    for (const [name, question] of [
      ['Disable key', `Disable key ${KEY} in ${region}?`],
      ['Schedule key deletion', `Schedule the deletion of key ${KEY} in ${region}?`],
    ] as const) {
      await press(name);
      await dialogOpens();
      const shown = PAGE.findModal()?.findContent().getElement().textContent ?? '';
      expect(shown).toContain(question);
      expect(shown.includes(others)).toBe(MultiRegion);
      click('Cancel');
      await waitFor(() => expect(PAGE.findModal()).toBeNull());
    }
  });
});

describe('the lifecycle of a PendingImport key', () => {
  /** An emulator holding one external key, whose state its own writes change. */
  function external(state: string) {
    const held = { state, description: 'Before' };
    const answer: Answer = ({ operation, region, input }) => {
      if (operation === 'UpdateKeyDescription') held.description = String(input.Description);
      if (operation === 'ScheduleKeyDeletion') held.state = 'PendingDeletion';
      if (operation === 'CancelKeyDeletion') held.state = 'Disabled';
      if (operation === 'EnableKey') held.state = 'Enabled';
      if (operation !== 'DescribeKey') return undefined;
      return metadataOf(region, { Origin: 'EXTERNAL', KeyState: held.state, Description: held.description });
    };
    return { held, answer };
  }

  it('edits, schedules, cancels and enables in the Region of the page, following each returned state', async () => {
    const { calls } = open(keyPath(KEY, WEST), external('PendingImport').answer);
    await waitFor(() => expect(status()).toContain('PendingImport'));
    expect(usable('Disable key')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Enable key' })).toBeNull();

    await press('Edit description');
    await dialogOpens();
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'After' } });
    await press('Save');
    await waitFor(() => expect(flashText()).toContain('Key description updated.'));
    await shows('After');

    await press('Schedule key deletion');
    await dialogOpens();
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '7' } });
    await press('Schedule deletion');
    await waitFor(() => expect(status()).toContain('PendingDeletion'));
    await press('Cancel key deletion');
    await press('Cancel deletion');
    await waitFor(() => expect(status()).toContain('Disabled'));
    await press('Enable key');
    await waitFor(() => expect(status()).toContain('Enabled'));

    const written = ['UpdateKeyDescription', 'ScheduleKeyDeletion', 'CancelKeyDeletion', 'EnableKey'].flatMap(calls);
    expect(written).toEqual([
      { operation: 'UpdateKeyDescription', region: WEST, input: { KeyId: KEY, Description: 'After' } },
      { operation: 'ScheduleKeyDeletion', region: WEST, input: { KeyId: KEY, PendingWindowInDays: 7 } },
      { operation: 'CancelKeyDeletion', region: WEST, input: { KeyId: KEY } },
      { operation: 'EnableKey', region: WEST, input: { KeyId: KEY } },
    ]);
  });

  it.each(ORDERS)(
    'keeps the result and the returned state of a scheduled deletion, $first first',
    async ({ first }) => {
      const { held, answer } = external('PendingImport');
      const reads = heldReads(
        () => metadataOf(WEST, { Origin: 'EXTERNAL', KeyState: held.state }),
        (sent) => (sent.operation === 'DescribeKey' ? undefined : answer(sent)),
      );
      const { calls } = open(keyPath(KEY, WEST), reads.answer, true);
      await waitFor(() => expect(status()).toContain('PendingImport'));
      await waitFor(() => expect(listRead()).toBe(`Key in ${WEST}`));
      await press('Schedule key deletion');
      await dialogOpens();
      reads.hold();
      click('Schedule deletion');
      await waitFor(() => expect(flashText()).toContain('Key deletion scheduled.'));

      await reads.release(first);

      await waitFor(() => expect(status()).toContain('PendingDeletion'));
      expect(status()).not.toContain('Last known');
      expect(flashText()).toContain('Key deletion scheduled.');
      expect(calls('ScheduleKeyDeletion')).toHaveLength(1);
      expect(usable('Cancel key deletion')).toBe(true);
    },
  );

  it.each(['Creating', 'Updating'])('prevents edits and scheduling while the key is %s', async (state) => {
    const { calls } = open(keyPath(KEY, WEST), external(state).answer);
    await waitFor(() => expect(status()).toContain(state));

    for (const name of ['Edit description', 'Disable key', 'Schedule key deletion']) {
      expect(usable(name)).toBe(false);
      expect(buttonNamed(name)).toHaveAccessibleDescription(
        `KMS is still changing this key (${state}). Refresh to check its status.`,
      );
      click(name);
    }
    expect(PAGE.findModal()).toBeNull();
    expect(calls('UpdateKeyDescription')).toHaveLength(0);
    expect(calls('ScheduleKeyDeletion')).toHaveLength(0);
  });
});
