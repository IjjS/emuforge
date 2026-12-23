import { GetHostedZoneCommand, Route53Client } from '@aws-sdk/client-route-53';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { cloneElement, useRef, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../area-root';
import { CommentDialog } from './components/comment-dialog';
import { DeleteRecordDialog } from './components/delete-record-dialog';
import { DeleteZoneDialog } from './components/delete-zone-dialog';
import { ManageTagsDialog } from './components/manage-tags-dialog';
import { RecordDialog } from './components/record-dialog';
import type { RecordRow } from './records-api';

const endpoint = 'http://127.0.0.1:8310';
const connection = { engineOrigin: endpoint, result: undefined };
const zoneId = 'Z0123456789ABCD';
const zoneName = 'example.test.';
const message = 'The emulator refused this request.';
const noop = () => undefined;
const props = { endpoint, connection, zoneId, zoneName, onSaved: noop, onChanged: noop, onDismiss: noop };
const row: RecordRow = {
  name: 'www.example.test.',
  type: 'A',
  ttl: 300,
  values: ['192.0.2.1'],
  alias: undefined,
  routing: { kind: 'simple' },
  healthCheckId: undefined,
  set: { Name: 'www.example.test.', Type: 'A', TTL: 300, ResourceRecords: [{ Value: '192.0.2.1' }] },
};

function Area({ form, queries }: { form: ReactElement; queries: QueryClient }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <QueryClientProvider client={queries}>
      <MemoryRouter>
        <AreaRootContext value={root}>
          <div ref={root}>{form}</div>
        </AreaRootContext>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.restoreAllMocks());

it.each([
  {
    operation: 'UpdateHostedZoneComment',
    button: 'Save',
    field: 'Comment',
    value: 'draft',
    form: <CommentDialog {...props} comment="" />,
  },
  {
    operation: 'ChangeTagsForResource',
    button: 'Save',
    field: 'Value - optional',
    value: 'draft',
    form: <ManageTagsDialog {...props} tags={[{ key: 'env', value: 'old' }]} />,
  },
  {
    operation: 'ChangeResourceRecordSets',
    button: 'Delete',
    field: /type/,
    value: 'delete',
    form: <DeleteRecordDialog {...props} row={row} />,
  },
])(
  'focuses $operation refusals on both attempts and leaves the draft editable',
  async ({ operation, button, field, value, form }) => {
    const refusal = { Code: 'InvalidInput', message, $metadata: { httpStatusCode: 400 } };
    const send = vi.spyOn(Route53Client.prototype, 'send').mockRejectedValue(refusal);
    const queries = new QueryClient();
    const view = render(<Area form={form} queries={queries} />);
    const dialog = within(await screen.findByRole('dialog'));
    const input = dialog.getByRole('textbox', { name: field });
    fireEvent.change(input, { target: { value } });
    const submit = dialog.getByRole('button', { name: button });
    for (const attempt of [1, 2]) {
      fireEvent.click(submit);
      const notice = await dialog.findByRole('group', { name: new RegExp(`${operation}.*${message}`) });
      expect(notice).toHaveFocus();
      expect(input).toHaveValue(value);
      expect(send).toHaveBeenCalledTimes(attempt);
      input.focus();
      view.rerender(<Area form={cloneElement(form)} queries={queries} />);
      expect(input).toHaveFocus();
    }
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  },
);

it('updates the same record refusal live region after each submission and keeps focus on Save', async () => {
  const send = vi.spyOn(Route53Client.prototype, 'send').mockRejectedValue({
    Code: 'InvalidChangeBatch',
    message,
    $metadata: { httpStatusCode: 400 },
  });
  const queries = new QueryClient();
  const view = render(<Area form={<RecordDialog {...props} />} queries={queries} />);
  const modal = await screen.findByRole('dialog');
  const dialog = within(modal);
  const value = dialog.getByRole('textbox', { name: 'Value' });
  const submit = dialog.getByRole('button', { name: 'Create record' });
  const region = dialog.getByRole('alert');
  expect(region).toBeEmptyDOMElement();
  expect(region.closest('[aria-hidden="true"], [inert]')).toBeNull();
  fireEvent.change(value, { target: { value: '192.0.2.1' } });
  submit.focus();
  let previous: Element | null = null;
  for (const attempt of [1, 2]) {
    await act(async () => fireEvent.click(submit));
    expect(dialog.getByRole('alert')).toBe(region);
    expect(region).toHaveTextContent('ChangeResourceRecordSets failed');
    expect(region).toHaveTextContent(message);
    const current = region.firstElementChild?.firstElementChild ?? null;
    expect(current).not.toBeNull();
    expect(current).not.toBe(previous);
    view.rerender(<Area form={<RecordDialog {...props} />} queries={queries} />);
    expect(region.firstElementChild?.firstElementChild).toBe(current);
    expect(submit).toHaveFocus();
    expect(value).toHaveValue('192.0.2.1');
    expect(send).toHaveBeenCalledTimes(attempt);
    previous = current;
  }
});

it.each([
  ['HostedZoneNotEmpty', 400, /holds 1 record/, 3],
  ['NoSuchHostedZone', 404, /no longer in the emulator/, 2],
  ['NotImplemented', 501, /Not implemented by the emulator.*DeleteHostedZone/, 2],
  ['InvalidInput', 400, /DeleteHostedZone failed.*The emulator refused this request/, 2],
] as const)(
  'announces the DeleteHostedZone %s outcome only after submission',
  async (Code, httpStatusCode, label, count) => {
    let submitted = false;
    vi.spyOn(Route53Client.prototype, 'send').mockImplementation(async (command: unknown) => {
      if (command instanceof GetHostedZoneCommand) {
        return { HostedZone: { Id: zoneId, Name: zoneName, ResourceRecordSetCount: submitted ? count : 2 } };
      }
      submitted = true;
      throw { Code, message, $metadata: { httpStatusCode } };
    });
    const queries = new QueryClient();
    const onGone = vi.fn();
    const onDismiss = vi.fn();
    const form = (
      <DeleteZoneDialog
        id={zoneId}
        name={zoneName}
        connection={connection}
        onGone={onGone}
        onDismiss={onDismiss}
        onDeleted={noop}
      />
    );
    const view = render(<Area form={form} queries={queries} />);
    const dialog = within(await screen.findByRole('dialog'));
    const input = dialog.getByRole('textbox');
    const submit = dialog.getByRole('button', { name: 'Delete' });
    fireEvent.change(input, { target: { value: zoneName } });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(dialog.queryByRole('group', { name: label })).toBeNull();
    fireEvent.click(submit);
    expect(await dialog.findByRole('group', { name: label })).toHaveFocus();
    expect(input).toHaveValue(zoneName);
    input.focus();
    view.rerender(<Area form={cloneElement(form)} queries={queries} />);
    expect(input).toHaveFocus();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(Code === 'NoSuchHostedZone' ? onGone : onDismiss).toHaveBeenCalledOnce();
  },
);
