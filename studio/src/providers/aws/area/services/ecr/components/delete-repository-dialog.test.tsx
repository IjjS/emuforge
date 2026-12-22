import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { ECR_KEYS } from '../queries';
import { deleteRepository } from '../repositories-api';
import { DeleteRepositoryDialog } from './delete-repository-dialog';

vi.mock('../repositories-api', async (original) => ({
  ...(await original<typeof import('../repositories-api')>()),
  deleteRepository: vi.fn(),
}));

const drop = vi.mocked(deleteRepository);
const name = 'team/app';
const endpoint = 'http://127.0.0.1:8306';
const arn = 'arn:aws:ecr:us-east-1:000000000000:repository/team/app';
const operation = 'DeleteRepository';
const label = "To confirm, type the repository's name.";

beforeEach(() => drop.mockReset());

async function open() {
  const client = new QueryClient();
  const onDeleted = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open delete dialog</button>
          {visible && (
            <DeleteRepositoryDialog
              endpoint={endpoint}
              name={name}
              onDeleted={onDeleted}
              onDismiss={() => {
                onDismiss();
                setVisible(false);
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }

  const { container } = render(
    <QueryClientProvider client={client}>
      <Area />
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Delete repository team/app?' });
  const action = within(dialog).getByRole('button', { name: 'Delete' });
  const field = within(dialog).getByRole('textbox', { name: label });
  const modal = createWrapper(container).findModal();
  if (!modal) throw new Error('Expected the confirmation modal');
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const confirm = () => {
    type(name);
    fireEvent.click(action);
  };

  return { dialog, action, field, modal, type, confirm, client, onDeleted, onDismiss };
}

it('explains removal and requires the full repository name in the same case', async () => {
  const { dialog, action, type } = await open();
  expect(dialog).toHaveTextContent(
    'The repository and every image it holds are removed from your local emulator. This cannot be undone.',
  );
  expect(action).toBeDisabled();
  type('different');
  expect(action).toBeDisabled();
  type('Team/App');
  expect(action).toBeDisabled();
  type(name);
  expect(action).toBeEnabled();
  expect(drop).not.toHaveBeenCalled();
});

it('guards the in-flight request and reports success without refreshing or invalidating any reads', async () => {
  let finish = () => {};
  drop.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const { action, field, modal, confirm, client, onDeleted } = await open();
  const keys = [ECR_KEYS.repositories, ECR_KEYS.repository(endpoint, name), ECR_KEYS.repositoryTags(endpoint, arn)];
  for (const key of keys) client.setQueryData(key, []);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const refetch = vi.spyOn(client, 'refetchQueries');
  const fetch = vi.spyOn(client, 'fetchQuery');

  confirm();
  expect(action).toBeDisabled();
  expect(modal.findFooter()?.findAllButtons().at(-1)?.findLoadingIndicator()?.getElement()).toBeInTheDocument();
  fireEvent.click(action);
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(drop).toHaveBeenCalledExactlyOnceWith(endpoint, name, expect.any(AbortSignal));
  await act(async () => finish());

  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(name);
  expect(invalidate).not.toHaveBeenCalled();
  expect(refetch).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});

it.each(['RepositoryNotFoundException', 'ServerException'])(
  'keeps the dialog and exact input for %s and shows the service refusal',
  async (code) => {
    const message = 'Removal refused by the emulator';
    drop.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
    const { dialog, action, field, confirm, onDeleted } = await open();
    confirm();
    const alert = await within(dialog).findByRole('group', { name: (name) => name.includes(operation) });
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent(operation);
    expect(alert).toHaveTextContent(code);
    expect(alert).toHaveTextContent(message);
    expect(field).toHaveValue(name);
    expect(action).toBeEnabled();
    expect(onDeleted).not.toHaveBeenCalled();
  },
);

it('keeps the dialog open and leaves Delete unavailable after a 501', async () => {
  drop.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { dialog, action, confirm, onDeleted } = await open();
  confirm();
  const alert = await within(dialog).findByRole('group', { name: /Not implemented by the emulator/ });
  expect(alert).toHaveFocus();
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent(operation);
  expect(action).toBeDisabled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])(
  'dismisses with %s and opens again with an empty field',
  async (control) => {
    const { dialog, field, type, modal, onDismiss } = await open();
    type(name);
    if (control === 'Escape') {
      fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
    } else if (control === 'Close dialog') {
      fireEvent.click(modal.findDismissButton().getElement());
    } else {
      fireEvent.click(within(dialog).getByRole('button', { name: control }));
    }
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(drop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open delete dialog' }));
    expect(await screen.findByRole('textbox', { name: label })).toHaveValue('');
  },
);
