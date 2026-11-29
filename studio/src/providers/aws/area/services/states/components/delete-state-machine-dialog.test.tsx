import { fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { DeleteStateMachineDialog, type DeleteStateMachineDialogProps } from './delete-state-machine-dialog';

const NAME = 'orders';
const ENGINE = 'http://127.0.0.1:8611';

function Host({ children }: { children: ReactElement }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <AreaRootContext.Provider value={root}>
      <div ref={root}>{children}</div>
    </AreaRootContext.Provider>
  );
}

function dialog(props: Partial<DeleteStateMachineDialogProps> = {}): ReactElement {
  return (
    <Host>
      <DeleteStateMachineDialog
        visible
        name={NAME}
        pending={false}
        unavailable={false}
        failure={undefined}
        engineOrigin={ENGINE}
        onConfirm={vi.fn()}
        onDismiss={vi.fn()}
        {...props}
      />
    </Host>
  );
}

function typeName(value: string) {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
}

describe('DeleteStateMachineDialog', () => {
  it('names the machine in its header and says what the delete does', async () => {
    render(dialog());
    const modal = await screen.findByRole('dialog', { name: 'Delete state machine orders?' });
    expect(within(modal).getByText(/The state machine is removed from your local emulator/)).toBeInTheDocument();
    expect(
      within(modal).getByText(/A state machine with running executions is kept, marked Deleting/),
    ).toBeInTheDocument();
    expect(within(modal).getByText("To confirm, type the state machine's name.")).toBeInTheDocument();
  });

  it('keeps "Delete" disabled until the name is typed exactly', async () => {
    const onConfirm = vi.fn();
    render(dialog({ onConfirm }));
    await screen.findByRole('textbox');
    const remove = screen.getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();
    typeName('order');
    expect(remove).toBeDisabled();
    typeName('orders');
    expect(remove).toBeEnabled();
    fireEvent.click(remove);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('is inactive while the delete is out: both buttons disabled', async () => {
    render(dialog({ pending: true }));
    await screen.findByRole('textbox');
    typeName(NAME);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  });

  it('a refusal stays in the dialog with the emulator reason, and the name stays typed', async () => {
    const failure: RequestFailure = {
      kind: 'other',
      operation: 'DeleteStateMachine',
      code: 'ValidationException',
      message: 'The machine is busy.',
    };
    const view = render(dialog());
    await screen.findByRole('textbox');
    typeName(NAME);
    view.rerender(dialog({ failure }));
    expect(screen.getByRole('dialog', { name: 'Delete state machine orders?' })).toBeInTheDocument();
    expect(await screen.findByText(/The machine is busy\./)).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue(NAME);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it('a 501 shows "Not implemented by the emulator" with DeleteStateMachine, and the action is disabled', async () => {
    const onConfirm = vi.fn();
    const view = render(dialog({ onConfirm }));
    await screen.findByRole('textbox');
    typeName(NAME);
    view.rerender(dialog({ onConfirm, unavailable: true }));
    expect(screen.getByText('Not implemented by the emulator')).toBeInTheDocument();
    expect(screen.getByText(/DeleteStateMachine/)).toBeInTheDocument();
    const remove = screen.getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();
    fireEvent.click(remove);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
