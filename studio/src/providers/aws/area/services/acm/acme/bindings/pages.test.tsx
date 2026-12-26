import { ACMClient } from '@aws-sdk/client-acm';
import { IAMClient } from '@aws-sdk/client-iam';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../../test/home-test-kit';
import { AreaLayout } from '../../../../area-layout';
import { creationDateText } from '../../../../components/format-date';
import { ACME_BINDINGS_PATH, acmeEndpointPath, acmeBindingPath, CREATE_ACME_BINDING_PATH } from '../../paths';
import { withParentEndpoint } from '../shared/parent-endpoint';

const A = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/alpha/%2F &one';
const B = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/beta';
const childOf = (endpoint: string, id: string) => `${endpoint}/acme-external-account-binding/${id}`;
const ARN = childOf(A, 'first/%2F one');
const OTHER = childOf(A, 'second');
const OF_B = childOf(B, 'third');
const LIST_A = withParentEndpoint(ACME_BINDINGS_PATH, A);
const LIST_B = withParentEndpoint(ACME_BINDINGS_PATH, B);
const ROLE = 'arn:aws:iam::000000000000:role/acme/issuer';
const EXPIRES = new Date('2027-01-02T00:05:11Z');
const REVOKED = new Date('2026-12-26T02:03:36Z');
const USED = new Date('2026-12-26T01:33:36Z');
const SECRET = { KeyId: 'key-id-of-first', MacKey: 'mac-key-of-first+/=' };
const CREATED = new Date('2026-12-26T00:03:36Z');
const UPDATED = new Date('2026-12-26T01:03:36Z');

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListAcmeEndpoints: vi.fn<Request>(),
  DescribeAcmeEndpoint: vi.fn<Request>(),
  ListAcmeAccounts: vi.fn<Request>(),
  ListAcmeExternalAccountBindings: vi.fn<Request>(),
  DescribeAcmeExternalAccountBinding: vi.fn<Request>(),
  CreateAcmeExternalAccountBinding: vi.fn<Request>(),
  GetAcmeExternalAccountBindingCredentials: vi.fn<Request>(),
  RevokeAcmeExternalAccountBinding: vi.fn<Request>(),
  DeleteAcmeExternalAccountBinding: vi.fn<Request>(),
  ListTagsForResource: vi.fn<Request>(),
  ListRoles: vi.fn<Request>(),
  TagResource: vi.fn<Request>(),
  UntagResource: vi.fn<Request>(),
};
const {
  ListAcmeEndpoints: endpoints,
  ListAcmeExternalAccountBindings: list,
  DescribeAcmeExternalAccountBinding: describeRequest,
  CreateAcmeExternalAccountBinding: create,
  GetAcmeExternalAccountBindingCredentials: credentials,
  RevokeAcmeExternalAccountBinding: revoke,
  DeleteAcmeExternalAccountBinding: remove,
  ListTagsForResource: tags,
} = requests;
let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  endpoints.mockResolvedValue({
    AcmeEndpoints: [A, B].map((AcmeEndpointArn) => ({ AcmeEndpointArn, Status: 'ACTIVE' })),
  });
  list.mockImplementation((input) => Promise.resolve(listed(parentOf(input) === A ? ARN : OF_B)));
  describeRequest.mockResolvedValue(described());
  tags.mockResolvedValue({ Tags: [{ Key: 'team', Value: 'binding' }] });
  requests.ListRoles.mockResolvedValue({ Roles: [{ RoleName: 'issuer', Arn: ROLE }], IsTruncated: false });
  for (const Client of [ACMClient, IAMClient]) {
    vi.spyOn(
      Client.prototype as unknown as {
        send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
      },
      'send',
    ).mockImplementation((command, { abortSignal }) => {
      const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
      return requests[operation](command.input, abortSignal);
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
});

const parentOf = (input: unknown) => (input as { AcmeEndpointArn: string }).AcmeEndpointArn;

function listed(...arns: string[]) {
  return {
    ExternalAccountBindings: arns.map((arn) => ({
      AcmeExternalAccountBindingArn: arn,
      AcmeEndpointArn: arn.split('/acme-external-account-binding/')[0],
      RoleArn: ROLE,
      ExpiresAt: EXPIRES,
    })),
  };
}

function described(overrides: object = {}) {
  return {
    ExternalAccountBinding: {
      AcmeExternalAccountBindingArn: ARN,
      AcmeEndpointArn: A,
      RoleArn: ROLE,
      ExpiresAt: EXPIRES,
      LastUsedAt: USED,
      CreatedAt: CREATED,
      UpdatedAt: UPDATED,
      ...overrides,
    },
  };
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

const gone = () => refusal(400, 'ResourceNotFoundException', 'Gone');

function hold() {
  let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
  const promise = new Promise<unknown>((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, ...settle };
}

/** The area at `path`, whose emulator target can be replaced without a change of the address. */
function open(path: string) {
  let change: (() => void) | undefined;
  function Area() {
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, changes: 0 });
    const [generation, setGeneration] = useState(0);
    if (visit.pathname !== pathname) setVisit({ pathname, changes: visit.changes + 1 });
    useEffect(() => {
      change = () => setGeneration((current) => current + 1);
    }, []);
    return (
      <AreaLayout
        connection={{
          engineOrigin: 'http://127.0.0.1:8313',
          result: { kind: 'connected', checkedAt: 0, emulator: { port: 9313, endpoint: 'https://127.0.0.1:9313' } },
        }}
        targetGeneration={generation}
        headerSelector="header"
        onPageTitle={() => undefined}
        onContentTarget={() => undefined}
        routeChanges={visit.changes}
      />
    );
  }
  const client = new QueryClient();
  const router = createMemoryRouter([{ path: '*', element: <Area /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    router,
    client,
    /** The address, its endpoint written one way whether a link or the picker put it there. */
    address: () => {
      const { pathname, search } = router.state.location;
      const endpoint = new URLSearchParams(search).get('endpoint');
      return endpoint === null ? pathname : withParentEndpoint(pathname, endpoint);
    },
    changeTarget: () => act(() => change?.()),
  };
}

const inputs = (request: typeof list) => request.mock.calls.map(([input]) => input);
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const noFlash = () => expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const idOf = (arn: string) => present(arn.split('/acme-external-account-binding/')[1], 'ID');
const rowOf = (arn: string) => screen.findByRole('rowheader', { name: idOf(arn) });
const noRowOf = (arn: string) => expect(screen.queryByRole('rowheader', { name: idOf(arn) })).not.toBeInTheDocument();
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const dialogButton = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

function selectOf(label: string) {
  const field = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  return present(field?.findControl()?.findSelect(), `${label} choice`);
}

async function pick(arn: string, label = 'ACME endpoint') {
  selectOf(label).openDropdown();
  await waitFor(() => expect(selectOf(label).findDropdown().findOptionByValue(arn)).not.toBeNull());
  selectOf(label).selectOptionByValue(arn);
}

/** Every pair the page shows, by its label. */
function details() {
  const pairs = createWrapper()
    .findAllKeyValuePairs()
    .flatMap((group) => group.findItems());
  return Object.fromEntries(
    pairs.map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
  ) as Record<string, string>;
}

async function openDetail() {
  const app = open(acmeBindingPath(ARN));
  await screen.findByRole('heading', { name: 'Details' });
  return app;
}

async function openAction(name: string) {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  return screen.findByRole('dialog');
}

const word = () => within(screen.getByRole('dialog')).getByRole('textbox');

/** Fill the confirmation, so only the press is left. */
async function ready(verb: 'Delete' | 'Revoke') {
  await openAction(`${verb} external account binding`);
  setText(word(), verb.toLowerCase());
}

const showCredentials = () => press('Show binding credentials');
const secretShown = () => screen.findByText(SECRET.MacKey);
function noSecret() {
  for (const value of Object.values(SECRET)) expect(document.body).not.toHaveTextContent(value);
}

describe('the list', () => {
  it('reads nothing before an endpoint is chosen, then only its bindings by exact tokens', async () => {
    list.mockImplementation((input) => {
      const { AcmeEndpointArn, NextToken } = input as { AcmeEndpointArn: string; NextToken?: string };
      if (AcmeEndpointArn === B) return Promise.resolve(listed(OF_B));
      return Promise.resolve(NextToken === undefined ? { ...listed(ARN), NextToken: ' more+/= ' } : listed(OTHER));
    });
    const { address } = open(ACME_BINDINGS_PATH);
    expect(await screen.findByText('Choose an endpoint first.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(list).not.toHaveBeenCalled();
    await pick(A);
    await rowOf(ARN);
    expect(address()).toBe(LIST_A);
    press('Next page');
    await rowOf(OTHER);
    noRowOf(ARN);
    press('Previous page');
    await rowOf(ARN);
    press('Next page');
    await rowOf(OTHER);
    await pick(B);
    await rowOf(OF_B);
    expect(address()).toBe(LIST_B);
    noRowOf(OTHER);
    const [first, next] = [
      { AcmeEndpointArn: A, MaxResults: 10 },
      { AcmeEndpointArn: A, MaxResults: 10, NextToken: ' more+/= ' },
    ];
    expect(inputs(list)).toStrictEqual([first, next, first, next, { AcmeEndpointArn: B, MaxResults: 10 }]);
  });

  it('opens from its endpoint, showing what was returned and leading to the exact binding', async () => {
    requests.DescribeAcmeEndpoint.mockResolvedValue({ AcmeEndpoint: { AcmeEndpointArn: A } });
    list.mockResolvedValue({
      ExternalAccountBindings: [...listed(ARN).ExternalAccountBindings, { AcmeExternalAccountBindingArn: OTHER }],
    });
    const { address } = open(acmeEndpointPath(A));
    fireEvent.click(await screen.findByRole('link', { name: 'View external account bindings' }));
    const first = present((await rowOf(ARN)).closest('tr'), 'first row');
    expect(address()).toBe(LIST_A);
    expect(within(first).getByRole('link')).toHaveAttribute('href', acmeBindingPath(ARN));
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map(({ textContent }) => textContent);
    expect(cells(first)).toEqual([ROLE, creationDateText(EXPIRES), '-']);
    expect(cells(present((await rowOf(OTHER)).closest('tr'), 'second row'))).toEqual(['-', '-', '-']);
    expect(screen.getByRole('link', { name: 'Create external account binding' })).toHaveAttribute(
      'href',
      withParentEndpoint(CREATE_ACME_BINDING_PATH, A),
    );
  });

  it('says when an endpoint has none and shows one made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ ExternalAccountBindings: [] });
    open(LIST_A);
    expect(await screen.findByText('No ACME external account bindings for this endpoint.')).toBeInTheDocument();
    press('Refresh');
    await rowOf(ARN);
    list.mockResolvedValue({
      ExternalAccountBindings: [{ ...listed(ARN).ExternalAccountBindings[0], RevokedAt: REVOKED }],
    });
    press('Refresh');
    await waitFor(() =>
      expect(screen.getByRole('table', { name: 'ACME external account bindings' })).toHaveTextContent(
        creationDateText(REVOKED),
      ),
    );
  });

  it('never replaces the rows of one endpoint with the late ones of another', async () => {
    const late = hold();
    list.mockImplementation((input) => (parentOf(input) === A ? late.promise : Promise.resolve(listed(OF_B))));
    const { router } = open(LIST_A);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    await act(() => router.navigate(LIST_B));
    await rowOf(OF_B);
    await act(() => late.resolve(listed(ARN)));
    noRowOf(ARN);
    expect(await rowOf(OF_B)).toBeInTheDocument();
  });
});

describe('the detail page', () => {
  it('shows every returned value and copies each identifier exactly', async () => {
    describeRequest.mockResolvedValue(described({ RevokedAt: REVOKED }));
    await openDetail();
    expect(details()).toEqual({
      ARN,
      'ACME endpoint': `${A}View ACME endpoint`,
      'Role ARN': ROLE,
      Expires: creationDateText(EXPIRES),
      Revoked: creationDateText(REVOKED),
      'Last used': creationDateText(USED),
      Created: creationDateText(CREATED),
      Updated: creationDateText(UPDATED),
    });
    expect(await screen.findByRole('row', { name: /^team binding/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View ACME endpoint' })).toHaveAttribute('href', acmeEndpointPath(A));
    for (const [name, value] of [
      ['Copy ARN', ARN],
      ['Copy ACME endpoint ARN', A],
      ['Copy role ARN', ROLE],
    ] as const) {
      press(name);
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
    }
    expect(inputs(describeRequest)).toStrictEqual([{ AcmeExternalAccountBindingArn: ARN }]);
    expect(inputs(tags)).toStrictEqual([{ ResourceArn: ARN }]);
  });

  it('shows no date the emulator did not return', async () => {
    describeRequest.mockResolvedValue(described({ ExpiresAt: undefined, LastUsedAt: undefined }));
    await openDetail();
    expect(details()).toMatchObject({ Expires: '-', Revoked: '-', 'Last used': '-' });
  });

  it('changes and removes the tags of the exact binding', async () => {
    requests.TagResource.mockResolvedValue({});
    requests.UntagResource.mockResolvedValue({});
    await openDetail();
    press('Edit tags');
    setText(await screen.findByRole('textbox', { name: 'Value of team' }), 'changed');
    fireEvent.click(dialogButton('Save tags'));
    await screen.findByText('Tags updated.');
    await closed();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove tag team' }));
    await screen.findByRole('dialog');
    fireEvent.click(dialogButton('Remove tag'));
    await closed();
    expect(inputs(tags)).toContainEqual({ ResourceArn: ARN });
    expect(inputs(requests.TagResource)).toStrictEqual([
      { ResourceArn: ARN, Tags: [{ Key: 'team', Value: 'changed' }] },
    ]);
    expect(inputs(requests.UntagResource)).toStrictEqual([{ ResourceArn: ARN, TagKeys: ['team'] }]);
  });

  it('shows the current values and tags on Refresh', async () => {
    await openDetail();
    describeRequest.mockResolvedValue(described({ RoleArn: `${ROLE}-changed` }));
    tags.mockResolvedValue({ Tags: [] });
    press('Refresh');
    await waitFor(() => expect(details()['Role ARN']).toBe(`${ROLE}-changed`));
    expect(await screen.findByText('No tags for this ACME external account binding.')).toBeInTheDocument();
  });

  it.each([
    ['opened', ACME_BINDINGS_PATH],
    ['refreshed', LIST_A],
  ])('offers the way back from a binding missing when %s, and no action on it', async (when, back) => {
    if (when === 'refreshed') await openDetail();
    describeRequest.mockRejectedValue(gone());
    if (when === 'refreshed') press('Refresh');
    else open(acmeBindingPath(ARN));
    expect(
      await screen.findByText('The local emulator could not find this ACME external account binding.'),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to ACME external account bindings' })).toHaveAttribute('href', back);
    expect(screen.queryByRole('button', { name: /external account binding$|credentials$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

it.each([
  ['the list', LIST_A, ['ACME external account bindings'], 'ACME external account bindings'],
  [
    'the create page',
    withParentEndpoint(CREATE_ACME_BINDING_PATH, A),
    ['ACME external account bindings', 'Create external account binding'],
    'Create external account binding',
  ],
  ['a detail', acmeBindingPath(ARN), ['ACME external account bindings', 'first/%2F one'], 'first/%2F one'],
])('places %s under its own entry with its notice', async (_, path, trail, heading) => {
  open(path);
  expect(await screen.findByRole('heading', { name: heading, level: 1 })).toBeInTheDocument();
  const crumbs = present(createWrapper().findBreadcrumbGroup(), 'breadcrumbs');
  expect(crumbs.findBreadcrumbLinks().map((each) => each.getElement().textContent)).toEqual([
    'EmuForge',
    'AWS',
    'ACM',
    ...trail,
  ]);
  if (trail.length > 1) {
    expect(crumbs.findBreadcrumbLink(4)?.getElement()).toHaveAttribute('href', ACME_BINDINGS_PATH);
  }
  const navigation = within(present(createWrapper().findSideNavigation(), 'side navigation').getElement());
  const current = navigation.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
  expect(current.map((link) => link.getAttribute('href'))).toEqual([ACME_BINDINGS_PATH]);
  expect(screen.getByText('These ACME external account bindings are in your local emulator')).toBeInTheDocument();
});

const failures: readonly [string, unknown, readonly string[]][] = [
  ['a denial', refusal(403, 'AccessDeniedException', 'Denied locally'), ['Access denied', 'Denied locally']],
  ['a refusal', refusal(400, 'ValidationException', 'Refused'), ['Could not load', 'ValidationException: Refused']],
  [
    'a silent engine',
    new TypeError('network'),
    ['The EmuForge engine did not answer.', 'Reconnect to the engine and retry.'],
  ],
  [
    'a silent emulator',
    refusal(503, 'EmulatorUnavailable', 'Stopped'),
    ['The emulator did not answer.', 'Start the local emulator and retry.'],
  ],
];

describe.each([
  ['list', LIST_A, 'ListAcmeExternalAccountBindings', () => rowOf(ARN)],
  [
    'detail',
    acmeBindingPath(ARN),
    'DescribeAcmeExternalAccountBinding',
    () => screen.findByRole('heading', { name: 'Details' }),
  ],
] as const)('a failed read of the %s', (_, path, operation, loaded) => {
  it.each(failures)('shows %s and recovers on Retry', async (_name, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure);
    open(path);
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByText(/^No ACME external account bindings/)).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await loaded();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an operation the emulator does not implement', async () => {
    requests[operation].mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    open(path);
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(`501 Not Implemented for ${operation}`);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});

describe('the credentials', () => {
  beforeEach(() => {
    credentials.mockResolvedValue(SECRET);
  });

  it('are read for the exact binding by the press alone, never by opening or Refresh', async () => {
    await openDetail();
    press('Refresh');
    await screen.findByRole('heading', { name: 'Details' });
    expect(credentials).not.toHaveBeenCalled();
    showCredentials();
    await secretShown();
    expect(details()).toMatchObject({ 'Key ID': SECRET.KeyId, 'MAC key': SECRET.MacKey });
    expect(inputs(credentials)).toStrictEqual([{ AcmeExternalAccountBindingArn: ARN }]);
    for (const [name, value] of [
      ['Copy key ID', SECRET.KeyId],
      ['Copy MAC key', SECRET.MacKey],
    ] as const) {
      press(name);
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
    }
    press('Refresh');
    noSecret();
    await screen.findByRole('heading', { name: 'Details' });
    noSecret();
    expect(credentials).toHaveBeenCalledTimes(1);
  });

  it('stay out of the address, the browser storage and the query cache', async () => {
    const { address, client } = await openDetail();
    showCredentials();
    await secretShown();
    const cached = JSON.stringify(
      [client.getQueryCache().getAll(), client.getMutationCache().getAll()].flat().map((each) => each.state),
    );
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    for (const value of Object.values(SECRET)) {
      for (const text of [address(), cached, stored]) expect(text).not.toContain(value);
    }
  });

  it('go on Hide, which keeps focus, and are read again by another press', async () => {
    await openDetail();
    const button = screen.getByRole('button', { name: 'Show binding credentials' });
    button.focus();
    fireEvent.click(button);
    await secretShown();
    press('Hide credentials');
    noSecret();
    expect(button).toHaveFocus();
    showCredentials();
    await secretShown();
    expect(credentials).toHaveBeenCalledTimes(2);
  });

  it.each(['Hide', 'Refresh', 'another binding', 'another target', 'a revocation'])(
    'never come from an answer later than %s',
    async (way) => {
      const late = hold();
      credentials.mockReturnValue(late.promise);
      revoke.mockResolvedValue({});
      const { router, changeTarget } = await openDetail();
      showCredentials();
      await screen.findByText('Loading binding credentials…');
      if (way === 'Hide') press('Hide credentials');
      if (way === 'Refresh') press('Refresh');
      if (way === 'another binding') await act(() => router.navigate(acmeBindingPath(OTHER)));
      if (way === 'another target') await changeTarget();
      if (way === 'a revocation') {
        await ready('Revoke');
        describeRequest.mockResolvedValue(described({ RevokedAt: REVOKED }));
        fireEvent.click(dialogButton('Revoke'));
        await closed();
      }
      await screen.findByRole('heading', { name: 'Details' });
      expect(credentials.mock.calls[0]?.[1].aborted).toBe(true);
      await act(() => late.resolve(SECRET));
      noSecret();
      expect(screen.getByRole('button', { name: /^Show binding credentials/ })).toBeInTheDocument();
    },
  );

  it.each(['another binding', 'another target'])('shown before go with %s', async (way) => {
    const { router, changeTarget } = await openDetail();
    showCredentials();
    await secretShown();
    if (way === 'another binding') await act(() => router.navigate(acmeBindingPath(OTHER)));
    else await changeTarget();
    noSecret();
    await screen.findByRole('heading', { name: 'Details' });
    noSecret();
    expect(credentials).toHaveBeenCalledTimes(1);
  });

  it('cannot be asked for on a revoked binding', async () => {
    describeRequest.mockResolvedValue(described({ RevokedAt: REVOKED }));
    await openDetail();
    const button = screen.getByRole('button', { name: /^Show binding credentials/ });
    expect(button).toHaveAccessibleDescription('This external account binding is revoked.');
    fireEvent.click(button);
    expect(credentials).not.toHaveBeenCalled();
    const action = screen.getByRole('button', { name: /^Revoke external account binding/ });
    expect(action).toHaveAccessibleDescription('This external account binding is already revoked.');
  });

  it.each(failures)('show %s and recover on Retry', async (_name, failure, texts) => {
    credentials.mockRejectedValueOnce(failure);
    await openDetail();
    showCredentials();
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await secretShown();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stay unavailable under their operation once the emulator answers 501', async () => {
    credentials.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openDetail();
    showCredentials();
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(document.body).toHaveTextContent('501 Not Implemented for GetAcmeExternalAccountBindingCredentials');
    press('Refresh');
    await screen.findByRole('heading', { name: 'Details' });
    const button = screen.getByRole('button', { name: /^Show binding credentials/ });
    expect(button).toHaveAccessibleDescription(
      'GetAcmeExternalAccountBindingCredentials is not implemented by the emulator.',
    );
    fireEvent.click(button);
    expect(credentials).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  {
    verb: 'Revoke',
    request: revoke,
    operation: 'RevokeAcmeExternalAccountBinding',
    failed: 'Could not revoke external account binding.',
    question: `Revoke ACME external account binding ${ARN} in your local emulator?`,
    effect: 'Its credentials can no longer be shown afterwards. This cannot be undone.',
    receipt: `ACME external account binding ${ARN} revoked.`,
    after: acmeBindingPath(ARN),
  },
  {
    verb: 'Delete',
    request: remove,
    operation: 'DeleteAcmeExternalAccountBinding',
    failed: 'Could not delete external account binding.',
    question: `Delete ACME external account binding ${ARN} from your local emulator?`,
    effect: 'This removes the external account binding from its ACME endpoint. This cannot be undone.',
    receipt: `ACME external account binding ${ARN} deleted.`,
    after: LIST_A,
  },
] as const)('$verb', ({ verb, request, operation, failed, question, effect, receipt, after }) => {
  const name = `${verb} external account binding`;

  it('names the exact binding and the effect, and waits for the word', async () => {
    await openDetail();
    const dialog = await openAction(name);
    expect(dialog).toHaveTextContent(question);
    expect(dialog).toHaveTextContent(effect);
    for (const typed of ['', verb, `${verb.toLowerCase()} `]) {
      setText(word(), typed);
      expect(dialogButton(verb)).toBeDisabled();
    }
    setText(word(), verb.toLowerCase());
    expect(dialogButton(verb)).toBeEnabled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await openDetail();
    await ready(verb);
    const cancel = dialogButton('Cancel');
    cancel.focus();
    if (way === 'Cancel') fireEvent.click(cancel);
    else fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    await waitFor(() => expect(screen.getByRole('button', { name })).toHaveFocus());
    expect(request).not.toHaveBeenCalled();
  });

  it('sends once while pending, keeping focus and changing nothing shown', async () => {
    const answer = hold();
    request.mockReturnValue(answer.promise);
    const { address } = await openDetail();
    await ready(verb);
    const button = dialogButton(verb);
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(present(screen.getByRole('dialog').querySelector('form'), 'form'));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    expect(address()).toBe(acmeBindingPath(ARN));
    expect(details().Revoked).toBe('-');
    noFlash();
    await act(() => answer.resolve({}));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    expect(address()).toBe(after);
    expect(inputs(request)).toStrictEqual([{ AcmeExternalAccountBindingArn: ARN }]);
  });

  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action and keeps the word for another try', async (_, failure, texts) => {
    request.mockRejectedValueOnce(failure).mockResolvedValue({});
    await openDetail();
    await ready(verb);
    fireEvent.click(dialogButton(verb));
    await screen.findByText(failed);
    for (const text of [operation, ...texts]) expect(screen.getByRole('dialog')).toHaveTextContent(text);
    expect(word()).toHaveValue(verb.toLowerCase());
    fireEvent.click(dialogButton(verb));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openDetail();
    await ready(verb);
    fireEvent.click(dialogButton(verb));
    await screen.findByText(`The emulator answered 501 Not Implemented for ${operation}.`);
    fireEvent.click(dialogButton('Cancel'));
    await closed();
    const opener = screen.getByRole('button', { name: new RegExp(`^${name}`) });
    expect(opener).toHaveAccessibleDescription(`${operation} is not implemented by the emulator.`);
    fireEvent.click(opener);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it.each(['the binding', 'the tags'])(
  'clears the credentials and keeps the receipt of a revocation with %s read again first',
  async (first) => {
    credentials.mockResolvedValue(SECRET);
    revoke.mockResolvedValue({});
    await openDetail();
    showCredentials();
    await secretShown();
    await ready('Revoke');
    const [bindingRead, tagRead] = [hold(), hold()];
    describeRequest.mockReturnValueOnce(bindingRead.promise);
    tags.mockReturnValueOnce(tagRead.promise);
    fireEvent.click(dialogButton('Revoke'));
    await closed();
    noSecret();
    const answers = [
      () => bindingRead.resolve(described({ RevokedAt: REVOKED })),
      () => tagRead.resolve({ Tags: [{ Key: 'reread' }] }),
    ];
    if (first === 'the tags') answers.reverse();
    for (const answer of answers) {
      await act(() => answer());
      noSecret();
      expect(flash()).toHaveTextContent(`ACME external account binding ${ARN} revoked.`);
    }
    expect(await screen.findByRole('rowheader', { name: 'reread' })).toBeInTheDocument();
    expect(details().Revoked).toBe(creationDateText(REVOKED));
    expect(screen.getByRole('button', { name: /^Show binding credentials/ })).toHaveAccessibleDescription(
      'This external account binding is revoked.',
    );
    expect(credentials).toHaveBeenCalledTimes(1);
  },
);

it.each(['the list', 'the missing binding'])(
  'keeps the receipt of a deletion on the endpoint of the binding with %s answering first',
  async (first) => {
    const [reread, removal, listing] = [hold(), hold(), hold()];
    remove.mockReturnValue(removal.promise);
    list.mockReturnValueOnce(listing.promise);
    const { address } = await openDetail();
    describeRequest.mockReturnValueOnce(reread.promise);
    press('Refresh');
    await ready('Delete');
    fireEvent.click(dialogButton('Delete'));
    if (first === 'the missing binding') {
      await act(() => reread.reject(gone()));
      await screen.findByText('The local emulator could not find this ACME external account binding.');
    }
    await act(() => removal.resolve({}));
    await waitFor(() => expect(address()).toBe(LIST_A));
    await act(() => listing.resolve(listed(OTHER)));
    await act(() => reread.reject(gone()));
    await rowOf(OTHER);
    noRowOf(ARN);
    expect(flash()).toHaveTextContent(`ACME external account binding ${ARN} deleted.`);
  },
);

/** Each write of a binding of the first endpoint, filled up to its submission. */
const writes = [
  {
    name: 'creation',
    request: create,
    answer: { ExternalAccountBinding: { AcmeExternalAccountBindingArn: OTHER } },
    receipt: `ACME external account binding ${OTHER} created.`,
    fill: async () => {
      const app = open(withParentEndpoint(CREATE_ACME_BINDING_PATH, A));
      await screen.findByText(/ACTIVE/);
      await pick(ROLE, 'Role');
      return app;
    },
    submit: () => press('Create external account binding'),
  },
  {
    name: 'deletion',
    request: remove,
    answer: {},
    receipt: `ACME external account binding ${ARN} deleted.`,
    fill: async () => {
      const app = await openDetail();
      await ready('Delete');
      return app;
    },
    submit: () => fireEvent.click(dialogButton('Delete')),
  },
] as const;

describe.each(writes)('the receipt of a $name', ({ name, request, answer, receipt, fill, submit }) => {
  async function submitted() {
    request.mockResolvedValue(answer);
    const app = await fill();
    submit();
    await waitFor(() => expect(app.address()).toBe(LIST_A));
    await rowOf(ARN);
    expect(flash()).toHaveTextContent(receipt);
    return app;
  }

  async function pending() {
    const held = hold();
    request.mockReturnValue(held.promise);
    const app = await fill();
    submit();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    return { ...app, answerLate: () => act(() => held.resolve(answer)) };
  }

  it('is put on the page once', async () => {
    const put = new Set<string>();
    const observer = new MutationObserver((records) => {
      for (const node of records.flatMap(({ addedNodes }) => [...addedNodes])) {
        if (!(node instanceof Element)) continue;
        for (const item of [node, ...node.querySelectorAll('[data-itemid]')]) {
          const id = item.getAttribute('data-itemid');
          if (id !== null && item.querySelector('[data-flash-text]') !== null) put.add(id);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    await submitted();
    observer.disconnect();
    // A second one would be shown beside the first while the page animates that one away.
    expect(put.size).toBe(1);
  });

  it('stays through a Refresh of its endpoint', async () => {
    const { address } = await submitted();
    list.mockResolvedValue(listed(OTHER));
    press('Refresh');
    await rowOf(OTHER);
    expect(flash()).toHaveTextContent(receipt);
    if (name === 'deletion') {
      expect(within(flash()).queryByRole('link')).not.toBeInTheDocument();
      return;
    }
    fireEvent.click(within(flash()).getByRole('link', { name: OTHER }));
    await waitFor(() => expect(address()).toBe(acmeBindingPath(OTHER)));
    await waitFor(() => expect(inputs(describeRequest)).toContainEqual({ AcmeExternalAccountBindingArn: OTHER }));
    noFlash();
  });

  it.each(['the picker', 'history'])('goes with its endpoint through %s and does not return with it', async (way) => {
    const { router } = await submitted();
    if (way === 'the picker') await pick(B);
    else await act(() => router.navigate(LIST_B));
    await rowOf(OF_B);
    noFlash();
    await act(() => router.navigate(-1));
    await rowOf(ARN);
    noFlash();
    expect(document.body).not.toHaveTextContent(receipt);
  });

  it('is dropped when its list opens on another endpoint', async () => {
    request.mockResolvedValue(answer);
    const { router } = await fill();
    const navigate = router.navigate.bind(router);
    // The address changes between the handover and the list, as a press on another link in that moment does.
    vi.spyOn(router, 'navigate').mockImplementationOnce(() => navigate(LIST_B));
    submit();
    await rowOf(OF_B);
    noFlash();
    await act(() => router.navigate(LIST_A));
    await rowOf(ARN);
    noFlash();
  });

  it('is gone once the emulator target changes under the same address', async () => {
    const { address, changeTarget } = await submitted();
    const read = hold();
    endpoints.mockReturnValueOnce(read.promise);
    await changeTarget();
    noFlash();
    expect(address()).toBe(LIST_A);
    await act(() => read.resolve({ AcmeEndpoints: [{ AcmeEndpointArn: A }] }));
    await rowOf(ARN);
    noFlash();
  });

  it.each(['the other endpoint', 'the first endpoint again'])(
    'never comes when the page was left for %s before the answer',
    async (where) => {
      const { router, address, answerLate } = await pending();
      await act(() => router.navigate(LIST_B));
      await rowOf(OF_B);
      if (where === 'the first endpoint again') {
        await act(() => router.navigate(LIST_A));
        await rowOf(ARN);
      }
      const [at, reads] = [address(), list.mock.calls.length];
      await answerLate();
      expect(address()).toBe(at);
      expect(list).toHaveBeenCalledTimes(reads);
      noFlash();
    },
  );

  it('never comes when the emulator target changed before the answer', async () => {
    const { address, changeTarget, answerLate } = await pending();
    const at = address();
    await changeTarget();
    await answerLate();
    expect(address()).toBe(at);
    expect(list).not.toHaveBeenCalled();
    noFlash();
    expect(document.body).not.toHaveTextContent(receipt);
  });
});

it.each([
  ['another endpoint', [B]],
  ['another endpoint and back', [B, A]],
])('drops the answer of a creation after its page changed to %s', async (_, visited) => {
  const [creation] = writes;
  const held = hold();
  create.mockReturnValueOnce(held.promise).mockResolvedValue({
    ExternalAccountBinding: { AcmeExternalAccountBindingArn: OF_B },
  });
  const { router, address } = await creation.fill();
  creation.submit();
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  for (const arn of visited) {
    await act(() => router.navigate(withParentEndpoint(CREATE_ACME_BINDING_PATH, arn)));
    await screen.findByText(/ACTIVE/);
  }
  const last = present(visited.at(-1), 'endpoint');
  await act(() => held.resolve(creation.answer));
  expect(address()).toBe(withParentEndpoint(CREATE_ACME_BINDING_PATH, last));
  noFlash();
  // What was entered is still there, free to be sent for the endpoint now chosen.
  expect(selectOf('Role').findTrigger().getElement()).toHaveTextContent('issuer');
  creation.submit();
  await waitFor(() => expect(address()).toBe(withParentEndpoint(ACME_BINDINGS_PATH, last)));
  expect(inputs(create).map(parentOf)).toEqual([A, last]);
});
