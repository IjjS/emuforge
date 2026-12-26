import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { creationDateText } from '../../../../components/format-date';
import { ACME_BINDINGS_PATH, ACME_ENDPOINTS_PATH, acmeEndpointPath, CREATE_ACME_ENDPOINT_PATH } from '../../paths';
import { withParentEndpoint } from '../shared/parent-endpoint';

await preloadArea(() => import('../../../../index'));

const ARN = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/first/%2F one';
const OTHER = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/second';
const URL = 'https://127.0.0.1:21005/first/directory?a=1&b=<b>';
const CREATED = new Date('2026-12-26T00:03:36Z');
const UPDATED = new Date('2026-12-26T01:03:36Z');
const TOKEN = expect.stringMatching(/^\w{1,32}$/) as unknown;
const FIXED = {
  AuthorizationBehavior: 'PRE_APPROVED',
  CertificateAuthority: { PublicCertificateAuthority: {} },
  IdempotencyToken: TOKEN,
};

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListAcmeEndpoints: vi.fn<Request>(),
  DescribeAcmeEndpoint: vi.fn<Request>(),
  CreateAcmeEndpoint: vi.fn<Request>(),
  UpdateAcmeEndpoint: vi.fn<Request>(),
  DeleteAcmeEndpoint: vi.fn<Request>(),
  ListTagsForResource: vi.fn<Request>(),
  ListAcmeAccounts: vi.fn<Request>(),
};
const {
  ListAcmeEndpoints: list,
  DescribeAcmeEndpoint: describeRequest,
  CreateAcmeEndpoint: create,
  UpdateAcmeEndpoint: update,
  DeleteAcmeEndpoint: remove,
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
  const engine = new FakeEngine();
  engine.healthAnswers = [connectedTo('local')];
  vi.stubGlobal('fetch', engine.fetch);
  for (const [operation, request] of Object.entries(requests)) {
    request.mockReset().mockRejectedValue(new Error(`Unexpected ${operation}`));
  }
  list.mockResolvedValue(listed(ARN));
  describeRequest.mockResolvedValue(described());
  tags.mockResolvedValue({ Tags: [{ Key: 'team', Value: 'endpoint' }] });
  requests.ListAcmeAccounts.mockResolvedValue({ AcmeAccounts: [] });
  vi.spyOn(
    ACMClient.prototype as unknown as {
      send: (command: { input: unknown }, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => {
    const operation = command.constructor.name.replace(/Command$/, '') as keyof typeof requests;
    return requests[operation](command.input, abortSignal);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
});

function listed(...arns: string[]) {
  return {
    AcmeEndpoints: arns.map((AcmeEndpointArn) => ({
      AcmeEndpointArn,
      Status: 'ACTIVE',
      EndpointUrl: URL,
      CreatedAt: CREATED,
    })),
  };
}

function authority(...AllowedKeyAlgorithms: string[]) {
  return { PublicCertificateAuthority: { AllowedKeyAlgorithms } };
}

function described(overrides: object = {}) {
  return {
    AcmeEndpoint: {
      AcmeEndpointArn: ARN,
      EndpointUrl: URL,
      Status: 'ACTIVE',
      AuthorizationBehavior: 'PRE_APPROVED',
      Contact: 'REQUIRED',
      CertificateAuthority: authority('RSA_2048', 'EC_prime256v1'),
      CertificateTags: [{ Key: 'from', Value: 'acme', __type: 'Tag' }],
      CreatedAt: CREATED,
      UpdatedAt: UPDATED,
      ...overrides,
    },
  };
}

function refusal(status: number, name: string, message: string) {
  return { name, message, $fault: 'client', $metadata: { httpStatusCode: status } };
}

function hold() {
  let settle!: { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
  const promise = new Promise<unknown>((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, ...settle };
}

const inputs = (request: typeof list) => request.mock.calls.map(([input]) => input);
const flashes = () => createWrapper().findFlashbar()?.findItems() ?? [];
const flashItem = () => present(flashes()[0], 'flash');
const flash = () => flashItem().getElement();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const modal = () => present(createWrapper().findModal(), 'dialog');
const closed = () => waitFor(() => expect(createWrapper().findModal()).toBeNull());

/** Wait for the open dialog of that heading. */
async function findDialog(header: string) {
  await waitFor(() => expect(createWrapper().findModal()?.findHeader().getElement()).toHaveTextContent(header));
}

/** The Cloudscape table under the heading `title`. */
function tableOf(title: string) {
  const found = createWrapper()
    .findAllTables()
    .find((each) => each.findHeaderSlot()?.findHeader()?.findHeadingText().getElement().textContent === title);
  return present(found, `${title} table`);
}

const LIST = 'ACME endpoints';
const cell = (title: string, row: number, column: number) =>
  present(tableOf(title).findBodyCell(row, column), `cell ${String(row)}, ${String(column)} of ${title}`);

/** The texts of the first `columns` cells of each row shown. */
const rowsOf = (title: string, columns: number) =>
  tableOf(title)
    .findRows()
    .map((_, row) =>
      Array.from({ length: columns }, (_each, column) => cell(title, row + 1, column + 1).getElement().textContent),
    );
const listedArns = () => rowsOf(LIST, 1).flat();
const tagRows = (title: 'Tags' | 'Tags for certificates') => rowsOf(title, 2);

/** Wait for the row that `name` heads in the table. */
async function row(name: string, title = LIST) {
  await waitFor(() => expect(rowsOf(title, 1).flat()).toContain(name));
  const index = rowsOf(title, 1).flat().indexOf(name) + 1;
  expect(cell(title, index, 1).getElement()).toHaveRole('rowheader');
  return index;
}

const emptySlot = (title: string) => present(tableOf(title).findEmptySlot(), `empty slot of ${title}`).getElement();
const waitForEmpty = (title: string, text: string) => waitFor(() => expect(emptySlot(title).textContent).toBe(text));

function turnPage(to: 'Next' | 'Previous') {
  const pagination = present(tableOf(LIST).findPagination(), 'pagination');
  const button = to === 'Next' ? pagination.findNextPageButton() : pagination.findPreviousPageButton();
  expect(button.getElement()).toHaveAccessibleName(`${to} page`);
  button.click();
}

const pageContent = () => present(createWrapper().findContentLayout(), 'page').findContent();
/** The part of the detail page that holds the endpoint's own read: its first container. */
const endpointArea = () => present(pageContent().findContainer(), 'endpoint area');
const MISSING = 'The local emulator could not find this ACME endpoint.';
const waitForMissing = () => waitFor(() => expect(endpointArea().getElement()).toHaveTextContent(MISSING));

/** Wait for the container under the second-level heading "Details". */
async function findDetails() {
  const header = () => endpointArea().findHeader()?.findHeader();
  await waitFor(() => expect(header()?.findHeadingText().getElement().textContent).toBe('Details'));
}

/** Wait for the alert of a failed read inside `area`, found by its Cloudscape status. */
async function findReadFailure(area: () => HTMLElement, first: string) {
  await waitFor(() => expect(createWrapper(area()).findStatusIndicator()?.getElement()).toHaveTextContent(first));
  return within(area()).getByRole('alert');
}

/** Wait for the heading of a refused write, on the page's flash or in the dialog, and return its content. */
async function findRefusal(
  refused: () => ReturnType<typeof flashItem> | ReturnType<typeof dialogAlert>,
  title: string,
) {
  await waitFor(() => expect(refused().findHeader()?.getElement().textContent).toBe(title));
  return present(refused().findContent(), 'refusal').getElement();
}
const dialogAlert = () => present(modal().findContent().findAlert(), 'refusal');

function field(label: string) {
  return present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `${label} field`,
  );
}

const outcome = (label: string) => field(label).findConstraint()?.getElement().textContent;

/** The value of the choice that sends no contact: "Omit" on a new endpoint, the held contact on an edited one. */
const UNSENT = '';
/** The contact choice of that value. */
const contact = (value: string) =>
  present(createWrapper().findRadioGroup()?.findInputByValue(value), `contact “${value}”`).getElement();

/** The checkbox of that key algorithm. It has no value, so its label tells it, which the description follows. */
function algorithm(name: string) {
  const found = createWrapper()
    .findAllCheckboxes()
    .find((each) => each.findLabel().getElement().textContent?.startsWith(name));
  return present(found, `${name} checkbox`).findNativeInput().getElement();
}

/** The details as label and value. */
function details() {
  const pairs = present(endpointArea().findContent().findKeyValuePairs(), 'details').findItems();
  return Object.fromEntries(
    pairs.map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
  ) as Record<string, string>;
}

async function openList() {
  const app = renderApp(ACME_ENDPOINTS_PATH);
  await waitFor(() => expect(tableOf(LIST).findHeaderSlot()?.findHeader()?.find('h1')).not.toBeNull());
  return app;
}

async function openCreate() {
  const app = renderApp(CREATE_ACME_ENDPOINT_PATH);
  const title = () => createWrapper().findContentLayout()?.findHeader()?.findHeader()?.find('h1')?.getElement();
  await waitFor(() => expect(title()).toHaveTextContent('Create ACME endpoint'));
  return app;
}

async function openDetail() {
  const app = renderApp(acmeEndpointPath(ARN));
  await findDetails();
  return app;
}

async function openDialog(name: 'Edit ACME endpoint' | 'Delete ACME endpoint') {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  await findDialog(name);
  if (name === 'Edit ACME endpoint') await waitFor(() => algorithm('RSA_2048'));
}

const dialogButton = (name: string | RegExp) => within(modal().getElement()).getByRole('button', { name });
const confirmation = () =>
  present(modal().findContent().findFormField()?.findControl()?.findInput(), 'confirmation').findNativeInput();

function confirmDeletion(word = 'delete') {
  fireEvent.change(confirmation().getElement(), { target: { value: word } });
}

type TagGroup = 'Endpoint tags' | 'Tags for certificates';

const tagEditor = (group: TagGroup) =>
  present(createWrapper(screen.getByRole('group', { name: group })).findAttributeEditor(), `${group} editor`);

/** The input of the row's key or value, by the column it is in. */
function tagInput(group: TagGroup, rowNumber: number, name: 'Key' | 'Value - optional') {
  const tagField = tagEditor(group)
    .findRow(rowNumber)
    ?.findField(name === 'Key' ? 1 : 2);
  const input = present(tagField?.findControl()?.findInput(), name).findNativeInput().getElement();
  expect(input).toHaveAccessibleName(name);
  return input;
}

function addTag(group: TagGroup, key: string, value: string) {
  const add = tagEditor(group).findAddButton().getElement();
  expect(add).toHaveAccessibleName(/^Add/);
  fireEvent.click(add);
  const last = tagEditor(group).findRows().length;
  fireEvent.change(tagInput(group, last, 'Key'), { target: { value: key } });
  fireEvent.change(tagInput(group, last, 'Value - optional'), { target: { value } });
}

const submitButton = () => screen.getByRole('button', { name: /^Create ACME endpoint/ });

/** Submit and wait for the refusal that keeps the page, so the next payload can be read from the same form. */
async function payload() {
  const count = create.mock.calls.length;
  create.mockRejectedValueOnce(refusal(400, 'ValidationException', `Kept ${String(count)}`));
  fireEvent.click(submitButton());
  await waitFor(() => expect(flashItem().findContent()?.getElement()).toHaveTextContent(`Kept ${String(count)}`));
  return inputs(create).at(-1) as Record<string, unknown>;
}

describe('the list', () => {
  it('shows what was returned, with an encoded link and the URL as text alone', async () => {
    list.mockResolvedValue({ AcmeEndpoints: [...listed(ARN).AcmeEndpoints, { AcmeEndpointArn: OTHER }] });
    await openList();
    expect(await row(ARN)).toBe(1);
    const shown = present(tableOf(LIST).findRows()[0], 'first row').getElement();
    expect(within(shown).getAllByRole('link')).toHaveLength(1);
    const link = present(cell(LIST, 1, 1).findLink(), 'link').getElement();
    expect(link).toHaveAccessibleName(ARN);
    expect(link).toHaveAttribute('href', acmeEndpointPath(ARN));
    expect(await row(OTHER)).toBe(2);
    expect(rowsOf(LIST, 4)).toEqual([
      [ARN, 'ACTIVE', URL, creationDateText(CREATED)],
      [OTHER, '-', '-', '-'],
    ]);
    expect(inputs(list)).toStrictEqual([{ MaxResults: 10 }]);
  });

  it.each([
    ['ACTIVE', 'success'],
    ['CREATING', 'in-progress'],
    ['DELETING', 'in-progress'],
    ['FAILED', 'error'],
    ['SOMETHING_NEW', 'info'],
  ] as const)('draws the returned status %s as %s', async (status, type) => {
    list.mockResolvedValue({ AcmeEndpoints: [{ AcmeEndpointArn: ARN, Status: status }] });
    await openList();
    const indicator = present(cell(LIST, await row(ARN), 2).findStatusIndicator(), 'status').getElement();
    expect(indicator).toHaveTextContent(status);
    expect(indicator.className).toContain(`status-${type}_`);
  });

  it('follows the tokens both ways and starts again from the first page on Refresh', async () => {
    list.mockImplementation((input) => {
      const { NextToken: token } = input as { NextToken?: string };
      return Promise.resolve(token === undefined ? { ...listed(ARN), NextToken: ' more+/= ' } : listed(OTHER));
    });
    await openList();
    await row(ARN);
    turnPage('Next');
    await row(OTHER);
    expect(listedArns()).toEqual([OTHER]);
    turnPage('Previous');
    await row(ARN);
    turnPage('Next');
    await row(OTHER);
    press('Refresh');
    await row(ARN);
    const [first, next] = [{ MaxResults: 10 }, { MaxResults: 10, NextToken: ' more+/= ' }];
    expect(inputs(list)).toStrictEqual([first, next, first, next, first]);
  });

  it('says when it is empty and shows an endpoint made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ AcmeEndpoints: [] });
    await openList();
    await waitForEmpty(LIST, 'No ACME endpoints in your local emulator.');
    press('Refresh');
    await row(ARN);
    expect(tableOf(LIST).findEmptySlot()).toBeNull();
  });
});

describe('the detail page', () => {
  it('shows every returned field, the two groups of tags apart, and copies the exact ARN and URL', async () => {
    await openDetail();
    expect(details()).toEqual({
      Status: 'ACTIVE',
      ARN,
      'Endpoint URL': URL,
      Authorization: 'PRE_APPROVED',
      Contact: 'REQUIRED',
      'Certificate authority': 'Public',
      'Allowed key algorithms': 'RSA_2048, EC_prime256v1',
      Created: creationDateText(CREATED),
      Updated: creationDateText(UPDATED),
    });
    await waitFor(() => expect(tagRows('Tags')).toEqual([['team', 'endpoint']]));
    expect(tagRows('Tags for certificates')).toEqual([['from', 'acme']]);
    for (const title of ['Tags', 'Tags for certificates']) {
      expect(tableOf(title).find('table')?.getElement()).toHaveAccessibleName(title);
    }
    expect(within(tableOf('Tags for certificates').getElement()).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: new RegExp('127.0.0.1:21005') })).not.toBeInTheDocument();
    for (const [name, value] of [
      ['Copy ARN', ARN],
      ['Copy endpoint URL', URL],
    ] as const) {
      press(name);
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
    }
    expect(inputs(describeRequest)).toStrictEqual([{ AcmeEndpointArn: ARN }]);
    expect(inputs(tags)).toStrictEqual([{ ResourceArn: ARN }]);
    expect(screen.getByRole('link', { name: 'View external account bindings' })).toHaveAttribute(
      'href',
      withParentEndpoint(ACME_BINDINGS_PATH, ARN),
    );
  });

  it.each([
    ['an empty authority', { CertificateAuthority: { PublicCertificateAuthority: {} } }, 'Public', 'None set'],
    ['an empty list of algorithms', { CertificateAuthority: authority() }, 'Public', 'None set'],
    ['no authority', { CertificateAuthority: undefined }, '-', '-'],
  ])('tells %s', async (_, overrides, shownAuthority, algorithms) => {
    describeRequest.mockResolvedValue(described({ ...overrides, CertificateTags: undefined, FailureReason: 'Broken' }));
    await openDetail();
    expect(details()).toMatchObject({
      'Certificate authority': shownAuthority,
      'Allowed key algorithms': algorithms,
      'Failure reason': 'Broken',
    });
    expect(emptySlot('Tags for certificates').textContent).toBe('No tags for certificates.');
  });

  it('reads the endpoint and its tags again on Refresh', async () => {
    await openDetail();
    describeRequest.mockResolvedValue(described({ Status: 'DELETING' }));
    tags.mockResolvedValue({ Tags: [{ Key: 'outside', Value: 'new' }] });
    press('Refresh');
    await waitFor(() => expect(details().Status).toBe('DELETING'));
    await row('outside', 'Tags');
  });

  it('shows nothing of an endpoint left before its reads answered', async () => {
    const [endpointRead, tagRead] = [hold(), hold()];
    describeRequest.mockReturnValueOnce(endpointRead.promise);
    tags.mockReturnValueOnce(tagRead.promise);
    const { router } = renderApp(acmeEndpointPath(ARN));
    await waitFor(() => expect(tags).toHaveBeenCalledTimes(1));
    describeRequest.mockResolvedValue(described({ AcmeEndpointArn: OTHER }));
    tags.mockResolvedValue({ Tags: [] });
    await act(() => router.navigate(acmeEndpointPath(OTHER)));
    await findDetails();
    await act(() => endpointRead.resolve(described({ Status: 'LATE' })));
    await act(() => tagRead.resolve({ Tags: [{ Key: 'late' }] }));
    expect(details().ARN).toBe(OTHER);
    await waitForEmpty('Tags', 'No tags for this ACME endpoint.');
    expect(document.body).not.toHaveTextContent(/late/i);
  });

  it('offers the way back from a missing endpoint, and no action on it', async () => {
    describeRequest.mockRejectedValue(refusal(400, 'ResourceNotFoundException', 'Gone'));
    renderApp(acmeEndpointPath(ARN));
    await waitForMissing();
    const back = present(endpointArea().findContent().findLink(), 'way back').getElement();
    expect(back).toHaveAccessibleName('Go to ACME endpoints');
    expect(back).toHaveAttribute('href', ACME_ENDPOINTS_PATH);
    expect(screen.queryByRole('button', { name: /ACME endpoint$/ })).not.toBeInTheDocument();
    expect(createWrapper().findAllTables()).toHaveLength(0);
  });
});

const readFailures: readonly [string, unknown, readonly [string, ...string[]]][] = [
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
  ['list', ACME_ENDPOINTS_PATH, 'ListAcmeEndpoints', () => emptySlot(LIST), () => row(ARN)],
  [
    'detail',
    acmeEndpointPath(ARN),
    'DescribeAcmeEndpoint',
    () => endpointArea().findContent().getElement(),
    findDetails,
  ],
] as const)('a failed read of the %s', (_, path, operation, area, loaded) => {
  it.each(readFailures)('shows %s and recovers on Retry', async (_name, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure);
    renderApp(path);
    const alert = await findReadFailure(area, texts[0]);
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(document.body).not.toHaveTextContent('No ACME endpoints');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await loaded();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an operation the emulator does not implement', async () => {
    requests[operation].mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    renderApp(path);
    await waitFor(() =>
      expect(createWrapper(area()).findStatusIndicator()?.getElement().textContent).toBe(
        'Not implemented by the emulator',
      ),
    );
    expect(area()).toHaveTextContent(`501 Not Implemented for ${operation}`);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});

describe('creating', () => {
  it('explains the fixed members and sends them alone when nothing is chosen', async () => {
    await openCreate();
    expect(field('Authorization').getElement()).toHaveTextContent('Authorization is pre-approved.');
    expect(field('Certificate authority').getElement()).toHaveTextContent(
      'This endpoint uses a public certificate authority.',
    );
    expect(await payload()).toStrictEqual(FIXED);
  });

  it('explains each contact choice and sends it, or leaves it out again', async () => {
    await openCreate();
    const choices = field('Contact - optional').getElement();
    expect(contact(UNSENT)).toHaveAccessibleName('Omit');
    expect(choices).toHaveTextContent('Leave the contact requirement out of the request.');
    for (const value of ['REQUIRED', 'NOT_REQUIRED']) {
      expect(contact(value)).toHaveAccessibleName(value);
      expect(choices).toHaveTextContent(`Send ${value} as the contact requirement.`);
      fireEvent.click(contact(value));
      expect(await payload()).toStrictEqual({ ...FIXED, Contact: value });
    }
    fireEvent.click(contact(UNSENT));
    expect(await payload()).toStrictEqual(FIXED);
  });

  it('explains each key algorithm and sends the chosen ones, or an empty authority again', async () => {
    await openCreate();
    const label = 'Allowed key algorithms - optional';
    const none = 'None selected. Leave the allowed key algorithms out of the request.';
    expect(outcome(label)).toBe(none);
    for (const value of ['RSA_2048', 'EC_prime256v1', 'EC_secp384r1']) {
      expect(field(label).getElement()).toHaveTextContent(`Add ${value} to the allowed key algorithms sent.`);
      fireEvent.click(algorithm(value));
      expect(outcome(label)).toBe(`Send ${value} as the allowed key algorithms.`);
      expect(await payload()).toStrictEqual({ ...FIXED, CertificateAuthority: authority(value) });
      fireEvent.click(algorithm(value));
    }
    fireEvent.click(algorithm('EC_secp384r1'));
    fireEvent.click(algorithm('RSA_2048'));
    expect((await payload()).CertificateAuthority).toStrictEqual(authority('RSA_2048', 'EC_secp384r1'));
    fireEvent.click(algorithm('EC_secp384r1'));
    fireEvent.click(algorithm('RSA_2048'));
    expect(outcome(label)).toBe(none);
    expect(await payload()).toStrictEqual(FIXED);
  });

  it.each([
    ['endpoint tags alone', ['Endpoint tags'], ['Tags']],
    ['certificate tags alone', ['Tags for certificates'], ['CertificateTags']],
    ['both groups', ['Endpoint tags', 'Tags for certificates'], ['Tags', 'CertificateTags']],
  ] as const)('sends %s as separate members', async (_, groups, members) => {
    await openCreate();
    for (const group of groups) {
      addTag(group, 'same', group);
      addTag(group, '', '');
      addTag(group, 'alone', '');
    }
    expect(await payload()).toStrictEqual({
      ...FIXED,
      ...Object.fromEntries(
        members.map((member, index) => [member, [{ Key: 'same', Value: groups[index] }, { Key: 'alone' }]]),
      ),
    });
  });

  it.each(['Endpoint tags', 'Tags for certificates'] as const)('asks for a key missing from %s', async (group) => {
    await openCreate();
    addTag(group, '', 'value');
    fireEvent.click(submitButton());
    expect(tagEditor(group).findRow(1)?.findField(1)?.findError()?.getElement()).toHaveTextContent('Enter a key.');
    await waitFor(() => expect(tagInput(group, 1, 'Key')).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps the token of an unchanged retry and takes a fresh one for another endpoint', async () => {
    await openCreate();
    const [first, again] = [await payload(), await payload()];
    fireEvent.click(contact('REQUIRED'));
    const changed = await payload();
    expect(again).toStrictEqual(first);
    expect(changed.IdempotencyToken).not.toBe(first.IdempotencyToken);
  });

  it.each(['at once', 'after the receipt'])('leads to the list whose read answers %s', async (order) => {
    const read = hold();
    list.mockReturnValueOnce(read.promise);
    if (order === 'at once') read.resolve(listed(ARN));
    create.mockResolvedValue({ AcmeEndpointArn: ARN });
    const { router } = await openCreate();
    fireEvent.click(contact('NOT_REQUIRED'));
    fireEvent.click(algorithm('RSA_2048'));
    addTag('Endpoint tags', 'team', 'endpoint');
    addTag('Tags for certificates', 'from', 'acme');
    fireEvent.click(submitButton());
    await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} created.`));
    await act(() => read.resolve(listed(ARN)));
    await row(ARN);
    expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} created.`);
    const link = present(flashItem().findContent()?.findLink(), 'link of the receipt').getElement();
    expect(link).toHaveAccessibleName(ARN);
    expect(link).toHaveAttribute('href', acmeEndpointPath(ARN));
    expect(link).toHaveTextContent(ARN, { normalizeWhitespace: false });
    expect(inputs(create)).toStrictEqual([
      {
        ...FIXED,
        Contact: 'NOT_REQUIRED',
        CertificateAuthority: authority('RSA_2048'),
        Tags: [{ Key: 'team', Value: 'endpoint' }],
        CertificateTags: [{ Key: 'from', Value: 'acme' }],
      },
    ]);
  });

  it('reports an answer without an ARN as unreadable', async () => {
    create.mockResolvedValue({});
    await openCreate();
    fireEvent.click(submitButton());
    await findRefusal(flashItem, 'Could not create ACME endpoint.');
    expect(document.body).not.toHaveTextContent(/created\./);
  });

  it('submits once while pending, keeping focus and values and claiming nothing', async () => {
    const answer = hold();
    create.mockReturnValue(answer.promise);
    const { router } = await openCreate();
    const button = submitButton();
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(present(button.closest('form'), 'form'));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    fireEvent.click(contact('REQUIRED'));
    expect(contact(UNSENT)).toBeChecked();
    expect(button).toHaveFocus();
    expect(router.state.location.pathname).toBe(CREATE_ACME_ENDPOINT_PATH);
    expect(flashes()).toHaveLength(0);
    await act(() => answer.resolve({ AcmeEndpointArn: ARN }));
    await row(ARN);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('leaves at once when nothing differs', async () => {
    const { router } = await openCreate();
    fireEvent.click(algorithm('RSA_2048'));
    fireEvent.click(algorithm('RSA_2048'));
    fireEvent.click(contact('REQUIRED'));
    fireEvent.click(contact(UNSENT));
    addTag('Endpoint tags', 'gone', '');
    const removeTag = present(tagEditor('Endpoint tags').findRow(1)?.findRemoveButton(), 'Remove').getElement();
    expect(removeTag).toHaveAccessibleName('Remove tag 1');
    fireEvent.click(removeTag);
    press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
    expect(create).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const { router } = await openCreate();
    fireEvent.click(contact('REQUIRED'));
    press('Cancel');
    await findDialog('Discard what you entered?');
    fireEvent.click(dialogButton('Keep editing'));
    await closed();
    expect(contact('REQUIRED')).toBeChecked();
    press('Cancel');
    await findDialog('Discard what you entered?');
    fireEvent.click(dialogButton('Discard'));
    await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
    expect(create).not.toHaveBeenCalled();
  });
});

describe('editing', () => {
  const ALGORITHMS = 'Allowed key algorithms';
  const save = () => dialogButton(/^Save changes/);

  it('starts from a fresh read and explains each choice', async () => {
    await openDetail();
    describeRequest.mockResolvedValue(
      described({ Contact: 'NOT_REQUIRED', CertificateAuthority: authority('EC_secp384r1') }),
    );
    await openDialog('Edit ACME endpoint');
    expect(contact(UNSENT)).toBeChecked();
    expect(contact(UNSENT)).toHaveAccessibleName('NOT_REQUIRED');
    expect(field('Contact').getElement()).toHaveTextContent(
      'NOT_REQUIREDUnchanged. Leave the contact requirement out of the request.',
    );
    expect(field('Contact').getElement()).toHaveTextContent('Send REQUIRED as the contact requirement.');
    expect(algorithm('EC_secp384r1')).toBeChecked();
    expect(algorithm('RSA_2048')).not.toBeChecked();
    for (const value of ['RSA_2048', 'EC_prime256v1', 'EC_secp384r1']) {
      expect(field(ALGORITHMS).getElement()).toHaveTextContent(`Add ${value} to the allowed key algorithms sent.`);
    }
    expect(outcome(ALGORITHMS)).toBe('Unchanged. Leave the allowed key algorithms out of the request.');
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    expect(modal().getElement()).not.toHaveTextContent('Tags for certificates');
  });

  it.each<[string, readonly string[], readonly string[], object, string]>([
    ['the contact alone', ['NOT_REQUIRED'], [], { Contact: 'NOT_REQUIRED' }, 'Unchanged. Leave'],
    [
      'the algorithms alone',
      [],
      ['EC_prime256v1', 'EC_secp384r1'],
      { CertificateAuthority: authority('RSA_2048', 'EC_secp384r1') },
      'Send RSA_2048, EC_secp384r1 as the allowed key algorithms.',
    ],
    [
      'both',
      ['NOT_REQUIRED'],
      ['RSA_2048'],
      { Contact: 'NOT_REQUIRED', CertificateAuthority: authority('EC_prime256v1') },
      'Send EC_prime256v1 as the allowed key algorithms.',
    ],
    [
      'an empty authority once the algorithms are cleared',
      [],
      ['RSA_2048', 'EC_prime256v1'],
      { CertificateAuthority: { PublicCertificateAuthority: {} } },
      'None selected. Send an empty public certificate authority, which clears the allowed key algorithms.',
    ],
  ])('sends %s', async (_, contacts, toggled, changed, sentence) => {
    update.mockResolvedValue({});
    await openDetail();
    await openDialog('Edit ACME endpoint');
    for (const value of contacts) fireEvent.click(contact(value));
    for (const name of toggled) fireEvent.click(algorithm(name));
    expect(outcome(ALGORITHMS)).toContain(sentence);
    fireEvent.click(save());
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} updated.`));
    await closed();
    expect(inputs(update)).toStrictEqual([{ AcmeEndpointArn: ARN, ...changed }]);
    await waitFor(() => expect(tagRows('Tags for certificates')).toEqual([['from', 'acme']]));
  });

  it('has nothing to save once the starting values are back', async () => {
    await openDetail();
    await openDialog('Edit ACME endpoint');
    fireEvent.click(contact('NOT_REQUIRED'));
    fireEvent.click(algorithm('RSA_2048'));
    expect(save()).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(contact(UNSENT));
    fireEvent.click(algorithm('RSA_2048'));
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(save());
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps a contact that was not returned apart from a chosen one', async () => {
    describeRequest.mockResolvedValue(described({ Contact: undefined }));
    await openDetail();
    await openDialog('Edit ACME endpoint');
    expect(contact(UNSENT)).toBeChecked();
    expect(contact(UNSENT)).toHaveAccessibleName('Not set');
    fireEvent.click(contact('REQUIRED'));
    expect(save()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it.each(readFailures)('shows %s of its read and recovers on Retry', async (_, failure, texts) => {
    await openDetail();
    describeRequest.mockRejectedValueOnce(failure);
    press('Edit ACME endpoint');
    await findDialog('Edit ACME endpoint');
    const alert = await findReadFailure(() => modal().findContent().getElement(), texts[0]);
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(save()).toBeDisabled();
    fireEvent.click(dialogButton('Retry'));
    await waitFor(() => expect(algorithm('RSA_2048')).toBeChecked());
  });

  it('says that the endpoint is gone', async () => {
    await openDetail();
    describeRequest.mockRejectedValueOnce(refusal(400, 'ResourceNotFoundException', 'Gone'));
    press('Edit ACME endpoint');
    await findDialog('Edit ACME endpoint');
    await waitFor(() => expect(modal().findContent().getElement().textContent).toBe(MISSING));
    expect(save()).toBeDisabled();
  });

  it.each(['the tags', 'the endpoint'])('keeps its receipt with %s read again first', async (first) => {
    update.mockResolvedValue({});
    await openDetail();
    await openDialog('Edit ACME endpoint');
    fireEvent.click(contact('NOT_REQUIRED'));
    const [endpointRead, tagRead] = [hold(), hold()];
    describeRequest.mockReturnValueOnce(endpointRead.promise);
    tags.mockReturnValueOnce(tagRead.promise);
    fireEvent.click(save());
    await closed();
    const answers = [
      () =>
        endpointRead.resolve(described({ Contact: 'NOT_REQUIRED', CertificateAuthority: authority('EC_secp384r1') })),
      () => tagRead.resolve({ Tags: [{ Key: 'reread' }] }),
    ];
    if (first === 'the tags') answers.reverse();
    for (const answer of answers) {
      await act(() => answer());
      expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} updated.`);
    }
    await row('reread', 'Tags');
    await findDetails();
    expect(details()).toMatchObject({ Contact: 'NOT_REQUIRED', 'Allowed key algorithms': 'EC_secp384r1' });
    expect(screen.getByRole('button', { name: 'Edit ACME endpoint' })).toHaveFocus();
  });
});

describe('deleting', () => {
  it('names the exact endpoint and all that goes with it, and waits for the word', async () => {
    await openDetail();
    await openDialog('Delete ACME endpoint');
    const dialog = modal().findContent().getElement();
    expect(dialog).toHaveTextContent(`Delete ACME endpoint ${ARN} from your local emulator?`);
    expect(dialog).toHaveTextContent(
      "This also removes the endpoint's domain validations and external account bindings. You will lose access to its ACME accounts through this endpoint.",
    );
    for (const typed of ['', 'Delete', 'delete ']) {
      confirmDeletion(typed);
      expect(dialogButton('Delete')).toBeDisabled();
    }
    confirmDeletion();
    expect(dialogButton('Delete')).toBeEnabled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each(['the list', 'the missing endpoint'])(
    'keeps its receipt on the list with %s answering first',
    async (first) => {
      const [reread, removal, listing] = [hold(), hold(), hold()];
      remove.mockReturnValue(removal.promise);
      list.mockReturnValueOnce(listing.promise);
      const { router } = await openDetail();
      describeRequest.mockReturnValueOnce(reread.promise);
      press('Refresh');
      await openDialog('Delete ACME endpoint');
      confirmDeletion();
      fireEvent.click(dialogButton('Delete'));
      const gone = () => reread.reject(refusal(400, 'ResourceNotFoundException', 'Gone'));
      if (first === 'the missing endpoint') {
        await act(gone);
        await waitForMissing();
      }
      await act(() => removal.resolve({}));
      await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
      await act(() => listing.resolve(listed(OTHER)));
      await act(gone);
      await row(OTHER);
      expect(listedArns()).toEqual([OTHER]);
      expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} deleted.`);
      expect(inputs(remove)).toStrictEqual([{ AcmeEndpointArn: ARN }]);
    },
  );
});

/** Every write, filled up to its submission. */
const writes = [
  {
    name: 'create',
    operation: 'CreateAcmeEndpoint',
    failed: 'Could not create ACME endpoint.',
    refused: flashItem,
    receipt: `ACME endpoint ${ARN} created.`,
    answer: { AcmeEndpointArn: ARN },
    fill: async () => {
      await openCreate();
      fireEvent.click(contact('REQUIRED'));
      addTag('Endpoint tags', 'kept', 'yes');
    },
    submit: submitButton,
    kept: async () => {
      expect(contact('REQUIRED')).toBeChecked();
      expect(tagInput('Endpoint tags', 1, 'Key')).toHaveValue('kept');
    },
  },
  {
    name: 'edit',
    operation: 'UpdateAcmeEndpoint',
    failed: 'Could not update ACME endpoint.',
    refused: dialogAlert,
    receipt: `ACME endpoint ${ARN} updated.`,
    answer: {},
    fill: async () => {
      await openDetail();
      await openDialog('Edit ACME endpoint');
      fireEvent.click(contact('NOT_REQUIRED'));
    },
    submit: () => dialogButton(/^Save changes/),
    kept: async () => expect(contact('NOT_REQUIRED')).toBeChecked(),
  },
  {
    name: 'delete',
    operation: 'DeleteAcmeEndpoint',
    failed: 'Could not delete ACME endpoint.',
    refused: dialogAlert,
    receipt: `ACME endpoint ${ARN} deleted.`,
    answer: {},
    fill: async () => {
      await openDetail();
      await openDialog('Delete ACME endpoint');
      confirmDeletion();
    },
    submit: () => dialogButton(/^Delete/),
    kept: () => Promise.resolve(expect(confirmation().getElement()).toHaveValue('delete')),
  },
] as const;

describe.each(writes)('a refused $name', ({ operation, failed, refused, receipt, answer, fill, submit, kept }) => {
  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action, keeps what was entered and sends it again', async (_, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure).mockResolvedValue(answer);
    await fill();
    fireEvent.click(submit());
    const refusalText = await findRefusal(refused, failed);
    for (const text of [operation, ...texts]) expect(refusalText).toHaveTextContent(text);
    await kept();
    fireEvent.click(submit());
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    const [first, second] = inputs(requests[operation]);
    expect(second).toStrictEqual(first);
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    requests[operation].mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await fill();
    fireEvent.click(submit());
    expect((await findRefusal(refused, 'Not implemented by the emulator')).textContent).toBe(
      `The emulator answered 501 Not Implemented for ${operation}.`,
    );
    const reason = `${operation} is not implemented by the emulator.`;
    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    expect(submit()).toHaveAccessibleDescription(reason);
    await kept();
    fireEvent.click(submit());
    expect(requests[operation]).toHaveBeenCalledTimes(1);
    if (operation === 'CreateAcmeEndpoint') return;
    fireEvent.click(dialogButton('Cancel'));
    await closed();
    const opener = screen.getByRole('button', {
      name: operation === 'UpdateAcmeEndpoint' ? /^Edit ACME endpoint/ : /^Delete ACME endpoint/,
    });
    expect(opener).toHaveAccessibleDescription(reason);
    fireEvent.click(opener);
    expect(createWrapper().findModal()).toBeNull();
  });
});

describe.each(writes.slice(1))('the $name dialog', ({ name, operation, receipt, answer, fill, submit, kept }) => {
  it('sends once while pending, keeping focus and changing nothing shown', async () => {
    const held = hold();
    requests[operation].mockReturnValue(held.promise);
    await fill();
    const button = submit();
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(present(modal().find('form'), 'form').getElement());
    await waitFor(() => expect(requests[operation]).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    await kept();
    expect(details().Contact).toBe('REQUIRED');
    expect(flashes()).toHaveLength(0);
    await act(() => held.resolve(answer));
    await waitFor(() => expect(flash()).toHaveTextContent(receipt));
    expect(requests[operation]).toHaveBeenCalledTimes(1);
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await fill();
    const inside = dialogButton('Cancel');
    inside.focus();
    if (way === 'Cancel') fireEvent.click(inside);
    else fireEvent.keyDown(inside, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    const opener = screen.getByRole('button', {
      name: name === 'edit' ? 'Edit ACME endpoint' : 'Delete ACME endpoint',
    });
    await waitFor(() => expect(opener).toHaveFocus());
    expect(requests[operation]).not.toHaveBeenCalled();
  });
});
