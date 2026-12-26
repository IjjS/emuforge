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
const flash = () => present(createWrapper().findFlashbar()?.findItems()[0], 'flash').getElement();
const row = (name: string) => screen.findByRole('rowheader', { name });
const radio = (name: string) => screen.findByRole('radio', { name });
const algorithm = (name: string) => screen.findByRole('checkbox', { name: new RegExp(`^${name}`) });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

function field(label: string) {
  return present(
    createWrapper()
      .findAllFormFields()
      .find((each) => each.findLabel()?.getElement().textContent === label),
    `${label} field`,
  );
}

const outcome = (label: string) => field(label).findConstraint()?.getElement().textContent;

/** The details as label and value. */
function details() {
  const pairs = present(createWrapper().findKeyValuePairs(), 'details').findItems();
  return Object.fromEntries(
    pairs.map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
  ) as Record<string, string>;
}

async function openList() {
  const app = renderApp(ACME_ENDPOINTS_PATH);
  await screen.findByRole('heading', { name: 'ACME endpoints', level: 1 });
  return app;
}

async function openCreate() {
  const app = renderApp(CREATE_ACME_ENDPOINT_PATH);
  await screen.findByRole('heading', { name: 'Create ACME endpoint', level: 1 });
  return app;
}

async function openDetail() {
  const app = renderApp(acmeEndpointPath(ARN));
  await screen.findByRole('heading', { name: 'Details' });
  return app;
}

async function openDialog(name: 'Edit ACME endpoint' | 'Delete ACME endpoint') {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog');
  if (name === 'Edit ACME endpoint') await algorithm('RSA_2048');
  return dialog;
}

const dialogButton = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });

function confirmDeletion(word = 'delete') {
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), { target: { value: word } });
}

function addTag(group: 'Endpoint tags' | 'Tags for certificates', key: string, value: string) {
  const inside = within(screen.getByRole('group', { name: group }));
  fireEvent.click(inside.getByRole('button', { name: /^Add/ }));
  for (const [name, text] of [
    ['Key', key],
    ['Value - optional', value],
  ] as const) {
    const box = present(inside.getAllByRole('textbox', { name }).at(-1), name);
    fireEvent.change(box, { target: { value: text } });
  }
}

const submitButton = () => screen.getByRole('button', { name: /^Create ACME endpoint/ });

/** Submit and wait for the refusal that keeps the page, so the next payload can be read from the same form. */
async function payload() {
  const count = create.mock.calls.length;
  create.mockRejectedValueOnce(refusal(400, 'ValidationException', `Kept ${String(count)}`));
  fireEvent.click(submitButton());
  await screen.findByText(new RegExp(`Kept ${String(count)}`));
  return inputs(create).at(-1) as Record<string, unknown>;
}

describe('the list', () => {
  it('shows what was returned, with an encoded link and the URL as text alone', async () => {
    list.mockResolvedValue({ AcmeEndpoints: [...listed(ARN).AcmeEndpoints, { AcmeEndpointArn: OTHER }] });
    await openList();
    const first = present((await row(ARN)).closest('tr'), 'first row');
    expect(within(first).getAllByRole('link')).toHaveLength(1);
    expect(within(first).getByRole('link', { name: ARN })).toHaveAttribute('href', acmeEndpointPath(ARN));
    for (const text of ['ACTIVE', URL, creationDateText(CREATED)]) expect(first).toHaveTextContent(text);
    const second = present((await row(OTHER)).closest('tr'), 'second row');
    expect(
      within(second)
        .getAllByRole('cell')
        .map(({ textContent }) => textContent),
    ).toEqual(['-', '-', '-']);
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
    const shown = present((await row(ARN)).closest('tr'), 'row');
    const indicator = present(createWrapper(shown).findStatusIndicator(), 'status').getElement();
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
    press('Next page');
    await row(OTHER);
    expect(screen.queryByRole('rowheader', { name: ARN })).not.toBeInTheDocument();
    press('Previous page');
    await row(ARN);
    press('Next page');
    await row(OTHER);
    press('Refresh');
    await row(ARN);
    const [first, next] = [{ MaxResults: 10 }, { MaxResults: 10, NextToken: ' more+/= ' }];
    expect(inputs(list)).toStrictEqual([first, next, first, next, first]);
  });

  it('says when it is empty and shows an endpoint made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ AcmeEndpoints: [] });
    await openList();
    expect(await screen.findByText('No ACME endpoints in your local emulator.')).toBeInTheDocument();
    press('Refresh');
    await row(ARN);
    expect(screen.queryByText('No ACME endpoints in your local emulator.')).not.toBeInTheDocument();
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
    const certificateTags = within(screen.getByRole('table', { name: 'Tags for certificates' }));
    expect(certificateTags.getByRole('row', { name: 'from acme' })).toBeInTheDocument();
    expect(certificateTags.queryByRole('button')).not.toBeInTheDocument();
    expect(await within(screen.getByRole('table', { name: 'Tags' })).findByText('endpoint')).toBeInTheDocument();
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
    expect(screen.getByText('No tags for certificates.')).toBeInTheDocument();
  });

  it('reads the endpoint and its tags again on Refresh', async () => {
    await openDetail();
    describeRequest.mockResolvedValue(described({ Status: 'DELETING' }));
    tags.mockResolvedValue({ Tags: [{ Key: 'outside', Value: 'new' }] });
    press('Refresh');
    expect(await screen.findByText('DELETING')).toBeInTheDocument();
    expect(await row('outside')).toBeInTheDocument();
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
    await screen.findByRole('heading', { name: 'Details' });
    await act(() => endpointRead.resolve(described({ Status: 'LATE' })));
    await act(() => tagRead.resolve({ Tags: [{ Key: 'late' }] }));
    expect(details().ARN).toBe(OTHER);
    expect(await screen.findByText('No tags for this ACME endpoint.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/late/i);
  });

  it('offers the way back from a missing endpoint, and no action on it', async () => {
    describeRequest.mockRejectedValue(refusal(400, 'ResourceNotFoundException', 'Gone'));
    renderApp(acmeEndpointPath(ARN));
    expect(await screen.findByText('The local emulator could not find this ACME endpoint.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to ACME endpoints' })).toHaveAttribute('href', ACME_ENDPOINTS_PATH);
    expect(screen.queryByRole('button', { name: /ACME endpoint$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

const readFailures: readonly [string, unknown, readonly string[]][] = [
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
  ['list', ACME_ENDPOINTS_PATH, 'ListAcmeEndpoints', () => row(ARN)],
  ['detail', acmeEndpointPath(ARN), 'DescribeAcmeEndpoint', () => screen.findByRole('heading', { name: 'Details' })],
] as const)('a failed read of the %s', (_, path, operation, loaded) => {
  it.each(readFailures)('shows %s and recovers on Retry', async (_name, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure);
    renderApp(path);
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByText(/^No ACME endpoints/)).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await loaded();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('names an operation the emulator does not implement', async () => {
    requests[operation].mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    renderApp(path);
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(document.body).toHaveTextContent(`501 Not Implemented for ${operation}`);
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
    const contact = field('Contact - optional').getElement();
    expect(contact).toHaveTextContent('Leave the contact requirement out of the request.');
    for (const value of ['REQUIRED', 'NOT_REQUIRED']) {
      expect(contact).toHaveTextContent(`Send ${value} as the contact requirement.`);
      fireEvent.click(await radio(value));
      expect(await payload()).toStrictEqual({ ...FIXED, Contact: value });
    }
    fireEvent.click(await radio('Omit'));
    expect(await payload()).toStrictEqual(FIXED);
  });

  it('explains each key algorithm and sends the chosen ones, or an empty authority again', async () => {
    await openCreate();
    const label = 'Allowed key algorithms - optional';
    const none = 'None selected. Leave the allowed key algorithms out of the request.';
    expect(outcome(label)).toBe(none);
    for (const value of ['RSA_2048', 'EC_prime256v1', 'EC_secp384r1']) {
      expect(field(label).getElement()).toHaveTextContent(`Add ${value} to the allowed key algorithms sent.`);
      fireEvent.click(await algorithm(value));
      expect(outcome(label)).toBe(`Send ${value} as the allowed key algorithms.`);
      expect(await payload()).toStrictEqual({ ...FIXED, CertificateAuthority: authority(value) });
      fireEvent.click(await algorithm(value));
    }
    fireEvent.click(await algorithm('EC_secp384r1'));
    fireEvent.click(await algorithm('RSA_2048'));
    expect((await payload()).CertificateAuthority).toStrictEqual(authority('RSA_2048', 'EC_secp384r1'));
    fireEvent.click(await algorithm('EC_secp384r1'));
    fireEvent.click(await algorithm('RSA_2048'));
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
    const inside = within(screen.getByRole('group', { name: group }));
    expect(inside.getByText('Enter a key.')).toBeInTheDocument();
    await waitFor(() => expect(inside.getByRole('textbox', { name: 'Key' })).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps the token of an unchanged retry and takes a fresh one for another endpoint', async () => {
    await openCreate();
    const [first, again] = [await payload(), await payload()];
    fireEvent.click(await radio('REQUIRED'));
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
    fireEvent.click(await radio('NOT_REQUIRED'));
    fireEvent.click(await algorithm('RSA_2048'));
    addTag('Endpoint tags', 'team', 'endpoint');
    addTag('Tags for certificates', 'from', 'acme');
    fireEvent.click(submitButton());
    await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} created.`));
    await act(() => read.resolve(listed(ARN)));
    await row(ARN);
    expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} created.`);
    expect(within(flash()).getByRole('link', { name: ARN })).toHaveAttribute('href', acmeEndpointPath(ARN));
    expect(within(flash()).getByRole('link', { name: ARN })).toHaveTextContent(ARN, { normalizeWhitespace: false });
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
    expect(await screen.findByText('Could not create ACME endpoint.')).toBeInTheDocument();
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
    fireEvent.click(await radio('REQUIRED'));
    expect(await radio('Omit')).toBeChecked();
    expect(button).toHaveFocus();
    expect(router.state.location.pathname).toBe(CREATE_ACME_ENDPOINT_PATH);
    expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
    await act(() => answer.resolve({ AcmeEndpointArn: ARN }));
    await row(ARN);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('leaves at once when nothing differs', async () => {
    const { router } = await openCreate();
    fireEvent.click(await algorithm('RSA_2048'));
    fireEvent.click(await algorithm('RSA_2048'));
    fireEvent.click(await radio('REQUIRED'));
    fireEvent.click(await radio('Omit'));
    addTag('Endpoint tags', 'gone', '');
    press('Remove tag 1');
    press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
    expect(create).not.toHaveBeenCalled();
  });

  it('asks before discarding, keeps what was entered or leaves without writing', async () => {
    const { router } = await openCreate();
    fireEvent.click(await radio('REQUIRED'));
    press('Cancel');
    await screen.findByText('Discard what you entered?');
    press('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard what you entered?')).not.toBeInTheDocument());
    expect(await radio('REQUIRED')).toBeChecked();
    press('Cancel');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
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
    expect(await radio('NOT_REQUIRED')).toBeChecked();
    expect(field('Contact').getElement()).toHaveTextContent(
      'NOT_REQUIREDUnchanged. Leave the contact requirement out of the request.',
    );
    expect(field('Contact').getElement()).toHaveTextContent('Send REQUIRED as the contact requirement.');
    expect(await algorithm('EC_secp384r1')).toBeChecked();
    expect(await algorithm('RSA_2048')).not.toBeChecked();
    for (const value of ['RSA_2048', 'EC_prime256v1', 'EC_secp384r1']) {
      expect(field(ALGORITHMS).getElement()).toHaveTextContent(`Add ${value} to the allowed key algorithms sent.`);
    }
    expect(outcome(ALGORITHMS)).toBe('Unchanged. Leave the allowed key algorithms out of the request.');
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Tags for certificates');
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
    for (const name of contacts) fireEvent.click(await radio(name));
    for (const name of toggled) fireEvent.click(await algorithm(name));
    expect(outcome(ALGORITHMS)).toContain(sentence);
    fireEvent.click(save());
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME endpoint ${ARN} updated.`));
    await closed();
    expect(inputs(update)).toStrictEqual([{ AcmeEndpointArn: ARN, ...changed }]);
    expect(await screen.findByRole('row', { name: 'from acme' })).toBeInTheDocument();
  });

  it('has nothing to save once the starting values are back', async () => {
    await openDetail();
    await openDialog('Edit ACME endpoint');
    fireEvent.click(await radio('NOT_REQUIRED'));
    fireEvent.click(await algorithm('RSA_2048'));
    expect(save()).not.toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(await radio('REQUIRED'));
    fireEvent.click(await algorithm('RSA_2048'));
    expect(save()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(save());
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps a contact that was not returned apart from a chosen one', async () => {
    describeRequest.mockResolvedValue(described({ Contact: undefined }));
    await openDetail();
    await openDialog('Edit ACME endpoint');
    expect(await radio('Not set')).toBeChecked();
    fireEvent.click(await radio('REQUIRED'));
    expect(save()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it.each(readFailures)('shows %s of its read and recovers on Retry', async (_, failure, texts) => {
    await openDetail();
    describeRequest.mockRejectedValueOnce(failure);
    press('Edit ACME endpoint');
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(save()).toBeDisabled();
    fireEvent.click(dialogButton('Retry'));
    expect(await algorithm('RSA_2048')).toBeChecked();
  });

  it('says that the endpoint is gone', async () => {
    await openDetail();
    describeRequest.mockRejectedValueOnce(refusal(400, 'ResourceNotFoundException', 'Gone'));
    press('Edit ACME endpoint');
    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('The local emulator could not find this ACME endpoint.'),
    ).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it.each(['the tags', 'the endpoint'])('keeps its receipt with %s read again first', async (first) => {
    update.mockResolvedValue({});
    await openDetail();
    await openDialog('Edit ACME endpoint');
    fireEvent.click(await radio('NOT_REQUIRED'));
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
    await row('reread');
    await screen.findByRole('heading', { name: 'Details' });
    expect(details()).toMatchObject({ Contact: 'NOT_REQUIRED', 'Allowed key algorithms': 'EC_secp384r1' });
    expect(screen.getByRole('button', { name: 'Edit ACME endpoint' })).toHaveFocus();
  });
});

describe('deleting', () => {
  it('names the exact endpoint and all that goes with it, and waits for the word', async () => {
    await openDetail();
    const dialog = await openDialog('Delete ACME endpoint');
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
        await screen.findByText('The local emulator could not find this ACME endpoint.');
      }
      await act(() => removal.resolve({}));
      await waitFor(() => expect(router.state.location.pathname).toBe(ACME_ENDPOINTS_PATH));
      await act(() => listing.resolve(listed(OTHER)));
      await act(gone);
      await row(OTHER);
      expect(screen.queryByRole('rowheader', { name: ARN })).not.toBeInTheDocument();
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
    receipt: `ACME endpoint ${ARN} created.`,
    answer: { AcmeEndpointArn: ARN },
    fill: async () => {
      await openCreate();
      fireEvent.click(await radio('REQUIRED'));
      addTag('Endpoint tags', 'kept', 'yes');
    },
    submit: submitButton,
    kept: async () => {
      expect(await radio('REQUIRED')).toBeChecked();
      expect(screen.getByRole('textbox', { name: 'Key' })).toHaveValue('kept');
    },
  },
  {
    name: 'edit',
    operation: 'UpdateAcmeEndpoint',
    failed: 'Could not update ACME endpoint.',
    receipt: `ACME endpoint ${ARN} updated.`,
    answer: {},
    fill: async () => {
      await openDetail();
      await openDialog('Edit ACME endpoint');
      fireEvent.click(await radio('NOT_REQUIRED'));
    },
    submit: () => dialogButton(/^Save changes/),
    kept: async () => expect(await radio('NOT_REQUIRED')).toBeChecked(),
  },
  {
    name: 'delete',
    operation: 'DeleteAcmeEndpoint',
    failed: 'Could not delete ACME endpoint.',
    receipt: `ACME endpoint ${ARN} deleted.`,
    answer: {},
    fill: async () => {
      await openDetail();
      await openDialog('Delete ACME endpoint');
      confirmDeletion();
    },
    submit: () => dialogButton(/^Delete/),
    kept: () => Promise.resolve(expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveValue('delete')),
  },
] as const;

describe.each(writes)('a refused $name', ({ operation, failed, receipt, answer, fill, submit, kept }) => {
  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action, keeps what was entered and sends it again', async (_, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure).mockResolvedValue(answer);
    await fill();
    fireEvent.click(submit());
    await screen.findByText(failed);
    for (const text of [operation, ...texts]) expect(document.body).toHaveTextContent(text);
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
    await screen.findByText(`The emulator answered 501 Not Implemented for ${operation}.`);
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
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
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
    fireEvent.submit(present(screen.getByRole('dialog').querySelector('form'), 'form'));
    await waitFor(() => expect(requests[operation]).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    await kept();
    expect(details().Contact).toBe('REQUIRED');
    expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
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
