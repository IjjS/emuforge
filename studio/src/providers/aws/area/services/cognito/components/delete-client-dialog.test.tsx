import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { deleteUserPoolClient } from '../clients-api';
import { DeleteClientDialog } from './delete-client-dialog';

vi.mock('../clients-api', async (load) => ({
  ...(await load<typeof import('../clients-api')>()),
  deleteUserPoolClient: vi.fn(),
}));

const remove = vi.mocked(deleteUserPoolClient);
const page = createWrapper();
const endpoint = 'http://127.0.0.1:8412';
const POOL = 'us-east-1_abc123';
const client = { id: 'abc123def456', name: 'local-app' };
const BODY = 'The user pool client is removed from your local emulator. This cannot be undone.';

beforeEach(() => remove.mockReset().mockResolvedValue(undefined));

function open({ name = client.name }: { name?: string } = {}) {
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
              <DeleteClientDialog
                endpoint={endpoint}
                poolId={POOL}
                client={{ id: client.id, name }}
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

it('names the client with its id, says what goes, and asks for delete typed exactly', async () => {
  open();
  const { modal, field, action } = await controls();
  expect(modal.getElement()).toHaveAccessibleName('Delete user pool client local-app?');
  const content = modal.findContent().getElement();
  expect(content).toHaveTextContent(`Client ID ${client.id}`);
  expect(content).toHaveTextContent(BODY);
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

it('sends DeleteUserPoolClient with both ids, both buttons inactive while it is out', async () => {
  let finish!: () => void;
  remove.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
  const { deleted } = open();
  const { modal, field, action, cancel } = await controls();
  type(field);
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, POOL, client.id, expect.any(AbortSignal));
  await waitFor(() => expect(cancel).toBeDisabled());
  expect(modal.findDismissButton()).toBeNull();
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(deleted).toHaveBeenCalledExactlyOnceWith({ id: client.id, name: client.name });
});

it('stays open with DeleteUserPoolClient and the reason when refused, the word kept', async () => {
  const message = 'User pool client does not exist.';
  remove.mockRejectedValueOnce(
    new RequestError({ kind: 'other', operation: 'DeleteUserPoolClient', code: 'ResourceNotFoundException', message }),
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
  expect(alert.getElement()).toHaveTextContent('DeleteUserPoolClient failed');
  expect(alert.getElement()).toHaveTextContent('ResourceNotFoundException');
  expect(alert.getElement()).toHaveTextContent(message);
  expect(page.findModal()?.isVisible()).toBe(true);
  expect(field).toHaveValue('delete');
  expect(deleted).not.toHaveBeenCalled();
});

it('(501) keeps the dialog with DeleteUserPoolClient named and its action disabled, and so when opened again', async () => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DeleteUserPoolClient' }));
  const { deleted, view } = open();
  const first = await controls();
  type(first.field);
  fireEvent.click(first.action);
  await waitFor(() =>
    expect(first.modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
      'Not implemented by the emulator',
    ),
  );
  expect(first.modal.findContent().findAlert()?.getElement()).toHaveTextContent('DeleteUserPoolClient');
  expect(first.field).toHaveValue('delete');
  expect(first.action).toBeDisabled();
  expect(deleted).not.toHaveBeenCalled();
  fireEvent.click(first.cancel);
  await waitFor(() => expect(page.findModal()).toBeNull());
  fireEvent.click(view.getByRole('button', { name: 'Open again' }));
  const again = await controls();
  expect(again.modal.findContent().findAlert()?.getElement()).toHaveTextContent(
    'The emulator answered 501 Not Implemented for DeleteUserPoolClient.',
  );
  type(again.field);
  expect(again.action).toBeDisabled();
  fireEvent.click(again.action);
  fireEvent.keyDown(again.field, { key: 'Enter' });
  expect(remove).toHaveBeenCalledOnce();
});
