import {
  GetEmailIdentityCommand,
  NotFoundException,
  SESv2Client,
  type GetEmailIdentityResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { EngineCommandSessionRefusal } from '../../../../../../lib/aws/engine-session';
import { RequestError } from '../../../../../../lib/aws/request';
import { creationDateText } from '../../../components/format-date';
import { identityPath } from '../paths';
import { IdentityPage } from './identity-page';

const engineOrigin = 'http://127.0.0.1:8310';
const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
const connection = { engineOrigin, result: { kind: 'connected', emulator, checkedAt: 0 } } as const;
const operation = 'GetEmailIdentity';
const address = ' Mixed+Sender@Example.test ';
const domain = 'example.test';
const mailFrom = 'bounce.example.test';
const hostedZone = 'dkim.example.test';
const set = 'Default set';
const checked = new Date('2026-12-20T13:02:03Z');
const success = new Date('2026-12-19T08:19:30Z');
const tagValue = '<img src="https://example.test/image">';

const complete = {
  IdentityType: 'DOMAIN',
  VerificationStatus: 'SUCCESS',
  VerifiedForSendingStatus: false,
  VerificationInfo: {
    LastCheckedTimestamp: checked,
    LastSuccessTimestamp: success,
    ErrorType: 'HOST_NOT_FOUND',
  },
  FeedbackForwardingStatus: false,
  ConfigurationSetName: set,
  DkimAttributes: {
    SigningEnabled: false,
    Status: 'PENDING',
    SigningAttributesOrigin: 'AWS_SES',
    CurrentSigningKeyLength: 'RSA_2048_BIT',
    NextSigningKeyLength: 'RSA_1024_BIT',
    SigningHostedZone: hostedZone,
    Tokens: ['token-one', 'token-two'],
  },
  MailFromAttributes: {
    MailFromDomain: mailFrom,
    MailFromDomainStatus: 'FAILED',
    BehaviorOnMxFailure: 'REJECT_MESSAGE',
  },
  Tags: [{ Key: 'Owner & team', Value: tagValue }],
} satisfies GetEmailIdentityResponse;

const read =
  vi.fn<(input: GetEmailIdentityCommand['input'], signal: AbortSignal) => Promise<GetEmailIdentityResponse>>();
beforeEach(() => {
  read.mockReset();
  vi.spyOn(
    SESv2Client.prototype as {
      send: (command: GetEmailIdentityCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
    },
    'send',
  ).mockImplementation((command, { abortSignal }) => read(command.input, abortSignal));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(name: string) {
  const client = new QueryClient();
  function tree(identity: string) {
    const param = decodeURIComponent(identityPath(identity).split('/').at(-1) ?? '');
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <IdentityPage connection={connection} params={{ name: param }} />
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  const view = render(tree(name));
  return { ...view, goTo: (identity: string) => view.rerender(tree(identity)) };
}

function fields() {
  return Object.fromEntries(
    createWrapper()
      .findAllKeyValuePairs()
      .flatMap((pairs) =>
        pairs
          .findItems()
          .map((item) => [item.findLabel()?.getElement().textContent, item.findValue()?.getElement().textContent]),
      ),
  );
}

function holdIdentity() {
  let resolve!: (value: GetEmailIdentityResponse) => void;
  const pending = new Promise<GetEmailIdentityResponse>((settle) => {
    resolve = settle;
  });
  return { pending, resolve };
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

it('loads the exact address then shows absent scalars and no tags', async () => {
  const held = holdIdentity();
  read.mockReturnValueOnce(held.pending);
  open(address);
  expect(screen.getByText('Loading email identity')).toBeInTheDocument();
  await act(() => held.resolve({ IdentityType: 'EMAIL_ADDRESS', VerifiedForSendingStatus: true }));
  await screen.findByText('EMAIL_ADDRESS');

  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ EmailIdentity: address }]);
  expect(fields()).toMatchObject({
    Identity: address,
    Type: 'EMAIL_ADDRESS',
    'Verified for sending': 'Yes',
    'Verification status': '-',
    'Last checked': '-',
    'Last successful check': '-',
    'Verification error': '-',
    'Feedback forwarding': '-',
    'Default configuration set': '-',
    'DKIM signing': '-',
    'Signing status': '-',
    'Signing origin': '-',
    'Current key length': '-',
    'Next key length': '-',
    'Signing hosted zone': '-',
    'DKIM tokens': '-',
    'MAIL FROM domain': '-',
    'MAIL FROM status': '-',
    'MX failure behavior': '-',
  });
  expect(screen.getByText('No tags')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Copy / })).toEqual([
    screen.getByRole('button', { name: 'Copy Identity' }),
  ]);
});

it('shows the domain verification, independent settings, DKIM, MAIL FROM and inert tags that were returned', async () => {
  read.mockResolvedValueOnce(complete);
  open(domain);
  await screen.findByText(tagValue);

  expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ EmailIdentity: domain }]);
  expect(fields()).toMatchObject({
    Identity: domain,
    Type: 'DOMAIN',
    'Verification status': 'SUCCESS',
    'Verified for sending': 'No',
    'Last checked': creationDateText(checked),
    'Last successful check': creationDateText(success),
    'Verification error': 'HOST_NOT_FOUND',
    'Feedback forwarding': 'Disabled',
    'Default configuration set': set,
    'DKIM signing': 'Disabled',
    'Signing status': 'PENDING',
    'Signing origin': 'AWS_SES',
    'Current key length': 'RSA_2048_BIT',
    'Next key length': 'RSA_1024_BIT',
    'Signing hosted zone': hostedZone,
    'DKIM tokens': 'token-onetoken-two',
    'MAIL FROM domain': mailFrom,
    'MAIL FROM status': 'FAILED',
    'MX failure behavior': 'REJECT_MESSAGE',
  });
  const tags = createWrapper().findTable();
  expect(tags?.findBodyCell(1, 1)?.getElement()).toHaveTextContent('Owner & team');
  expect(tags?.findBodyCell(1, 2)?.getElement()).toHaveTextContent(tagValue);
  expect(tags?.getElement().querySelector('img, a')).toBeNull();
});

it('copies every named raw value and reports clipboard success or refusal', async () => {
  const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  read.mockResolvedValueOnce({ ...complete, IdentityType: 'EMAIL_ADDRESS' });
  open(address);
  await screen.findByRole('button', { name: 'Copy Identity' });

  const copies = [
    ['Identity', address],
    ['DKIM token 1', 'token-one'],
    ['DKIM token 2', 'token-two'],
    ['Signing hosted zone', hostedZone],
    ['Default configuration set', set],
    ['MAIL FROM domain', mailFrom],
  ] as const;
  for (const [label] of copies) {
    press(`Copy ${label}`);
    expect(await screen.findByText(`${label} copied`)).toBeInTheDocument();
  }
  expect(writeText.mock.calls).toEqual(copies.map(([, value]) => [value]));

  writeText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
  press('Copy DKIM token 1');
  expect(await screen.findByText('DKIM token 1 could not be copied')).toBeInTheDocument();
  expect(writeText).toHaveBeenLastCalledWith('token-one');
});

it('refreshes after an outside change, then keeps only the latest identity when replies are reversed', async () => {
  const old = holdIdentity();
  const current = holdIdentity();
  read
    .mockResolvedValueOnce({ ConfigurationSetName: 'Before' })
    .mockResolvedValueOnce({ ConfigurationSetName: 'After refresh' })
    .mockReturnValueOnce(old.pending)
    .mockReturnValueOnce(current.pending);
  const { goTo } = open(domain);
  await screen.findByText('Before');

  press('Refresh');
  await screen.findByText('After refresh');
  expect(screen.queryByText('Before')).not.toBeInTheDocument();
  goTo('old.test');
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  goTo('current.test');
  await waitFor(() => expect(read).toHaveBeenCalledTimes(4));
  await act(() => current.resolve({ ConfigurationSetName: 'Newest settings' }));
  await screen.findByText('Newest settings');
  await act(() => old.resolve({ ConfigurationSetName: 'Obsolete settings' }));
  expect(read.mock.calls[2]?.[1].aborted).toBe(true);
  expect(screen.queryByText('Obsolete settings')).not.toBeInTheDocument();
  expect(screen.queryByText('After refresh')).not.toBeInTheDocument();
  expect(read.mock.calls.map(([input]) => input)).toEqual(
    [domain, domain, 'old.test', 'current.test'].map((EmailIdentity) => ({ EmailIdentity })),
  );
});

it('shows service NotFoundException as missing with a return to the list', async () => {
  read.mockRejectedValueOnce(new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: 'No identity' }));
  open(domain);

  const back = await screen.findByRole('link', { name: 'Back to email identities' });
  expect(back).toHaveAttribute('href', '/aws/ses/email-identities');
  expect(
    screen.getByText((_, element) => element?.textContent === 'Email identity example.test was not found.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

it.each([
  [
    'generic',
    new RequestError({ kind: 'other', operation, code: 'BadRequestException', message: 'Not found in this request' }),
    'BadRequestException',
  ],
  [
    'session',
    new EngineCommandSessionRefusal({ Code: 'NotFoundException', message: 'Not found in this request' }),
    'NotFoundException',
  ],
] as const)('keeps a %s refusal as a failure, hides stale detail and retries', async (_, failure, code) => {
  read
    .mockResolvedValueOnce(complete)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce({ ConfigurationSetName: 'Current set' });
  open(domain);
  await screen.findByText(tagValue);
  press('Refresh');

  expect(await screen.findByText('Could not load email identity')).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent(`${code}: Not found in this request`);
  expect(screen.queryByRole('link', { name: 'Back to email identities' })).not.toBeInTheDocument();
  expect(screen.queryByText(tagValue)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy Default configuration set' })).not.toBeInTheDocument();

  press('Retry');
  expect(await screen.findByText('Current set')).toBeInTheDocument();
  expect(read).toHaveBeenCalledTimes(3);
});

it('names the detail operation after a 501 and leaves it unavailable', async () => {
  read.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  open(domain);

  expect(await screen.findByText('Not implemented by the emulator')).toBeInTheDocument();
  expect(screen.getByText(/501 Not Implemented for GetEmailIdentity/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});
