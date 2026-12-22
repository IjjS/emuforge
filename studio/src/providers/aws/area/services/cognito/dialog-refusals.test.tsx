import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { deleteUserPoolClient } from './clients-api';
import { DeleteClientDialog } from './components/delete-client-dialog';
import { DeleteUserDialog } from './components/delete-user-dialog';
import { DeleteUserPoolDialog } from './components/delete-user-pool-dialog';
import { EditAttributesDialog } from './components/edit-attributes-dialog';
import { SetPasswordDialog } from './components/set-password-dialog';
import { deleteUserPool } from './pools-api';
import { deleteUserAttributes, setUserPassword, updateUserAttributes } from './user-api';
import { deleteUser } from './users-api';

vi.mock('./clients-api', { spy: true });
vi.mock('./pools-api', { spy: true });
vi.mock('./user-api', { spy: true });
vi.mock('./users-api', { spy: true });

const endpoint = 'http://127.0.0.1:8537';
const poolId = 'us-east-1_local';
const username = 'dev';
const detail = 'The change was refused.';

function refusal(operation: string) {
  return new RequestError({ kind: 'other', operation, code: 'InvalidParameterException', message: detail });
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext>
  );
}

function show(children: ReactNode) {
  const client = new QueryClient();
  const tree = () => (
    <QueryClientProvider client={client}>
      <Area>{children}</Area>
    </QueryClientProvider>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}

type DialogProps = { endpoint: string; unavailable: false; onUnavailable: () => void; onDismiss: () => void };

const attributes = [
  { name: 'name', value: 'Local Developer' },
  { name: 'nickname', value: 'dev' },
];
const schema = [
  { name: 'name', type: 'String', mutable: true },
  { name: 'nickname', type: 'String', mutable: true },
];

function editAttributes(onDismiss: () => void, onHalfway = vi.fn()) {
  return (
    <EditAttributesDialog
      endpoint={endpoint}
      poolId={poolId}
      username={username}
      attributes={attributes}
      schema={schema}
      unavailable={undefined}
      onUnavailable={vi.fn()}
      onSaved={vi.fn()}
      onHalfway={onHalfway}
      onDismiss={onDismiss}
    />
  );
}

function focusedAlert(dialog: HTMLElement, heading: string, message: string) {
  const alert = within(dialog).getByRole('alert');
  expect(alert).toHaveTextContent(heading);
  expect(alert).toHaveTextContent(message);
  expect(alert).toContainElement(document.activeElement as HTMLElement);
}

beforeEach(() => vi.resetAllMocks());

it.each([
  {
    operation: 'DeleteUserPoolClient',
    action: 'Delete',
    send: vi.mocked(deleteUserPoolClient),
    draft: 'delete',
    dialog: (props: DialogProps) => (
      <DeleteClientDialog
        {...props}
        poolId={poolId}
        client={{ id: 'client', name: 'Local client' }}
        onDeleted={vi.fn()}
      />
    ),
  },
  {
    operation: 'AdminDeleteUser',
    action: 'Delete',
    send: vi.mocked(deleteUser),
    draft: 'delete',
    dialog: (props: DialogProps) => (
      <DeleteUserDialog {...props} poolId={poolId} username={username} onDeleted={vi.fn()} />
    ),
  },
  {
    operation: 'DeleteUserPool',
    action: 'Delete',
    send: vi.mocked(deleteUserPool),
    draft: 'delete',
    dialog: (props: DialogProps) => (
      <DeleteUserPoolDialog {...props} pool={{ id: poolId, name: 'Local pool' }} onDeleted={vi.fn()} />
    ),
  },
  {
    operation: 'AdminSetUserPassword',
    action: 'Set password',
    send: vi.mocked(setUserPassword),
    draft: 'Password1234',
    dialog: (props: DialogProps) => (
      <SetPasswordDialog {...props} poolId={poolId} username={username} policy={{ minimumLength: 8 }} onSet={vi.fn()} />
    ),
  },
  {
    operation: 'AdminUpdateUserAttributes',
    action: 'Save',
    send: vi.mocked(updateUserAttributes),
    draft: 'Updated Developer',
    dialog: ({ onDismiss }: DialogProps) => editAttributes(onDismiss),
  },
])('preserves the existing announcement for $operation', async ({ operation, action, send, draft, dialog }) => {
  send.mockImplementation(async () => {
    throw refusal(operation);
  });
  const onDismiss = vi.fn();
  const rerender = show(dialog({ endpoint, unavailable: false, onUnavailable: vi.fn(), onDismiss }));
  const modal = await screen.findByRole('dialog');
  const content = createWrapper(document.body).findModal()?.findContent();
  const field = content?.findInput()?.findNativeInput().getElement();
  if (field === undefined) throw new Error('Missing draft field');
  fireEvent.change(field, { target: { value: draft } });
  const controls = within(modal);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(controls.getByRole('button', { name: action }));
    await waitFor(() => {
      expect(send).toHaveBeenCalledTimes(attempt);
      focusedAlert(modal, `${operation} failed`, `InvalidParameterException: ${detail}`);
    });
    expect(field).toHaveValue(draft);
    field.focus();
    rerender();
    expect(field).toHaveFocus();
  }
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});

it('focuses the partial attribute save warning and retains the pending update', async () => {
  vi.mocked(deleteUserAttributes).mockResolvedValue(undefined);
  vi.mocked(updateUserAttributes).mockRejectedValue(refusal('AdminUpdateUserAttributes'));
  const onDismiss = vi.fn();
  const onHalfway = vi.fn();
  show(editAttributes(onDismiss, onHalfway));
  const modal = await screen.findByRole('dialog');
  const controls = within(modal);
  const field = controls.getByRole('textbox', { name: 'Value of name' });
  fireEvent.change(field, { target: { value: 'New developer' } });
  fireEvent.click(controls.getByRole('button', { name: 'Remove attribute nickname' }));
  fireEvent.click(controls.getByRole('button', { name: 'Save' }));
  const message = `The removals were saved. The added and changed attributes were not: AdminUpdateUserAttributes: ${detail}`;
  await waitFor(() => focusedAlert(modal, 'Attributes partly saved', message));
  expect(onHalfway).toHaveBeenCalledExactlyOnceWith(message);
  expect(field).toHaveValue('New developer');
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
