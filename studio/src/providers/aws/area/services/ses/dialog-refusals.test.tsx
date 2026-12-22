import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { cloneElement, useRef, type ReactElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeleteIdentityDialog } from './components/delete-identity-dialog';
import { EditSettingDialog } from './components/edit-setting-dialog';
import { SendEmailDialog } from './components/send-email-dialog';
import { SEND_EMAIL, sendEmail } from './send-api';
import { SETTINGS_OPERATIONS, deleteEmailIdentity, putEmailIdentityFeedbackAttributes } from './settings-api';

vi.mock('./settings-api', async (original) => ({
  ...(await original<typeof import('./settings-api')>()),
  deleteEmailIdentity: vi.fn(),
  putEmailIdentityFeedbackAttributes: vi.fn(),
}));
vi.mock('./send-api', async (original) => ({
  ...(await original<typeof import('./send-api')>()),
  sendEmail: vi.fn(),
}));

const ORIGIN = 'http://127.0.0.1:8537';
const IDENTITY = 'local@example.test';
const DETAIL = 'Local policy refused this change.';

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <MemoryRouter>
      <div ref={root}>
        <AreaRootContext value={root}>{children}</AreaRootContext>
      </div>
    </MemoryRouter>
  );
}

async function repeat(
  content: ReactElement,
  button: string,
  heading: string,
  detail: string,
  prepare: (dialog: HTMLElement) => void,
) {
  const view = render(<Area>{content}</Area>);
  const dialog = await screen.findByRole('dialog');
  const action = within(dialog).getByRole('button', { name: button });
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  prepare(dialog);
  const name = (label: string) => label.startsWith(heading) && label.includes(detail);
  const focused: HTMLElement[] = [];
  dialog.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.matches('[role="group"][tabindex="-1"]')) focused.push(target);
  });
  fireEvent.click(action);
  const first = await waitFor(() => {
    const refusal = within(dialog).getByRole('group', { name });
    expect(refusal).toHaveFocus();
    return refusal;
  });
  expect(focused).toEqual([first]);
  act(() => cancel.focus());
  view.rerender(<Area>{cloneElement(content)}</Area>);
  expect(cancel).toHaveFocus();
  expect(focused).toEqual([first]);
  fireEvent.click(action);
  const second = await waitFor(() => {
    const refusal = within(dialog).getByRole('group', { name });
    expect(refusal).toHaveFocus();
    return refusal;
  });
  expect(focused).toEqual([first, second]);
  expect(within(dialog).queryByRole('alert')).toBeNull();
  return { dialog, cancel };
}

function rejected(operation: string, code = 'AccessDenied') {
  return new RequestError({ kind: 'other', operation, code, message: DETAIL });
}

describe('SES open dialog refusals', () => {
  it('announces repeated identity deletion refusals with the confirmation intact', async () => {
    vi.mocked(deleteEmailIdentity).mockRejectedValue(rejected(SETTINGS_OPERATIONS.delete));
    const onDismiss = vi.fn();
    const { dialog, cancel } = await repeat(
      <DeleteIdentityDialog
        name={IDENTITY}
        endpoint={ORIGIN}
        onDeleted={vi.fn()}
        onUnavailable={vi.fn()}
        onDismiss={onDismiss}
      />,
      'Delete',
      'Could not delete the email identity',
      DETAIL,
      (dialog) => fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } }),
    );
    expect(within(dialog).getByRole('textbox')).toHaveValue('delete');
    expect(deleteEmailIdentity).toHaveBeenCalledTimes(2);
    fireEvent.click(cancel);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('announces an unavailable identity deletion and disables the action', async () => {
    vi.mocked(deleteEmailIdentity).mockRejectedValue(
      new RequestError({ kind: 'not-implemented', operation: SETTINGS_OPERATIONS.delete }),
    );
    render(
      <Area>
        <DeleteIdentityDialog
          name={IDENTITY}
          endpoint={ORIGIN}
          onDeleted={vi.fn()}
          onUnavailable={vi.fn()}
          onDismiss={vi.fn()}
        />
      </Area>,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'delete' } });
    const remove = within(dialog).getByRole('button', { name: 'Delete' });
    fireEvent.click(remove);
    const refusal = await within(dialog).findByRole('group', {
      name: /Not implemented by the emulator.*DeleteEmailIdentity/,
    });
    await waitFor(() => expect(refusal).toHaveFocus());
    expect(remove).toBeDisabled();
  });

  it('announces repeated setting refusals with the new choice intact', async () => {
    vi.mocked(putEmailIdentityFeedbackAttributes).mockRejectedValue(rejected(SETTINGS_OPERATIONS.feedback));
    const onDismiss = vi.fn();
    const { dialog, cancel } = await repeat(
      <EditSettingDialog
        setting="feedback"
        name={IDENTITY}
        connection={{ result: undefined, engineOrigin: ORIGIN }}
        reading={{
          value: { found: true, identity: { FeedbackForwardingStatus: false } },
          failure: undefined,
          loading: false,
          refresh: vi.fn(),
        }}
        onSaved={vi.fn()}
        onUnavailable={vi.fn()}
        onDismiss={onDismiss}
      />,
      'Save changes',
      'Could not update',
      DETAIL,
      (dialog) => {
        const select = createWrapper(dialog).findSelect();
        if (select === null) throw new Error('Missing feedback forwarding selector.');
        act(() => select.openDropdown());
        act(() => select.selectOptionByValue('true'));
      },
    );
    expect(putEmailIdentityFeedbackAttributes).toHaveBeenCalledTimes(2);
    expect(createWrapper(dialog).findSelect()?.findTrigger().getElement()).toHaveTextContent('Enabled');
    fireEvent.click(cancel);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('announces repeated MessageRejected and keeps the identity link and send draft', async () => {
    vi.mocked(sendEmail).mockRejectedValue(rejected(SEND_EMAIL, 'MessageRejected'));
    const onDismiss = vi.fn();
    const draft = { localPart: '', to: 'recipient@example.test', subject: 'Draft', message: 'Local test mail.' };
    const { dialog, cancel } = await repeat(
      <SendEmailDialog
        name={IDENTITY}
        kind="fixed-address"
        endpoint={ORIGIN}
        draft={draft}
        onAccepted={vi.fn()}
        onUnavailable={vi.fn()}
        onDismiss={onDismiss}
      />,
      'Send',
      'Could not send the test email',
      DETAIL,
      () => undefined,
    );
    expect(within(dialog).getByRole('link', { name: /Create email identity/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Message' })).toHaveValue(draft.message);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    fireEvent.click(cancel);
    expect(onDismiss).toHaveBeenCalledWith(draft);
  });

  it('announces a send connection refusal and keeps its status link actionable', async () => {
    vi.mocked(sendEmail).mockRejectedValue(
      new RequestError({
        kind: 'emulator-did-not-answer',
        operation: SEND_EMAIL,
        message: DETAIL,
      }),
    );
    const { dialog } = await repeat(
      <SendEmailDialog
        name={IDENTITY}
        kind="fixed-address"
        endpoint={ORIGIN}
        draft={{ localPart: '', to: 'recipient@example.test', subject: 'Draft', message: 'Local test mail.' }}
        onAccepted={vi.fn()}
        onUnavailable={vi.fn()}
        onDismiss={vi.fn()}
      />,
      'Send',
      'Could not send the test email',
      DETAIL,
      () => undefined,
    );
    expect(within(dialog).getByRole('link', { name: 'Connection status' })).toHaveAttribute('href', '/');
    expect(within(dialog).queryByRole('link', { name: /Create email identity/ })).toBeNull();
  });

  it('keeps validation focus on the required field without announcing a request refusal', async () => {
    vi.mocked(sendEmail).mockClear();
    render(
      <Area>
        <SendEmailDialog
          name={IDENTITY}
          kind="fixed-address"
          endpoint={ORIGIN}
          draft={undefined}
          onAccepted={vi.fn()}
          onUnavailable={vi.fn()}
          onDismiss={vi.fn()}
        />
      </Area>,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'To' })).toHaveFocus());
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
