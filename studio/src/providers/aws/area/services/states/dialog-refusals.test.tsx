import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { cloneElement, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import { AreaRootContext } from '../../area-root';
import { DeleteStateMachineDialog } from './components/delete-state-machine-dialog';
import { ManageTagsDialog } from './components/manage-tags-dialog';
import { StopExecutionDialog } from './components/stop-execution-dialog';
import { EXECUTION_OPERATIONS, stopExecution } from './execution-api';
import { MACHINE_OPERATIONS, saveMachineTags, type TagWriteOperation } from './machine-api';
import { OPERATIONS } from './machines-api';

vi.mock('./execution-api', async (original) => ({
  ...(await original<typeof import('./execution-api')>()),
  stopExecution: vi.fn(),
}));
vi.mock('./machine-api', async (original) => ({
  ...(await original<typeof import('./machine-api')>()),
  saveMachineTags: vi.fn(),
}));

const ORIGIN = 'http://127.0.0.1:8537';
const ARN = 'arn:aws:states:us-east-1:000000000000:stateMachine:orders';
const DETAIL = 'Local policy refused this action.';
const PARTIAL = 'The removed tags were saved. The added and changed tags were not.';

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>{children}</AreaRootContext>
    </div>
  );
}

function open(content: ReactElement) {
  const client = new QueryClient();
  const area = () => (
    <QueryClientProvider client={client}>
      <Area>{cloneElement(content)}</Area>
    </QueryClientProvider>
  );
  const view = render(area());
  return () => view.rerender(area());
}

async function announce(dialog: HTMLElement, action: string, name: RegExp) {
  fireEvent.click(within(dialog).getByRole('button', { name: action }));
  const refusal = await waitFor(() => {
    const feedback = within(dialog).getByRole('group', { name });
    expect(feedback).toHaveFocus();
    return feedback;
  });
  expect(within(dialog).queryByRole('alert')).toBeNull();
  return refusal;
}

async function repeat(dialog: HTMLElement, action: string, name: RegExp, rerender: () => void) {
  const focused: EventTarget[] = [];
  dialog.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLElement && target.matches('[role="group"][tabindex="-1"]')) focused.push(target);
  });
  const first = await announce(dialog, action, name);
  expect(focused).toEqual([first]);
  const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
  act(() => cancel.focus());
  rerender();
  expect(cancel).toHaveFocus();
  expect(focused).toEqual([first]);
  const second = await announce(dialog, action, name);
  expect(focused).toEqual([first, second]);
}

function Tags({ onDismiss }: { onDismiss: () => void }) {
  const [unavailable, setUnavailable] = useState<TagWriteOperation>();
  return (
    <ManageTagsDialog
      endpoint={ORIGIN}
      arn={ARN}
      initialTags={{ old: '1', keep: '2' }}
      unavailable={unavailable}
      onUnavailable={setUnavailable}
      onSaved={vi.fn()}
      onDismiss={onDismiss}
    />
  );
}

function Stop({ onDismiss }: { onDismiss: () => void }) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <StopExecutionDialog
      endpoint={ORIGIN}
      arn={ARN}
      name="run"
      unavailable={unavailable}
      onUnavailable={() => setUnavailable(true)}
      onStopped={vi.fn()}
      onPendingChange={vi.fn()}
      onDismiss={onDismiss}
    />
  );
}

function Delete({ unavailable, onDismiss }: { unavailable: boolean; onDismiss: () => void }) {
  const [failure, setFailure] = useState<RequestFailure>();
  return (
    <DeleteStateMachineDialog
      visible
      name="orders"
      pending={false}
      failure={failure}
      unavailable={failure?.kind === 'not-implemented'}
      engineOrigin={ORIGIN}
      onDismiss={onDismiss}
      onConfirm={() =>
        setFailure(
          unavailable
            ? { kind: 'not-implemented', operation: OPERATIONS.deleteStateMachine }
            : { kind: 'access-denied', operation: OPERATIONS.deleteStateMachine, message: DETAIL },
        )
      }
    />
  );
}

beforeEach(() => vi.resetAllMocks());

describe('Step Functions open dialog refusals', () => {
  it('announces repeated partial tag failures with the saved and refused work', async () => {
    vi.mocked(saveMachineTags).mockRejectedValue(
      new RequestError({
        kind: 'other',
        operation: MACHINE_OPERATIONS.tagResource,
        code: 'TagFailure',
        message: DETAIL,
      }),
    );
    const onDismiss = vi.fn();
    const rerender = open(<Tags onDismiss={onDismiss} />);
    const dialog = await screen.findByRole('dialog');
    const editor = createWrapper(dialog).findAttributeEditor();
    const remove = editor?.findRow(1)?.findRemoveButton();
    if (!remove) throw new Error('Missing tag removal action.');
    fireEvent.click(remove.getElement());
    const draft = within(dialog).getByDisplayValue('2');
    fireEvent.change(draft, { target: { value: '3' } });
    const name = /TagResource failed.*Local policy refused.*The removed tags were saved/;
    await repeat(dialog, 'Save', name, rerender);
    expect(within(dialog).getByRole('group', { name })).toHaveTextContent(PARTIAL);
    expect(draft).toHaveValue('3');
    expect(saveMachineTags).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('announces unavailable tag saving when the response disables Save', async () => {
    vi.mocked(saveMachineTags).mockRejectedValue(
      new RequestError({
        kind: 'not-implemented',
        operation: MACHINE_OPERATIONS.tagResource,
      }),
    );
    open(<Tags onDismiss={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByDisplayValue('2'), { target: { value: '3' } });
    await announce(dialog, 'Save', /Not implemented by the emulator.*TagResource/);
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it.each([false, true])('announces stopping execution (unavailable=%s)', async (unavailable) => {
    vi.mocked(stopExecution).mockRejectedValue(
      new RequestError(
        unavailable
          ? { kind: 'not-implemented', operation: EXECUTION_OPERATIONS.stopExecution }
          : { kind: 'access-denied', operation: EXECUTION_OPERATIONS.stopExecution, message: DETAIL },
      ),
    );
    const onDismiss = vi.fn();
    const rerender = open(<Stop onDismiss={onDismiss} />);
    const dialog = await screen.findByRole('dialog');
    const cause = within(dialog).getByRole('textbox', { name: 'Cause' });
    fireEvent.change(cause, { target: { value: 'Local draft' } });
    if (unavailable) {
      await announce(dialog, 'Stop', /Not implemented by the emulator.*StopExecution/);
      expect(within(dialog).getByRole('button', { name: 'Stop' })).toBeDisabled();
    } else {
      await repeat(dialog, 'Stop', /Access denied.*StopExecution.*Local policy refused/, rerender);
      expect(stopExecution).toHaveBeenCalledTimes(2);
    }
    expect(cause).toHaveValue('Local draft');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it.each([false, true])('announces state machine deletion (unavailable=%s)', async (unavailable) => {
    const onDismiss = vi.fn();
    const rerender = open(<Delete unavailable={unavailable} onDismiss={onDismiss} />);
    const dialog = await screen.findByRole('dialog');
    const confirmation = within(dialog).getByRole('textbox');
    fireEvent.change(confirmation, { target: { value: 'orders' } });
    if (unavailable) {
      await announce(dialog, 'Delete', /Not implemented by the emulator.*DeleteStateMachine/);
      expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeDisabled();
    } else {
      await repeat(dialog, 'Delete', /Access denied.*DeleteStateMachine.*Local policy refused/, rerender);
    }
    expect(confirmation).toHaveValue('orders');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
