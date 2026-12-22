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
  return waitFor(() => {
    const modal = createWrapper().findModal();
    if (modal === null) throw new Error('Confirmation dialog is missing');
    expect(modal.getElement()).toHaveRole('dialog');
    expect(modal.getElement()).toHaveAccessibleName('Delete stream orders?');
    const content = modal.findContent();
    const field = content.findFormField()?.findControl()?.findInput()?.findNativeInput().getElement();
    const action = modal
      .findFooter()
      ?.findAllButtons()
      .find((button) => button.getElement().textContent === 'Delete');
    if (field === undefined || action === undefined) throw new Error('Confirmation controls are missing');
    expect(action.getElement()).toHaveAccessibleName('Delete');
    return { modal, content, field, action: action.getElement() };
  });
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
  const { content, field, action } = await controls();
  expect(content.getElement()).toHaveTextContent(
    'The stream and its records are removed from your local emulator. This cannot be undone.',
  );
  expect(field).toHaveAccessibleName('To confirm, type delete.');
  const loading = content.findStatusIndicator()?.getElement();
  expect(loading).toHaveTextContent('Loading stream');
  expect(loading).toBeVisible();
  expect(read).toHaveBeenCalledExactlyOnceWith(engineOrigin, 'orders', expect.any(AbortSignal));
  type(field);
  expect(action).toBeDisabled();
  await act(() => resolve(found()));
  await waitFor(() => expect(action).toBeEnabled());
  expect(within(content.getElement()).queryByText(/This stream has .* consumers/)).not.toBeInTheDocument();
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
  const { modal, content, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  if (count > 0)
    expect(content.getElement()).toHaveTextContent('This stream has 2 consumers. They are removed with it.');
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
  const { content, field, action } = await controls();
  type(field);
  const retry = await waitFor(() => {
    const alert = content.findAlert();
    const button = alert?.findActionSlot()?.findButton();
    if (button == null) throw new Error('Retry button is missing');
    expect(button.getElement()).toHaveAccessibleName('Try again');
    return button;
  });
  expect(content.findAlert()?.getElement()).toHaveTextContent('ValidationException: Unknown argument');
  expect(action).toBeDisabled();
  retry.click();
  await waitFor(() => expect(action).toBeEnabled());
  expect(read).toHaveBeenCalledTimes(2);
  expect(remove).not.toHaveBeenCalled();
});

it('reports a missing stream and keeps Delete unavailable', async () => {
  read.mockResolvedValueOnce({ found: false });
  open();
  const { content, field, action } = await controls();
  type(field);
  await waitFor(() => {
    const status = content.findStatusIndicator()?.getElement();
    expect(status).toHaveTextContent('Stream not found');
    expect(status).toBeVisible();
  });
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
    const { content, field, action } = await controls();
    type(field);
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
    await waitFor(() => {
      const header = content.findAlert()?.findHeader()?.getElement();
      expect(header).toHaveTextContent('DeleteStream failed');
      expect(header).toBeVisible();
    });
    expect(content.findAlert()?.findContent().getElement()).toHaveTextContent(`${code}: The delete was refused.`);
    expect(screen.getByRole('group', { name: /DeleteStream failed.*The delete was refused/ })).toHaveFocus();
    expect(field).toHaveValue('delete');
    expect(action).toBeEnabled();
    expect(deleted).not.toHaveBeenCalled();
  },
);

it('keeps Delete unavailable after a 501 response', async () => {
  remove.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'DeleteStream' }));
  const deleted = open();
  const { content, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  fireEvent.click(action);
  await waitFor(() => {
    const header = content.findAlert()?.findHeader()?.getElement();
    expect(header).toHaveTextContent('Not implemented by the emulator');
    expect(header).toBeVisible();
  });
  expect(content.findAlert()?.findContent().getElement()).toHaveTextContent('501 Not Implemented for DeleteStream');
  expect(action).toBeDisabled();
  expect(field).toHaveValue('delete');
  expect(deleted).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])('dismisses by %s and reopens empty with a fresh read', async (method) => {
  const deleted = open();
  const { modal, field, action } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  if (method === 'Escape') fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else if (method === 'Cancel') {
    const cancel = modal
      .findFooter()
      ?.findAllButtons()
      .find((button) => button.getElement().textContent === 'Cancel');
    if (cancel === undefined) throw new Error('Cancel button is missing');
    expect(cancel.getElement()).toHaveAccessibleName('Cancel');
    cancel.click();
  } else modal.findDismissButton().click();
  expect(createWrapper().findModal()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open confirmation' }));
  const reopened = await controls();
  expect(reopened.field).toHaveValue('');
  expect(reopened.action).toBeDisabled();
  expect(read).toHaveBeenCalledTimes(2);
  expect(remove).not.toHaveBeenCalled();
  expect(deleted).not.toHaveBeenCalled();
});
