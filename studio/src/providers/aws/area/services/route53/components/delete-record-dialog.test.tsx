import { ChangeResourceRecordSetsCommand, Route53Client } from '@aws-sdk/client-route-53';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { route53Client } from '../client';
import { CHANGE_RECORDS } from '../record-changes-api';
import type { RecordRow } from '../records-api';
import { DeleteRecordDialog } from './delete-record-dialog';

const endpoint = 'http://127.0.0.1:8322';
const zoneId = 'Z0123456789ABCD';
const row: RecordRow = {
  name: 'www.example.test.',
  type: 'A',
  ttl: 60,
  values: ['192.0.2.1'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: undefined,
  set: { Name: 'www.example.test.', Type: 'A', TTL: 60, ResourceRecords: [{ Value: '192.0.2.1' }] },
};
const weighted: RecordRow = {
  ...row,
  routing: { kind: 'Weighted', identifier: 'blue', value: '0' },
  healthCheckId: 'check-1',
  set: { ...row.set, SetIdentifier: 'blue', Weight: 0, HealthCheckId: 'check-1' },
};

const sdk = Route53Client.prototype as {
  send: (command: ChangeResourceRecordSetsCommand, options: { abortSignal: AbortSignal }) => Promise<unknown>;
};

function mockSend() {
  return vi.spyOn(sdk, 'send').mockResolvedValue({});
}

let send: ReturnType<typeof mockSend>;
beforeEach(() => {
  send = mockSend();
});
afterEach(() => vi.restoreAllMocks());

function open(record = row) {
  const onChanged = vi.fn();
  const onDismiss = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          {visible && (
            <DeleteRecordDialog
              endpoint={endpoint}
              zoneId={zoneId}
              row={record}
              onChanged={(name, type) => {
                onChanged(name, type);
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
  return { onChanged, onDismiss };
}

async function controls() {
  const dialog = within(await screen.findByRole('dialog', { name: 'Delete record?' }));
  return {
    dialog,
    field: dialog.getByRole('textbox', { name: 'To confirm, type “delete” in the field.' }),
    submit: dialog.getByRole('button', { name: 'Delete' }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    close: dialog.getByRole('button', { name: 'Close dialog' }),
  };
}

function type(field: HTMLElement, value = 'delete') {
  fireEvent.change(field, { target: { value } });
}

it('names the record being removed and requires the exact confirmation word', async () => {
  open();
  const { dialog, field, submit } = await controls();
  expect(dialog.getByText(/is removed from this hosted zone/)).toHaveTextContent(
    'www.example.test. A is removed from this hosted zone in your local emulator. This cannot be undone.',
  );
  expect(submit).toBeDisabled();
  type(field, 'Delete');
  expect(submit).toBeDisabled();
  type(field);
  expect(submit).toBeEnabled();
});

it('names the routed record identifier and sends the original set once while confirmation is pending', async () => {
  let finish: () => void = () => undefined;
  send.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({});
    }),
  );
  const { onChanged, onDismiss } = open(weighted);
  const { dialog, field, submit, cancel, close } = await controls();
  expect(dialog.getByText(/is removed from this hosted zone/)).toHaveTextContent(
    'www.example.test. A (blue) is removed from this hosted zone in your local emulator. This cannot be undone.',
  );
  type(field);
  fireEvent.click(submit);
  expect(submit).toBeDisabled();
  expect(cancel).toBeDisabled();
  fireEvent.click(submit);
  fireEvent.click(cancel);
  fireEvent.click(close);
  fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: { Changes: [{ Action: 'DELETE', ResourceRecordSet: weighted.set }] },
  });
  expect(command?.input.ChangeBatch?.Changes?.[0]?.ResourceRecordSet).toBe(weighted.set);
  expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
  expect(onDismiss).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(onChanged).toHaveBeenCalledExactlyOnceWith(weighted.name, weighted.type);
});

it.each([
  ['InvalidChangeBatch', 400],
  ['NoSuchHostedZone', 404],
])('keeps the dialog open on %s and shows its code and message', async (code, httpStatusCode) => {
  const message = 'Emulator refused the delete';
  send.mockRejectedValueOnce({ Code: code, $metadata: { httpStatusCode }, message });
  const { onChanged } = open();
  const { dialog, field, submit } = await controls();
  type(field);
  fireEvent.click(submit);
  const alert = await dialog.findByRole('group', { name: /ChangeResourceRecordSets/ });
  expect(alert).toHaveTextContent(CHANGE_RECORDS);
  expect(alert).toHaveTextContent(code);
  expect(alert).toHaveTextContent(message);
  expect(field).toHaveValue('delete');
  expect(onChanged).not.toHaveBeenCalled();
});

it('shows a 501 with the operation and prevents a second request', async () => {
  send.mockRejectedValueOnce({ Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } });
  const { onChanged } = open();
  const { dialog, field, submit, cancel } = await controls();
  type(field);
  fireEvent.click(submit);
  const alert = await dialog.findByRole('group', { name: /ChangeResourceRecordSets/ });
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent(CHANGE_RECORDS);
  expect(submit).toBeDisabled();
  expect(cancel).toBeEnabled();
  fireEvent.click(submit);
  expect(send).toHaveBeenCalledTimes(1);
  expect(onChanged).not.toHaveBeenCalled();
});

it.each(['cancel', 'escape', 'close'] as const)('dismisses via %s without sending', async (via) => {
  const { onDismiss } = open();
  const { field, cancel, close } = await controls();
  type(field);
  if (via === 'escape') fireEvent.keyDown(field, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(via === 'cancel' ? cancel : close);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});
