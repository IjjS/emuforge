import { ACMClient } from '@aws-sdk/client-acm';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../../test/area-preload';
import { connectedTo, FakeEngine, present, renderApp } from '../../../../../../../test/home-test-kit';
import { creationDateText } from '../../../../components/format-date';
import { acmeBindingPath, acmeEndpointPath } from '../../paths';

await preloadArea(() => import('../../../../index'));

const A = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/alpha';
const B = 'arn:aws:acm:us-east-1:000000000000:acme-endpoint/beta';
const URL_1 = 'https://127.0.0.1:21005/alpha/acct/one?a=%2F&b=<b>x</b>';
const URL_2 = 'https://127.0.0.1:21005/alpha/acct/two';
const URL_B = 'https://127.0.0.1:21006/beta/acct/three';
const BINDING = `${A}/acme-external-account-binding/first`;
const CREATED = new Date('2026-12-26T00:05:11Z');
const REVOKED_RECEIPT = `ACME account ${URL_1} revoked.`;

type Request = (input: unknown, signal: AbortSignal) => Promise<unknown>;
const requests = {
  DescribeAcmeEndpoint: vi.fn<Request>(),
  ListTagsForResource: vi.fn<Request>(),
  ListAcmeAccounts: vi.fn<Request>(),
  DescribeAcmeAccount: vi.fn<Request>(),
  RevokeAcmeAccount: vi.fn<Request>(),
};
const {
  DescribeAcmeEndpoint: endpointRequest,
  ListTagsForResource: tags,
  ListAcmeAccounts: list,
  DescribeAcmeAccount: describeRequest,
  RevokeAcmeAccount: revoke,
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
  endpointRequest.mockImplementation((input) =>
    Promise.resolve({ AcmeEndpoint: { ...(input as object), Status: 'ACTIVE' } }),
  );
  tags.mockResolvedValue({ Tags: [] });
  list.mockImplementation((input) => Promise.resolve(listed(parentOf(input) === A ? URL_1 : URL_B)));
  describeRequest.mockResolvedValue(described());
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

function listed(...urls: string[]) {
  return { AcmeAccounts: urls.map((AccountUrl) => ({ AccountUrl, Status: 'VALID' })) };
}

function described(overrides: object = {}) {
  return {
    AcmeAccount: {
      AccountUrl: URL_1,
      Status: 'VALID',
      Contacts: ['mailto:one@example.test', 'mailto:<two>@example.test'],
      CreatedAt: CREATED,
      PublicKeyThumbprint: 'thumb_print-1',
      AcmeExternalAccountBindingArn: BINDING,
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
const noFlash = () => expect(createWrapper().findFlashbar()?.findItems() ?? []).toHaveLength(0);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const section = () => within(screen.getByRole('table', { name: 'ACME accounts' }));
const rowOf = (url: string) => screen.findByRole('rowheader', { name: url });
const noRowOf = (url: string) => expect(screen.queryByRole('rowheader', { name: url })).not.toBeInTheDocument();
const statusOf = async (url: string) =>
  within(present((await rowOf(url)).closest('tr'), 'row')).getAllByRole('cell')[0]?.textContent;
const viewButton = (url: string) => screen.getByRole('button', { name: `View account ${url}` });
const dialog = () => screen.getByRole('dialog');
const dialogButton = (name: string | RegExp) => within(dialog()).getByRole('button', { name });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const word = () => within(dialog()).getByRole('textbox');
const setText = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

/** Every pair the open dialog shows, by its label. */
function account() {
  const groups = present(createWrapper().findModal(), 'dialog').findContent().findAllKeyValuePairs();
  return Object.fromEntries(
    groups
      .flatMap((group) => group.findItems())
      .map((pair) => [pair.findLabel()?.getElement().textContent, pair.findValue()?.getElement().textContent]),
  ) as Record<string, string>;
}

async function openEndpoint(arn = A, url = URL_1) {
  const app = renderApp(acmeEndpointPath(arn));
  await screen.findByRole('heading', { name: 'Details' });
  await rowOf(url);
  return app;
}

async function openAccount(url = URL_1) {
  const app = await openEndpoint();
  viewButton(url).focus();
  fireEvent.click(viewButton(url));
  await waitFor(() => expect(account()['Account URL']).toBe(url));
  return app;
}

/** The open confirmation, filled so only the press is left. */
async function readyToRevoke() {
  const app = await openAccount();
  fireEvent.click(dialogButton('Revoke account'));
  await screen.findByRole('dialog', { name: 'Revoke ACME account' });
  setText(word(), 'revoke');
  return app;
}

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

describe('the accounts of an endpoint', () => {
  it('are paged by exact tokens apart from the endpoint, and read from the start on Refresh', async () => {
    list.mockImplementation((input) =>
      Promise.resolve(
        (input as { NextToken?: string }).NextToken === undefined
          ? { ...listed(URL_1), NextToken: ' more+/= ' }
          : listed(URL_2),
      ),
    );
    await openEndpoint();
    press('Next page');
    await rowOf(URL_2);
    noRowOf(URL_1);
    press('Previous page');
    await rowOf(URL_1);
    press('Next page');
    await rowOf(URL_2);
    expect(endpointRequest).toHaveBeenCalledTimes(1);
    press('Refresh');
    await rowOf(URL_1);
    const [first, next] = [
      { AcmeEndpointArn: A, MaxResults: 10 },
      { AcmeEndpointArn: A, MaxResults: 10, NextToken: ' more+/= ' },
    ];
    expect(inputs(list)).toStrictEqual([first, next, first, next, first]);
    expect(describeRequest).not.toHaveBeenCalled();
  });

  it('say when there are none and show one made outside Studio after Refresh', async () => {
    list.mockResolvedValueOnce({ AcmeAccounts: [] });
    renderApp(acmeEndpointPath(A));
    expect(await screen.findByText('No ACME accounts for this endpoint.')).toBeInTheDocument();
    press('Refresh');
    expect(await statusOf(URL_1)).toBe('VALID');
    list.mockResolvedValue({ AcmeAccounts: [{ AccountUrl: URL_1, Status: 'DEACTIVATED' }, {}] });
    press('Refresh');
    expect(await screen.findByText('DEACTIVATED')).toBeInTheDocument();
    expect(section().getAllByRole('button')).toHaveLength(1);
  });

  it.each([
    ['VALID', 'success'],
    ['DEACTIVATED', 'stopped'],
    ['REVOKED', 'error'],
    ['SOMETHING_NEW', 'info'],
  ] as const)('mark the status %s as %s in the list and the dialog', async (Status, type) => {
    list.mockResolvedValue({ AcmeAccounts: [{ AccountUrl: URL_1, Status }] });
    describeRequest.mockResolvedValue(described({ Status }));
    await openEndpoint();
    const cell = present((await rowOf(URL_1)).closest('tr'), 'row');
    expect(createWrapper(cell).findStatusIndicator(`[class*="status-${type}"]`)?.getElement()).toHaveTextContent(
      Status,
    );
    fireEvent.click(viewButton(URL_1));
    await waitFor(() => expect(account().Status).toBe(Status));
    expect(createWrapper(dialog()).findStatusIndicator(`[class*="status-${type}"]`)?.getElement()).toHaveTextContent(
      Status,
    );
  });

  it('show the status ahead of the URL, away from the pinned actions', async () => {
    await openEndpoint();
    const headers = section().getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual(['Status', 'Account URL', 'Actions']);
  });

  it('show their URL as text alone', async () => {
    await openEndpoint();
    expect(section().queryByRole('link')).not.toBeInTheDocument();
    expect((await rowOf(URL_1)).querySelector('b')).toBeNull();
  });

  it.each(failures)('show %s in their own section and come back on Retry', async (_, failure, texts) => {
    list.mockRejectedValueOnce(failure);
    renderApp(acmeEndpointPath(A));
    const alert = await screen.findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(await screen.findByRole('heading', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByText(/^No ACME accounts/)).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await rowOf(URL_1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(endpointRequest).toHaveBeenCalledTimes(1);
  });

  it('name an operation the emulator does not implement', async () => {
    list.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    renderApp(acmeEndpointPath(A));
    expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(document.body).toHaveTextContent('501 Not Implemented for ListAcmeAccounts');
    expect(await screen.findByRole('heading', { name: 'Details' })).toBeInTheDocument();
  });

  it('stay when the endpoint itself cannot be read', async () => {
    endpointRequest.mockRejectedValue(refusal(400, 'ValidationException', 'Refused'));
    renderApp(acmeEndpointPath(A));
    expect(await rowOf(URL_1)).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load ACME endpoint.');
  });

  it('never show late rows or the open account of an endpoint that was left', async () => {
    const [lateRows, lateAccount] = [hold(), hold()];
    const { router } = await openEndpoint();
    describeRequest.mockReturnValue(lateAccount.promise);
    fireEvent.click(viewButton(URL_1));
    await screen.findByText('Loading ACME account…');
    list.mockReturnValueOnce(lateRows.promise);
    press('Refresh');
    await act(() => router.navigate(acmeEndpointPath(B)));
    await rowOf(URL_B);
    await closed();
    await act(() => lateRows.resolve(listed(URL_2)));
    await act(() => lateAccount.resolve(described()));
    noRowOf(URL_2);
    expect(await rowOf(URL_B)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('thumb_print-1');
  });
});

describe('one account', () => {
  it('is read by its exact URL and endpoint, and shown without a way to its URL', async () => {
    const { router } = await openAccount();
    expect(account()).toEqual({
      'Account URL': URL_1,
      Status: 'VALID',
      Contacts: 'mailto:one@example.testmailto:<two>@example.test',
      Created: creationDateText(CREATED),
      'Public key thumbprint': 'thumb_print-1',
      'External account binding': `${BINDING}View external account binding`,
    });
    expect(inputs(describeRequest)).toStrictEqual([{ AcmeEndpointArn: A, AccountUrl: URL_1 }]);
    expect(dialog().querySelector('b')).toBeNull();
    const links = within(dialog()).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([acmeBindingPath(BINDING)]);
    for (const [name, value] of [
      ['Copy account URL', URL_1],
      ['Copy public key thumbprint', 'thumb_print-1'],
      ['Copy external account binding ARN', BINDING],
    ] as const) {
      fireEvent.click(dialogButton(name));
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
    }
    expect(router.state.location.pathname).toBe(acmeEndpointPath(A));
    fireEvent.click(dialogButton('Close'));
    await closed();
    await waitFor(() => expect(viewButton(URL_1)).toHaveFocus());
  });

  it('shows no value the emulator did not return', async () => {
    describeRequest.mockResolvedValue({ AcmeAccount: { AccountUrl: URL_1, Contacts: [] } });
    await openAccount();
    expect(account()).toEqual({
      'Account URL': URL_1,
      Status: '-',
      Contacts: '-',
      Created: '-',
      'Public key thumbprint': '-',
      'External account binding': '-',
    });
    expect(within(dialog()).queryByRole('link')).not.toBeInTheDocument();
  });

  it.each(failures)('shows %s of its read and recovers on Retry', async (_, failure, texts) => {
    describeRequest.mockRejectedValueOnce(failure);
    await openEndpoint();
    fireEvent.click(viewButton(URL_1));
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert');
    for (const text of texts) expect(alert).toHaveTextContent(text);
    expect(dialogButton('Revoke account')).toBeDisabled();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(account().Status).toBe('VALID'));
  });

  it.each([
    ['is gone', refusal(400, 'ResourceNotFoundException', 'Gone'), /could not find this ACME account/],
    ['cannot be read', refusal(501, 'NotImplemented', 'No'), /501 Not Implemented for DescribeAcmeAccount/],
  ])('says that it %s', async (_, failure, text) => {
    describeRequest.mockRejectedValue(failure);
    await openEndpoint();
    fireEvent.click(viewButton(URL_1));
    expect(await within(await screen.findByRole('dialog')).findByText(text)).toBeInTheDocument();
    expect(dialogButton('Revoke account')).toBeDisabled();
  });
});

describe('revoking an account', () => {
  it('names the exact account and the effect, and waits for the word', async () => {
    await readyToRevoke();
    expect(dialog()).toHaveTextContent(`Revoke ACME account ${URL_1} in your local emulator?`);
    expect(dialog()).toHaveTextContent('This sets the status of the account to revoked. This cannot be undone.');
    for (const typed of ['', 'Revoke', 'revoke ']) {
      setText(word(), typed);
      expect(dialogButton('Revoke')).toBeDisabled();
    }
    expect(revoke).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'Escape'])('writes nothing on %s and gives focus back', async (way) => {
    await readyToRevoke();
    const cancel = dialogButton('Cancel');
    cancel.focus();
    if (way === 'Cancel') fireEvent.click(cancel);
    else fireEvent.keyDown(cancel, { key: 'Escape', code: 'Escape', keyCode: 27 });
    await closed();
    await waitFor(() => expect(viewButton(URL_1)).toHaveFocus());
    expect(revoke).not.toHaveBeenCalled();
  });

  it('sends the exact pair once while pending, keeping focus and changing nothing shown', async () => {
    const answer = hold();
    revoke.mockReturnValue(answer.promise);
    await readyToRevoke();
    const button = dialogButton('Revoke');
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(present(dialog().querySelector('form'), 'form'));
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
    expect(button).toHaveFocus();
    expect(await statusOf(URL_1)).toBe('VALID');
    noFlash();
    await act(() => answer.resolve({}));
    await waitFor(() => expect(flash()).toHaveTextContent(REVOKED_RECEIPT));
    expect(inputs(revoke)).toStrictEqual([{ AcmeEndpointArn: A, AccountUrl: URL_1 }]);
  });

  it.each(['the list', 'the account'])('keeps its receipt and shows the new status with %s first', async (first) => {
    revoke.mockResolvedValue({});
    await readyToRevoke();
    const [rows, reread] = [hold(), hold()];
    list.mockReturnValueOnce(rows.promise);
    describeRequest.mockReturnValueOnce(reread.promise);
    fireEvent.click(dialogButton('Revoke'));
    await screen.findByRole('dialog', { name: 'ACME account' });
    const answers = [
      () => rows.resolve({ AcmeAccounts: [{ AccountUrl: URL_1, Status: 'REVOKED' }] }),
      () => reread.resolve(described({ Status: 'REVOKED' })),
    ];
    if (first === 'the account') answers.reverse();
    for (const answer of answers) {
      await act(() => answer());
      expect(flash()).toHaveTextContent(REVOKED_RECEIPT);
      expect(within(dialog()).getByText('ACME account revoked.')).toBeInTheDocument();
    }
    expect(account().Status).toBe('REVOKED');
    expect(dialogButton(/^Revoke account/)).toHaveAccessibleDescription('This ACME account is already revoked.');
    fireEvent.click(dialogButton(/^Revoke account/));
    expect(screen.queryByRole('dialog', { name: 'Revoke ACME account' })).not.toBeInTheDocument();
    expect(await statusOf(URL_1)).toBe('REVOKED');
    fireEvent.click(dialogButton('Close'));
    await closed();
    expect(flash()).toHaveTextContent(REVOKED_RECEIPT);
    await waitFor(() => expect(viewButton(URL_1)).toHaveFocus());
  });

  it('gives focus back to its row when the list answers after the dialog is closed', async () => {
    revoke.mockResolvedValue({});
    await readyToRevoke();
    const rows = hold();
    list.mockReturnValueOnce(rows.promise);
    fireEvent.click(dialogButton('Revoke'));
    await screen.findByRole('dialog', { name: 'ACME account' });
    fireEvent.click(dialogButton('Close'));
    await closed();
    await act(() => rows.resolve(listed(URL_2, URL_1)));
    await waitFor(() => expect(viewButton(URL_1)).toHaveFocus());
  });

  it.each([
    ['a denial', refusal(403, 'AccessDeniedException', 'Not allowed'), ['Access denied', 'Not allowed']],
    ['a refusal', refusal(400, 'ValidationException', 'Not now'), ['ValidationException', 'Not now']],
    ['a silent engine', new TypeError('network'), ['Reconnect to the engine and retry.']],
    ['a silent emulator', refusal(503, 'EmulatorUnavailable', 'Stopped'), ['Start the local emulator and retry.']],
  ])('shows %s with the action and keeps the word for another try', async (_, failure, texts) => {
    revoke.mockRejectedValueOnce(failure).mockResolvedValue({});
    await readyToRevoke();
    fireEvent.click(dialogButton('Revoke'));
    await screen.findByText('Could not revoke ACME account.');
    for (const text of ['RevokeAcmeAccount', ...texts]) expect(dialog()).toHaveTextContent(text);
    expect(word()).toHaveValue('revoke');
    fireEvent.click(dialogButton('Revoke'));
    await waitFor(() => expect(flash()).toHaveTextContent(REVOKED_RECEIPT));
  });

  it('stays unavailable under its operation once the emulator answers 501', async () => {
    revoke.mockRejectedValue(refusal(501, 'NotImplemented', 'No'));
    await readyToRevoke();
    fireEvent.click(dialogButton('Revoke'));
    await screen.findByText('The emulator answered 501 Not Implemented for RevokeAcmeAccount.');
    fireEvent.click(dialogButton('Cancel'));
    await closed();
    fireEvent.click(viewButton(URL_1));
    await waitFor(() => expect(account().Status).toBe('VALID'));
    expect(dialogButton(/^Revoke account/)).toHaveAccessibleDescription(
      'RevokeAcmeAccount is not implemented by the emulator.',
    );
    fireEvent.click(dialogButton(/^Revoke account/));
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('does nothing on another endpoint it was left for before the answer', async () => {
    const answer = hold();
    revoke.mockReturnValue(answer.promise);
    const { router } = await readyToRevoke();
    fireEvent.click(dialogButton('Revoke'));
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
    await act(() => router.navigate(acmeEndpointPath(B)));
    await rowOf(URL_B);
    await closed();
    const reads = list.mock.calls.length;
    await act(() => answer.resolve({}));
    expect(list).toHaveBeenCalledTimes(reads);
    noFlash();
  });
});
