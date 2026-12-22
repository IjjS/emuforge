import { DeleteLifecyclePolicyCommand, DeleteRepositoryPolicyCommand, type ECRClient } from '@aws-sdk/client-ecr';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createAwsClient } from '../../../../../../lib/aws/client-factory';
import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { DeletePolicyDialog, type PolicyKind } from './delete-policy-dialog';

vi.mock('../../../../../../lib/aws/client-factory', () => ({ createAwsClient: vi.fn() }));

const send = vi.fn<(command: DeleteRepositoryPolicyCommand | DeleteLifecyclePolicyCommand) => Promise<object>>();
const endpoint = 'http://127.0.0.1:8313';
const name = 'team/app';

beforeEach(() => {
  send.mockReset();
  vi.mocked(createAwsClient).mockReturnValue({ send } as unknown as ECRClient);
});

async function mount(kind: PolicyKind) {
  const deleted = vi.fn();
  const dismissed = vi.fn();
  const unavailable = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          {open && (
            <DeletePolicyDialog
              endpoint={endpoint}
              name={name}
              kind={kind}
              onDeleted={() => {
                deleted();
                setOpen(false);
              }}
              onDismiss={() => {
                dismissed();
                setOpen(false);
              }}
              onUnavailable={(item) => {
                unavailable(item);
                setOpen(false);
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: `Delete the ${kind} policy of ${name}?` });
  const action = within(dialog).getByRole('button', { name: 'Delete' });
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  const field = within(dialog).getByRole('textbox', { name: 'To confirm, type delete.' });
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const confirm = () => {
    type('delete');
    fireEvent.click(action);
  };
  return { container, dialog, field, action, cancel, type, confirm, deleted, dismissed, unavailable };
}

it('requires the exact word delete to confirm repository policy removal', async () => {
  const { dialog, action, type } = await mount('repository');
  expect(dialog).toHaveTextContent('The repository policy is removed from your local emulator. This cannot be undone.');
  expect(action).toBeDisabled();
  for (const value of ['Delete', 'delete ']) {
    type(value);
    expect(action).toBeDisabled();
  }
  type('delete');
  expect(action).toBeEnabled();
  expect(send).not.toHaveBeenCalled();
});

it('explains that deleting the lifecycle policy keeps the last preview', async () => {
  const { dialog } = await mount('lifecycle');
  expect(dialog).toHaveTextContent(
    'The lifecycle policy is removed from your local emulator. The last preview stays until a new one runs. This cannot be undone.',
  );
});

it.each([
  ['repository', DeleteRepositoryPolicyCommand],
  ['lifecycle', DeleteLifecyclePolicyCommand],
] as const)('sends the %s delete once, waits for it and reports success', async (kind, Command) => {
  let resolveRequest!: (answer: object) => void;
  const request = new Promise<object>((resolve) => {
    resolveRequest = resolve;
  });
  send.mockReturnValueOnce(request);
  const { confirm, dialog, field, action, cancel, container, deleted, dismissed } = await mount(kind);
  confirm();
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(send.mock.calls[0]?.[0]).toBeInstanceOf(Command);
  expect(send.mock.calls[0]?.[0].input).toEqual({ repositoryName: name });
  expect(action).toBeDisabled();
  expect(cancel).toBeDisabled();
  expect(
    createWrapper(container).findModal()?.findFooter()?.findAllButtons().at(-1)?.findLoadingIndicator()?.getElement(),
  ).toBeInTheDocument();
  fireEvent.click(action);
  fireEvent.click(cancel);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(send).toHaveBeenCalledOnce();
  expect(dialog).toBeInTheDocument();
  expect(dismissed).not.toHaveBeenCalled();
  await act(async () => resolveRequest({}));
  expect(deleted).toHaveBeenCalledOnce();
  expect(dialog).not.toBeInTheDocument();
});

it.each([
  ['repository', 'DeleteRepositoryPolicy', 'RepositoryPolicyNotFoundException', 'Policy already absent'],
  ['lifecycle', 'DeleteLifecyclePolicy', 'AccessDeniedException', 'Request forbidden'],
] as const)('keeps the refused %s delete in the dialog', async (kind, operation, code, message) => {
  send.mockRejectedValueOnce({ name: code, message, $fault: 'client', $metadata: { httpStatusCode: 400 } });
  const { confirm, dialog, deleted, unavailable } = await mount(kind);
  confirm();
  const feedback = await within(dialog).findByRole('group', { name: (name) => name.includes(operation) });
  expect(feedback).toHaveFocus();
  expect(feedback).toHaveTextContent(operation);
  expect(feedback).toHaveTextContent(code);
  expect(feedback).toHaveTextContent(message);
  expect(dialog).toBeInTheDocument();
  expect(deleted).not.toHaveBeenCalled();
  expect(unavailable).not.toHaveBeenCalled();
});

it.each([
  ['repository', 'DeleteRepositoryPolicy'],
  ['lifecycle', 'DeleteLifecyclePolicy'],
] as const)('closes the %s dialog and reports 501 to its caller', async (kind, operation) => {
  send.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { confirm, dialog, deleted, unavailable } = await mount(kind);
  confirm();
  await waitFor(() =>
    expect(unavailable).toHaveBeenCalledExactlyOnceWith({
      type: 'info',
      header: 'Not implemented by the emulator',
      content: `The emulator answered 501 Not Implemented for ${operation}.`,
    }),
  );
  expect(dialog).not.toBeInTheDocument();
  expect(deleted).not.toHaveBeenCalled();
});
