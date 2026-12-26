import { ACMClient } from '@aws-sdk/client-acm';
import { IAMClient } from '@aws-sdk/client-iam';
import createWrapper, { FlashbarWrapper } from '@cloudscape-design/components/test-utils/dom';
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
const flashes = () => createWrapper().findFlashbar()?.findItems() ?? [];
const flashItem = () => present(flashes()[0], 'flash');
const flash = () => flashItem().getElement();
const noFlash = () => expect(flashes()).toHaveLength(0);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const idOf = (arn: string) => present(arn.split('/acme-external-account-binding/')[1], 'ID');
const modal = () => present(createWrapper().findModal(), 'dialog');
const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());
const dialogButton = (name: string | RegExp) => within(modal().getElement()).getByRole('button', { name });
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

/** Wait for the open dialog of that heading. */
async function findDialog(header: string) {
  await waitFor(() => expect(createWrapper().findModal()?.findHeader().getElement().textContent).toBe(header));
}

/** Wait for the dialog's alert of that heading, and return its content. */
async function findRefusal(title: string) {
  const alert = () => createWrapper().findModal()?.findContent().findAlert();
  await waitFor(() => expect(alert()?.findHeader()?.getElement().textContent).toBe(title));
  return present(alert(), 'refusal').findContent().getElement();
}

const pageLayout = () => present(createWrapper().findContentLayout(), 'page');
const pageContent = () => pageLayout().findContent();

/** Wait for the page of that heading, found as the header of its Cloudscape layout. */
async function findPageTitle(name: string) {
  const header = () => createWrapper().findContentLayout()?.findHeader()?.findHeader();
  await waitFor(() => expect(header()?.findHeadingText().getElement().textContent).toBe(name));
  expect(header()?.find('h1')?.getElement()).toHaveTextContent(name);
}

const LIST = 'External account bindings';
type TableTitle = typeof LIST | 'Tags';

/** The Cloudscape table under the heading `title`. */
function tableOf(title: TableTitle) {
  const found = createWrapper()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === title);
  return present(found, `${title} table`);
}

const cell = (title: TableTitle, row: number, column: number) =>
  present(tableOf(title).findBodyCell(row, column), `cell ${String(row)}, ${String(column)} of ${title}`);

/** The texts of the first `columns` cells of each row the table shows. */
const rowsOf = (title: TableTitle, columns: number) =>
  tableOf(title)
    .findRows()
    .map((_, row) =>
      Array.from({ length: columns }, (_each, column) => cell(title, row + 1, column + 1).getElement().textContent),
    );
const listedIds = () => rowsOf(LIST, 1).flat();

/** Wait for the row that `name` heads in the table, and return its number. */
async function findRow(title: TableTitle, name: string) {
  const names = () => rowsOf(title, 1).flat();
  await waitFor(() => expect(names()).toContain(name));
  const row = names().indexOf(name) + 1;
  expect(cell(title, row, 1).getElement()).toHaveRole('rowheader');
  return row;
}
const rowOf = (arn: string) => findRow(LIST, idOf(arn));
const noRowOf = (arn: string) => expect(listedIds()).not.toContain(idOf(arn));

const emptySlot = (title: TableTitle) => present(tableOf(title).findEmptySlot(), `empty slot of ${title}`).getElement();
const waitForEmpty = (title: TableTitle, text: string) =>
  waitFor(() => expect(emptySlot(title).textContent).toBe(text));
const waitForLoading = () =>
  waitFor(() =>
    expect(tableOf(LIST).findLoadingText()?.getElement()).toHaveTextContent('Loading ACME external account bindings…'),
  );

function turnPage(to: 'Next' | 'Previous') {
  const pagination = present(tableOf(LIST).findPagination(), 'pagination');
  const button = to === 'Next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
  expect(button.getElement()).toHaveAccessibleName(`${to} page`);
  button.click();
}

/** The Cloudscape container under the second-level heading `title`. */
function container(title: string) {
  const found = createWrapper()
    .findAllContainers()
    .find((each) => each.findHeader()?.findHeader()?.findHeadingText().getElement().textContent === title);
  return present(found, `${title} container`);
}

/** The part of the detail page that holds the binding's own read: its first container. */
const bindingArea = () => present(pageContent().findContainer(), 'binding area').getElement();
const credentialsArea = () => container('Binding credentials').findContent().getElement();
const MISSING = 'The local emulator could not find this ACME external account binding.';
const waitForMissing = () => waitFor(() => expect(bindingArea()).toHaveTextContent(MISSING));
const findDetails = () => waitFor(() => container('Details'));

/** Wait for the state of a read inside `area`, found by its Cloudscape status. */
const findReadState = (area: () => HTMLElement, first: string) =>
  waitFor(() => expect(createWrapper(area()).findStatusIndicator()?.getElement()).toHaveTextContent(first));

function fieldOf(label: string) {
  const field = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === label);
  return present(field, `${label} field`);
}

const selectOf = (label: string) => present(fieldOf(label).findControl()?.findSelect(), `${label} choice`);
/** Wait until the chosen endpoint is found among the held ones, which describes it under its field. */
const endpointHeld = () =>
  waitFor(() => expect(fieldOf('ACME endpoint').findConstraint()?.getElement()).toHaveTextContent('ACTIVE'));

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
  await findDetails();
  return app;
}

async function openAction(name: string) {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  await findDialog(name);
}

const word = () =>
  present(modal().findContent().findFormField()?.findControl()?.findInput(), 'confirmation')
    .findNativeInput()
    .getElement();

/** Fill the confirmation, so only the press is left. */
async function ready(verb: 'Delete' | 'Revoke') {
  await openAction(`${verb} external account binding`);
  setText(word(), verb.toLowerCase());
}

const showCredentials = () => press('Show binding credentials');
const secretShown = () => waitFor(() => expect(details()['MAC key']).toBe(SECRET.MacKey));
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
    await findPageTitle('ACME external account bindings');
    expect(pageContent().getElement()).toHaveTextContent('Choose an endpoint first.');
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(list).not.toHaveBeenCalled();
    await pick(A);
    await rowOf(ARN);
    expect(address()).toBe(LIST_A);
    turnPage('Next');
    await rowOf(OTHER);
    noRowOf(ARN);
    turnPage('Previous');
    await rowOf(ARN);
    turnPage('Next');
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
    expect(await rowOf(ARN)).toBe(1);
    expect(address()).toBe(LIST_A);
    const first = present(tableOf(LIST).findRows()[0], 'first row').getElement();
    expect(within(first).getAllByRole('link')).toHaveLength(1);
    expect(cell(LIST, 1, 1).findLink()?.getElement()).toHaveAttribute('href', acmeBindingPath(ARN));
    expect(await rowOf(OTHER)).toBe(2);
    expect(rowsOf(LIST, 4)).toEqual([
      [idOf(ARN), ROLE, creationDateText(EXPIRES), '-'],
      [idOf(OTHER), '-', '-', '-'],
    ]);
    expect(screen.getByRole('link', { name: 'Create external account binding' })).toHaveAttribute(
      'href',
      withParentEndpoint(CREATE_ACME_BINDING_PATH, A),
    );
  });

  it('says when an endpoint has none and shows one made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ ExternalAccountBindings: [] });
    open(LIST_A);
    await waitForEmpty(LIST, 'No ACME external account bindings for this endpoint.');
    press('Refresh');
    await rowOf(ARN);
    list.mockResolvedValue({
      ExternalAccountBindings: [{ ...listed(ARN).ExternalAccountBindings[0], RevokedAt: REVOKED }],
    });
    press('Refresh');
    await waitFor(() => expect(cell(LIST, 1, 4).getElement().textContent).toBe(creationDateText(REVOKED)));
    expect(tableOf(LIST).find('table')?.getElement()).toHaveAccessibleName('ACME external account bindings');
  });

  it('never replaces the rows of one endpoint with the late ones of another', async () => {
    const late = hold();
    list.mockImplementation((input) => (parentOf(input) === A ? late.promise : Promise.resolve(listed(OF_B))));
    const { router } = open(LIST_A);
    await waitForLoading();
    expect(list).toHaveBeenCalledTimes(1);
    await act(() => router.navigate(LIST_B));
    await rowOf(OF_B);
    await act(() => late.resolve(listed(ARN)));
    noRowOf(ARN);
    expect(await rowOf(OF_B)).toBe(1);
  });

  it('keeps Refresh shown but unavailable after a 501, for that endpoint and emulator alone', async () => {
    const unsupported = refusal(501, 'NotImplemented', 'No');
    list.mockImplementation((input) =>
      parentOf(input) === A ? Promise.reject(unsupported) : Promise.resolve(listed(OF_B)),
    );
    const { router, changeTarget } = open(LIST_A);
    const refresh = () => screen.getByRole('button', { name: 'Refresh' });
    const findUnavailable = async () => {
      await findReadState(() => emptySlot(LIST), 'Not implemented by the emulator');
      expect(refresh()).toBeVisible();
      expect(refresh()).toBeDisabled();
    };
    await findUnavailable();
    const reads = endpoints.mock.calls.length;
    press('Refresh');
    await act(() => Promise.resolve());
    await findUnavailable();
    expect(endpoints).toHaveBeenCalledTimes(reads);
    expect(inputs(list).map(parentOf)).toEqual([A]);

    await act(() => router.navigate(LIST_B));
    await rowOf(OF_B);
    expect(refresh()).toBeEnabled();
    press('Refresh');
    await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
    await rowOf(OF_B);
    expect(inputs(list).map(parentOf)).toEqual([A, B, B]);

    await act(() => router.navigate(LIST_A));
    await findUnavailable();
    list.mockResolvedValue(listed(ARN));
    await changeTarget();
    await rowOf(ARN);
    expect(refresh()).toBeEnabled();
    expect(inputs(list).map(parentOf)).toEqual([A, B, B, A, A]);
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
    await findRow('Tags', 'team');
    expect(rowsOf('Tags', 2)).toEqual([['team', 'binding']]);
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
    await findDialog('Edit tags');
    setText(await screen.findByRole('textbox', { name: 'Value of team' }), 'changed');
    fireEvent.click(dialogButton('Save tags'));
    await waitFor(() => expect(flashItem().findContent()?.getElement()).toHaveTextContent('Tags updated.'));
    await closed();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove tag team' }));
    await findDialog('Remove tag');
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
    await waitForEmpty('Tags', 'No tags for this ACME external account binding.');
  });

  it.each([
    ['opened', ACME_BINDINGS_PATH],
    ['refreshed', LIST_A],
  ])('offers the way back from a binding missing when %s, and no action on it', async (when, back) => {
    if (when === 'refreshed') await openDetail();
    describeRequest.mockRejectedValue(gone());
    if (when === 'refreshed') press('Refresh');
    else open(acmeBindingPath(ARN));
    await waitForMissing();
    expect(bindingArea()).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to ACME external account bindings' })).toHaveAttribute('href', back);
    expect(screen.queryByRole('button', { name: /external account binding$|credentials$/ })).not.toBeInTheDocument();
    expect(createWrapper().findTable()).toBeNull();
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
  await findPageTitle(heading);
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
  const navigation = present(createWrapper().findSideNavigation(), 'side navigation');
  const links = within(navigation.getElement()).getAllByRole('link');
  expect(links.filter((link) => link.getAttribute('aria-current') === 'page')).toEqual([
    navigation.findActiveLink()?.getElement(),
  ]);
  expect(navigation.findActiveLink()?.getElement()).toHaveAttribute('href', ACME_BINDINGS_PATH);
  expect(createWrapper().findAlert()?.findHeader()?.getElement().textContent).toBe(
    'These ACME external account bindings are in your local emulator',
  );
});

const failures: readonly [string, unknown, readonly [string, string]][] = [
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
  ['list', LIST_A, 'ListAcmeExternalAccountBindings', () => emptySlot(LIST), () => rowOf(ARN)],
  ['detail', acmeBindingPath(ARN), 'DescribeAcmeExternalAccountBinding', bindingArea, findDetails],
] as const)('a failed read of the %s', (_, path, operation, area, loaded) => {
  it.each(failures)('shows %s and recovers on Retry', async (_name, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure);
    open(path);
    await findReadState(area, texts[0]);
    const alert = within(area()).getByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(document.body).not.toHaveTextContent('No ACME external account bindings');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await loaded();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an operation the emulator does not implement', async () => {
    requests[operation].mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    open(path);
    await findReadState(area, 'Not implemented by the emulator');
    expect(area()).toHaveTextContent(`501 Not Implemented for ${operation}`);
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
    await findDetails();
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
    await findDetails();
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
      await findReadState(credentialsArea, 'Loading binding credentials…');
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
      await findDetails();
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
    await findDetails();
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
    await findReadState(credentialsArea, texts[0]);
    const alert = within(credentialsArea()).getByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await secretShown();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stay unavailable under their operation once the emulator answers 501', async () => {
    credentials.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openDetail();
    showCredentials();
    await findReadState(credentialsArea, 'Not implemented by the emulator');
    expect(credentialsArea()).toHaveTextContent('501 Not Implemented for GetAcmeExternalAccountBindingCredentials');
    press('Refresh');
    await findDetails();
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
    await openAction(name);
    const dialog = modal().findContent().getElement();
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
    fireEvent.submit(present(modal().find('form'), 'form').getElement());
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
    const refused = await findRefusal(failed);
    for (const text of [operation, ...texts]) expect(refused).toHaveTextContent(text);
    expect(word()).toHaveValue(verb.toLowerCase());
    fireEvent.click(dialogButton(verb));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    request.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openDetail();
    await ready(verb);
    fireEvent.click(dialogButton(verb));
    expect(await findRefusal('Not implemented by the emulator')).toHaveTextContent(
      `The emulator answered 501 Not Implemented for ${operation}.`,
    );
    fireEvent.click(dialogButton('Cancel'));
    await closed();
    const opener = screen.getByRole('button', { name: new RegExp(`^${name}`) });
    expect(opener).toHaveAccessibleDescription(`${operation} is not implemented by the emulator.`);
    fireEvent.click(opener);
    expect(createWrapper().findModal()).toBeNull();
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
    await findRow('Tags', 'reread');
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
      await waitForMissing();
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
      await endpointHeld();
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
        const added = document.createElement('div');
        added.append(node.cloneNode(true));
        for (const item of new FlashbarWrapper(added).findItems()) {
          const id = item.find('[data-itemid]')?.getElement().getAttribute('data-itemid');
          if (id != null && item.findContent() !== null) put.add(id);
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
      expect(present(flashItem().findContent(), 'receipt').findLink()).toBeNull();
      return;
    }
    const link = present(flashItem().findContent()?.findLink(), 'link of the receipt').getElement();
    expect(link).toHaveAccessibleName(OTHER);
    fireEvent.click(link);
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
    await endpointHeld();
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
