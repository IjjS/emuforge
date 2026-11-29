import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { deleteUserPool } from '../pools-api';
import { DeleteUserPoolDialog, PROTECTED_SENTENCE } from './delete-user-pool-dialog';

vi.mock('../pools-api', async (load) => ({
  ...(await load<typeof import('../pools-api')>()),
  deleteUserPool: vi.fn(),
}));

const remove = vi.mocked(deleteUserPool);
const page = createWrapper();
const endpoint = 'http://127.0.0.1:8412';
const pool = { id: 'us-east-1_abc123', name: 'local-pool' };
const BODY =
  'The user pool, its users and its user pool clients are removed from your local emulator. This cannot be undone.';

beforeEach(() => remove.mockReset().mockResolvedValue(undefined));

function open({ name = pool.name, protectionOn }: { name?: string; protectionOn?: boolean } = {}) {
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
              <DeleteUserPoolDialog
                endpoint={endpoint}
                pool={{ id: pool.id, name }}
                {...(protectionOn === undefined ? {} : { protectionOn })}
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

it('names the pool with its id, says what goes, and asks for delete typed exactly', async () => {
  open();
  const { modal, field, action } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Delete user pool local-pool?');
  const content = modal.findContent().getElement();
  expect(content).toHaveTextContent(`User pool ID ${pool.id}`);
  expect(content).toHaveTextContent(BODY);
  expect(content).not.toHaveTextContent(PROTECTED_SENTENCE);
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

it('says beforehand that deletion protection is on when told so', async () => {
  open({ protectionOn: true });
  const { modal } = await controls();
  expect(modal.findContent().getElement()).toHaveTextContent(PROTECTED_SENTENCE);
  expect(PROTECTED_SENTENCE).toBe(
    'Deletion protection is on. The emulator will refuse to delete this user pool until it is turned off.',
  );
});

it('sends DeleteUserPool with the id, both buttons inactive while it is out', async () => {
  let finish!: () => void;
  remove.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
  const { deleted } = open();
  const { modal, field, action, cancel } = await controls();
  type(field);
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, pool.id, expect.any(AbortSignal));
  await waitFor(() => expect(cancel).toBeDisabled());
  expect(modal.findFooter()?.findAllButtons()[1]?.getElement()).toHaveAttribute('aria-disabled', 'true');
  expect(modal.findDismissButton()).toBeNull();
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(deleted).toHaveBeenCalledExactlyOnceWith({ id: pool.id, name: pool.name });
});

it.each([
  [
    'deletion protection',
    'InvalidParameterException',
    'The user pool cannot be deleted because deletion protection is activated.',
  ],
  ['a pool gone', 'ResourceNotFoundException', `User pool ${pool.id} does not exist.`],
])('stays open with DeleteUserPool and the reason when refused for %s, the word kept', async (_, code, message) => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'DeleteUserPool', code, message }));
  const { deleted } = open();
  const { modal, field, action } = await controls();
  type(field);
  fireEvent.click(action);
  const alert = await waitFor(() => {
    const found = modal.findContent().findAlert();
    if (!found) throw new Error('No refusal shown');
    return found;
  });
  expect(alert.getElement()).toHaveTextContent('DeleteUserPool failed');
  expect(alert.getElement()).toHaveTextContent(code);
  expect(alert.getElement()).toHaveTextContent(message);
  expect(page.findModal()?.isVisible()).toBe(true);
  expect(field).toHaveValue('delete');
  expect(action).toBeEnabled();
  expect(deleted).not.toHaveBeenCalled();
});

it('(501) keeps the dialog with DeleteUserPool named and its action disabled, and so when opened again', async () => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPool' }));
  const { deleted, view } = open();
  const first = await controls();
  type(first.field);
  fireEvent.click(first.action);
  await waitFor(() =>
    expect(first.modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    ),
  );
  expect(first.modal.findContent().findAlert()?.getElement()).toHaveTextContent('DeleteUserPool');
  expect(first.field).toHaveValue('delete');
  expect(first.action).toBeDisabled();
  expect(deleted).not.toHaveBeenCalled();
  fireEvent.click(first.cancel);
  await waitFor(() => expect(page.findModal()).toBeNull());
  fireEvent.click(view.getByRole('button', { name: 'Open again' }));
  const again = await controls();
  expect(again.modal.findContent().findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for DeleteUserPool.',
  );
  type(again.field);
  expect(again.action).toBeDisabled();
  fireEvent.click(again.action);
  fireEvent.keyDown(again.field, { key: 'Enter' });
  expect(remove).toHaveBeenCalledOnce();
});

it.each([' local-pool', 'local  pool'])(
  'tells %j apart from the name without its spaces in the header',
  async (name) => {
    open({ name });
    const { modal } = await controls();
    const accessible = modal.getElement().getAttribute('aria-labelledby');
    expect(accessible).not.toBeNull();
    const plain = `Delete user pool ${name.trim().replace(/ {2,}/g, ' ')}?`;
    expect(modal.getElement()).not.toHaveAccessibleName(plain);
    expect(modal.getElement()).toHaveAccessibleName(/^Delete user pool .*\\u0020.*\?$/);
  },
);
