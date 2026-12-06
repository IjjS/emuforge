import { ChangeTagsForResourceCommand, Route53Client } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { route53Client } from '../client';
import type { ZoneTag } from '../tags-api';
import { ManageTagsDialog } from './manage-tags-dialog';

const endpoint = 'http://127.0.0.1:8310';
const zoneId = 'Z0123456789ABCD';
const send =
  vi.fn<
    (
      this: Route53Client,
      command: ChangeTagsForResourceCommand,
      options: { abortSignal: AbortSignal },
    ) => Promise<unknown>
  >();
const original = [
  { key: 'env', value: 'test' },
  { key: 'team', value: 'platform' },
];
const emptyKey = { key: '', value: 'e' };

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

function open(tags: ZoneTag[] = original) {
  const onSaved = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open tags</button>
          {visible && (
            <ManageTagsDialog
              zoneId={zoneId}
              tags={tags}
              endpoint={endpoint}
              onSaved={() => {
                setVisible(false);
                onSaved();
              }}
              onDismiss={() => {
                setVisible(false);
                onDismiss();
              }}
            />
          )}
        </div>
      </AreaRootContext.Provider>
    );
  }

  render(<Area />);
  return { onSaved, onDismiss };
}

async function controls() {
  const dialog = within(await screen.findByRole('dialog', { name: 'Manage tags' }));
  return {
    dialog,
    keys: () => dialog.getAllByRole<HTMLInputElement>('textbox', { name: 'Key' }),
    values: () => dialog.getAllByRole<HTMLInputElement>('textbox', { name: 'Value - optional' }),
    remove: (index: number) => fireEvent.click(at(dialog.getAllByRole('button', { name: 'Remove' }), index)),
    add: dialog.getByRole('button', { name: 'Add tag' }),
    save: dialog.getByRole('button', { name: 'Save' }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    close: dialog.getByRole('button', { name: 'Close dialog' }),
  };
}

function at<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Missing control at index ${String(index)}.`);
  return item;
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function expectChange(input: Pick<ChangeTagsForResourceCommand['input'], 'AddTags' | 'RemoveTagKeys'>) {
  expect(send).toHaveBeenCalledOnce();
  const [command, options] = send.mock.calls[0] ?? [];
  expect(command).toBeInstanceOf(ChangeTagsForResourceCommand);
  expect(command?.input).toStrictEqual({
    ResourceType: 'hostedzone',
    ResourceId: zoneId,
    ...input,
  });
  expect(options?.abortSignal).toBeInstanceOf(AbortSignal);
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
}

it('opens with the two tags, limit, and Save and Cancel controls', async () => {
  open();
  const { dialog, keys, values, save, cancel } = await controls();
  expect(keys().map((field) => field.value)).toEqual(['env', 'team']);
  expect(values().map((field) => field.value)).toEqual(['test', 'platform']);
  expect(dialog.getByText('Up to 10 tags.')).toBeVisible();
  expect(save).toBeEnabled();
  expect(cancel).toBeEnabled();
});

it('can add the tenth tag and explains why another row is unavailable', async () => {
  open(Array.from({ length: 9 }, (_, i) => ({ key: String(i), value: '' })));
  const { dialog, keys, add } = await controls();
  expect(add).not.toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(add);
  expect(keys()).toHaveLength(10);
  expect(add).toHaveAttribute('aria-disabled', 'true');
  expect(dialog.getByText('Remove a tag before adding another.')).toBeVisible();
  fireEvent.click(add);
  expect(keys()).toHaveLength(10);
});

it('saves changed, removed and added tags together and leaves unchanged tags alone', async () => {
  const { onSaved } = open([...original, { key: 'keep', value: 'same' }]);
  const { keys, values, remove, add, save } = await controls();
  type(at(values(), 0), 'prod');
  remove(1);
  fireEvent.click(add);
  type(at(keys(), 2), 'new');
  type(at(values(), 2), 'value');
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expectChange({
    AddTags: [
      { Key: 'env', Value: 'prod' },
      { Key: 'new', Value: 'value' },
    ],
    RemoveTagKeys: ['team'],
  });
});

it.each([
  { action: 'add', input: { AddTags: [{ Key: 'new', Value: '' }] } },
  { action: 'remove', input: { RemoveTagKeys: ['env'] } },
  { action: 'rename', input: { AddTags: [{ Key: 'new', Value: 'test' }], RemoveTagKeys: ['env'] } },
])('sends only the diff for an isolated $action', async ({ action, input }) => {
  const { onSaved } = open();
  const { add, remove, keys, save } = await controls();
  if (action === 'add') {
    fireEvent.click(add);
    type(at(keys(), 2), 'new');
  } else if (action === 'remove') {
    remove(0);
  } else {
    type(at(keys(), 0), 'new');
  }
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expectChange(input);
});

it('closes on an unchanged Save without sending a change or reporting success', async () => {
  const { onDismiss, onSaved } = open();
  const { save } = await controls();
  fireEvent.click(save);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(onSaved).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('shows row errors and focuses the first failing field', async () => {
  open();
  const { keys, values, save } = await controls();
  type(at(values(), 0), 'v'.repeat(257));
  type(at(keys(), 1), '');
  fireEvent.click(save);
  expect(values()[0]).toHaveAccessibleDescription('A value can have up to 256 characters.');
  expect(keys()[1]).toHaveAccessibleDescription('Enter a key.');
  expect(values()[0]).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('saves other changes without sending the existing empty key', async () => {
  const { onSaved } = open([emptyKey, ...original]);
  const { values, save } = await controls();
  type(at(values(), 1), 'prod');
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expectChange({ AddTags: [{ Key: 'env', Value: 'prod' }] });
});

it('can remove a tag with an empty key', async () => {
  const { onSaved } = open([emptyKey, ...original]);
  const { remove, save } = await controls();
  remove(0);
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expectChange({ RemoveTagKeys: [''] });
});

it('blocks a change to the value of an existing empty key', async () => {
  open([emptyKey, ...original]);
  const { keys, values, save } = await controls();
  type(at(values(), 0), 'different');
  fireEvent.click(save);
  expect(keys()[0]).toHaveAccessibleDescription('Enter a key.');
  expect(keys()[0]).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('sends one request while Save is loading and reports success when it resolves', async () => {
  let resolve!: (answer: unknown) => void;
  send.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { onSaved } = open();
  const { values, save } = await controls();
  type(at(values(), 0), 'prod');
  fireEvent.click(save);
  const action = createWrapper()
    .findModal()
    ?.findFooter()
    ?.findAllButtons()
    .find((button) => button.getElement() === save);
  expect(action?.findLoadingIndicator()?.getElement()).toBeVisible();
  fireEvent.click(save);
  expectChange({ AddTags: [{ Key: 'env', Value: 'prod' }] });
  expect(onSaved).not.toHaveBeenCalled();
  await act(() => resolve({}));
  expect(onSaved).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('shows the refusal and preserves the edited tags', async () => {
  send.mockRejectedValueOnce({
    Code: 'InvalidInput',
    message: 'Unable to change the tags.',
    $metadata: { httpStatusCode: 400 },
  });
  const { onSaved } = open();
  const { dialog, keys, values, save } = await controls();
  type(at(values(), 0), 'prod');
  fireEvent.click(save);
  expect(await dialog.findByText('ChangeTagsForResource failed')).toBeVisible();
  expect(dialog.getByText('InvalidInput')).toBeVisible();
  expect(dialog.getByText('Unable to change the tags.', { exact: false })).toBeVisible();
  expect(keys().map((field) => field.value)).toEqual(['env', 'team']);
  expect(values().map((field) => field.value)).toEqual(['prod', 'platform']);
  expect(onSaved).not.toHaveBeenCalled();
  expectChange({ AddTags: [{ Key: 'env', Value: 'prod' }] });
});

it('disables Save and names the operation after a 501', async () => {
  send.mockRejectedValueOnce({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  open();
  const { dialog, values, save } = await controls();
  type(at(values(), 0), 'prod');
  fireEvent.click(save);
  expect(await dialog.findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog.getByText(/501 Not Implemented for ChangeTagsForResource/)).toBeVisible();
  expect(save).toBeDisabled();
  expectChange({ AddTags: [{ Key: 'env', Value: 'prod' }] });
});

it.each(['cancel', 'escape', 'close'] as const)('dismisses by %s and opens with the read tags again', async (via) => {
  const { onDismiss, onSaved } = open();
  const { values, cancel, close } = await controls();
  type(at(values(), 0), 'not saved');
  if (via === 'escape') fireEvent.keyDown(at(values(), 0), { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(via === 'close' ? close : cancel);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(onSaved).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open tags' }));
  expect((await controls()).values().map((field) => field.value)).toEqual(['test', 'platform']);
});
