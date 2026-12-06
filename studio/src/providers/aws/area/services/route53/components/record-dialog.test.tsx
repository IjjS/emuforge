import { ChangeResourceRecordSetsCommand, Route53Client } from '@aws-sdk/client-route-53';
import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../area-root';
import { route53Client } from '../client';
import { CHANGE_RECORDS } from '../record-changes-api';
import { recordTypeOptions } from '../record-types';
import type { RecordRow } from '../records-api';
import { RecordDialog } from './record-dialog';

const endpoint = 'http://127.0.0.1:8322';
const zoneId = 'Z0123456789ABCD';
const zoneName = 'example.test.';
const row: RecordRow = {
  name: 'www.example.test.',
  type: 'TXT',
  ttl: 60,
  values: ['"first"', '"second"'],
  alias: undefined,
  routing: { kind: 'Simple' },
  healthCheckId: 'check-1',
  set: {
    Name: 'www.example.test.',
    Type: 'TXT',
    TTL: 60,
    ResourceRecords: [{ Value: '"first"' }, { Value: '"second"' }],
    HealthCheckId: 'check-1',
  },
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

function open(record?: RecordRow) {
  const onChanged = vi.fn();
  const onDismiss = vi.fn();
  function Area() {
    const root = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(true);
    return (
      <AreaRootContext.Provider value={root}>
        <div ref={root}>
          <button onClick={() => setVisible(true)}>Open</button>
          {visible && (
            <RecordDialog
              endpoint={endpoint}
              zoneId={zoneId}
              zoneName={zoneName}
              {...(record === undefined ? {} : { row: record })}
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

async function controls(editing = false) {
  const title = editing ? 'Edit record' : 'Create record';
  const element = await screen.findByRole('dialog', { name: title });
  const dialog = within(element);
  return {
    element,
    dialog,
    name: dialog.queryByRole('textbox', { name: 'Record name' }),
    ttl: dialog.getByRole('spinbutton', { name: 'TTL (seconds)' }),
    value: dialog.getByRole('textbox', { name: 'Value' }),
    submit: dialog.getByRole('button', { name: editing ? 'Save' : title }),
    cancel: dialog.getByRole('button', { name: 'Cancel' }),
    close: dialog.getByRole('button', { name: 'Close dialog' }),
  };
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

it('opens the create form with its labels, defaults, constraints and all described type choices', async () => {
  open();
  const { element, dialog, name, ttl, value, cancel, submit } = await controls();
  expect(name).toHaveValue('');
  expect(name).toHaveAccessibleDescription(/Leave empty for the zone's own name./);
  expect(name).toHaveAccessibleDescription(/Each label between dots has 1 to 63 characters./);
  expect(dialog.getByText(zoneName)).toBeVisible();
  expect(ttl).toHaveValue(300);
  expect(ttl).toHaveAccessibleDescription('0 to 2147483647.');
  expect(value).toHaveValue('');
  expect(value).toHaveAccessibleDescription('One value per line.');
  expect(cancel).toBeEnabled();
  expect(submit).toBeEnabled();
  const select = createWrapper(element).findSelect();
  if (!select) throw new Error('Missing record type choice');
  expect(select.findTrigger().getElement()).toHaveTextContent(/^A$/);
  act(() => select.openDropdown());
  const dropdown = select.findDropdown();
  expect(dropdown.findOptions()).toHaveLength(17);
  for (const { value, description } of recordTypeOptions) {
    expect(dropdown.findOptionByValue(value)?.findDescription()?.getElement()).toHaveTextContent(description);
  }
});

it('shows the empty value error and focuses Value without sending', async () => {
  open();
  const { dialog, submit, value } = await controls();
  fireEvent.click(submit);
  expect(dialog.getByText('Enter at least one value.')).toBeVisible();
  expect(value).toHaveAccessibleDescription(/Enter at least one value./);
  expect(value).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('shows all invalid fields and focuses the first failing field', async () => {
  open();
  const { name, ttl, value, submit } = await controls();
  if (!name) throw new Error('Missing record name field');
  type(name, 'a..b');
  type(ttl, '1.5');
  fireEvent.click(submit);
  expect(name).toHaveAccessibleDescription(/A label is empty or longer than 63 characters./);
  expect(ttl).toHaveAccessibleDescription(/Enter a whole number from 0 to 2147483647./);
  expect(value).toHaveAccessibleDescription(/Enter at least one value./);
  expect(name).toHaveFocus();

  type(name, '');
  fireEvent.click(submit);
  expect(ttl).toHaveFocus();
  expect(send).not.toHaveBeenCalled();
});

it('sends one CREATE, shows pending, then reports the exact sent identity', async () => {
  let finish: () => void = () => undefined;
  send.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({});
    }),
  );
  const { onChanged } = open();
  const { name, value, submit } = await controls();
  if (!name) throw new Error('Missing record name field');
  type(name, 'WWW');
  type(value, ' 192.0.2.1\n\n 192.0.2.2 ');
  fireEvent.click(submit);
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(submit);
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: {
      Changes: [
        {
          Action: 'CREATE',
          ResourceRecordSet: {
            Name: 'WWW.example.test.',
            Type: 'A',
            TTL: 300,
            ResourceRecords: [{ Value: '192.0.2.1' }, { Value: '192.0.2.2' }],
          },
        },
      ],
    },
  });
  expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
  await act(async () => finish());
  expect(onChanged).toHaveBeenCalledExactlyOnceWith('WWW.example.test.', 'A');
});

it('shows the read identity fixed and submits only the edit set', async () => {
  const { onChanged } = open(row);
  const { dialog, name, ttl, value, submit } = await controls(true);
  expect(name).toBeNull();
  expect(dialog.getByText(row.name)).toBeVisible();
  expect(dialog.getByText(row.type)).toBeVisible();
  expect(dialog.queryByRole('button', { name: /Type/ })).toBeNull();
  expect(ttl).toHaveValue(60);
  expect(value).toHaveValue('"first"\n"second"');
  type(ttl, '90');
  type(value, '"changed"');
  await act(async () => fireEvent.click(submit));
  expect(send).toHaveBeenCalledTimes(1);
  const [command, options] = send.mock.calls[0] ?? [];
  expect(send.mock.contexts[0]).toBe(route53Client(endpoint));
  expect(command).toBeInstanceOf(ChangeResourceRecordSetsCommand);
  expect(command?.input).toStrictEqual({
    HostedZoneId: zoneId,
    ChangeBatch: {
      Changes: [
        {
          Action: 'UPSERT',
          ResourceRecordSet: {
            Name: row.set.Name,
            Type: row.set.Type,
            TTL: 90,
            ResourceRecords: [{ Value: '"changed"' }],
            HealthCheckId: row.set.HealthCheckId,
          },
        },
      ],
    },
  });
  expect(options).toEqual({ abortSignal: expect.any(AbortSignal) });
  expect(onChanged).toHaveBeenCalledExactlyOnceWith(row.name, row.type);
});

it('keeps the draft and renders a batch refusal as field text until Value changes', async () => {
  const message = 'Refused <mark>192.0.2.999</mark>';
  send.mockRejectedValueOnce({ Code: 'InvalidChangeBatch', $metadata: { httpStatusCode: 400 }, message });
  const { onChanged } = open();
  const { dialog, value, submit } = await controls();
  type(value, '192.0.2.999');
  fireEvent.click(submit);
  expect(await dialog.findByText(message)).toBeVisible();
  expect(dialog.queryByText('192.0.2.999', { selector: 'mark' })).toBeNull();
  expect(value).toHaveAccessibleDescription(message + ' One value per line.');
  expect(value).toHaveFocus();
  expect(value).toHaveValue('192.0.2.999');
  expect(onChanged).not.toHaveBeenCalled();
  type(value, '192.0.2.1');
  expect(dialog.queryByText(message)).toBeNull();
});

const failures = [
  {
    kind: 'other',
    error: { Code: 'InvalidInput', $metadata: { httpStatusCode: 400 }, message: 'The record was refused' },
    text: 'InvalidInput',
    message: 'The record was refused',
  },
  { kind: 'engine-did-not-answer', error: new TypeError('Failed to fetch'), text: 'did not answer' },
  {
    kind: 'emulator-did-not-answer',
    error: { Code: 'EmulatorTimeout', $metadata: { httpStatusCode: 504 }, message: 'Timed out' },
    text: 'The emulator did not answer',
    message: 'Timed out',
  },
  {
    kind: 'not-implemented',
    error: { Code: 'NotImplemented', $metadata: { httpStatusCode: 501 } },
    text: 'Not implemented by the emulator',
  },
];

it.each(failures)('shows the $kind failure inside the open dialog', async ({ kind, error, text, message }) => {
  send.mockRejectedValueOnce(error);
  const { onChanged } = open();
  const { dialog, value, submit } = await controls();
  type(value, '192.0.2.1');
  fireEvent.click(submit);
  const alert = await dialog.findByRole('alert');
  expect(alert).toHaveTextContent(CHANGE_RECORDS);
  expect(alert).toHaveTextContent(text);
  if (message !== undefined) expect(alert).toHaveTextContent(message);
  if (kind === 'not-implemented') expect(submit).toBeDisabled();
  expect(value).toHaveValue('192.0.2.1');
  expect(onChanged).not.toHaveBeenCalled();
});

it.each(['cancel', 'escape', 'close'] as const)('dismisses via %s and reopens with a clean draft', async (via) => {
  const { onDismiss } = open();
  const { value, cancel, close } = await controls();
  type(value, '192.0.2.1');
  if (via === 'escape') fireEvent.keyDown(value, { key: 'Escape', code: 'Escape', keyCode: 27 });
  else fireEvent.click(via === 'cancel' ? cancel : close);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(onDismiss).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect((await controls()).value).toHaveValue('');
});
