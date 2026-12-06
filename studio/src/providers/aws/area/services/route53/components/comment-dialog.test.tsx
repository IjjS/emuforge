import { Route53Client, UpdateHostedZoneCommentCommand } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { route53Client } from '../client';
import { CommentDialog } from './comment-dialog';

const endpoint = 'http://127.0.0.1:8310';
const zoneId = 'Z0123456789ABCD';
const send =
  vi.fn<
    (
      this: Route53Client,
      command: UpdateHostedZoneCommentCommand,
      options: { abortSignal: AbortSignal },
    ) => Promise<unknown>
  >();

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  vi.spyOn(
    Route53Client.prototype as { send: (...args: Parameters<typeof send>) => ReturnType<typeof send> },
    'send',
  ).mockImplementation(send);
});
afterEach(() => vi.restoreAllMocks());

function open(comment: string | undefined) {
  const onSaved = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          {visible && (
            <CommentDialog
              zoneId={zoneId}
              comment={comment}
              endpoint={endpoint}
              onSaved={() => {
                onSaved();
                setVisible(false);
              }}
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

  render(<Area />);
  return { onSaved, onDismiss };
}

async function controls() {
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit comment' }));
  return {
    dialog,
    comment: dialog.getByRole('textbox', { name: 'Comment' }),
    save: dialog.getByRole('button', { name: 'Save' }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    close: dialog.getByRole('button', { name: 'Close dialog' }),
  };
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

function expectUpdate(input: UpdateHostedZoneCommentCommand['input']) {
  expect(send).toHaveBeenCalledOnce();
  const [command, options] = send.mock.calls[0] ?? [];
  expect(command).toBeInstanceOf(UpdateHostedZoneCommentCommand);
  expect(command?.input).toStrictEqual(input);
  expect(options?.abortSignal).toBeInstanceOf(AbortSignal);
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
}

it.each([
  { initial: 'old', expected: 'old' },
  { initial: undefined, expected: '' },
])('opens with the read comment and its limit ($expected)', async ({ initial, expected }) => {
  open(initial);
  const { comment, save, cancel } = await controls();
  expect(comment).toHaveValue(expected);
  expect(comment).toHaveAccessibleDescription('Up to 256 characters.');
  expect(save).toBeEnabled();
  expect(cancel).toBeEnabled();
});

it('shows a field error at 257 characters and submits at 256', async () => {
  const { onSaved } = open('old');
  const { comment, save } = await controls();
  type(comment, 'a'.repeat(257));
  fireEvent.click(save);
  expect(comment).toHaveAccessibleDescription(/The comment is longer than 256 characters\./);
  expect(send).not.toHaveBeenCalled();

  const valid = 'a'.repeat(256);
  type(comment, valid);
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expectUpdate({ Id: zoneId, Comment: valid });
});

it.each([
  ['new', { Id: zoneId, Comment: 'new' }],
  ['', { Id: zoneId }],
])('sends %j only once and reports success when the save resolves', async (text, input) => {
  let resolve!: (answer: unknown) => void;
  send.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { onSaved } = open('old');
  const { comment, save } = await controls();
  type(comment, text);
  fireEvent.click(save);
  const action = createWrapper()
    .findModal()
    ?.findFooter()
    ?.findAllButtons()
    .find((button) => button.getElement() === save);
  expect(action?.findLoadingIndicator()?.getElement()).toBeVisible();
  fireEvent.click(save);
  expectUpdate(input);
  expect(onSaved).not.toHaveBeenCalled();
  await act(() => resolve({}));
  expect(onSaved).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([
  ['InvalidInput', 'Unable to update the comment.', 400],
  ['NoSuchHostedZone', 'The zone is missing.', 404],
])('shows the %s refusal and keeps the comment', async (code, message, httpStatusCode) => {
  send.mockRejectedValueOnce({ Code: code, message, $metadata: { httpStatusCode } });
  const { onSaved } = open('old');
  const { dialog, comment, save } = await controls();
  type(comment, 'new');
  fireEvent.click(save);
  expect(await dialog.findByText('UpdateHostedZoneComment failed')).toBeVisible();
  expect(dialog.getByText(code)).toBeVisible();
  expect(dialog.getByText(message, { exact: false })).toBeVisible();
  expect(comment).toHaveValue('new');
  expect(onSaved).not.toHaveBeenCalled();
  expectUpdate({ Id: zoneId, Comment: 'new' });
});

it('disables Save and names the operation after a 501', async () => {
  send.mockRejectedValueOnce({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  open('old');
  const { dialog, save } = await controls();
  fireEvent.click(save);
  expect(await dialog.findByText('Not implemented by the emulator')).toBeVisible();
  expect(dialog.getByText(/501 Not Implemented for UpdateHostedZoneComment/)).toBeVisible();
  expect(save).toBeDisabled();
  expectUpdate({ Id: zoneId, Comment: 'old' });
});

it.each(['cancel', 'escape', 'close'] as const)('dismisses by %s without saving', async (via) => {
  const { onDismiss } = open('old');
  const { comment, cancel, close } = await controls();
  type(comment, 'not saved');
  if (via === 'escape') fireEvent.keyDown(comment, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(via === 'close' ? close : cancel);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onDismiss).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
});
