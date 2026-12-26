import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { present } from '../../../../../../../test/home-test-kit';
import { AreaLayout } from '../../../../area-layout';
import { creationDateText } from '../../../../components/format-date';
import { ACME_VALIDATIONS_PATH, acmeEndpointPath, acmeValidationPath, CREATE_ACME_VALIDATION_PATH } from '../../paths';
import { withParentEndpoint } from '../shared/parent-endpoint';

const A = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/alpha/%2F &one';
const B = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/beta';
const childOf = (endpoint: string, id: string) => `${endpoint}/acme-domain-validation/${id}`;
const ARN = childOf(A, 'first/%2F one');
const OTHER = childOf(A, 'second');
const OF_B = childOf(B, 'third');
const LIST_A = withParentEndpoint(ACME_VALIDATIONS_PATH, A);
const LIST_B = withParentEndpoint(ACME_VALIDATIONS_PATH, B);
const RECORD = { Name: '_token.app.example.test.', Type: 'CNAME', Value: '_value.acm-validations.aws.' };
const CREATED = new Date('2026-12-26T00:03:36Z');
const UPDATED = new Date('2026-12-26T01:03:36Z');

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  ListAcmeEndpoints: vi.fn<Request>(),
  DescribeAcmeEndpoint: vi.fn<Request>(),
  ListAcmeAccounts: vi.fn<Request>(),
  ListAcmeDomainValidations: vi.fn<Request>(),
  DescribeAcmeDomainValidation: vi.fn<Request>(),
  CreateAcmeDomainValidation: vi.fn<Request>(),
  DeleteAcmeDomainValidation: vi.fn<Request>(),
  ListTagsForResource: vi.fn<Request>(),
  TagResource: vi.fn<Request>(),
  UntagResource: vi.fn<Request>(),
};
const {
  ListAcmeEndpoints: endpoints,
  ListAcmeDomainValidations: list,
  DescribeAcmeDomainValidation: describeRequest,
  CreateAcmeDomainValidation: create,
  DeleteAcmeDomainValidation: remove,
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
  tags.mockResolvedValue({ Tags: [{ Key: 'team', Value: 'validation' }] });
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

const parentOf = (input: unknown) => (input as { AcmeEndpointArn: string }).AcmeEndpointArn;

function listed(...arns: string[]) {
  return {
    AcmeDomainValidations: arns.map((arn) => ({
      AcmeDomainValidationArn: arn,
      AcmeEndpointArn: arn.split('/acme-domain-validation/')[0],
      DomainName: 'app.example.test',
      Status: 'VALIDATING',
      PrevalidationType: 'DNS',
    })),
  };
}

function described(overrides: object = {}, dns: object = { HostedZoneId: 'Z0HELD' }) {
  return {
    AcmeDomainValidation: {
      AcmeDomainValidationArn: ARN,
      AcmeEndpointArn: A,
      DomainName: 'app.example.test',
      PrevalidationType: 'DNS',
      PrevalidationDetails: {
        DnsPrevalidation: {
          DomainScope: { ExactDomain: 'ENABLED', Subdomains: 'DISABLED' },
          ResourceRecord: RECORD,
          ...dns,
        },
      },
      Status: 'VALIDATING',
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
  const router = createMemoryRouter([{ path: '*', element: <Area /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    router,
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
const idOf = (arn: string) => present(arn.split('/acme-domain-validation/')[1], 'ID');
const rowOf = (arn: string) => screen.findByRole('rowheader', { name: idOf(arn) });
const noRowOf = (arn: string) => expect(screen.queryByRole('rowheader', { name: idOf(arn) })).not.toBeInTheDocument();
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const dialogButton = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

function picker() {
  const field = createWrapper()
    .findAllFormFields()
    .find((each) => each.findLabel()?.getElement().textContent === 'ACME endpoint');
  return present(field?.findControl()?.findSelect(), 'endpoint choice');
}

async function pick(arn: string) {
  picker().openDropdown();
  await waitFor(() => expect(picker().findDropdown().findOptionByValue(arn)).not.toBeNull());
  picker().selectOptionByValue(arn);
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
  const app = open(acmeValidationPath(ARN));
  await screen.findByRole('heading', { name: 'Details' });
  return app;
}

async function openDeletion() {
  const opener = screen.getByRole('button', { name: 'Delete domain validation' });
  opener.focus();
  fireEvent.click(opener);
  return screen.findByRole('dialog');
}

const word = () => within(screen.getByRole('dialog')).getByRole('textbox');

/** Fill the confirmation, so only the press is left. */
async function readyToDelete() {
  await openDeletion();
  setText(word(), 'delete');
}

describe('the list', () => {
  it('reads nothing before an endpoint is chosen, then only its validations by exact tokens', async () => {
    list.mockImplementation((input) => {
      const { AcmeEndpointArn, NextToken } = input as { AcmeEndpointArn: string; NextToken?: string };
      if (AcmeEndpointArn === B) return Promise.resolve(listed(OF_B));
      return Promise.resolve(NextToken === undefined ? { ...listed(ARN), NextToken: ' more+/= ' } : listed(OTHER));
    });
    const { address } = open(ACME_VALIDATIONS_PATH);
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

  it('opens from its endpoint, showing what was returned and leading to the exact validation', async () => {
    requests.DescribeAcmeEndpoint.mockResolvedValue({ AcmeEndpoint: { AcmeEndpointArn: A } });
    list.mockResolvedValue({
      AcmeDomainValidations: [...listed(ARN).AcmeDomainValidations, { AcmeDomainValidationArn: OTHER }],
    });
    const { address } = open(acmeEndpointPath(A));
    fireEvent.click(await screen.findByRole('link', { name: 'View domain validations' }));
    const first = present((await rowOf(ARN)).closest('tr'), 'first row');
    expect(address()).toBe(LIST_A);
    expect(within(first).getByRole('link')).toHaveAttribute('href', acmeValidationPath(ARN));
    const cells = (row: HTMLElement) =>
      within(row)
        .getAllByRole('cell')
        .map(({ textContent }) => textContent);
    expect(cells(first)).toEqual(['app.example.test', 'VALIDATING', 'DNS', A]);
    expect(cells(present((await rowOf(OTHER)).closest('tr'), 'second row'))).toEqual(['-', '-', '-', '-']);
    expect(screen.getByRole('link', { name: 'Create domain validation' })).toHaveAttribute(
      'href',
      withParentEndpoint(CREATE_ACME_VALIDATION_PATH, A),
    );
  });

  it('says when an endpoint has none and shows one made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ AcmeDomainValidations: [] });
    open(LIST_A);
    expect(await screen.findByText('No ACME domain validations for this endpoint.')).toBeInTheDocument();
    press('Refresh');
    await rowOf(ARN);
    list.mockResolvedValue({
      AcmeDomainValidations: [{ ...listed(ARN).AcmeDomainValidations[0], Status: 'VALID' }],
    });
    press('Refresh');
    expect(await screen.findByText('VALID')).toBeInTheDocument();
    expect(screen.queryByText('VALIDATING')).not.toBeInTheDocument();
  });

  it.each([
    ['VALID', 'success'],
    ['INVALID', 'error'],
    ['VALIDATING', 'in-progress'],
    ['DELETING', 'in-progress'],
    ['NEW_STATUS', 'info'],
  ] as const)('draws the returned status %s as %s', async (status, type) => {
    list.mockResolvedValue({ AcmeDomainValidations: [{ ...listed(ARN).AcmeDomainValidations[0], Status: status }] });
    open(LIST_A);
    const cell = present(within(present((await rowOf(ARN)).closest('tr'), 'row')).getAllByRole('cell')[1], 'status');
    expect(cell).toHaveTextContent(new RegExp(`^${status}$`));
    const indicator = present(createWrapper(cell).findStatusIndicator(), 'indicator').getElement();
    expect(indicator.className).toMatch(new RegExp(`\\bawsui_status-${type}_`));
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
  it('shows every returned value and the guidance, and copies the record exactly', async () => {
    await openDetail();
    expect(details()).toEqual({
      'Domain name': 'app.example.test',
      Status: 'VALIDATING',
      Type: 'DNS',
      ARN,
      'ACME endpoint': `${A}View ACME endpoint`,
      'Hosted zone ID': 'Z0HELD',
      'Exact domain': 'ENABLED',
      Subdomains: 'DISABLED',
      Wildcards: 'Not set',
      Created: creationDateText(CREATED),
      Updated: creationDateText(UPDATED),
      'Record name': RECORD.Name,
      'Record type': RECORD.Type,
      'Record value': RECORD.Value,
    });
    expect(screen.getByText('Refresh to check the validation status.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View ACME endpoint' })).toHaveAttribute('href', acmeEndpointPath(A));
    for (const [name, value] of [
      ['Copy ARN', ARN],
      ['Copy hosted zone ID', 'Z0HELD'],
      ['Copy record name', RECORD.Name],
      ['Copy record value', RECORD.Value],
    ] as const) {
      press(name);
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
    }
    expect(inputs(describeRequest)).toStrictEqual([{ AcmeDomainValidationArn: ARN }]);
  });

  it.each([
    ['an empty scope', { DnsPrevalidation: { DomainScope: {} } }],
    ['empty DNS settings', { DnsPrevalidation: {} }],
    ['no prevalidation details', undefined],
  ])('tells %s, no record and a failure', async (_, PrevalidationDetails) => {
    describeRequest.mockResolvedValue(
      described({ PrevalidationDetails, Status: 'INVALID', FailureDetails: { Reason: 'NO_RECORD', Message: 'None' } }),
    );
    await openDetail();
    expect(details()).toMatchObject({
      Status: 'INVALID',
      'Failure reason': 'NO_RECORD',
      'Failure message': 'None',
      'Hosted zone ID': 'Not set',
      'Exact domain': 'Not set',
      Subdomains: 'Not set',
      Wildcards: 'Not set',
    });
    expect(screen.getByText('No DNS record returned.')).toBeInTheDocument();
  });

  it('changes and removes the tags of the exact validation', async () => {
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

  it('shows the current status and tags on Refresh', async () => {
    await openDetail();
    describeRequest.mockResolvedValue(described({ Status: 'VALID' }));
    tags.mockResolvedValue({ Tags: [] });
    press('Refresh');
    expect(await screen.findByText('VALID')).toBeInTheDocument();
    expect(await screen.findByText('No tags for this ACME domain validation.')).toBeInTheDocument();
  });

  it.each([
    ['opened', ACME_VALIDATIONS_PATH],
    ['refreshed', LIST_A],
  ])('offers the way back from a validation missing when %s, and no action on it', async (when, back) => {
    if (when === 'refreshed') await openDetail();
    describeRequest.mockRejectedValue(gone());
    if (when === 'refreshed') press('Refresh');
    else open(acmeValidationPath(ARN));
    expect(await screen.findByText('The local emulator could not find this ACME domain validation.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to ACME domain validations' })).toHaveAttribute('href', back);
    expect(screen.queryByRole('button', { name: /domain validation$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

it.each([
  ['the list', LIST_A, ['ACME domain validations'], 'ACME domain validations'],
  [
    'the create page',
    withParentEndpoint(CREATE_ACME_VALIDATION_PATH, A),
    ['ACME domain validations', 'Create domain validation'],
    'Create domain validation',
  ],
  ['a detail', acmeValidationPath(ARN), ['ACME domain validations', 'first/%2F one'], 'first/%2F one'],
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
    expect(crumbs.findBreadcrumbLink(4)?.getElement()).toHaveAttribute('href', ACME_VALIDATIONS_PATH);
  }
  const navigation = within(present(createWrapper().findSideNavigation(), 'side navigation').getElement());
  const current = navigation.getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
  expect(current.map((link) => link.getAttribute('href'))).toEqual([ACME_VALIDATIONS_PATH]);
  expect(screen.getByText('These ACME domain validations are in your local emulator')).toBeInTheDocument();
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
  ['list', LIST_A, 'ListAcmeDomainValidations', () => rowOf(ARN)],
  [
    'detail',
    acmeValidationPath(ARN),
    'DescribeAcmeDomainValidation',
    () => screen.findByRole('heading', { name: 'Details' }),
  ],
] as const)('a failed read of the %s', (_, path, operation, loaded) => {
  it.each(failures)('shows %s and recovers on Retry', async (_name, failure, texts) => {
    requests[operation].mockRejectedValueOnce(failure);
    open(path);
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(screen.queryByText(/^No ACME domain validations/)).not.toBeInTheDocument();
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

describe('deleting', () => {
  it('names the exact validation and the effect, and waits for the word', async () => {
    await openDetail();
    const dialog = await openDeletion();
    expect(dialog).toHaveTextContent(`Delete ACME domain validation ${ARN} from your local emulator?`);
    expect(dialog).toHaveTextContent('This removes the domain validation from its ACME endpoint.');
    for (const typed of ['', 'Delete', 'delete ']) {
      setText(word(), typed);
      expect(dialogButton('Delete')).toBeDisabled();
    }
    setText(word(), 'delete');
    expect(dialogButton('Delete')).toBeEnabled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await openDetail();
    await readyToDelete();
    const cancel = dialogButton('Cancel');
    cancel.focus();
    if (way === 'Cancel') fireEvent.click(cancel);
    else fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete domain validation' })).toHaveFocus());
    expect(remove).not.toHaveBeenCalled();
  });

  it('sends once while pending, keeping focus and changing nothing shown', async () => {
    const removal = hold();
    remove.mockReturnValue(removal.promise);
    const { address } = await openDetail();
    await readyToDelete();
    const button = dialogButton('Delete');
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(present(screen.getByRole('dialog').querySelector('form'), 'form'));
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    expect(address()).toBe(acmeValidationPath(ARN));
    expect(details().Status).toBe('VALIDATING');
    noFlash();
    await act(() => removal.resolve({}));
    await waitFor(() => expect(address()).toBe(LIST_A));
    expect(inputs(remove)).toStrictEqual([{ AcmeDomainValidationArn: ARN }]);
  });

  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action and keeps the word for another try', async (_, failure, texts) => {
    remove.mockRejectedValueOnce(failure).mockResolvedValue({});
    await openDetail();
    await readyToDelete();
    fireEvent.click(dialogButton('Delete'));
    await screen.findByText('Could not delete domain validation.');
    for (const text of ['DeleteAcmeDomainValidation', ...texts]) {
      expect(screen.getByRole('dialog')).toHaveTextContent(text);
    }
    expect(word()).toHaveValue('delete');
    fireEvent.click(dialogButton('Delete'));
    await waitFor(() => expect(flash()).toHaveTextContent(`ACME domain validation ${ARN} deleted.`));
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    remove.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await openDetail();
    await readyToDelete();
    fireEvent.click(dialogButton('Delete'));
    await screen.findByText('The emulator answered 501 Not Implemented for DeleteAcmeDomainValidation.');
    fireEvent.click(dialogButton('Cancel'));
    await closed();
    const opener = screen.getByRole('button', { name: /^Delete domain validation/ });
    expect(opener).toHaveAccessibleDescription('DeleteAcmeDomainValidation is not implemented by the emulator.');
    fireEvent.click(opener);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it.each(['the list', 'the missing validation'])(
    'keeps its receipt on the endpoint of the validation with %s answering first',
    async (first) => {
      const [reread, removal, listing] = [hold(), hold(), hold()];
      remove.mockReturnValue(removal.promise);
      list.mockReturnValueOnce(listing.promise);
      const { address } = await openDetail();
      describeRequest.mockReturnValueOnce(reread.promise);
      press('Refresh');
      await readyToDelete();
      fireEvent.click(dialogButton('Delete'));
      if (first === 'the missing validation') {
        await act(() => reread.reject(gone()));
        await screen.findByText('The local emulator could not find this ACME domain validation.');
      }
      await act(() => removal.resolve({}));
      await waitFor(() => expect(address()).toBe(LIST_A));
      await act(() => listing.resolve(listed(OTHER)));
      await act(() => reread.reject(gone()));
      await rowOf(OTHER);
      noRowOf(ARN);
      expect(flash()).toHaveTextContent(`ACME domain validation ${ARN} deleted.`);
    },
  );
});

/** Each write of a validation of the first endpoint, filled up to its submission. */
const writes = [
  {
    name: 'creation',
    request: create,
    answer: { AcmeDomainValidationArn: OTHER },
    receipt: `ACME domain validation ${OTHER} created.`,
    fill: async () => {
      const app = open(withParentEndpoint(CREATE_ACME_VALIDATION_PATH, A));
      setText(await screen.findByRole('textbox', { name: 'Domain name' }), 'app.example.test');
      await screen.findByText(/ACTIVE/);
      return app;
    },
    submit: () => press('Create domain validation'),
  },
  {
    name: 'deletion',
    request: remove,
    answer: {},
    receipt: `ACME domain validation ${ARN} deleted.`,
    fill: async () => {
      const app = await openDetail();
      await readyToDelete();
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
    await waitFor(() => expect(address()).toBe(acmeValidationPath(OTHER)));
    await waitFor(() => expect(inputs(describeRequest)).toContainEqual({ AcmeDomainValidationArn: OTHER }));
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
  create.mockReturnValueOnce(held.promise).mockResolvedValue({ AcmeDomainValidationArn: OF_B });
  const { router, address } = await creation.fill();
  creation.submit();
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  for (const arn of visited) {
    await act(() => router.navigate(withParentEndpoint(CREATE_ACME_VALIDATION_PATH, arn)));
    await screen.findByText(/ACTIVE/);
  }
  const last = present(visited.at(-1), 'endpoint');
  await act(() => held.resolve(creation.answer));
  expect(address()).toBe(withParentEndpoint(CREATE_ACME_VALIDATION_PATH, last));
  noFlash();
  // What was entered is still there, free to be sent for the endpoint now chosen.
  expect(screen.getByRole('textbox', { name: 'Domain name' })).toHaveValue('app.example.test');
  creation.submit();
  await waitFor(() => expect(address()).toBe(withParentEndpoint(ACME_VALIDATIONS_PATH, last)));
  expect(inputs(create).map(parentOf)).toEqual([A, last]);
});
