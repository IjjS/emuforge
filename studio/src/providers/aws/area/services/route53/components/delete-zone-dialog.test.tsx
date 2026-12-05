import { DeleteHostedZoneCommand, GetHostedZoneCommand, Route53Client } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { DeleteZoneDialog } from './delete-zone-dialog';

const id = 'Z0123456789ABCD';
const name = 'example.test.';
const connection = { result: undefined, engineOrigin: 'http://127.0.0.1:8310' };
const label = "To confirm, type the hosted zone's name.";
const gone = 'This hosted zone is no longer in the emulator.';
type Command = GetHostedZoneCommand | DeleteHostedZoneCommand;

const read = vi.fn<(input: GetHostedZoneCommand['input']) => Promise<unknown>>();
const remove = vi.fn<(input: DeleteHostedZoneCommand['input']) => Promise<unknown>>();

function zone(recordCount: number) {
  return { HostedZone: { Id: `/hostedzone/${id}`, Name: name, ResourceRecordSetCount: recordCount } };
}

function refusal(Code: string, httpStatusCode: number, message?: string) {
  return { Code, $metadata: { httpStatusCode }, message };
}

beforeEach(() => {
  read.mockReset().mockResolvedValue(zone(2));
  remove.mockReset().mockResolvedValue({});
  vi.spyOn(Route53Client.prototype as { send: (command: Command) => Promise<unknown> }, 'send').mockImplementation(
    (command) => (command instanceof GetHostedZoneCommand ? read(command.input) : remove(command.input)),
  );
});
afterEach(() => vi.restoreAllMocks());

function open() {
  const onDeleted = vi.fn();
  const onGone = vi.fn();
  const onDismiss = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open dialog</button>
          {visible && (
            <DeleteZoneDialog
              id={id}
              name={name}
              connection={connection}
              onDeleted={(name) => {
                onDeleted(name);
                setVisible(false);
              }}
              onGone={() => {
                onGone();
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
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Area />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onDeleted, onGone, onDismiss };
}

async function controls() {
  const element = await screen.findByRole('dialog', { name: 'Delete hosted zone?' });
  const dialog = within(element);
  const field = dialog.getByRole('textbox', { name: label });
  const action = dialog.getByRole('button', { name: 'Delete' });
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  const close = dialog.getByRole('button', { name: 'Close dialog' });
  return { field, action, cancel, close, dialog };
}

function type(field: HTMLElement, value = name) {
  fireEvent.change(field, { target: { value } });
}

async function confirm() {
  const control = await controls();
  type(control.field);
  await waitFor(() => expect(control.action).toBeEnabled());
  fireEvent.click(control.action);
  return control;
}

it('names the zone and ID and disables Delete until its opening read answers', async () => {
  read.mockReturnValueOnce(new Promise(() => undefined));
  open();
  const { action, field, dialog } = await controls();
  expect(dialog.getByText(/is removed from your local emulator/)).toHaveTextContent(
    'example.test. (Z0123456789ABCD) is removed from your local emulator. This cannot be undone.',
  );
  type(field);
  expect(action).toBeDisabled();
  expect(read).toHaveBeenCalledExactlyOnceWith({ Id: id });
});

it('enables Delete only for the exact name in a zone with its two own records', async () => {
  open();
  const { action, field, dialog } = await controls();
  type(field);
  await waitFor(() => expect(action).toBeEnabled());
  expect(dialog.queryByText(/besides its NS and SOA records/)).toBeNull();
  type(field, 'example.test');
  expect(action).toBeDisabled();
  type(field, 'Example.test.');
  expect(action).toBeDisabled();
  type(field);
  expect(action).toBeEnabled();
});

it.each([
  [5, '3 records'],
  [3, '1 record'],
] as const)('blocks deletion with %s records', async (count, excess) => {
  read.mockResolvedValueOnce(zone(count));
  open();
  const { action, field, dialog } = await controls();
  type(field);
  expect(
    await dialog.findByText(`This hosted zone holds ${excess} besides its NS and SOA records. Delete them first.`),
  ).toBeVisible();
  expect(action).toBeDisabled();
});

it('sends just one delete while the operation is pending and reports its success by name', async () => {
  let resolve!: (answer: unknown) => void;
  remove.mockReturnValueOnce(
    new Promise((settle) => {
      resolve = settle;
    }),
  );
  const { onDeleted } = open();
  const { action, field } = await confirm();
  const actionWrapper = createWrapper()
    .findModal()
    ?.findFooter()
    ?.findAllButtons()
    .find((button) => button.getElement() === action);
  expect(actionWrapper?.findLoadingIndicator()?.getElement()).toBeVisible();
  fireEvent.click(action);
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' });
  expect(remove).toHaveBeenCalledExactlyOnceWith({ Id: id });
  expect(onDeleted).not.toHaveBeenCalled();
  await act(() => resolve({}));
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith(name);
});

it('rereads a zone when the emulator refuses to delete a nonempty zone', async () => {
  read.mockResolvedValueOnce(zone(2)).mockResolvedValueOnce(zone(5));
  remove.mockRejectedValueOnce(refusal('HostedZoneNotEmpty', 400));
  const { onDeleted } = open();
  const { action, dialog } = await confirm();
  expect(
    await dialog.findByText('This hosted zone holds 3 records besides its NS and SOA records. Delete them first.'),
  ).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
  expect(action).toBeDisabled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it.each(['read', 'delete'])('reports a zone gone on dismissal after the %s finds it missing', async (step) => {
  const failure = refusal('NoSuchHostedZone', 404);
  if (step === 'read') read.mockRejectedValueOnce(failure);
  else remove.mockRejectedValueOnce(failure);
  const { onGone, onDismiss, onDeleted } = open();
  const { action, cancel, dialog } = step === 'read' ? await controls() : await confirm();
  expect(await dialog.findByText(gone, { exact: true })).toBeVisible();
  expect(action).toBeDisabled();
  expect(onGone).not.toHaveBeenCalled();
  fireEvent.click(cancel);
  expect(onGone).toHaveBeenCalledOnce();
  expect(onDismiss).not.toHaveBeenCalled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it('shows the read failure and allows retrying the read before deleting', async () => {
  read.mockRejectedValueOnce(refusal('InvalidInput', 400, 'Unable to read the zone.'));
  open();
  const { action, field, dialog } = await controls();
  type(field);
  await waitFor(() => {
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findContent()?.getElement()).toHaveTextContent('InvalidInput: Unable to read the zone.');
  });
  expect(action).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(action).toBeEnabled());
  expect(read).toHaveBeenCalledTimes(2);
});

it('keeps the dialog open with the entered text after another delete refusal', async () => {
  remove.mockRejectedValueOnce(refusal('InvalidInput', 400, 'Unable to delete the zone.'));
  const { onDeleted } = open();
  const { action, field } = await confirm();
  await waitFor(() => {
    const alert = createWrapper().findModal()?.findContent().findAlert();
    expect(alert?.findHeader()?.getElement()).toHaveTextContent('DeleteHostedZone failed');
    expect(alert?.findContent()?.getElement()).toHaveTextContent('InvalidInput: Unable to delete the zone.');
  });
  expect(field).toHaveValue(name);
  expect(action).toBeEnabled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it('reports DeleteHostedZone as unavailable after a 501', async () => {
  remove.mockRejectedValueOnce(refusal('NotImplemented', 501));
  const { onDeleted } = open();
  const { action, dialog } = await confirm();
  expect(await dialog.findByText('Not implemented by the emulator', { exact: true })).toBeVisible();
  expect(dialog.getByText(/501 Not Implemented for DeleteHostedZone/)).toBeVisible();
  expect(action).toBeDisabled();
  expect(onDeleted).not.toHaveBeenCalled();
});

it.each(['cancel', 'escape', 'close'] as const)(
  'dismisses by %s and opens with an empty field and a fresh read',
  async (via) => {
    const { onDismiss, onGone, onDeleted } = open();
    const { field, cancel, close } = await controls();
    type(field, 'entered text');
    if (via === 'escape') fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
    else fireEvent.click(via === 'close' ? close : cancel);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(onGone).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    const reopened = await controls();
    expect(reopened.field).toHaveValue('');
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  },
);
