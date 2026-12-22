import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { cloneElement, useRef, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { PageFlashContext } from '../../components/page-flash';
import { CreateFolderDialog } from './components/create-folder-dialog';
import { DeleteObjectsDialog } from './components/delete-objects-dialog';
import { ObjectChangeDialog } from './components/object-change-dialog';

const { create, remove, copy } = vi.hoisted(() => ({
  create: vi.fn(),
  remove: vi.fn(),
  copy: vi.fn(),
}));

vi.mock('./queries', () => ({
  useCreateFolder: () => create,
  useDeletionOperations: () => ({ deleteKeys: remove }),
  useDeleteVersioning: () => ({ value: { status: 'Disabled' } }),
  useObjectChanges: () => ({ copy, destinationExists: async () => false }),
}));

const endpoint = 'http://127.0.0.1:8310';
const bucket = 'example-bucket';
const message = 'The emulator refused the change.';
const noop = () => undefined;
const common = { endpoint, bucket, onClose: noop };
const selection = { keys: ['existing.txt'], folders: [] };
const objectProps = {
  ...common,
  connection: { engineOrigin: endpoint, result: undefined },
  head: { key: 'existing.txt', system: [], user: [] },
  onUnsupported: noop,
  onPropertiesSaved: noop,
};

function Area({ form, queries }: { form: ReactElement; queries: QueryClient }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <QueryClientProvider client={queries}>
      <AreaRootContext value={root}>
        <PageFlashContext value={{ show: noop, handOver: noop }}>
          <div ref={root}>{form}</div>
        </PageFlashContext>
      </AreaRootContext>
    </QueryClientProvider>
  );
}

beforeEach(() => vi.resetAllMocks());

it.each([
  {
    form: <CreateFolderDialog {...common} visible prefix="" />,
    field: 'Folder name',
    value: 'draft',
    button: 'Create folder',
    request: create,
    operation: 'PutObject',
    label: 'Creating the folder failed',
  },
  {
    form: <DeleteObjectsDialog {...common} selection={selection} visible />,
    field: /To confirm/,
    value: 'delete',
    button: 'Delete',
    request: remove,
    operation: 'DeleteObjects',
    label: 'Deleting failed',
  },
])(
  'announces each $operation failure with the existing draft',
  async ({ form, field, value, button, request, operation, label }) => {
    request.mockRejectedValue(new RequestError({ kind: 'other', operation, code: 'Refused', message }));
    const queries = new QueryClient();
    const view = render(<Area form={form} queries={queries} />);
    const dialog = within(await screen.findByRole('dialog'));
    const input = dialog.getByRole('textbox', { name: field });
    fireEvent.change(input, { target: { value } });
    const submit = dialog.getByRole('button', { name: button });
    for (const attempt of [1, 2]) {
      fireEvent.click(submit);
      const refusal = await dialog.findByRole('group', { name: new RegExp(`${label}.*${message}`) });
      expect(refusal).toHaveFocus();
      if (operation === 'DeleteObjects') expect(refusal).toHaveTextContent('Deleted 0 objects before the failure.');
      expect(request).toHaveBeenCalledTimes(attempt);
      input.focus();
      view.rerender(<Area form={cloneElement(form)} queries={queries} />);
      expect(input).toHaveFocus();
      expect(input).toHaveValue(value);
    }
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  },
);

it('announces conditional copy refusal while retaining focus on the replacement confirmation field', async () => {
  copy.mockRejectedValueOnce({ Code: 'PreconditionFailed', message, $metadata: { httpStatusCode: 412 } });
  copy.mockRejectedValue(new RequestError({ kind: 'other', operation: 'CopyObject', code: 'AccessDenied', message }));
  const queries = new QueryClient();
  const form = <ObjectChangeDialog {...objectProps} action="copy" />;
  const view = render(<Area form={form} queries={queries} />);
  const dialog = within(await screen.findByRole('dialog', { name: 'Copy object' }));
  const region = dialog.getByRole('status');
  expect(region).toBeEmptyDOMElement();
  expect(region.closest('[aria-hidden="true"], [inert]')).toBeNull();
  fireEvent.change(dialog.getByRole('textbox', { name: 'Destination key' }), { target: { value: 'destination.txt' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Copy object' }));
  const replacement = within(await screen.findByRole('dialog', { name: 'Replace existing object?' }));
  expect(replacement.getByRole('status')).toBe(region);
  expect(region).toHaveTextContent('Copy object failed');
  expect(region).toHaveTextContent('PreconditionFailed');
  expect(region).toHaveTextContent(message);
  const confirm = replacement.getByRole('textbox', { name: 'Enter destination key to confirm' });
  expect(confirm).toHaveFocus();
  const firstAnnouncement = [...region.childNodes];
  view.rerender(<Area form={cloneElement(form)} queries={queries} />);
  expect([...region.childNodes]).toEqual(firstAnnouncement);
  expect(confirm).toHaveFocus();

  fireEvent.change(confirm, { target: { value: 'destination.txt' } });
  const submit = replacement.getByRole('button', { name: 'Replace object' });
  for (const attempt of [2, 3]) {
    submit.focus();
    fireEvent.click(submit);
    const alert = await replacement.findByText(/AccessDenied/);
    expect(document.activeElement).toContainElement(alert);
    expect(document.activeElement).toHaveTextContent('Copy object failed');
    expect(document.activeElement).toHaveTextContent(message);
    expect(region).toBeEmptyDOMElement();
    expect(confirm).toHaveValue('destination.txt');
    expect(copy).toHaveBeenCalledTimes(attempt);
  }
});
