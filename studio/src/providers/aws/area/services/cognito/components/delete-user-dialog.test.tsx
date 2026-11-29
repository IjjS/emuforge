import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { deleteUser } from '../users-api';
import { DeleteUserDialog } from './delete-user-dialog';

vi.mock('../users-api', async (load) => ({
  ...(await load<typeof import('../users-api')>()),
  deleteUser: vi.fn(),
}));

const remove = vi.mocked(deleteUser);
const page = createWrapper();
const endpoint = 'http://127.0.0.1:8415';
const POOL = 'us-east-1_abc123';
const BODY = 'The user is removed from your local emulator. This cannot be undone.';

beforeEach(() => remove.mockReset().mockResolvedValue(undefined));

function open(username = 'carol', email?: string) {
  const deleted = vi.fn();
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
              <DeleteUserDialog
                endpoint={endpoint}
                poolId={POOL}
                username={username}
                email={email}
                unavailable={unavailable}
                onUnavailable={() => setUnavailable(true)}
                onDeleted={deleted}
                onDismiss={() => setVisible(false)}
              />
            )}
          </div>
        </AreaRootContext.Provider>
      </QueryClientProvider>
    );
  }
  const view = render(<Area />);
  return { deleted, view };
}

async function controls() {
  const modal = await waitFor(() => {
    const dialog = page.findModal();
    if (!dialog?.isVisible()) throw new Error('Delete confirmation is missing');
    return dialog;
  });
  const field = modal.findContent().findInput()?.findNativeInput().getElement();
  const buttons = modal.findFooter()?.findAllButtons();
  const action = buttons?.find((button) => button.findTextRegion()?.getElement().textContent === 'Delete');
  const cancel = buttons?.find((button) => button.findTextRegion()?.getElement().textContent === 'Cancel');
  if (!field || !action || !cancel) throw new Error('Delete confirmation controls are missing');
  return { modal, field, action: action.getElement(), cancel: cancel.getElement() };
}

const type = (field: HTMLElement, value = 'delete') => fireEvent.change(field, { target: { value } });

it('names the user, says what goes, and asks for delete typed exactly', async () => {
  open();
  const { modal, field, action } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Delete user carol?');
  expect(modal.findContent().getElement()).toHaveTextContent(BODY);
  expect(field).toHaveAccessibleName('To confirm, type delete.');
  expect(action).toBeDisabled();
  for (const near of ['Delete', 'delete ', ' delete', 'delet']) {
    type(field, near);
    expect(action).toBeDisabled();
  }
  type(field);
  expect(action).toBeEnabled();
  expect(remove).not.toHaveBeenCalled();
});

it("shows the user's email as the first line of the body when the user has one, the header unchanged", async () => {
  open('9f2c1d3e-0000-4000-8000-000000000001', 'alice@example.com');
  const { modal } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Delete user 9f2c1d3e-0000-4000-8000-000000000001?');
  const first = modal.findContent().getElement().querySelector('p');
  expect(first).toHaveTextContent('Email alice@example.com');
  expect(modal.findContent().getElement()).toHaveTextContent(BODY);
});

it('shows no email line for a user with none', async () => {
  open();
  const { modal } = await controls();
  expect(modal.findContent().getElement().querySelector('p')).toHaveTextContent(BODY);
});

it('sends AdminDeleteUser with the pool and the username as listed, both buttons inactive while it is out', async () => {
  let finish!: () => void;
  remove.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
  const { deleted } = open('a/b?c');
  const { modal, field, action, cancel } = await controls();
  type(field);
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, POOL, 'a/b?c', expect.any(AbortSignal));
  await waitFor(() => expect(cancel).toBeDisabled());
  expect(modal.findDismissButton()).toBeNull();
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(deleted).toHaveBeenCalledExactlyOnceWith('a/b?c');
});

it('stays open with AdminDeleteUser and the reason when the user is gone, the word kept', async () => {
  remove.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'AdminDeleteUser',
      code: 'UserNotFoundException',
      message: 'User does not exist.',
    }),
  );
  const { deleted } = open();
  const { modal, field, action } = await controls();
  type(field);
  fireEvent.click(action);
  const alert = await waitFor(() => {
    const found = modal.findContent().findAlert();
    if (!found) throw new Error('No refusal shown');
    return found;
  });
  expect(alert.getElement()).toHaveTextContent('AdminDeleteUser failed');
  expect(alert.getElement()).toHaveTextContent('UserNotFoundException');
  expect(alert.getElement()).toHaveTextContent('User does not exist.');
  expect(page.findModal()?.isVisible()).toBe(true);
  expect(field).toHaveValue('delete');
  expect(deleted).not.toHaveBeenCalled();
});

it('(501) keeps the dialog with AdminDeleteUser named and its action disabled, and so when opened again', async () => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'AdminDeleteUser' }));
  const { deleted, view } = open();
  const first = await controls();
  type(first.field);
  fireEvent.click(first.action);
  await waitFor(() =>
    expect(first.modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    ),
  );
  expect(first.modal.findContent().findAlert()?.getElement()).toHaveTextContent('AdminDeleteUser');
  expect(first.field).toHaveValue('delete');
  expect(first.action).toBeDisabled();
  expect(deleted).not.toHaveBeenCalled();
  fireEvent.click(first.cancel);
  await waitFor(() => expect(page.findModal()).toBeNull());
  fireEvent.click(view.getByRole('button', { name: 'Open again' }));
  const again = await controls();
  expect(again.modal.findContent().findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for AdminDeleteUser.',
  );
  type(again.field);
  expect(again.action).toBeDisabled();
  fireEvent.click(again.action);
  fireEvent.keyDown(again.field, { key: 'Enter' });
  expect(remove).toHaveBeenCalledOnce();
});
