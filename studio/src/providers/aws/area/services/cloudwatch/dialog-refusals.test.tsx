import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

import { RequestError, requestFailure } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeleteAlarmDialog } from './components/delete-alarm-dialog';
import { ManageTagsDialog } from './components/manage-tags-dialog';
import { SetStateDialog } from './components/set-state-dialog';
import { deleteAlarm } from './delete-api';
import { SaveAlarmTagsError, saveAlarmTags } from './tags-api';
import { setAlarmState } from './try-api';

vi.mock('./delete-api', { spy: true });
vi.mock('./tags-api', { spy: true });
vi.mock('./try-api', { spy: true });

const endpoint = 'http://127.0.0.1:8537';
const name = 'queue-age';
const connection = { engineOrigin: endpoint, result: undefined };
const detail = 'The alarm change was refused.';

function refusal(operation: string) {
  return new RequestError(
    requestFailure(operation, { Code: 'ValidationException', message: detail, $metadata: { httpStatusCode: 400 } }),
  );
}

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext>
  );
}

function show(children: ReactNode) {
  const tree = () => (
    <MemoryRouter>
      <Area>{children}</Area>
    </MemoryRouter>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}

function modalContent() {
  const content = createWrapper(document.body).findModal()?.findContent();
  if (content === undefined) throw new Error('Missing CloudWatch dialog');
  return content;
}

beforeEach(() => vi.resetAllMocks());

it.each([
  { operation: 'DeleteAlarms', send: vi.mocked(deleteAlarm), action: 'Delete' },
  { operation: 'SetAlarmState', send: vi.mocked(setAlarmState), action: 'Set state' },
])('keeps the existing focus announcement for $operation', async ({ operation, send, action }) => {
  send.mockImplementation(async () => {
    throw refusal(operation);
  });
  const onDismiss = vi.fn();
  const props = { endpoint, name, unavailable: false, onUnavailable: vi.fn(), onDismiss };
  const rerender = show(
    action === 'Delete' ? (
      <DeleteAlarmDialog {...props} onDeleted={vi.fn()} />
    ) : (
      <SetStateDialog {...props} currentState="OK" onSet={vi.fn()} />
    ),
  );
  const dialog = await screen.findByRole('dialog');
  const content = modalContent();
  const input = content.findInput()?.findNativeInput() ?? content.findTextarea()?.findNativeTextarea();
  if (!input) throw new Error('Missing draft field');
  const select = content.findSelect();
  if (select !== null) {
    act(() => select.openDropdown());
    act(() => select.selectOptionByValue('ALARM'));
  }
  const draft = action === 'Delete' ? 'delete' : 'Testing an alarm manually';
  const field = input.getElement();
  fireEvent.change(field, { target: { value: draft } });
  const controls = within(dialog);

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(controls.getByRole('button', { name: action }));
    await waitFor(() => {
      expect(send).toHaveBeenCalledTimes(attempt);
      const alert = controls.getByRole('alert');
      expect(alert).toHaveTextContent(`${operation} failed`);
      expect(alert).toHaveTextContent(`ValidationException: ${detail}`);
      expect(content.findAlert()?.getElement()).toContainElement(document.activeElement as HTMLElement);
    });
    expect(field).toHaveValue(draft);
    field.focus();
    rerender();
    expect(field).toHaveFocus();
  }
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});

it.each([false, true])('updates the existing tag live region after a refusal (partial=%s)', async (partial) => {
  const initial = [
    { Key: 'first', Value: 'old' },
    { Key: 'second', Value: 'held' },
  ];
  const reread = vi.fn().mockResolvedValue({ value: partial ? initial.slice(1) : initial });
  const write = vi.mocked(saveAlarmTags);
  const operation = partial ? 'TagResource' : 'UntagResource';
  write.mockImplementation(async () => {
    throw new SaveAlarmTagsError(operation, partial, refusal(operation));
  });
  const onDismiss = vi.fn();
  const rerender = show(
    <ManageTagsDialog
      endpoint={endpoint}
      connection={connection}
      arn="arn:aws:cloudwatch:us-east-1:000000000000:alarm:queue-age"
      initialTags={initial}
      tags={{ value: undefined, failure: undefined, loading: false, refresh: reread }}
      unavailable={new Set()}
      onUnavailable={vi.fn()}
      onSaved={vi.fn()}
      onDismiss={onDismiss}
    />,
  );
  const dialog = await screen.findByRole('dialog');
  const controls = within(dialog);
  const region = controls.getByRole('alert');
  expect(region).toBeEmptyDOMElement();
  const content = modalContent();
  const editor = content.findAttributeEditor();
  if (editor === null) throw new Error('Missing tag editor');
  editor.findRow(1)?.findRemoveButton()?.click();
  editor.findAddButton().click();
  const input = editor.findRow(2)?.findField(1)?.findControl()?.findInput()?.findNativeInput().getElement();
  if (!input) throw new Error('Missing new tag field');
  fireEvent.change(input, { target: { value: 'draft' } });
  const save = controls.getByRole('button', { name: 'Save' });
  const message = partial
    ? `The removals were saved. The added and changed tags were not: TagResource: ${detail} (ValidationException)`
    : `UntagResource failed ValidationException: ${detail}`;

  for (let attempt = 1; attempt <= (partial ? 1 : 2); attempt += 1) {
    fireEvent.click(save);
    await waitFor(() => {
      expect(reread).toHaveBeenCalledTimes(attempt);
      expect(region).toHaveTextContent(message);
      expect(content.findAlert()?.getElement()).toContainElement(document.activeElement as HTMLElement);
    });
    expect(controls.getByRole('alert')).toBe(region);
    expect(input).toHaveValue('draft');
    input.focus();
    rerender();
    expect(input).toHaveFocus();
    expect(region).toHaveTextContent(message);
  }
  fireEvent.click(controls.getByRole('button', { name: 'Cancel' }));
  expect(onDismiss).toHaveBeenCalledOnce();
});
