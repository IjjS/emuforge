import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { deleteStream, readStream, type StreamRead } from '../streams-api';
import { DeleteStreamDialog } from './delete-stream-dialog';

vi.mock('../streams-api', async (load) => ({
  ...(await load<typeof import('../streams-api')>()),
  deleteStream: vi.fn(),
  readStream: vi.fn(),
}));

const read = vi.mocked(readStream);
const remove = vi.mocked(deleteStream);
const engineOrigin = 'http://127.0.0.1:8308';
const connection = { engineOrigin, result: undefined };

function found(consumerCount = 0): StreamRead {
  return {
    found: true,
    stream: {
      name: 'orders',
      arn: undefined,
      status: 'ACTIVE',
      mode: undefined,
      createdAt: undefined,
      consumerCount,
      encryptionType: undefined,
      keyId: undefined,
      maxRecordSizeInKiB: undefined,
      openShardCount: undefined,
      retentionHours: undefined,
      shardLevelMetrics: undefined,
    },
  };
}

beforeEach(() => {
  read.mockReset().mockResolvedValue(found());
  remove.mockReset().mockResolvedValue(undefined);
});

function open() {
  const deleted = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open confirmation</button>
          {visible && (
            <DeleteStreamDialog
              name="orders"
              connection={connection}
              onDeleted={deleted}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Area />
    </QueryClientProvider>,
  );
  return deleted;
}

async function controls() {
  const dialog = await screen.findByRole('dialog', { name: 'Delete stream orders?' });
  const modal = createWrapper().findModal();
  const field = modal?.findContent().findFormField()?.findControl()?.findInput()?.findNativeInput().getElement();
  if (modal == null || field === undefined) throw new Error('Confirmation controls are missing');
  const action = within(dialog).getByRole('button', { name: 'Delete' });
  return { modal, dialog, field, action };
}

function type(field: HTMLElement, value = 'delete') {
  fireEvent.change(field, { target: { value } });
}

it('reads the stream once on open and waits for its summary and the exact word delete', async () => {
  let resolve!: (value: StreamRead) => void;
  read.mockReturnValueOnce(
    new Promise((settle) => {
      resolve = settle;
    }),
  );
  open();
  const { dialog, field, action } = await controls();
  expect(dialog).toHaveTextContent(
    'The stream and its records are removed from your local emulator. This cannot be undone.',
  );
  expect(field).toHaveAccessibleName('To confirm, type delete.');
  expect(within(dialog).getByText('Loading stream')).toBeVisible();
  expect(read).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', expect.any(AbortSignal));
  type(field);
  expect(action).toBeDisabled();
  await act(() => resolve(found()));
  await waitFor(() => expect(action).toBeEnabled());
  expect(within(dialog).queryByText(/This stream has .* consumers/)).not.toBeInTheDocument();
  for (const text of ['another word', 'Delete']) {
    type(field, text);
    expect(action).toBeDisabled();
  }
  type(field);
  expect(action).toBeEnabled();
  expect(remove).not.toHaveBeenCalled();
});

it.each([0, 2])('deletes once with the correct consumer flag (%s consumers) and reports success', async (count) => {
  read.mockResolvedValueOnce(found(count));
  let resolve!: () => void;
  remove.mockReturnValueOnce(
    new Promise<void>((settle) => {
      resolve = settle;
    }),
  );
  const deleted = open();
  const { modal, dialog, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  if (count > 0) expect(dialog).toHaveTextContent('This stream has 2 consumers. They are removed with it.');
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', count > 0, expect.any(AbortSignal));
  expect(action).toBeDisabled();
  expect(
    modal
      .findFooter()
      ?.findAllButtons()
      .some((button) => button.findLoadingIndicator() !== null),
  ).toBe(true);
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  fireEvent.click(action);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(deleted).not.toHaveBeenCalled();
  await act(() => resolve());
  expect(deleted).toHaveBeenCalledExactlyOnceWith('orders');
});

it('keeps Delete unavailable after a read refusal and enables it after Try again succeeds', async () => {
  read.mockRejectedValueOnce(
    new RequestError({
      kind: 'other',
      operation: 'DescribeStreamSummary',
      code: 'ValidationException',
      message: 'Unknown argument',
    }),
  );
  open();
  const { dialog, field, action } = await controls();
  type(field);
  const retry = await within(dialog).findByRole('button', { name: 'Try again' });
  expect(dialog).toHaveTextContent('ValidationException: Unknown argument');
  expect(action).toBeDisabled();
  fireEvent.click(retry);
  await waitFor(() => expect(action).toBeEnabled());
  expect(read).toHaveBeenCalledTimes(2);
  expect(remove).not.toHaveBeenCalled();
});

it('reports a missing stream and keeps Delete unavailable', async () => {
  read.mockResolvedValueOnce({ found: false });
  open();
  const { dialog, field, action } = await controls();
  type(field);
  expect(await within(dialog).findByText('Stream not found')).toBeVisible();
  expect(action).toBeDisabled();
  expect(remove).not.toHaveBeenCalled();
});

it.each(['ResourceInUseException', 'ResourceNotFoundException', 'ValidationException'])(
  'keeps the dialog and typed confirmation after %s',
  async (code) => {
    remove.mockRejectedValueOnce(
      new RequestError({
        kind: 'other',
        operation: 'DeleteStream',
        code,
        message: 'The delete was refused.',
      }),
    );
    const deleted = open();
    const { dialog, field, action } = await controls();
    type(field);
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
    expect(await within(dialog).findByText('DeleteStream failed')).toBeVisible();
    expect(dialog).toHaveTextContent(`${code}: The delete was refused.`);
    expect(field).toHaveValue('delete');
    expect(action).toBeEnabled();
    expect(deleted).not.toHaveBeenCalled();
  },
);

it('keeps Delete unavailable after a 501 response', async () => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DeleteStream' }));
  const deleted = open();
  const { dialog, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  fireEvent.click(action);
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog).toHaveTextContent('501 Not Implemented for DeleteStream');
  expect(action).toBeDisabled();
  expect(field).toHaveValue('delete');
  expect(deleted).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])('dismisses by %s and reopens empty with a fresh read', async (method) => {
  const deleted = open();
  const { modal, dialog, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  if (method === 'Escape') fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else if (method === 'Cancel') fireEvent.click(within(dialog).getByRole('button', { name: method }));
  else modal.findDismissButton().click();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open confirmation' }));
  const reopened = await controls();
  expect(reopened.field).toHaveValue('');
  expect(reopened.action).toBeDisabled();
  expect(read).toHaveBeenCalledTimes(2);
  expect(remove).not.toHaveBeenCalled();
  expect(deleted).not.toHaveBeenCalled();
});
