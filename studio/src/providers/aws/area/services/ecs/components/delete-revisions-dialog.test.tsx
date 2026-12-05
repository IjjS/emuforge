import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import * as api from '../definition-change-api';
import { DeleteRevisionsDialog } from './delete-revisions-dialog';

vi.mock('../definition-change-api', () => ({ deregisterRevision: vi.fn(), deleteRevisions: vi.fn() }));

const ENGINE = 'http://127.0.0.1:8311';

beforeEach(() => {
  vi.resetAllMocks();
});

async function open(values = ['web:3']) {
  const onDeleted = vi.fn();
  const onFailed = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [revisions, setRevisions] = useState<readonly string[] | undefined>(values);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <DeleteRevisionsDialog
            revisions={revisions}
            connection={{ result: undefined, engineOrigin: ENGINE }}
            onDeleted={onDeleted}
            onFailed={onFailed}
            onDismiss={() => {
              setRevisions(undefined);
              onDismiss();
            }}
          />
        </AreaRootContext>
      </div>
    );
  }

  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  const dialog = await screen.findByRole('dialog');
  const modal = createWrapper(document.body).findModal();
  const field = modal?.findContent().findInput()?.findNativeInput().getElement();
  if (!modal || !field) throw new Error('Expected the dialog and its confirmation field');
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  const confirm = within(dialog).getByRole('button', { name: 'Delete' });
  return { dialog, field, modal, cancel, confirm, onDeleted, onFailed, onDismiss };
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

it('asks to delete one revision and requires the exact word delete', async () => {
  const { dialog, modal, field, confirm } = await open();
  expect(dialog).toHaveAccessibleName('Delete revision web:3?');
  expect(modal.findContent().getElement()).toHaveTextContent(
    'The revision is marked for deletion in the local emulator: it leaves every list, and its revision page still shows it as Delete in progress. This cannot be undone.',
  );
  expect(field).toHaveAccessibleName('To confirm, type “delete” in the field.');
  expect(confirm).toBeDisabled();
  for (const value of ['delet', 'Delete', ' delete', 'delete ']) {
    type(field, value);
    expect(confirm).toBeDisabled();
  }
  type(field, 'delete');
  expect(confirm).toBeEnabled();
});

it('names the count and lists both selected revisions', async () => {
  const { dialog, modal } = await open(['web:3', 'web:2']);
  expect(dialog).toHaveAccessibleName('Delete 2 revisions?');
  expect(modal.findContent().getElement()).toHaveTextContent(
    'The revisions are marked for deletion in the local emulator: they leave every list, and their revision pages still show them as Delete in progress. This cannot be undone.',
  );
  expect(
    within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['web:3', 'web:2']);
});

it('sends one batch, blocks dismissal while pending and reports the whole outcome once', async () => {
  let answer: (outcome: api.DeleteOutcome) => void = () => {};
  vi.mocked(api.deleteRevisions).mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const values = ['web:3', 'web:2'];
  const { dialog, field, modal, cancel, confirm, onDeleted, onDismiss, onFailed } = await open(values);
  type(field, 'delete');
  fireEvent.click(confirm);

  expect(api.deleteRevisions).toHaveBeenCalledExactlyOnceWith(ENGINE, values, expect.any(AbortSignal));
  expect(cancel).toBeDisabled();
  expect(confirm).toBeDisabled();
  fireEvent.click(cancel);
  fireEvent.click(confirm);
  fireEvent.click(modal.findDismissButton().getElement());
  fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  expect(dialog).toBeVisible();
  expect(onDismiss).not.toHaveBeenCalled();

  const outcome = { deleted: ['web:3'], failures: [{ value: 'web:2', reason: 'Still active.' }] };
  answer(outcome);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(outcome);
  expect(onFailed).not.toHaveBeenCalled();
  expect(api.deleteRevisions).toHaveBeenCalledOnce();
});

it('closes and reports a refused delete request once', async () => {
  const refusal = new RequestError({ kind: 'other', operation: 'DeleteTaskDefinitions', code: 'ClientException' });
  vi.mocked(api.deleteRevisions).mockRejectedValue(refusal);
  const { field, confirm, onDeleted, onFailed } = await open();
  type(field, 'delete');
  fireEvent.click(confirm);

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  expect(onFailed).toHaveBeenCalledExactlyOnceWith(refusal.failure);
  expect(onDeleted).not.toHaveBeenCalled();
});

it('cancels without sending the request even with the word typed', async () => {
  const { field, cancel, onDismiss, onDeleted, onFailed } = await open();
  type(field, 'delete');
  fireEvent.click(cancel);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(onDeleted).not.toHaveBeenCalled();
  expect(onFailed).not.toHaveBeenCalled();
  expect(api.deleteRevisions).not.toHaveBeenCalled();
});
