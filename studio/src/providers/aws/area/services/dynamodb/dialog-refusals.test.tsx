import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { PageFlashContext } from '../../components/page-flash';
import { getItem, putItem, type Table } from './api';
import { useItemEditor } from './components/item-editor';

vi.mock('./api', { spy: true });

const endpoint = 'http://127.0.0.1:8537';
const table: Table = {
  name: 'orders',
  partitionKey: { name: 'id', type: 'S' },
  indexes: [],
  capacity: { mode: 'on-demand' },
  stream: { enabled: false },
};
const row = { id: { S: 'order-1' } };
const draft = JSON.stringify({ ...row, note: { S: 'draft' } });
const editAction = 'Edit item with partition key id = "order-1"';
const condition = new RequestError({
  kind: 'other',
  operation: 'PutItem',
  code: 'ConditionalCheckFailedException',
  message: 'The condition failed.',
});

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext>
  );
}

function Editor() {
  const editor = useItemEditor(table, endpoint);
  return (
    <>
      <button type="button" onClick={({ currentTarget }) => editor.create(() => currentTarget.focus())}>
        Create item
      </button>
      <a
        href="#item"
        aria-label={editAction}
        onClick={(event) => {
          event.preventDefault();
          const opener = event.currentTarget;
          editor.open(row, () => opener.focus());
        }}
      >
        order-1
      </a>
      {editor.dialog}
    </>
  );
}

it.each([
  {
    action: 'Create item',
    role: 'button',
    dialogName: 'Create item in orders',
    failure: condition,
    announcement:
      'Creating the item failed An item with this key is already in orders. Open it to change it. ConditionalCheckFailedException: The condition failed.',
  },
  {
    action: editAction,
    role: 'link',
    dialogName: 'Edit item with partition key id = "order-1" in orders',
    failure: condition,
    announcement:
      'Saving the item failed This item is no longer in orders. It may have been deleted. ConditionalCheckFailedException: The condition failed.',
  },
  {
    action: 'Create item',
    role: 'button',
    dialogName: 'Create item in orders',
    failure: new RequestError({ kind: 'not-implemented', operation: 'PutItem' }),
    announcement: 'Not implemented by the emulator The emulator answered 501 Not Implemented for PutItem.',
  },
])('announces the displayed refusal for $action with $announcement', async (testCase) => {
  const { action, role, dialogName, failure, announcement } = testCase;
  vi.resetAllMocks();
  vi.mocked(getItem).mockResolvedValue(row);
  vi.mocked(putItem).mockRejectedValue(failure);
  const client = new QueryClient();
  const flash = { show: vi.fn(), handOver: vi.fn() };
  const tree = () => (
    <QueryClientProvider client={client}>
      <PageFlashContext value={flash}>
        <Area>
          <Editor />
        </Area>
      </PageFlashContext>
    </QueryClientProvider>
  );
  const { rerender } = render(tree());
  fireEvent.click(screen.getByRole(role, { name: action }));
  const dialog = await screen.findByRole('dialog', { name: dialogName });
  const controls = within(dialog);
  const editor = createWrapper(document.body).findModal()?.findContent().findTextarea();
  if (editor === undefined || editor === null) throw new Error('Missing item editor');
  const input = editor.findNativeTextarea().getElement();

  fireEvent.change(input, { target: { value: 'invalid JSON' } });
  fireEvent.click(controls.getByRole('button', { name: 'Save' }));
  expect(
    createWrapper(document.body).findModal()?.findContent().findFormField()?.findError()?.getElement(),
  ).toBeVisible();
  expect(putItem).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: draft } });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(controls.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(putItem).toHaveBeenCalledTimes(attempt);
      expect(controls.getByRole('group', { name: announcement })).toHaveFocus();
    });
    expect(input).toHaveValue(draft);
    expect(controls.queryByRole('alert')).not.toBeInTheDocument();
    input.focus();
    rerender(tree());
    expect(input).toHaveFocus();
  }
  expect(flash.show).not.toHaveBeenCalled();
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  const discard = await screen.findByRole('dialog', { name: 'Discard what you entered?' });
  fireEvent.click(within(discard).getByRole('button', { name: 'Discard' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
