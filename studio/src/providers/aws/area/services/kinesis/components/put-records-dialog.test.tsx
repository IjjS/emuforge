import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { putRecords, type PutBatchResult } from '../records-api';
import { PutRecordsDialog } from './put-records-dialog';

vi.mock('../records-api', async (load) => ({
  ...(await load<typeof import('../records-api')>()),
  putRecords: vi.fn(),
}));

const put = vi.mocked(putRecords);
const connection = { engineOrigin: 'http://127.0.0.1:8300', result: undefined };
const MAX_HASH = '340282366920938463463374607431768211455';
const HASH_RULE = `Enter 0 or a whole number up to ${MAX_HASH} without leading zeros.`;

beforeEach(() => put.mockReset());

async function open() {
  const onPut = vi.fn();
  const onUnavailable = vi.fn();

  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          {visible && (
            <PutRecordsDialog
              name="orders"
              connection={connection}
              ready
              onPut={onPut}
              onUnavailable={onUnavailable}
              onDismiss={() => setVisible(false)}
            />
          )}
        </AreaRootContext>
      </div>
    );
  }

  render(<Area />);
  const dialog = await screen.findByRole('dialog', { name: 'Put records' });
  const modal = within(dialog);
  return {
    dialog,
    modal,
    add: modal.getByRole('button', { name: 'Add record' }),
    submit: modal.getByRole('button', { name: 'Put records' }),
    onPut,
    onUnavailable,
  };
}

function row(number: number) {
  const element = screen.getByRole('group', { name: `Record ${number}` });
  const group = within(element);
  const [keyField, , hashField] = createWrapper(element).findAllFormFields();
  if (!keyField || !hashField) throw new Error('Missing record fields.');
  return {
    keyField,
    hashField,
    key: group.getByRole('textbox', { name: 'Partition key' }),
    data: group.getByRole('textbox', { name: 'Data' }),
    hash: group.getByRole('textbox', { name: 'Explicit hash key – optional' }),
    remove: group.getByRole('button', { name: `Remove record ${number}` }),
  };
}

const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

it('starts with one numbered row and keeps entries and errors with their rows when renumbering', async () => {
  const { modal, add, submit, dialog } = await open();
  expect(modal.getByText('Send 1 to 500 records in one request.')).toBeVisible();
  expect(modal.getAllByRole('group')).toHaveLength(1);
  expect(row(1).remove).toBeDisabled();
  expect(row(1).hash).toHaveAccessibleDescription(expect.stringContaining(HASH_RULE));
  expect(
    modal.getByText('Leave blank to use the partition key, or enter a key in the target shard’s hash key range.'),
  ).toBeVisible();
  fireEvent.click(add);
  fireEvent.click(add);
  change(row(1).key, 'first');
  change(row(2).key, 'second');
  change(row(2).hash, '0');
  change(row(3).key, 'third');
  change(row(3).data, '✓');
  change(row(3).hash, '1e2');
  fireEvent.click(submit);
  expect(row(3).hash).toHaveAttribute('aria-invalid', 'true');
  expect(put).not.toHaveBeenCalled();
  fireEvent.click(row(2).remove);
  expect(modal.getByRole('heading', { name: 'Record 2' })).toBeVisible();
  expect(modal.queryByRole('group', { name: 'Record 3' })).not.toBeInTheDocument();
  expect(row(1).key).toHaveValue('first');
  expect(row(2).key).toHaveValue('third');
  expect(row(2).data).toHaveValue('✓');
  expect(row(2).hash).toHaveValue('1e2');
  expect(row(2).hash).toHaveAttribute('aria-invalid', 'true');
  fireEvent.click(modal.getByRole('button', { name: 'Cancel' }));
  expect(dialog).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it('caps the editor at 500 records', async () => {
  const { modal, add } = await open();
  act(() => {
    for (let count = 1; count < 500; count++) fireEvent.click(add);
  });
  expect(modal.getByRole('group', { name: 'Record 500' })).toBeVisible();
  expect(add).toBeDisabled();
  fireEvent.click(add);
  expect(modal.queryByRole('group', { name: 'Record 501' })).not.toBeInTheDocument();
  expect(put).not.toHaveBeenCalled();
});

it('validates all rows together, then submits corrected rows in their original order', async () => {
  const { add, submit, onPut } = await open();
  fireEvent.click(add);
  fireEvent.click(add);
  const first = row(1);
  const second = row(2);
  const third = row(3);
  change(first.hash, '01');
  change(second.key, '🙂'.repeat(257));
  change(second.hash, '340282366920938463463374607431768211456');
  change(third.key, ' keep spaces ');
  change(third.data, ' ✓ ');
  fireEvent.click(submit);
  const fields = [
    { input: first.key, field: first.keyField, rule: '1 to 256 characters.' },
    { input: first.hash, field: first.hashField, rule: HASH_RULE },
    { input: second.key, field: second.keyField, rule: '1 to 256 characters.' },
    { input: second.hash, field: second.hashField, rule: HASH_RULE },
  ];
  for (const { input, field, rule } of fields) {
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(field.findError()?.getElement()).toHaveTextContent(rule);
    expect(field.findConstraint()).toBeNull();
    expect(input).toHaveAccessibleDescription(expect.stringContaining(rule));
  }
  expect(third.key).not.toHaveAttribute('aria-invalid', 'true');
  expect(put).not.toHaveBeenCalled();

  const key = '🙂'.repeat(256);
  change(first.key, key);
  change(first.hash, '0');
  change(second.key, 'second');
  change(second.data, '한글\n');
  change(second.hash, MAX_HASH);
  for (const { input, field, rule } of fields) {
    expect(field.findError()).toBeNull();
    expect(field.findConstraint()?.getElement()).toHaveTextContent(rule);
    expect(input).toHaveAccessibleDescription(expect.stringContaining(rule));
  }
  const result: PutBatchResult = { entries: [{ record: 1 }, { record: 2 }, { record: 3 }], failedCount: 0 };
  let resolve!: (result: PutBatchResult) => void;
  put.mockReturnValueOnce(
    new Promise((settle) => {
      resolve = settle;
    }),
  );
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(add).toBeDisabled();
  expect(row(2).remove).toBeDisabled();
  expect(put).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    [
      { partitionKey: key, data: '', explicitHashKey: '0' },
      { partitionKey: 'second', data: '한글\n', explicitHashKey: MAX_HASH },
      { partitionKey: ' keep spaces ', data: ' ✓ ', explicitHashKey: '' },
    ],
    expect.any(AbortSignal),
  );
  await act(() => resolve(result));
  expect(onPut).toHaveBeenCalledExactlyOnceWith(result);
});

const failures = [
  { kind: 'other', operation: 'PutRecords', code: 'ValidationException', message: '<b>Too many bytes</b>' },
  {
    kind: 'other',
    operation: 'PutRecords',
    code: 'ProvisionedThroughputExceededException',
    message: '<b>Too fast</b>',
  },
  { kind: 'access-denied', operation: 'PutRecords', message: '<b>Write denied</b>' },
  { kind: 'emulator-did-not-answer', operation: 'PutRecords', message: '<b>Check that the emulator is running</b>' },
  { kind: 'engine-did-not-answer', operation: 'PutRecords' },
] as const;

it.each(failures)('retains a one-row request after $kind $code', async (failure) => {
  put.mockRejectedValueOnce(new RequestError(failure));
  const { dialog, submit, onPut } = await open();
  const { key, data, hash } = row(1);
  change(key, 'partition');
  change(data, 'payload');
  change(hash, '0');
  await act(async () => {
    fireEvent.click(submit);
  });
  const alerts = createWrapper(dialog).findAllAlerts();
  expect(alerts).toHaveLength(1);
  const alert = alerts[0]?.getElement();
  expect(alert).toBeVisible();
  expect(alert).toHaveTextContent('PutRecords');
  expect(within(dialog).getByRole('group', { name: /PutRecords/ })).toHaveFocus();
  if ('message' in failure) {
    expect(alert).toHaveTextContent(failure.message);
    expect(alert?.querySelector('b')).toBeNull();
  } else {
    expect(alert).toHaveTextContent(/The EmuForge engine at .* did not answer/);
  }
  expect(key).toHaveValue('partition');
  expect(data).toHaveValue('payload');
  expect(hash).toHaveValue('0');
  expect(submit).toBeEnabled();
  expect(onPut).not.toHaveBeenCalled();
  expect(put).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    [{ partitionKey: 'partition', data: 'payload', explicitHashKey: '0' }],
    expect.any(AbortSignal),
  );
});

it('shows the unsupported operation and leaves its submit visible and disabled', async () => {
  put.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutRecords' }));
  const { modal, submit, onPut, onUnavailable } = await open();
  change(row(1).key, 'partition');
  fireEvent.click(submit);
  expect(await modal.findByText('Not implemented by the emulator')).toBeVisible();
  expect(modal.getByText('The emulator answered 501 Not Implemented for PutRecords.')).toBeVisible();
  expect(modal.getByRole('group', { name: /Not implemented by the emulator.*PutRecords/ })).toHaveFocus();
  expect(submit).toBeVisible();
  expect(submit).toBeDisabled();
  expect(onPut).not.toHaveBeenCalled();
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledTimes(1);
});
