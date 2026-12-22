import createWrapper, { ButtonWrapper } from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { putRecord, type PutRecordResult } from '../records-api';
import { PutRecordDialog } from './put-record-dialog';

vi.mock('../records-api', async (load) => ({
  ...(await load<typeof import('../records-api')>()),
  putRecord: vi.fn(),
}));
const put = vi.mocked(putRecord);
const connection = { engineOrigin: 'http://127.0.0.1:8300', result: undefined };

beforeEach(() => {
  put.mockReset();
});

function open() {
  const onPut = vi.fn();
  const onUnavailable = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <div ref={root}>
        <AreaRootContext value={root}>
          <button onClick={() => setVisible(true)}>Open put dialog</button>
          {visible && (
            <PutRecordDialog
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
  return { onPut, onUnavailable };
}

async function controls() {
  return waitFor(() => {
    const modal = createWrapper().findModal();
    expect(modal?.findHeader().getElement()).toHaveTextContent('Put record');
    const [keyField, dataField, hashField] = modal?.findContent().findAllFormFields() ?? [];
    const key = keyField?.findControl()?.findInput()?.findNativeInput().getElement();
    const data = dataField?.findControl()?.findTextarea()?.findNativeTextarea().getElement();
    const hash = hashField?.findControl()?.findInput()?.findNativeInput().getElement();
    const footer = modal?.findFooter()?.getElement();
    if (!modal || !keyField || !dataField || !hashField || !key || !data || !hash || !footer)
      throw new Error('Missing Put record controls.');
    return {
      modal,
      footer,
      keyField,
      hashField,
      dataField,
      key,
      data,
      hash,
      submit: within(footer).getByRole('button', { name: 'Put record' }),
    };
  });
}

const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

const MAX_HASH = '340282366920938463463374607431768211455';
const HASH_RULE = `Enter 0 or a whole number up to ${MAX_HASH} without leading zeros.`;

it('opens with the labeled fields, constraints and empty values', async () => {
  open();
  const { key, data, hash } = await controls();
  expect(key).toHaveAccessibleName('Partition key');
  expect(key).toHaveAccessibleDescription('1 to 256 characters.');
  expect(key).toHaveValue('');
  expect(data).toHaveAccessibleName('Data');
  expect(data).toHaveAccessibleDescription('Sent as UTF-8 text.');
  expect(data).toHaveValue('');
  expect(hash).toHaveAccessibleName('Explicit hash key – optional');
  expect(hash).toHaveAccessibleDescription(expect.stringContaining(HASH_RULE));
  expect(
    screen.getByText('Leave blank to use the partition key, or enter a key in the target shard’s hash key range.'),
  ).toBeVisible();
  expect(hash).toHaveValue('');
});

it.each(['', 'k'.repeat(257)])('focuses the invalid partition key and sends nothing for %j', async (value) => {
  open();
  const { key, keyField, submit } = await controls();
  change(key, value);
  fireEvent.click(submit);
  expect(key).toHaveFocus();
  expect(key).toHaveAttribute('aria-invalid', 'true');
  expect(keyField.findError()?.getElement()).toHaveTextContent('1 to 256 characters.');
  expect(keyField.findConstraint()).toBeNull();
  expect(key).toHaveAccessibleDescription('1 to 256 characters.');
  expect(put).not.toHaveBeenCalled();

  change(key, 'partition');
  expect(keyField.findError()).toBeNull();
  expect(keyField.findConstraint()?.getElement()).toHaveTextContent('1 to 256 characters.');
  expect(key).toHaveAccessibleDescription('1 to 256 characters.');
});

it.each([
  ['', ''],
  ['first line\nsecond line', '0'],
  [' ✓ ', MAX_HASH],
])('sends the data %j unchanged with routing %j and reports the answer', async (value, routing) => {
  let resolve!: (result: PutRecordResult) => void;
  put.mockReturnValueOnce(
    new Promise((settle) => {
      resolve = settle;
    }),
  );
  const { onPut } = open();
  const { key, data, hash, submit } = await controls();
  change(key, ' partition ');
  change(data, value);
  change(hash, routing);
  fireEvent.click(submit);
  expect(submit).toBeInstanceOf(HTMLButtonElement);
  expect(new ButtonWrapper(submit as HTMLButtonElement).findLoadingIndicator()).not.toBeNull();
  fireEvent.click(submit);
  fireEvent.keyDown(key, { key: 'Enter', code: 'Enter' });
  expect(put).toHaveBeenCalledExactlyOnceWith(
    connection.engineOrigin,
    'orders',
    ' partition ',
    value,
    expect.any(AbortSignal),
    routing,
  );
  await act(() => resolve({ shardId: 'shard-2', sequenceNumber: '145' }));
  expect(onPut).toHaveBeenCalledExactlyOnceWith('Record put in shard shard-2. Sequence number 145.');
});

it.each([' ', '0 ', '+1', '-1', '1e2', '1.5', '01', '340282366920938463463374607431768211456'])(
  'shows a routing field error and sends nothing for %j',
  async (value) => {
    open();
    const { key, hash, hashField, submit } = await controls();
    change(key, 'partition');
    change(hash, value);
    fireEvent.click(submit);
    expect(hash).toHaveFocus();
    expect(hash).toHaveAttribute('aria-invalid', 'true');
    expect(hashField.findError()?.getElement()).toHaveTextContent(HASH_RULE);
    expect(hashField.findConstraint()).toBeNull();
    expect(hash).toHaveAccessibleDescription(expect.stringContaining(HASH_RULE));
    expect(put).not.toHaveBeenCalled();

    change(hash, '0');
    expect(hashField.findError()).toBeNull();
    expect(hashField.findConstraint()?.getElement()).toHaveTextContent(HASH_RULE);
    expect(hash).toHaveAccessibleDescription(expect.stringContaining(HASH_RULE));
  },
);

it.each([
  ['ProvisionedThroughputExceededException', 'Rate exceeded for shard shard-2.'],
  ['ResourceNotFoundException', 'Stream orders not ACTIVE, instead in state DELETING.'],
])('keeps the contents and shows the %s refusal as returned', async (code, message) => {
  put.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'PutRecord', code, message }));
  const { onPut } = open();
  const { modal, key, data, submit } = await controls();
  change(key, 'partition');
  change(data, 'first\nsecond');
  await act(async () => {
    fireEvent.click(submit);
  });
  expect(modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent('PutRecord failed');
  expect(modal.findContent().findAlert()?.findContent().getElement()).toHaveTextContent(`${code}: ${message}`);
  expect(
    screen.getByRole('group', { name: (name) => name.includes('PutRecord failed') && name.includes(message) }),
  ).toHaveFocus();
  expect(key).toHaveValue('partition');
  expect(data).toHaveValue('first\nsecond');
  expect(onPut).not.toHaveBeenCalled();
  expect(submit).toBeEnabled();
});

it('shows the size refusal at Data with the code and message as returned', async () => {
  const code = 'ValidationException';
  const message = 'Data is over the stream record size.';
  put.mockRejectedValueOnce(new RequestError({ kind: 'other', operation: 'PutRecord', code, message }));
  const { onPut } = open();
  const { modal, key, dataField, data, hash, submit } = await controls();
  change(key, 'partition');
  change(data, 'first\nsecond');
  change(hash, MAX_HASH);
  await act(async () => {
    fireEvent.click(submit);
  });
  expect(dataField.findError()?.getElement()).toHaveTextContent(`${code}: ${message}`);
  expect(modal.findContent().findAlert()).toBeNull();
  expect(key).toHaveValue('partition');
  expect(data).toHaveValue('first\nsecond');
  expect(onPut).not.toHaveBeenCalled();
  expect(submit).toBeEnabled();
  expect(hash).toHaveValue(MAX_HASH);
  change(data, 'shorter');
  expect(dataField.findError()).toBeNull();
});

it('shows a 501 on PutRecord and makes the operation unavailable', async () => {
  put.mockRejectedValueOnce(new RequestError({ kind: 'not-implemented', operation: 'PutRecord' }));
  const { onPut, onUnavailable } = open();
  const { modal, key, submit } = await controls();
  change(key, 'partition');
  await act(async () => {
    fireEvent.click(submit);
  });
  expect(modal.findContent().findAlert()?.findHeader()?.getElement()).toHaveTextContent(
    'Not implemented by the emulator',
  );
  expect(modal.findContent().findAlert()?.findContent().getElement()).toHaveTextContent(
    /501 Not Implemented for PutRecord/,
  );
  expect(submit).toBeDisabled();
  expect(onPut).not.toHaveBeenCalled();
  expect(onUnavailable).toHaveBeenCalledTimes(1);
});

it.each(['Cancel', 'Escape', 'Close dialog'])(
  '%s dismisses without sending and reopening starts empty',
  async (method) => {
    open();
    const { modal, footer, key, data } = await controls();
    change(key, 'partition');
    change(data, 'text');
    if (method === 'Escape') fireEvent.keyDown(key, { key: 'Escape', code: 'Escape', keyCode: 27 });
    else if (method === 'Close dialog') {
      expect(modal.findDismissButton().getElement()).toHaveAccessibleName(method);
      fireEvent.click(modal.findDismissButton().getElement());
    } else fireEvent.click(within(footer).getByRole('button', { name: method }));
    await waitFor(() => expect(modal.getElement()).not.toBeInTheDocument());
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Open put dialog' }));
    const reopened = await controls();
    expect(reopened.key).toHaveValue('');
    expect(reopened.data).toHaveValue('');
  },
);

it('announces each identical size refusal through the field live region', async () => {
  const size = new RequestError({
    kind: 'other',
    operation: 'PutRecord',
    code: 'ValidationException',
    message: 'Data is over the stream record size.',
  });
  put.mockRejectedValue(size);
  open();
  const { modal, key, data, submit, hash } = await controls();
  const dialog = modal.getElement();
  change(key, 'partition');
  change(data, 'keep this data');
  const refusal = /ValidationException.*Data is over the stream record size/;
  const liveRegions = () => Array.from(document.querySelectorAll('[aria-live="assertive"]'));
  const initialRegions = liveRegions();

  vi.useFakeTimers();
  try {
    for (const submission of [1, 2]) {
      await act(async () => {
        submit.focus();
        fireEvent.click(submit);
      });
      const region = liveRegions().find((element) => !initialRegions.includes(element));
      expect(region).toBeDefined();
      if (!region) throw new Error('Missing the field announcement region.');
      expect(region).toBeEmptyDOMElement();
      expect(region.closest('[aria-hidden="true"], [inert]')).toBeNull();
      expect(dialog.closest('[aria-modal="true"]') === null || dialog.contains(region)).toBe(true);
      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(liveRegions().filter((element) => refusal.test(element.textContent ?? ''))).toEqual([region]);
      expect(submit).toHaveFocus();
      expect(put).toHaveBeenCalledTimes(submission);
      expect(data).toHaveAccessibleDescription(expect.stringMatching(refusal));
      expect(data).toHaveValue('keep this data');
    }
    const previous = liveRegions().find((element) => refusal.test(element.textContent ?? ''));
    const updates = vi.fn();
    const observer = new MutationObserver(updates);
    if (!previous) throw new Error('Missing the last field announcement.');
    observer.observe(previous, { subtree: true, childList: true, characterData: true });
    try {
      change(hash, '10');
      await act(async () => vi.runOnlyPendingTimersAsync());
      expect(updates).not.toHaveBeenCalled();
      expect(liveRegions().filter((element) => refusal.test(element.textContent ?? ''))).toEqual([previous]);
    } finally {
      observer.disconnect();
    }
  } finally {
    vi.useRealTimers();
  }
});
