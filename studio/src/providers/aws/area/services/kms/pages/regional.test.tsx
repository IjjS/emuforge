import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor as waitForDom, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AwsArea from '../../../index';
import { KEY_LIST_PATH, keyPath, KEYS_TITLE, regionalPath } from '../paths';
import { KEY_CREATE_PATH } from './create';

// Every request is read at the page's `fetch` by the Region it was signed for. Related keys share one ID, so only that
// Region tells which of them a screen reads or changes.

const HOME = 'us-east-1';
const WEST = 'us-west-2';
const CAPE = 'af-south-1';
const KEY = 'mrk-1234567890abcdef1234567890abcdef';
const OTHER = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
const PROMPT = 'Choose a Region from the emulator’s list.';
const PAGE = createWrapper(document.body);
const DETAIL_PATH = keyPath(KEY);
let nextPort = 8820;

interface Sent {
  service: string;
  region: string;
  operation: string;
  input: Record<string, unknown>;
}
type Answer = (sent: Sent) => unknown;
type RegionRow = [name: string, optIn: string];

const REGIONS: RegionRow[] = [
  [HOME, 'opt-in-not-required'],
  [WEST, 'opt-in-not-required'],
  [CAPE, 'not-opted-in'],
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/x-amz-json-1.1' } });
const refusal = (code: string, message: string, status = 400) => json({ __type: code, message }, status);
const xml = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/xml' } });
const regionsAnswer = (rows: readonly RegionRow[]) =>
  xml(
    `<DescribeRegionsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId><regionInfo>${rows
      .map(([name, optIn]) => `<item><regionName>${name}</regionName><optInStatus>${optIn}</optInStatus></item>`)
      .join('')}</regionInfo></DescribeRegionsResponse>`,
  );
const regionsRefused = () =>
  xml(
    '<Response><Errors><Error><Code>InternalError</Code><Message>Regions are not ready.</Message></Error></Errors></Response>',
    400,
  );
const iamAnswer = (operation: string, member: string) =>
  xml(
    `<${operation}Response xmlns="https://iam.amazonaws.com/doc/2010-05-08/"><${operation}Result><IsTruncated>false</IsTruncated><${member}/></${operation}Result></${operation}Response>`,
  );

function metadataOf(region: string, id = KEY, extra: Record<string, unknown> = {}) {
  return {
    KeyMetadata: {
      KeyId: id,
      Arn: `arn:aws:kms:${region}:000000000000:key/${id}`,
      KeyManager: 'CUSTOMER',
      KeyState: 'Enabled',
      KeySpec: 'SYMMETRIC_DEFAULT',
      KeyUsage: 'ENCRYPT_DECRYPT',
      Origin: 'AWS_KMS',
      Description: `${id} in ${region}`,
      CreationDate: 1_795_000_000,
      ...extra,
    },
  };
}

function defaultAnswer({ operation, region, input }: Sent): unknown {
  const id = typeof input.KeyId === 'string' ? input.KeyId : KEY;
  switch (operation) {
    case 'DescribeRegions':
      return regionsAnswer(REGIONS);
    case 'ListRoles':
      return iamAnswer(operation, 'Roles');
    case 'ListUsers':
      return iamAnswer(operation, 'Users');
    case 'ListKeys':
      return { Keys: [{ KeyId: KEY }], Truncated: false };
    case 'DescribeKey':
      return metadataOf(region, id);
    case 'ListAliases':
      return { Aliases: [{ AliasName: `alias/${region}`, TargetKeyId: KEY }], Truncated: false };
    case 'ListResourceTags':
      return { Tags: [{ TagKey: 'place', TagValue: region }], Truncated: false };
    case 'ListKeyPolicies':
      return { PolicyNames: ['default'], Truncated: false };
    case 'GetKeyPolicy':
      return { Policy: `{"Id":"${region}"}` };
    case 'ListGrants':
      return {
        Grants: [{ GrantId: `grant-${region}`, GranteePrincipal: 'arn:aws:iam::000000000000:root', Operations: [] }],
        Truncated: false,
      };
    case 'GetKeyRotationStatus':
      return { KeyRotationEnabled: false };
    case 'ListKeyRotations':
      return { Rotations: [], Truncated: false };
    default:
      return {};
  }
}

function open(address: string, answer: Answer = () => undefined) {
  const engineOrigin = `http://127.0.0.1:${String(nextPort++)}`;
  const emulator = { port: 9320, endpoint: 'https://127.0.0.1:9320' };
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (target: RequestInfo | URL, init?: RequestInit) => {
    const request = target instanceof Request ? target : new Request(target, init);
    if (new URL(request.url).pathname === '/__emuforge/session') return json({ token: 'test-session' });
    const [, region = '', service = ''] =
      /Credential=[^/]+\/\d{8}\/([^/]+)\/([^/]+)\//.exec(request.headers.get('authorization') ?? '') ?? [];
    const body = await request.text();
    const named = request.headers.get('x-amz-target')?.split('.').at(-1);
    const form = new URLSearchParams(body);
    const call: Sent = {
      service,
      region,
      operation: named ?? form.get('Action') ?? '',
      input: named === undefined ? Object.fromEntries(form) : (JSON.parse(body) as Record<string, unknown>),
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
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const kms = (operation?: string) =>
    sent.filter((call) => call.service === 'kms' && (operation === undefined || call.operation === operation));
  return {
    kms,
    lookups: () => sent.filter(({ operation }) => operation === 'DescribeRegions'),
    router,
    address: () => router.state.location.pathname + router.state.location.search,
    go: (to: string | number) => act(() => (typeof to === 'number' ? router.navigate(to) : router.navigate(to))),
    close: () => view.unmount(),
  };
}

function deferred() {
  let resolve!: (answer: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve: (answer: unknown) => act(async () => resolve(answer)) };
}

function content() {
  const region = PAGE.findAppLayout()?.findContentRegion();
  if (!region) throw new Error('Missing content region');
  return region;
}

function regionField() {
  const field = content()
    .findAllFormFields()
    .find((item) => item.findLabel()?.getElement().textContent === 'Region');
  if (!field) throw new Error('Missing Region field');
  return field;
}

function regionSelect() {
  const select = regionField().findControl()?.findSelect();
  if (!select) throw new Error('Missing Region choices');
  return select;
}

async function regionOptions() {
  act(() => regionSelect().openDropdown());
  await waitFor(() => expect(regionSelect().findDropdown().findOptions().length).toBeGreaterThan(0));
  const options = regionSelect()
    .findDropdown()
    .findOptions()
    .map((option) => [
      option.findLabel().getElement().textContent,
      option.findDescription()?.getElement().textContent ?? '',
    ]);
  return options;
}

async function chooseRegion(region: string) {
  await regionOptions();
  act(() => regionSelect().selectOptionByValue(region));
}

function click(name: string | RegExp, role: 'button' | 'link' = 'button') {
  const scope = PAGE.findModal()?.getElement() ?? content().getElement();
  fireEvent.click(within(scope).getByRole(role, { name }));
}

function dialog() {
  const modal = PAGE.findModal();
  if (!modal) throw new Error('Missing dialog');
  return modal;
}

function tab(id: string) {
  const link = content().findTabs()?.findTabLinkById(id);
  if (!link) throw new Error(`Missing tab ${id}`);
  fireEvent.click(link.getElement());
}

const dialogOpens = () => waitFor(() => expect(PAGE.findModal()?.isVisible()).toBe(true));
/**
 * Cloudscape's finders mark the element they search with an attribute for a moment. An observer of attributes would run
 * a check that does not hold yet again for its own mark, without end; the interval sees the attributes instead.
 */
const waitFor = (check: () => void) =>
  waitForDom(check, { mutationObserverOptions: { subtree: true, childList: true, characterData: true } });
const text = () => content().getElement().textContent ?? '';
const flashText = () => content().findFlashbar()?.getElement().textContent ?? '';
const shows = (value: string) => waitFor(() => expect(text()).toContain(value));
const regionsOf = (calls: readonly Sent[]) => [...new Set(calls.map(({ region }) => region))];
const crumb = () => PAGE.findBreadcrumbGroup()?.findBreadcrumbLinks()[3]?.getElement();

const PLACES = [
  { screen: 'list', path: KEY_LIST_PATH, ready: `${KEY} in` },
  { screen: 'create', path: KEY_CREATE_PATH, ready: 'Key configuration' },
  { screen: 'detail', path: DETAIL_PATH, ready: `${KEY} in` },
];

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe('the Region of a KMS address', () => {
  it.each(PLACES)('reads the default Region on a bare $screen and keeps its links bare', async ({ path, ready }) => {
    const { kms, lookups } = open(path);
    await shows(ready);

    expect(content().getElement()).toHaveTextContent('Local emulator, not AWS');
    expect(content().getElement()).toHaveTextContent('These keys are in your local emulator');
    if (path !== KEY_CREATE_PATH) expect(regionsOf(kms())).toEqual([HOME]);
    if (path === KEY_LIST_PATH) {
      expect(screen.getByRole('link', { name: KEY })).toHaveAttribute('href', DETAIL_PATH);
      expect(screen.getByRole('link', { name: 'Create key' })).toHaveAttribute('href', KEY_CREATE_PATH);
    } else {
      expect(crumb()).toHaveAttribute('href', KEY_LIST_PATH);
    }
    expect(lookups()).toHaveLength(0);
  });

  it.each(PLACES)('sends nothing to KMS from $screen before the lookup accepts its Region', async ({ path, ready }) => {
    const lookup = deferred();
    const { kms, lookups } = open(regionalPath(path, CAPE), ({ operation }) =>
      operation === 'DescribeRegions' ? lookup.promise : undefined,
    );
    await waitFor(() => expect(lookups()).toHaveLength(1));
    await shows('Checking the Region…');
    expect(lookups()[0]?.input).toMatchObject({ AllRegions: 'true' });
    expect(kms()).toHaveLength(0);

    await lookup.resolve(regionsAnswer(REGIONS));
    if (path === KEY_CREATE_PATH) {
      await waitFor(() => expect(text()).not.toContain('Checking the Region…'));
      click('Create key');
      await waitFor(() => expect(kms('CreateKey')).toHaveLength(1));
    } else {
      await shows(`${ready} ${CAPE}`);
    }
    expect(regionsOf(kms())).toEqual([CAPE]);
  });

  const faults = [
    { fault: 'an empty', query: '?region=' },
    { fault: 'a repeated', query: `?region=${WEST}&region=${WEST}` },
    { fault: 'an unknown', query: '?region=moon-1' },
  ];
  it.each(PLACES.flatMap((place) => faults.map((fault) => ({ ...place, ...fault }))))(
    'asks for a Region on $screen with $fault value and corrects the address',
    async ({ path, query, ready }) => {
      const { kms, address } = open(`${path}${query}`);
      await waitFor(() => expect(regionField().findError()?.getElement()).toHaveTextContent(PROMPT));
      expect(kms()).toHaveLength(0);

      await chooseRegion(WEST);

      await waitFor(() => expect(address()).toBe(`${path}?region=${WEST}`));
      if (path === KEY_CREATE_PATH) {
        await waitFor(() => expect(regionField().findError()).toBeNull());
        await waitFor(() => expect(text()).not.toContain('Checking the Region…'));
        expect(kms()).toHaveLength(0);
      } else {
        await shows(`${ready} ${WEST}`);
        expect(regionsOf(kms())).toEqual([WEST]);
      }
    },
  );

  it.each(PLACES)('offers Retry on $screen when the lookup fails, with no other Region', async ({ path, ready }) => {
    let refused = true;
    const { kms, address } = open(regionalPath(path, WEST), ({ operation }) =>
      operation === 'DescribeRegions' && refused ? regionsRefused() : undefined,
    );
    await shows('The Regions (DescribeRegions) could not be read');
    expect(text()).toContain('Regions are not ready.');
    expect(kms()).toHaveLength(0);

    refused = false;
    click('Retry');

    if (path === KEY_CREATE_PATH) await waitFor(() => expect(text()).not.toContain('could not be read'));
    else await shows(`${ready} ${WEST}`);
    expect(address()).toBe(regionalPath(path, WEST));
    expect(regionsOf(kms())).toEqual(path === KEY_CREATE_PATH ? [] : [WEST]);
  });
});

describe('the Region selector', () => {
  it.each(PLACES.slice(0, 2))('reads the Regions again on each opening on $screen', async ({ path, ready }) => {
    let rows = REGIONS;
    open(path, ({ operation }) => (operation === 'DescribeRegions' ? regionsAnswer(rows) : undefined));
    await shows(ready);

    expect(await regionOptions()).toEqual([
      [HOME, 'US East (N. Virginia) · opt-in-not-required'],
      [WEST, 'US West (Oregon) · opt-in-not-required'],
      [CAPE, 'Africa (Cape Town) · not-opted-in'],
    ]);
    act(() => regionSelect().closeDropdown());

    rows = [
      [HOME, 'opt-in-not-required'],
      [CAPE, 'opted-in'],
      ['new-place-1', 'not-opted-in'],
    ];
    await act(async () => undefined);
    expect(await regionOptions()).toEqual([
      [HOME, 'US East (N. Virginia) · opt-in-not-required'],
      [CAPE, 'Africa (Cape Town) · opted-in'],
      ['new-place-1', 'not-opted-in'],
    ]);
  });

  it('starts another Region at its first page and follows that Region’s own marker', async () => {
    const { kms, address } = open(KEY_LIST_PATH, ({ operation, region, input }) => {
      if (operation !== 'ListKeys') return undefined;
      const page = typeof input.Marker === 'string' ? 'second' : 'first';
      return {
        Keys: [{ KeyId: `${page}-${region}` }],
        ...(page === 'first' ? { Truncated: true, NextMarker: `marker-${region}` } : { Truncated: false }),
      };
    });
    await shows(`first-${HOME} in ${HOME}`);
    click('Next page');
    await shows(`second-${HOME} in ${HOME}`);

    await chooseRegion(WEST);
    await shows(`first-${WEST} in ${WEST}`);
    expect(address()).toBe(`${KEY_LIST_PATH}?region=${WEST}`);
    expect(text()).not.toContain(`in ${HOME}`);
    click('Next page');
    await shows(`second-${WEST} in ${WEST}`);

    expect(kms('ListKeys').map(({ region, input }) => [region, input.Marker])).toEqual([
      [HOME, undefined],
      [HOME, `marker-${HOME}`],
      [WEST, undefined],
      [WEST, `marker-${WEST}`],
    ]);
  });

  it('tells loading, no keys, a failure and Retry apart in one Region', async () => {
    const list = deferred();
    let answer: unknown = list.promise;
    const { kms } = open(regionalPath(KEY_LIST_PATH, WEST), ({ operation }) =>
      operation === 'ListKeys' ? answer : undefined,
    );
    await shows('Loading keys…');
    await list.resolve({ Keys: [], Truncated: false });
    await shows('No customer managed keys');

    answer = refusal('InternalException', 'The list is not ready.', 400);
    click('Refresh');
    await shows('The key list (ListKeys) could not be read');
    expect(text()).not.toContain('No customer managed keys');

    answer = undefined;
    click('Retry');
    await shows(`alias/${WEST}`);
    expect(text()).toContain(`${KEY} in ${WEST}`);
    expect(regionsOf(kms())).toEqual([WEST]);
  });
});

describe('moving between regional KMS screens', () => {
  it('keeps the Region through a row, the list crumb, Create key and Cancel', async () => {
    const { address } = open(regionalPath(KEY_LIST_PATH, WEST));
    await shows(`${KEY} in ${WEST}`);
    click(KEY, 'link');
    await waitFor(() => expect(address()).toBe(keyPath(KEY, WEST)));
    await shows(`${KEY} in ${WEST}`);
    expect(text()).toContain(`US West (Oregon) ${WEST}`);

    const list = crumb();
    expect(list).toHaveTextContent(KEYS_TITLE);
    if (!list) throw new Error('Missing list crumb');
    fireEvent.click(list);
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_LIST_PATH, WEST)));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Create key' })).not.toHaveAttribute('aria-disabled'));
    click('Create key', 'link');
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_CREATE_PATH, WEST)));
    click('Cancel');
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_LIST_PATH, WEST)));
  });

  const description = () => {
    const field = content()
      .findAllFormFields()
      .find((item) => item.findLabel()?.getElement().textContent === 'Description - optional')
      ?.findControl()
      ?.findTextarea()
      ?.findNativeTextarea();
    if (!field) throw new Error('Missing description');
    return field.getElement();
  };

  it('keeps a draft when its Region changes, and discards it to that Region’s list', async () => {
    const { address, kms } = open(regionalPath(KEY_CREATE_PATH, WEST));
    await shows('Key configuration');
    fireEvent.change(description(), { target: { value: 'Payments' } });
    await chooseRegion(CAPE);
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_CREATE_PATH, CAPE)));
    expect(description()).toHaveValue('Payments');

    click('Cancel');
    await dialogOpens();
    click('Discard');
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_LIST_PATH, CAPE)));
    expect(kms('CreateKey')).toHaveLength(0);
  });

  it('creates a retargeted draft once in its last Region and opens the key there', async () => {
    const { address, kms } = open(regionalPath(KEY_CREATE_PATH, WEST), ({ operation, region }) =>
      operation === 'CreateKey' ? metadataOf(region, OTHER) : undefined,
    );
    await shows('Key configuration');
    fireEvent.change(description(), { target: { value: 'Payments' } });
    await chooseRegion(CAPE);
    await waitFor(() => expect(address()).toBe(regionalPath(KEY_CREATE_PATH, CAPE)));
    await waitFor(() => expect(text()).not.toContain('Checking the Region…'));
    click('Create key');

    await waitFor(() => expect(address()).toBe(keyPath(OTHER, CAPE)));
    await shows(`${OTHER} in ${CAPE}`);
    expect(flashText()).toContain('Key created.');
    expect(kms('CreateKey').map(({ region, input }) => [region, input.Description])).toEqual([[CAPE, 'Payments']]);
  });

  it('leads from a missing key back to the list of its Region', async () => {
    open(keyPath(KEY, WEST), ({ operation }) =>
      operation === 'DescribeKey' ? refusal('NotFoundException', 'No such key.') : undefined,
    );
    await shows('Key not found');
    expect(screen.getByRole('link', { name: 'View customer managed keys' })).toHaveAttribute(
      'href',
      regionalPath(KEY_LIST_PATH, WEST),
    );
  });

  it('keeps nothing of one key when back and forward lead to the same ID in another Region', async () => {
    const { go, kms } = open(keyPath(KEY, WEST));
    await shows(`${KEY} in ${WEST}`);
    await go(keyPath(KEY, CAPE));
    await shows(`${KEY} in ${CAPE}`);
    tab('labels');
    await shows(`alias/${CAPE}`);
    click('Add tag');
    await dialogOpens();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tag name' }), { target: { value: 'team' } });
    fireEvent.click(within(dialog().getElement()).getByRole('button', { name: 'Add tag' }));
    await waitFor(() => expect(flashText()).toContain('Tag added.'));
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
    click(`Delete alias alias/${CAPE}`);
    await dialogOpens();

    await go(-1);
    await shows(`${KEY} in ${WEST}`);
    expect(PAGE.findModal()).toBeNull();
    expect(flashText()).toBe('');
    expect(text()).not.toContain(CAPE);
    expect(content().findTabs()?.findActiveTab()?.getElement()).toHaveTextContent('Details');

    await go(1);
    await shows(`${KEY} in ${CAPE}`);
    expect(flashText()).toBe('');
    expect(text()).not.toContain(WEST);
    expect(kms('TagResource').map(({ region }) => region)).toEqual([CAPE]);
  });
});

describe('a key in another Region than the default', () => {
  const press = (name: string) =>
    waitFor(() => {
      const button = within(PAGE.findModal()?.getElement() ?? content().getElement()).getByRole('button', { name });
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
    });
  const type = (name: string | RegExp, value: string) => {
    fireEvent.change(within(dialog().getElement()).getByRole('textbox', { name }), { target: { value } });
  };
  const written = async (kms: ReturnType<typeof open>['kms'], operation: string, input: Record<string, unknown>) => {
    await waitFor(() => expect(kms(operation)).toHaveLength(1));
    expect(kms(operation)[0]).toMatchObject({ region: WEST, input });
    await waitFor(() => expect(PAGE.findModal()).toBeNull());
  };

  it('reads and changes labels and alias targets there', async () => {
    const { kms } = open(keyPath(KEY, WEST), ({ operation }) =>
      operation === 'ListKeys' ? { Keys: [{ KeyId: KEY }, { KeyId: OTHER }], Truncated: false } : undefined,
    );
    await shows(`${KEY} in ${WEST}`);
    tab('labels');
    await shows(`alias/${WEST}`);

    await press('Create alias');
    type('Alias name', 'alias/new');
    await press('Create alias');
    await written(kms, 'CreateAlias', { AliasName: 'alias/new', TargetKeyId: KEY });

    await press(`Reassign alias alias/${WEST}`);
    const targets = () => {
      const select = dialog().findContent().findSelect();
      if (!select) throw new Error('Missing target keys');
      return select;
    };
    act(() => targets().openDropdown());
    await waitFor(() => expect(targets().findDropdown().findOptions()).toHaveLength(1));
    act(() => targets().selectOption(1));
    await press('Reassign alias');
    await written(kms, 'UpdateAlias', { AliasName: `alias/${WEST}`, TargetKeyId: OTHER });

    await press(`Delete alias alias/${WEST}`);
    type(/To confirm/, 'delete');
    await press('Delete alias');
    await written(kms, 'DeleteAlias', { AliasName: `alias/${WEST}` });

    await press('Remove tag place');
    type(/To confirm/, 'remove');
    await press('Remove tag');
    await written(kms, 'UntagResource', { KeyId: KEY, TagKeys: ['place'] });
    expect(kms('ListAliases').length).toBeGreaterThan(3);
    expect(regionsOf(kms())).toEqual([WEST]);
  });

  it('reads and changes the policy, the grants and the rotation there', async () => {
    const { kms } = open(keyPath(KEY, WEST));
    await shows(`${KEY} in ${WEST}`);
    tab('access');
    await shows(`grant-${WEST}`);
    await press('Edit key policy');
    type('Policy document', '{"Id":"changed"}');
    await press('Save policy');
    await written(kms, 'PutKeyPolicy', { KeyId: KEY, PolicyName: 'default', Policy: '{"Id":"changed"}' });

    await press('Create grant');
    const grantee = () => {
      const select = dialog().findContent().findSelect();
      if (!select) throw new Error('Missing grantees');
      return select;
    };
    act(() => grantee().openDropdown());
    await waitFor(() => expect(grantee().findDropdown().findOptions()).toHaveLength(1));
    act(() => grantee().selectOption(1));
    const operations = () => {
      const select = dialog().findContent().findMultiselect();
      if (!select) throw new Error('Missing operations');
      return select;
    };
    act(() => operations().openDropdown());
    await waitFor(() => expect(operations().findDropdown().findOptions().length).toBeGreaterThan(0));
    act(() => operations().selectOptionByValue('Decrypt'));
    await press('Create grant');
    await written(kms, 'CreateGrant', {
      KeyId: KEY,
      GranteePrincipal: 'arn:aws:iam::000000000000:root',
      Operations: ['Decrypt'],
    });
    await press(`Revoke grant grant-${WEST}`);
    type(/To confirm/, 'revoke');
    await press('Revoke grant');
    await written(kms, 'RevokeGrant', { KeyId: KEY, GrantId: `grant-${WEST}` });

    tab('rotation');
    await press('Enable automatic rotation');
    await written(kms, 'EnableKeyRotation', { KeyId: KEY });
    await press('Rotate now');
    await written(kms, 'RotateKeyOnDemand', { KeyId: KEY });
    await waitFor(() => expect(kms('ListKeyRotations').length).toBeGreaterThan(1));
    expect(regionsOf(kms())).toEqual([WEST]);
  });

  it('changes its state and description there and reads it again', async () => {
    let state = 'Enabled';
    const { kms } = open(keyPath(KEY, WEST), ({ operation, region }) => {
      if (operation === 'DisableKey') state = 'Disabled';
      if (operation === 'EnableKey') state = 'Enabled';
      if (operation === 'ScheduleKeyDeletion') state = 'PendingDeletion';
      if (operation === 'CancelKeyDeletion') state = 'Disabled';
      return operation === 'DescribeKey' ? metadataOf(region, KEY, { KeyState: state }) : undefined;
    });
    await shows(`${KEY} in ${WEST}`);
    await press('Edit description');
    type('Description', 'Changed');
    await press('Save');
    await written(kms, 'UpdateKeyDescription', { KeyId: KEY, Description: 'Changed' });
    await press('Disable key');
    await press('Disable key');
    await written(kms, 'DisableKey', { KeyId: KEY });
    await press('Enable key');
    await written(kms, 'EnableKey', { KeyId: KEY });
    await press('Schedule key deletion');
    await press('Schedule deletion');
    await written(kms, 'ScheduleKeyDeletion', { KeyId: KEY, PendingWindowInDays: 30 });
    await press('Cancel key deletion');
    await press('Cancel deletion');
    await written(kms, 'CancelKeyDeletion', { KeyId: KEY });
    await shows('Disabled');
    expect(regionsOf(kms())).toEqual([WEST]);
  });

  it('reads the key and every opened panel again on Refresh', async () => {
    const { kms } = open(keyPath(KEY, WEST));
    await shows(`${KEY} in ${WEST}`);
    tab('access');
    await shows(`grant-${WEST}`);
    tab('rotation');
    await shows('No completed rotations');
    const reads = [
      'DescribeKey',
      'ListAliases',
      'ListResourceTags',
      'ListKeyPolicies',
      'GetKeyPolicy',
      'ListGrants',
      'GetKeyRotationStatus',
      'ListKeyRotations',
    ];
    const before = reads.map((operation) => kms(operation).length);
    click('Refresh');
    await waitFor(() =>
      reads.forEach((operation, index) => expect(kms(operation).length).toBeGreaterThan(before[index] ?? 0)),
    );
    expect(regionsOf(kms())).toEqual([WEST]);
  });
});

describe('answers that arrive after the Region changed', () => {
  it('shows the later Region when the earlier lookup, list and key answer last', async () => {
    const [lookup, list] = [deferred(), deferred()];
    let lookups = 0;
    const { go, kms } = open(regionalPath(KEY_LIST_PATH, WEST), ({ operation, region }) => {
      if (operation === 'DescribeRegions' && (lookups += 1) === 1) return lookup.promise;
      return operation === 'ListKeys' && region === CAPE ? list.promise : undefined;
    });
    await waitFor(() => expect(lookups).toBe(1));
    await go(regionalPath(KEY_LIST_PATH, CAPE));
    await waitFor(() => expect(kms('ListKeys')).toHaveLength(1));
    await go(KEY_LIST_PATH);
    await shows(`${KEY} in ${HOME}`);

    await lookup.resolve(regionsAnswer(REGIONS));
    await list.resolve({ Keys: [{ KeyId: OTHER }], Truncated: true, NextMarker: 'old' });
    expect(text()).toContain(`${KEY} in ${HOME}`);
    expect(text()).not.toContain(OTHER);
    expect(regionsOf(kms('DescribeKey'))).toEqual([HOME]);
    expect(screen.getByRole('button', { name: 'Next page' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('drops a key read and a lifecycle result of the Region left', async () => {
    const [read, write] = [deferred(), deferred()];
    const { go, kms } = open(keyPath(KEY, WEST), ({ operation, region }) => {
      if (operation === 'DescribeKey' && region === CAPE) return read.promise;
      return operation === 'DisableKey' ? write.promise : undefined;
    });
    await shows(`${KEY} in ${WEST}`);
    click('Disable key');
    await dialogOpens();
    click('Disable key');
    await waitFor(() => expect(kms('DisableKey')).toHaveLength(1));
    await go(keyPath(KEY, CAPE));
    await waitFor(() => expect(regionsOf(kms('DescribeKey'))).toEqual([WEST, CAPE]));
    await go(keyPath(KEY));
    await shows(`${KEY} in ${HOME}`);

    await write.resolve({});
    await read.resolve(metadataOf(CAPE));
    expect(text()).toContain(`${KEY} in ${HOME}`);
    expect(text()).not.toContain(CAPE);
    expect(flashText()).toBe('');
    expect(PAGE.findModal()).toBeNull();
  });

  it.each([
    { outcome: 'success', late: () => metadataOf(WEST, OTHER) },
    { outcome: 'refusal', late: () => refusal('ValidationException', 'Refused late.') },
  ])('stays on the retargeted form after a late create $outcome', async ({ late }) => {
    const write = deferred();
    const { go, address, kms } = open(regionalPath(KEY_CREATE_PATH, WEST), ({ operation, region }) =>
      operation === 'CreateKey' && region === WEST ? write.promise : undefined,
    );
    await shows('Key configuration');
    await waitFor(() => expect(text()).not.toContain('Checking the Region…'));
    click('Create key');
    await waitFor(() => expect(kms('CreateKey')).toHaveLength(1));
    await go(regionalPath(KEY_CREATE_PATH, CAPE));
    await write.resolve(late());

    expect(address()).toBe(regionalPath(KEY_CREATE_PATH, CAPE));
    expect(flashText()).toBe('');
    await waitFor(() => expect(text()).not.toContain('Checking the Region…'));
    click('Create key');
    await waitFor(() => expect(kms('CreateKey').map(({ region }) => region)).toEqual([WEST, CAPE]));
  });
});

describe('failures in one Region', () => {
  it.each([
    {
      failure: 'an access refusal',
      answer: () => refusal('AccessDeniedException', 'Not for this caller.'),
      shown: 'DescribeKey was refused: Not for this caller.',
    },
    {
      failure: 'an unreachable emulator',
      answer: () => refusal('EmulatorTimeout', 'The emulator did not answer in time.', 504),
      shown: 'Not answering at https://127.0.0.1:9320',
    },
    {
      failure: 'an unreachable engine',
      answer: () => {
        throw new TypeError('Failed to fetch');
      },
      shown: 'The EmuForge engine at',
    },
    {
      failure: 'a missing operation',
      answer: () => refusal('NotImplemented', 'No.', 501),
      shown: 'answered 501 Not Implemented for DescribeKey',
    },
  ])('shows $failure and reads no other Region', async ({ answer, shown }) => {
    const { kms } = open(keyPath(KEY, WEST), ({ operation }) => (operation === 'DescribeKey' ? answer() : undefined));
    await shows(shown);
    expect(text()).not.toContain('Key not found');
    expect(regionsOf(kms())).toEqual([WEST]);
  });

  it('holds a 501 of a write to that operation in that Region', async () => {
    const { go, kms } = open(keyPath(KEY, WEST), ({ operation, region }) =>
      operation === 'RotateKeyOnDemand' && region === WEST ? refusal('NotImplemented', 'No.', 501) : undefined,
    );
    await shows(`${KEY} in ${WEST}`);
    tab('rotation');
    const button = (name: string) => within(content().getElement()).getByRole('button', { name });
    await waitFor(() => expect(button('Enable automatic rotation')).toBeEnabled());
    fireEvent.click(button('Rotate now'));
    await shows('The emulator does not implement RotateKeyOnDemand.');
    expect(button('Rotate now')).toBeDisabled();
    expect(button('Enable automatic rotation')).toBeEnabled();

    await go(keyPath(KEY, CAPE));
    await shows(`${KEY} in ${CAPE}`);
    tab('rotation');
    await waitFor(() => expect(button('Rotate now')).toBeEnabled());
    expect(text()).not.toContain('does not implement');
    fireEvent.click(button('Rotate now'));
    await waitFor(() => expect(kms('RotateKeyOnDemand').map(({ region }) => region)).toEqual([WEST, CAPE]));
  });
});
