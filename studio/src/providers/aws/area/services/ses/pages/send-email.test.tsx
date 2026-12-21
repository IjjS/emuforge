import {
  GetEmailIdentityCommand,
  MessageRejected,
  NotFoundException,
  SendEmailCommand,
  SendingPausedException,
  SESv2Client,
  type GetEmailIdentityResponse,
  type SendEmailResponse,
} from '@aws-sdk/client-sesv2';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createContext, useContext, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { preloadArea } from '../../../../../../test/area-preload';
import { CREATE_IDENTITY_PATH, identityPath } from '../paths';

const { AreaLayout } = await preloadArea(() => import('../../../area-layout'));

const address = 'Mixed+Sender@Example.test';
const domain = 'Example.test';
const title = 'Send test email';
const accepted = 'The emulator accepted the message.';
const draft = {
  localPart: 'Test+Sender',
  to: '  a free text recipient  ',
  subject: '  The exact subject  ',
  message: 'First line\n\n  Last line. ',
};

const read =
  vi.fn<(input: GetEmailIdentityCommand['input'], signal: AbortSignal) => Promise<GetEmailIdentityResponse>>();
const send = vi.fn<(input: SendEmailCommand['input'], signal: AbortSignal) => Promise<SendEmailResponse>>();
const TargetGeneration = createContext(0);

beforeEach(() => {
  read.mockReset().mockImplementation(async ({ EmailIdentity }) => ({
    IdentityType: EmailIdentity === domain ? 'DOMAIN' : 'EMAIL_ADDRESS',
    VerificationStatus: 'PENDING',
    VerifiedForSendingStatus: false,
  }));
  send.mockReset().mockResolvedValue({});
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  type Command = GetEmailIdentityCommand | SendEmailCommand;
  vi.spyOn(
    SESv2Client.prototype as { send: (command: Command, options: { abortSignal: AbortSignal }) => Promise<unknown> },
    'send',
  ).mockImplementation((command, { abortSignal }) =>
    command instanceof GetEmailIdentityCommand ? read(command.input, abortSignal) : send(command.input, abortSignal),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function hold<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const pending = new Promise<T>((accept, refuse) => {
    resolve = accept;
    reject = refuse;
  });
  return { pending, resolve, reject };
}

function open(name = address) {
  const client = new QueryClient();
  const engineOrigin = 'http://127.0.0.1:8310';
  const emulator = { port: 9310, endpoint: 'https://127.0.0.1:9310' };
  const onPageTitle = vi.fn();
  const onContentTarget = vi.fn();
  function RoutedArea() {
    const targetGeneration = useContext(TargetGeneration);
    const { pathname } = useLocation();
    const [visit, setVisit] = useState({ pathname, changes: 0 });
    const changes = visit.pathname === pathname ? visit.changes : visit.changes + 1;
    if (visit.pathname !== pathname) setVisit({ pathname, changes });
    return (
      <AreaLayout
        connection={{
          engineOrigin,
          result: { kind: 'connected', emulator, target: targetGeneration ? 'Replacement' : 'Original', checkedAt: 0 },
        }}
        targetGeneration={targetGeneration}
        headerSelector="header"
        onPageTitle={onPageTitle}
        onContentTarget={onContentTarget}
        routeChanges={changes}
      />
    );
  }
  const router = createMemoryRouter([{ path: '*', Component: RoutedArea }], { initialEntries: [identityPath(name)] });
  const area = (generation: number) => (
    <QueryClientProvider client={client}>
      <TargetGeneration.Provider value={generation}>
        <RouterProvider router={router} />
      </TargetGeneration.Provider>
    </QueryClientProvider>
  );
  const view = render(area(0));
  return {
    client,
    navigate: (nextName: string) => act(() => router.navigate(identityPath(nextName))),
    replaceTarget: () => view.rerender(area(1)),
  };
}

async function openSend() {
  const trigger = await screen.findByRole('button', { name: title });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: title });
  const content = within(dialog);
  return {
    trigger,
    dialog,
    content,
    localPart: content.queryByRole('textbox', { name: 'Local part' }),
    to: content.getByRole('textbox', { name: 'To' }),
    subject: content.getByRole('textbox', { name: 'Subject' }),
    message: content.getByRole('textbox', { name: 'Message' }),
    submit: content.getByRole('button', { name: 'Send' }),
    cancel: content.getByRole('button', { name: 'Cancel' }),
  };
}

function enter(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function fill({ localPart, to, subject, message }: Awaited<ReturnType<typeof openSend>>) {
  if (localPart !== null) enter(localPart, draft.localPart);
  enter(to, draft.to);
  enter(subject, draft.subject);
  enter(message, draft.message);
}

const flash = () => createWrapper().findFlashbar()?.getElement();

it.each([
  { name: address, type: 'EMAIL_ADDRESS', from: address },
  { name: domain, type: 'DOMAIN', from: `${draft.localPart}@${domain}` },
  { name: domain, type: 'MANAGED_DOMAIN', from: `${draft.localPart}@${domain}` },
] as const)(
  'sends the exact simple message from a pending $type identity only when asked',
  async ({ name, type, from }) => {
    const messageId = 'returned-message-id';
    const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    read.mockResolvedValue({ IdentityType: type, VerificationStatus: 'PENDING', VerifiedForSendingStatus: false });
    send.mockResolvedValueOnce({ MessageId: messageId });
    open(name);
    const form = await openSend();

    const sender = within(form.content.getByRole('group', { name: 'From' }));
    expect(form.content.getByText('Send a plain text message to one recipient.')).toBeInTheDocument();
    if (type === 'EMAIL_ADDRESS') {
      expect(sender.getByText(name)).toBeInTheDocument();
      expect(form.localPart).toBeNull();
    } else {
      expect(sender.getByText(`@${domain}`)).toBeInTheDocument();
      expect(sender.getByRole('textbox', { name: 'Local part' })).toHaveAccessibleDescription(
        `Sender domain @${domain}`,
      );
    }
    expect(createWrapper(form.dialog).findTextarea()?.findNativeTextarea().getElement()).toBe(form.message);
    fill(form);
    if (form.localPart !== null) expect(form.localPart).toHaveAccessibleDescription(`Sends from ${from}`);
    fireEvent.keyDown(form.subject, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(form.submit);

    expect(send.mock.calls.map(([input]) => input)).toStrictEqual([
      {
        FromEmailAddress: from,
        Destination: { ToAddresses: [draft.to] },
        Content: { Simple: { Subject: { Data: draft.subject }, Body: { Text: { Data: draft.message } } } },
      },
    ]);
    const copy = await screen.findByRole('button', { name: 'Copy Message ID' });
    expect(form.dialog).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name })).toBeInTheDocument();
    expect(flash()).toHaveTextContent(`${accepted} Message ID: ${messageId}`);
    expect(flash()?.textContent).not.toMatch(/deliver|inbox/i);
    fireEvent.click(copy);
    await screen.findByText('Message ID copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(messageId);
    expect(read.mock.calls.map(([input]) => input)).toStrictEqual([{ EmailIdentity: name }]);
  },
);

it('omits the ID when the acceptance has none and keeps the result through a racing detail read', async () => {
  const write = hold<SendEmailResponse>();
  const detail = hold<GetEmailIdentityResponse>();
  send.mockReturnValueOnce(write.pending);
  read.mockResolvedValueOnce({ IdentityType: 'EMAIL_ADDRESS' }).mockReturnValueOnce(detail.pending);
  const { client } = open();
  const form = await openSend();
  fill(form);
  fireEvent.click(form.submit);
  act(() => {
    void client.refetchQueries({ type: 'active' });
  });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));

  await act(() => write.resolve({}));
  await screen.findByText(accepted);
  await act(() => detail.resolve({ IdentityType: 'EMAIL_ADDRESS', VerificationStatus: 'SUCCESS' }));
  expect(form.dialog).not.toBeInTheDocument();
  expect(flash()).toHaveTextContent(accepted);
  expect(flash()).not.toHaveTextContent('Message ID');
  expect(screen.queryByRole('button', { name: 'Copy Message ID' })).not.toBeInTheDocument();
});

it('requires each input and focuses the first empty field without sending', async () => {
  open(domain);
  const form = await openSend();
  const fields = [
    {
      field: form.content.getByRole('textbox', { name: 'Local part' }),
      error: 'Enter a local part.',
      value: draft.localPart,
    },
    { field: form.to, error: 'Enter a recipient.', value: draft.to },
    { field: form.subject, error: 'Enter a subject.', value: draft.subject },
    { field: form.message, error: 'Enter a message.', value: draft.message },
  ];
  for (const { field, error, value } of fields) {
    fireEvent.click(form.submit);
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(form.content.getByText(error)).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    enter(field, value);
    expect(form.content.queryByText(error)).not.toBeInTheDocument();
  }
});

it('has no Send action on loading, failed or missing detail and disables it for an unknown identity type', async () => {
  const detail = hold<GetEmailIdentityResponse>();
  read
    .mockReturnValueOnce(detail.pending)
    .mockRejectedValueOnce(new Error('Detail read refused'))
    .mockResolvedValueOnce({ IdentityType: 'FUTURE_TYPE' as GetEmailIdentityResponse['IdentityType'] });
  open();
  const action = () => screen.queryByRole('button', { name: title });
  await screen.findByText('Loading email identity');
  expect(action()).not.toBeInTheDocument();
  await act(() => detail.reject(new NotFoundException({ $metadata: { httpStatusCode: 404 }, message: 'Missing' })));
  await screen.findByRole('link', { name: 'Back to email identities' });
  expect(action()).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await screen.findByText('Could not load email identity');
  expect(action()).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByText('Sender type unavailable.', { ignore: '[hidden]' });
  const unavailable = screen.getByRole('button', { name: title });
  expect(unavailable).toHaveAttribute('aria-disabled', 'true');
  expect(unavailable).toHaveAccessibleDescription('Sender type unavailable.');
  fireEvent.click(unavailable);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

const sandboxReason = 'Email address is not verified. The following identities failed the check: new@example.test';
const senderReason = 'Email address is not verified. The following identities failed the check: pending@Example.test';
const pausedReason = 'Sending is paused for this account.';
const refused = (message: string) => new MessageRejected({ $metadata: { httpStatusCode: 400 }, message });

it.each([
  { scenario: 'sandbox recipient', name: address, error: refused(sandboxReason) },
  { scenario: 'sender verification', name: domain, error: refused(senderReason) },
  {
    scenario: 'paused sending',
    name: address,
    error: new SendingPausedException({ $metadata: { httpStatusCode: 400 }, message: pausedReason }),
  },
])('keeps the draft and actual $scenario refusal without resending', async ({ name, error }) => {
  send.mockRejectedValueOnce(error);
  open(name);
  const form = await openSend();
  fill(form);
  fireEvent.click(form.submit);
  await form.content.findByText('Could not send the test email');
  expect(form.dialog).toHaveTextContent(`${error.name}: ${error.message}`);
  if (form.localPart !== null) expect(form.localPart).toHaveValue(draft.localPart);
  expect(form.to).toHaveValue(draft.to);
  expect(form.subject).toHaveValue(draft.subject);
  expect(form.message).toHaveValue(draft.message);
  expect(form.submit).toBeEnabled();
  expect(screen.getByRole('heading', { name, level: 1, hidden: true })).toBeInTheDocument();
  expect(flash()).toBeUndefined();
  expect(send).toHaveBeenCalledOnce();
  const recovery = form.content.queryByRole('link', { name: /^Create email identity/ });
  if (error instanceof MessageRejected) {
    expect(recovery).toHaveAttribute('href', CREATE_IDENTITY_PATH);
    expect(recovery).toHaveAttribute('target', '_blank');
    expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(form.cancel);
    const restored = await openSend();
    if (restored.localPart !== null) expect(restored.localPart).toHaveValue(draft.localPart);
    expect(restored.to).toHaveValue(draft.to);
    expect(restored.subject).toHaveValue(draft.subject);
    expect(restored.message).toHaveValue(draft.message);
    expect(send).toHaveBeenCalledOnce();
  } else {
    expect(recovery).not.toBeInTheDocument();
  }
});

it('guards a pending send, preserves focus and prevents resubmission after SendEmail returns 501', async () => {
  const write = hold<SendEmailResponse>();
  send.mockReturnValueOnce(write.pending);
  open();
  const form = await openSend();
  fill(form);
  act(() => form.submit.focus());
  fireEvent.click(form.submit);
  expect(form.submit).toHaveAttribute('aria-disabled', 'true');
  expect(form.submit).toHaveFocus();
  expect(form.cancel).toBeDisabled();
  fireEvent.click(form.submit);
  fireEvent.keyDown(form.submit, { key: 'Escape', code: 'Escape', keyCode: 27 });
  expect(form.dialog).toBeInTheDocument();
  expect(send).toHaveBeenCalledOnce();

  await act(() => write.reject({ $metadata: { httpStatusCode: 501 } }));
  await form.content.findByText('Not implemented by the emulator');
  expect(form.dialog).toHaveTextContent('501 Not Implemented for SendEmail.');
  expect(form.message).toHaveValue(draft.message);
  expect(form.submit).toBeDisabled();
  fireEvent.click(form.submit);
  fireEvent.click(form.cancel);
  expect(form.trigger).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(form.trigger);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledOnce();
});

it.each(['Cancel', 'Escape'])('closes an idle draft with %s and returns focus without a write', async (dismiss) => {
  open(domain);
  const form = await openSend();
  fill(form);
  if (dismiss === 'Cancel') {
    fireEvent.click(form.cancel);
  } else {
    act(() => form.message.focus());
    fireEvent.keyDown(form.message, { key: 'Escape', code: 'Escape', keyCode: 27 });
  }
  await waitFor(() => expect(form.trigger).toHaveFocus());
  expect(form.dialog).not.toBeInTheDocument();
  const reopened = await openSend();
  expect(reopened.message).toHaveValue('');
  expect(reopened.localPart).toHaveValue('');
  expect(send).not.toHaveBeenCalled();
});

it('abandons the earlier sender’s draft and results on a sender change', async () => {
  const visit = open();
  const form = await openSend();
  fill(form);
  fireEvent.click(form.submit);
  await screen.findByText(accepted);
  send.mockRejectedValueOnce(refused(sandboxReason));
  const rejected = await openSend();
  fill(rejected);
  fireEvent.click(rejected.submit);
  await rejected.content.findByText('Could not send the test email');
  fireEvent.click(rejected.cancel);
  fill(await openSend());

  await visit.navigate(domain);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByText(accepted)).not.toBeInTheDocument();
  const replacement = await openSend();
  expect(replacement.content.getByText(`@${domain}`)).toBeInTheDocument();
  expect(replacement.localPart).toHaveValue('');
  expect(replacement.to).toHaveValue('');
  expect(replacement.subject).toHaveValue('');
  expect(replacement.message).toHaveValue('');
  await visit.navigate(address);
  expect((await openSend()).message).toHaveValue('');
  expect(send).toHaveBeenCalledTimes(2);
});

it('drops a late send result and draft after target replacement', async () => {
  const write = hold<SendEmailResponse>();
  send.mockReturnValueOnce(write.pending);
  const visit = open(domain);
  const form = await openSend();
  fill(form);
  fireEvent.click(form.submit);

  visit.replaceTarget();
  await screen.findByRole('button', { name: title });
  expect(send.mock.lastCall?.[1].aborted).toBe(true);
  await act(() => write.resolve({ MessageId: 'obsolete-id' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(flash()).toHaveTextContent('The target is now Replacement.');
  expect(flash()).not.toHaveTextContent(accepted);
  expect(screen.getByRole('heading', { name: domain, level: 1 })).toBeInTheDocument();
  const replacement = await openSend();
  expect(replacement.message).toHaveValue('');
  expect(replacement.localPart).toHaveValue('');
  expect(send).toHaveBeenCalledOnce();
});
