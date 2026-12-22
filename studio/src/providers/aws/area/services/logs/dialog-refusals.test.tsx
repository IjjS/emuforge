import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { cloneElement, useRef, useState, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { RequestError } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { CreateLogStreamDialog } from './components/create-log-stream-dialog';
import { DeleteLogGroupDialog } from './components/delete-log-group-dialog';
import { DeleteLogStreamDialog } from './components/delete-log-stream-dialog';
import { EditRetentionDialog } from './components/edit-retention-dialog';
import { ManageTagsDialog } from './components/manage-tags-dialog';
import { PutEventsForm } from './components/put-events-form';

const endpoint = 'http://127.0.0.1:8310';
const name = 'orders';
const message = 'The emulator refused this change.';
const noop = () => undefined;
const props = { endpoint, name, onUnavailable: noop, unavailable: false, onDeleted: noop, onDismiss: noop };

function Area({ children, revision }: { children: ReactNode; revision: number }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root} data-revision={revision}>
        {children}
      </div>
    </AreaRootContext>
  );
}

afterEach(() => vi.restoreAllMocks());

it.each([
  {
    operation: 'PutLogEvents',
    button: 'Put log events',
    field: 'Message',
    form: <PutEventsForm {...props} group={name} stream={name} onPut={noop} />,
  },
  {
    operation: 'CreateLogStream',
    button: 'Create log stream',
    field: 'Log stream name',
    form: <CreateLogStreamDialog {...props} group={name} onCreated={noop} />,
  },
  {
    operation: 'PutRetentionPolicy',
    button: 'Save',
    form: <EditRetentionDialog {...props} retention={7} unavailable={new Set()} onSaved={noop} />,
  },
  {
    operation: 'DeleteLogGroup',
    button: 'Delete',
    field: /type/i,
    form: <DeleteLogGroupDialog {...props} protectedFromDeletion={false} />,
  },
  {
    operation: 'DeleteLogStream',
    button: 'Delete',
    field: /type/i,
    form: <DeleteLogStreamDialog {...props} group={name} />,
  },
])('focuses $operation refusals once per submitted result', async ({ operation, button, field, form }) => {
  const failure = new RequestError({ kind: 'other', operation, code: 'Refused', message });
  const send = vi.spyOn(CloudWatchLogsClient.prototype, 'send').mockRejectedValue(failure);
  const view = render(<Area revision={1}>{form}</Area>);
  const modal = await screen.findByRole('dialog');
  const dialog = within(modal);
  const input = field === undefined ? undefined : dialog.getByRole('textbox', { name: field });
  if (input !== undefined) fireEvent.change(input, { target: { value: name } });
  const submit = dialog.getByRole('button', { name: button });
  const announcements: EventTarget[] = [];
  modal.addEventListener('focusin', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('[role="group"][aria-labelledby]')) announcements.push(target);
  });
  const accessibleName = new RegExp(`${operation} failed.*${message.replace('.', '\\.')}`);
  expect(dialog.queryByRole('group', { name: accessibleName })).toBeNull();

  for (const attempt of [1, 2]) {
    fireEvent.click(submit);
    const refusal = await dialog.findByRole('group', { name: accessibleName });
    expect(refusal).toHaveFocus();
    expect(announcements).toHaveLength(attempt);
    view.rerender(<Area revision={attempt + 1}>{cloneElement(form)}</Area>);
    expect(announcements).toHaveLength(attempt);
    expect(dialog.queryByRole('alert')).toBeNull();
    if (input !== undefined) expect(input).toHaveValue(name);
  }
  expect(send).toHaveBeenCalledTimes(2);
  expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});

it('focuses the refusal and the warning together after part of a tag save succeeds', async () => {
  const failure = new RequestError({ kind: 'other', operation: 'TagLogGroup', code: 'Refused', message });
  const send = vi.spyOn(CloudWatchLogsClient.prototype, 'send').mockRejectedValue(failure);
  const initialTags = { old: 'before' };
  const refresh = vi.fn();

  function Editor({ revision }: { revision: number }) {
    return (
      <Area revision={revision}>
        <ManageTagsDialog
          {...props}
          connection={{ engineOrigin: endpoint, result: undefined }}
          initialTags={initialTags}
          tags={{ value: initialTags, refresh, loading: false, failure: undefined }}
          unavailable={new Set()}
          onSaved={noop}
        />
      </Area>
    );
  }

  const view = render(<Editor revision={1} />);
  const modal = await screen.findByRole('dialog');
  const dialog = within(modal);
  const key = dialog.getByRole('textbox', { name: 'Key' });
  fireEvent.change(key, { target: { value: 'new' } });
  const save = dialog.getByRole('button', { name: 'Save' });
  for (const attempt of [1, 2]) {
    send.mockResolvedValueOnce(undefined);
    fireEvent.click(save);
    const refusal = await dialog.findByRole('group', {
      name: /TagLogGroup failed.*The emulator refused this change.*The tags removed in this save are already removed/,
    });
    expect(refusal).toHaveFocus();
    expect(refresh).toHaveBeenCalledTimes(attempt);
    expect(key).toHaveValue('new');
    save.focus();
    view.rerender(<Editor revision={attempt + 1} />);
    expect(save).toHaveFocus();
  }
  expect(send).toHaveBeenCalledTimes(4);
});

it('announces a new unsupported PutLogEvents response and does not announce the cached unavailable state again', async () => {
  vi.spyOn(CloudWatchLogsClient.prototype, 'send').mockRejectedValue(
    new RequestError({ kind: 'not-implemented', operation: 'PutLogEvents' }),
  );
  function Editor() {
    const [unavailable, setUnavailable] = useState(false);
    const [open, setOpen] = useState(true);
    return (
      <Area revision={1}>
        <button onClick={() => setOpen(true)}>Open</button>
        {open && (
          <PutEventsForm
            {...props}
            group={name}
            stream={name}
            unavailable={unavailable}
            onUnavailable={() => setUnavailable(true)}
            onDismiss={() => setOpen(false)}
            onPut={noop}
          />
        )}
      </Area>
    );
  }

  render(<Editor />);
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox', { name: 'Message' }), { target: { value: name } });
  fireEvent.click(dialog.getByRole('button', { name: 'Put log events' }));
  const label = /Not implemented by the emulator.*PutLogEvents/;
  expect(await dialog.findByRole('group', { name: label })).toHaveFocus();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  const reopened = within(await screen.findByRole('dialog'));
  expect(reopened.getByRole('group', { name: label })).not.toHaveFocus();
  expect(reopened.getByRole('button', { name: 'Put log events' })).toBeDisabled();
});
