import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { CHANGE_RECORDS, changeRecord } from '../record-changes-api';
import type { RecordRow } from '../records-api';
import { DeleteRecordDialog } from './delete-record-dialog';

vi.mock('../record-changes-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../record-changes-api')>()),
  changeRecord: vi.fn(),
}));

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

const request = vi.mocked(changeRecord);
beforeEach(() => {
  request.mockReset().mockResolvedValue({ kind: 'changed' });
});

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
  let finish: (result: Awaited<ReturnType<typeof changeRecord>>) => void = () => undefined;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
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
  expect(request).toHaveBeenCalledExactlyOnceWith(endpoint, zoneId, 'DELETE', weighted.set, expect.any(AbortSignal));
  expect(request.mock.calls[0]?.[3]).toBe(weighted.set);
  expect(onDismiss).not.toHaveBeenCalled();
  await act(async () => finish({ kind: 'changed' }));
  expect(onChanged).toHaveBeenCalledExactlyOnceWith(weighted.name, weighted.type);
});

it.each(['InvalidChangeBatch', 'NoSuchHostedZone'])(
  'keeps the dialog open on %s and shows its code and message',
  async (code) => {
    const failure = { kind: 'other' as const, operation: CHANGE_RECORDS, code, message: 'Emulator refused the delete' };
    if (code === 'InvalidChangeBatch') request.mockResolvedValueOnce({ kind: 'batch-refused', failure });
    else request.mockRejectedValueOnce(new RequestError(failure));
    const { onChanged } = open();
    const { dialog, field, submit } = await controls();
    type(field);
    fireEvent.click(submit);
    const alert = await dialog.findByRole('alert');
    expect(alert).toHaveTextContent(CHANGE_RECORDS);
    expect(alert).toHaveTextContent(code);
    expect(alert).toHaveTextContent(failure.message);
    expect(field).toHaveValue('delete');
    expect(onChanged).not.toHaveBeenCalled();
  },
);

it('shows a 501 with the operation and prevents a second request', async () => {
  request.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: CHANGE_RECORDS }));
  const { onChanged } = open();
  const { dialog, field, submit, cancel } = await controls();
  type(field);
  fireEvent.click(submit);
  const alert = await dialog.findByRole('alert');
  expect(alert).toHaveTextContent('Not implemented by the emulator');
  expect(alert).toHaveTextContent(CHANGE_RECORDS);
  expect(submit).toBeDisabled();
  expect(cancel).toBeEnabled();
  fireEvent.click(submit);
  expect(request).toHaveBeenCalledTimes(1);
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
  expect(request).not.toHaveBeenCalled();
});
