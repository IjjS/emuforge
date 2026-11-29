import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { setUserPassword } from '../user-api';
import { SetPasswordDialog } from './set-password-dialog';

vi.mock('../user-api', async (load) => ({
  ...(await load<typeof import('../user-api')>()),
  setUserPassword: vi.fn(),
}));

const set = vi.mocked(setUserPassword);
const page = createWrapper();
const endpoint = 'http://127.0.0.1:8417';
const POOL = 'us-east-1_abc123';
const POLICY = {
  minimumLength: 12,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSymbols: false,
};

beforeEach(() => set.mockReset().mockResolvedValue(undefined));

function open(username = 'carol', email?: string) {
  const done = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    const [unavailable, setUnavailable] = useState(false);
    return (
      <QueryClientProvider client={new QueryClient()}>
        <AreaRootContext.Provider value={root}>
          <div ref={root}>
            <button type="button" onClick={() => setVisible(true)}>
              Open again
            </button>
            {visible && (
              <SetPasswordDialog
                endpoint={endpoint}
                poolId={POOL}
                email={email}
                username={username}
                policy={POLICY}
                unavailable={unavailable}
                onUnavailable={() => setUnavailable(true)}
                onSet={done}
                onDismiss={() => setVisible(false)}
              />
            )}
          </div>
        </AreaRootContext.Provider>
      </QueryClientProvider>
    );
  }
  const view = render(<Area />);
  return { done, view };
}

async function controls() {
  const modal = await waitFor(() => {
    const dialog = page.findModal();
    if (!dialog?.isVisible()) throw new Error('Dialog is missing');
    return dialog;
  });
  const field = modal.findContent().findInput()?.findNativeInput().getElement();
  const buttons = modal.findFooter()?.findAllButtons();
  const action = buttons?.find((button) => button.findTextRegion()?.getElement().textContent === 'Set password');
  const cancel = buttons?.find((button) => button.findTextRegion()?.getElement().textContent === 'Cancel');
  if (!field || !action || !cancel) throw new Error('Dialog controls are missing');
  return { modal, field, action: action.getElement(), cancel: cancel.getElement() };
}

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

it('shows the pool\'s policy, a masked password field with a control to show it, "Permanent" chosen, and both kinds described', async () => {
  open();
  const { modal, field } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Set password for carol');
  expect(modal.findContent().getElement()).toHaveTextContent('Minimum length 12.');
  expect(modal.findContent().getElement()).toHaveTextContent(
    'Requires upper case letters, lower case letters, numbers.',
  );
  expect(field).toHaveAttribute('type', 'password');
  const show = modal.findContent().findCheckbox();
  fireEvent.click(show?.findNativeInput().getElement() as HTMLElement);
  expect(field).toHaveAttribute('type', 'text');
  fireEvent.click(show?.findNativeInput().getElement() as HTMLElement);
  expect(field).toHaveAttribute('type', 'password');
  const kind = modal.findContent().findRadioGroup();
  const radios = kind?.findButtons() ?? [];
  expect(radios.map((radio) => radio.findNativeInput().getElement().checked)).toEqual([true, false]);
  expect(radios.map((radio) => radio.findLabel().getElement().textContent)).toEqual([
    expect.stringMatching(/^Permanent/),
    expect.stringMatching(/^Temporary/),
  ]);
  expect(radios.map((radio) => radio.findDescription()?.getElement().textContent)).toEqual([
    "The user can sign in with this password. The user's status becomes Confirmed.",
    "The user must choose a new password at the first sign-in. The user's status becomes Force change password.",
  ]);
});

it.each([
  ['', 'Enter a password.'],
  ['two words', 'A password cannot hold a space.'],
  ['x'.repeat(257), 'Enter a password of up to 256 characters.'],
])("shows the field's message for %j and sends nothing", async (password, message) => {
  open();
  const { modal, field, action } = await controls();
  type(field, password);
  fireEvent.click(action);
  await waitFor(() => expect(modal.findContent().getElement()).toHaveTextContent(message));
  expect(set).not.toHaveBeenCalled();
});

it('sends AdminSetUserPassword with the password and Permanent true, then tells the page', async () => {
  const { done } = open('a/b?c');
  const { field, action } = await controls();
  type(field, 'Correct-Horse-1');
  fireEvent.click(action);
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(set).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    POOL,
    'a/b?c',
    'Correct-Horse-1',
    true,
    expect.any(AbortSignal),
  );
});

it('sends Permanent false for "Temporary"', async () => {
  const { done } = open();
  const { modal, field, action } = await controls();
  type(field, 'Correct-Horse-1');
  modal.findContent().findRadioGroup()?.findButtons()[1]?.findNativeInput().click();
  fireEvent.click(action);
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(set).toHaveBeenCalledExactlyOnceWith(
    endpoint,
    POOL,
    'carol',
    'Correct-Horse-1',
    false,
    expect.any(AbortSignal),
  );
});

it("stays open with AdminSetUserPassword and the emulator's reason, the password still entered", async () => {
  set.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminSetUserPassword',
      code: 'InvalidPasswordException',
      message: 'Password did not conform with policy: Password not long enough',
    }),
  );
  const { done } = open();
  const { modal, field, action } = await controls();
  type(field, 'Short-1');
  fireEvent.click(action);
  const alert = await waitFor(() => {
    const found = modal.findContent().findAlert();
    if (!found) throw new Error('No refusal shown');
    return found;
  });
  expect(alert.getElement()).toHaveTextContent('AdminSetUserPassword failed');
  expect(alert.getElement()).toHaveTextContent('Password not long enough');
  expect(field).toHaveValue('Short-1');
  expect(page.findModal()?.isVisible()).toBe(true);
  expect(done).not.toHaveBeenCalled();
});

it('(501) keeps the dialog with AdminSetUserPassword named and its action disabled, and so when opened again', async () => {
  set.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'AdminSetUserPassword' }));
  const { done, view } = open();
  const first = await controls();
  type(first.field, 'Correct-Horse-1');
  fireEvent.click(first.action);
  await waitFor(() =>
    expect(first.modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    ),
  );
  expect(first.modal.findContent().findAlert()?.getElement()).toHaveTextContent('AdminSetUserPassword');
  expect(first.field).toHaveValue('Correct-Horse-1');
  expect(first.action).toBeDisabled();
  expect(done).not.toHaveBeenCalled();
  fireEvent.click(first.cancel);
  await waitFor(() => expect(page.findModal()).toBeNull());
  fireEvent.click(view.getByRole('button', { name: 'Open again' }));
  const again = await controls();
  expect(again.modal.findContent().findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for AdminSetUserPassword.',
  );
  type(again.field, 'Correct-Horse-1');
  expect(again.action).toBeDisabled();
  fireEvent.click(again.action);
  fireEvent.keyDown(again.field, { key: 'Enter' });
  await act(async () => undefined);
  expect(set).toHaveBeenCalledOnce();
});

it("names the user by its email as the body's first line when the user has one, and leaves the heading as it is", async () => {
  open('carol', 'carol@example.com');
  const { modal } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Set password for carol');
  const body = modal.findContent().getElement();
  expect(body.firstElementChild).toHaveTextContent('carol@example.com');
});

it('has no email line for a user without an email', async () => {
  open();
  const { modal } = await controls();
  expect(modal.findContent().getElement()).not.toHaveTextContent('@');
});
