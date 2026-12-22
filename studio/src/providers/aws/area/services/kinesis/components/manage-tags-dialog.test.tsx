import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import type { Tag } from '../../../components/tags';
import { CONSUMER_OPERATIONS, tagConsumer, untagConsumer } from '../consumer-api';
import type { StreamTagsState } from '../stream-queries';
import { addStreamTags, removeStreamTags, UPDATE_OPERATIONS } from '../update-api';
import { ManageTagsDialog } from './manage-tags-dialog';

vi.mock('../update-api', async (load) => ({
  ...(await load<typeof import('../update-api')>()),
  addStreamTags: vi.fn(),
  removeStreamTags: vi.fn(),
}));

vi.mock('../consumer-api', async (load) => ({
  ...(await load<typeof import('../consumer-api')>()),
  tagConsumer: vi.fn(),
  untagConsumer: vi.fn(),
}));

const add = vi.mocked(addStreamTags);
const remove = vi.mocked(removeStreamTags);
const endpoint = 'http://127.0.0.1:8310';
const name = 'orders';
const title = 'Manage tags';
const consumerArn = 'arn:aws:kinesis:us-east-1:000000000000:stream/orders/consumer/app-1:1780000000';
const streamRequests = {
  removeTags: (at: string, keys: string[], signal: AbortSignal) => removeStreamTags(at, name, keys, signal),
  putTags: (at: string, changes: Record<string, string>, signal: AbortSignal) =>
    addStreamTags(at, name, changes, signal),
  operations: { remove: UPDATE_OPERATIONS.removeStreamTags, put: UPDATE_OPERATIONS.addStreamTags },
  savedMessage: `Tags of ${name} saved.`,
};
const consumerRequests = {
  removeTags: (at: string, keys: string[], signal: AbortSignal) => untagConsumer(at, consumerArn, keys, signal),
  putTags: (at: string, changes: Record<string, string>, signal: AbortSignal) =>
    tagConsumer(at, consumerArn, changes, signal),
  operations: { remove: CONSUMER_OPERATIONS.untagConsumer, put: CONSUMER_OPERATIONS.tagConsumer },
  savedMessage: 'Tags of consumer app-1 saved.',
};
const initial = [
  { key: 'a', value: '1' },
  { key: 'b', value: '2' },
];

beforeEach(() => {
  add.mockReset().mockResolvedValue(undefined);
  remove.mockReset().mockResolvedValue(undefined);
  vi.mocked(tagConsumer).mockReset().mockResolvedValue(undefined);
  vi.mocked(untagConsumer).mockReset().mockResolvedValue(undefined);
});

async function open(
  initialTags: Tag[] = initial,
  requests: Pick<
    Parameters<typeof ManageTagsDialog>[0],
    'removeTags' | 'putTags' | 'operations' | 'savedMessage'
  > = streamRequests,
) {
  const saved = vi.fn();
  const partial = vi.fn();
  function Area({ state }: { state: StreamTagsState }) {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <ManageTagsDialog
              endpoint={endpoint}
              {...requests}
              initialTags={initialTags}
              state={state}
              onSaved={saved}
              onPartialSave={partial}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }

  const view = render(<Area state={{ kind: 'ready', tags: initialTags }} />);
  const dialog = await screen.findByRole('dialog', { name: title });
  return {
    ...controls(dialog),
    saved,
    partial,
    read: (state: StreamTagsState) => view.rerender(<Area state={state} />),
  };
}

function controls(dialog: HTMLElement) {
  const editor = createWrapper(dialog).findAttributeEditor();
  if (editor === null) throw new Error('Missing tag rows');

  function field(row: number, column: number) {
    const input = editor?.findRow(row)?.findField(column)?.findControl()?.findInput()?.findNativeInput().getElement();
    if (input === undefined) throw new Error('Missing tag field');
    return input;
  }

  return {
    dialog,
    editor,
    field,
    save: within(dialog).getByRole('button', { name: 'Save' }),
    addRow: () => fireEvent.click(editor.findAddButton().getElement()),
    dropRow: (row: number) => {
      const button = editor.findRow(row)?.findRemoveButton()?.getElement();
      if (button === undefined) throw new Error('Missing tag removal control');
      fireEvent.click(button);
    },
    enter: (row: number, column: number, value: string) => fireEvent.change(field(row, column), { target: { value } }),
  };
}

it('shows the tags as read and leaves Save unavailable', async () => {
  const { editor, field, save } = await open();
  expect(editor.findRows()).toHaveLength(2);
  expect(field(1, 1)).toHaveValue('a');
  expect(field(1, 2)).toHaveValue('1');
  expect(field(2, 1)).toHaveValue('b');
  expect(field(2, 2)).toHaveValue('2');
  expect(save).toBeDisabled();
});

it('starts with no rows when there are no tags and allows adding one', async () => {
  const { addRow, editor, field } = await open([]);
  expect(editor.findRows()).toHaveLength(0);
  addRow();
  expect(editor.findRows()).toHaveLength(1);
  expect(field(1, 1)).toHaveValue('');
});

it('shows an empty-key tag outside the editable rows', async () => {
  const { editor, dialog } = await open([{ key: '', value: 'from outside' }]);
  expect(dialog).toHaveTextContent('This tag has an empty key, which the emulator cannot be asked to remove.');
  expect(dialog).toHaveTextContent('from outside');
  expect(editor.findRows()).toHaveLength(0);
  expect(within(dialog).queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
});

it.each([
  { key: '', value: '', column: 1, message: 'Enter a key of 1 to 128 characters.' },
  { key: 'aws:owner', value: '', column: 1, message: 'A tag key cannot start with aws:.' },
  { key: 'x'.repeat(129), value: '', column: 1, message: 'Enter a key of 1 to 128 characters.' },
  { key: 'size', value: 'x'.repeat(257), column: 2, message: 'Enter a value of up to 256 characters.' },
  { key: 'a', value: '1', column: 1, message: 'Enter a unique tag key.' },
])('shows the row error on Save: $message', async ({ key, value, column, message }) => {
  const { editor, addRow, enter, save } = await open();
  addRow();
  enter(3, 1, key);
  enter(3, 2, value);
  fireEvent.click(save);
  await waitFor(() =>
    expect(editor.findRow(3)?.findField(column)?.findError()?.getElement()).toHaveTextContent(message),
  );
  expect(add).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it('leaves an unchanged legacy key alone when saving another row', async () => {
  const { save, enter, saved } = await open([{ key: 'x'.repeat(129), value: 'legacy' }, ...initial]);
  enter(2, 2, 'new');
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of orders saved.'));
  expect(add).toHaveBeenCalledExactlyOnceWith(endpoint, name, { a: 'new' }, expect.any(AbortSignal));
  expect(remove).not.toHaveBeenCalled();
});

it('removes before adding changed values and reports success after both replies', async () => {
  let resolve!: () => void;
  const reply = new Promise<void>((settle) => {
    resolve = settle;
  });
  remove.mockReturnValueOnce(reply);
  const { enter, dropRow, save, saved } = await open();
  enter(1, 2, 'new');
  dropRow(2);
  fireEvent.click(save);
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, name, ['b'], expect.any(AbortSignal));
  expect(add).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  await act(async () => resolve());
  expect(add).toHaveBeenCalledExactlyOnceWith(endpoint, name, { a: 'new' }, expect.any(AbortSignal));
  expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of orders saved.');
});

it('sends an addition alone for one new row', async () => {
  const { addRow, enter, save, saved } = await open();
  addRow();
  enter(3, 1, 'new');
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of orders saved.'));
  expect(add).toHaveBeenCalledExactlyOnceWith(endpoint, name, { new: '' }, expect.any(AbortSignal));
  expect(remove).not.toHaveBeenCalled();
});

it('sends a removal alone for one removed row', async () => {
  const { dropRow, save, saved } = await open();
  dropRow(2);
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of orders saved.'));
  expect(remove).toHaveBeenCalledExactlyOnceWith(endpoint, name, ['b'], expect.any(AbortSignal));
  expect(add).not.toHaveBeenCalled();
});

it('keeps the edited rows and sends no addition if removal is refused', async () => {
  const operation = UPDATE_OPERATIONS.removeStreamTags;
  const code = 'ResourceInUseException';
  const message = 'The tags could not be removed.';
  remove.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
  const { editor, field, enter, dropRow, save, saved, partial } = await open();
  enter(1, 2, 'new');
  dropRow(2);
  fireEvent.click(save);
  await waitFor(() => {
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findHeader()?.getElement().textContent).toBe(`${operation} failed`);
    expect(alert?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`);
  });
  expect(editor.findRows()).toHaveLength(1);
  expect(field(1, 2)).toHaveValue('new');
  expect(add).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  expect(partial).not.toHaveBeenCalled();
});

it('reports a partial save and retries the addition against the tags read again', async () => {
  const operation = UPDATE_OPERATIONS.addStreamTags;
  const code = 'LimitExceededException';
  const message = 'The tag limit was reached.';
  add.mockRejectedValueOnce(new RequestError({ kind: 'other', operation, code, message }));
  const { editor, field, enter, dropRow, save, saved, partial, read } = await open();
  enter(1, 2, 'new');
  dropRow(2);
  fireEvent.click(save);
  const result = `The removals were saved. The added and changed tags were not: ${operation}: ${code}: ${message}`;
  await waitFor(() =>
    expect(createWrapper().findModal()?.findContent().findAlert()?.findContent().getElement().textContent).toBe(result),
  );
  expect(partial).toHaveBeenCalledExactlyOnceWith(result);
  expect(screen.getByRole('group', { name: result })).toHaveFocus();
  expect(saved).not.toHaveBeenCalled();
  expect(editor.findRows()).toHaveLength(1);
  expect(field(1, 2)).toHaveValue('new');

  field(1, 2).focus();
  read({ kind: 'ready', tags: [{ key: 'a', value: '1' }] });
  expect(field(1, 2)).toHaveFocus();
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of orders saved.'));
  expect(remove).toHaveBeenCalledOnce();
  expect(add).toHaveBeenCalledTimes(2);
  expect(add).toHaveBeenLastCalledWith(endpoint, name, { a: 'new' }, expect.any(AbortSignal));
});

it.each([
  { operation: UPDATE_OPERATIONS.removeStreamTags, request: remove },
  { operation: UPDATE_OPERATIONS.addStreamTags, request: add },
])('shows $operation answering 501 and leaves Save unavailable', async ({ operation, request }) => {
  request.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { enter, dropRow, save, saved } = await open();
  enter(1, 2, 'new');
  dropRow(2);
  fireEvent.click(save);
  await waitFor(() => {
    const alert = createWrapper()
      .findModal()
      ?.findContent()
      .findAllAlerts()
      .find((alert) => alert.findHeader()?.getElement().textContent === 'Not implemented by the emulator');
    expect(alert?.findContent().getElement()).toHaveTextContent(operation);
  });
  expect(save).toBeDisabled();
  expect(saved).not.toHaveBeenCalled();
});

it.each(['Cancel', 'Escape', 'Close dialog'])(
  '%s closes without saving and reopening restores the tags',
  async (via) => {
    const { dialog, enter } = await open();
    enter(1, 2, 'new');
    if (via === 'Escape') {
      fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Cancel' }), {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
      });
    } else fireEvent.click(within(dialog).getByRole('button', { name: via }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const reopened = controls(await screen.findByRole('dialog', { name: title }));
    expect(reopened.field(1, 2)).toHaveValue('1');
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  },
);

it('saves through the consumer requests and uses the caller’s saved message', async () => {
  const { enter, dropRow, save, saved } = await open(initial, consumerRequests);
  enter(1, 2, 'changed');
  dropRow(2);
  fireEvent.click(save);
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith('Tags of consumer app-1 saved.'));
  expect(untagConsumer).toHaveBeenCalledExactlyOnceWith(endpoint, consumerArn, ['b'], expect.any(AbortSignal));
  expect(tagConsumer).toHaveBeenCalledExactlyOnceWith(endpoint, consumerArn, { a: 'changed' }, expect.any(AbortSignal));
});

it.each(['remove', 'put'] as const)('shows the consumer operation when its %s request is refused', async (change) => {
  const operation = consumerRequests.operations[change];
  const request = change === 'remove' ? untagConsumer : tagConsumer;
  vi.mocked(request).mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation }));
  const { dialog, enter, dropRow, save, saved } = await open(initial, consumerRequests);
  if (change === 'remove') dropRow(2);
  else enter(1, 2, 'changed');
  fireEvent.click(save);
  expect(await within(dialog).findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog).toHaveTextContent(operation);
  expect(saved).not.toHaveBeenCalled();
});
