import createWrapper from '@cloudscape-design/components/test-utils/dom';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { useRef, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { AreaRootContext } from '../../../area-root';
import { DeleteStateMachineDialog, type DeleteStateMachineDialogProps } from './delete-state-machine-dialog';

// The dialog is a Cloudscape modal, so what is inside it is found with Cloudscape's test utils. The modal mounts into the
// area's root after a microtask, hence every lookup waits for it.

const ui = createWrapper();
const NAME = 'orders';
const ENGINE = 'http://127.0.0.1:8611';
const BODY =
  'The state machine is removed from your local emulator. This cannot be undone. A state machine with running executions is kept, marked Deleting, until they stop.';
const LABEL = "To confirm, type the state machine's name.";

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

function modal() {
  const found = ui.findModal();
  if (found === null || !found.isVisible()) {
    throw new Error('Expected the delete dialog to be open');
  }
  return found;
}

/** The dialog once it is open: its name field, and its Cancel and Delete buttons. */
async function controls() {
  return waitFor(() => {
    const found = modal();
    const field = found.findContent().findInput()?.findNativeInput().getElement();
    const [cancel, action] = found.findFooter()?.findAllButtons() ?? [];
    if (!field || !action || !cancel) {
      throw new Error('Expected the delete controls');
    }
    return { modal: found, field, cancel: cancel.getElement(), action: action.getElement() };
  });
}

/** The text of the dialog's content: its body, its field's label and any alert the refusal shows. */
function contentText(): string {
  return modal().findContent().getElement().textContent ?? '';
}

describe('DeleteStateMachineDialog', () => {
  it('names the machine in its header, says what the delete does, and labels the field', async () => {
    render(dialog());
    const { modal: found, field } = await controls();
    expect(found.getElement()).toHaveAccessibleName('Delete state machine orders?');
    expect(
      found
        .findContent()
        .findAllBoxes()
        .map((box) => box.getElement().textContent),
    ).toContain(BODY);
    expect(field).toHaveAccessibleName(LABEL);
  });

  it('keeps Delete disabled until the name is typed exactly, then sends the confirmation once', async () => {
    const onConfirm = vi.fn();
    render(dialog({ onConfirm }));
    const { field, action } = await controls();
    expect(action).toBeDisabled();
    for (const value of ['order', 'Orders', ` ${NAME}`, `${NAME} `]) {
      fireEvent.change(field, { target: { value } });
      expect(action).toBeDisabled();
    }
    fireEvent.change(field, { target: { value: NAME } });
    expect(action).toBeEnabled();
    fireEvent.click(action);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('has both buttons inactive while the delete is out, and sends nothing', async () => {
    const onConfirm = vi.fn();
    const onDismiss = vi.fn();
    render(dialog({ pending: true, onConfirm, onDismiss }));
    const { field, action, cancel } = await controls();
    fireEvent.change(field, { target: { value: NAME } });
    expect(action).toBeDisabled();
    expect(cancel).toBeDisabled();
    fireEvent.click(action);
    fireEvent.click(cancel);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it.each<[string, RequestFailure, string[]]>([
    [
      'access denied',
      { kind: 'access-denied', operation: 'DeleteStateMachine', message: 'The role is not allowed.' },
      ['DeleteStateMachine was refused: The role is not allowed.'],
    ],
    [
      'an emulator that did not answer',
      { kind: 'emulator-did-not-answer', operation: 'DeleteStateMachine', message: 'Timed out.' },
      ['DeleteStateMachine failed. Timed out.'],
    ],
    [
      'another refusal',
      { kind: 'other', operation: 'DeleteStateMachine', code: 'ValidationException', message: 'The machine is busy.' },
      ['DeleteStateMachine failed', 'ValidationException: The machine is busy.'],
    ],
  ])(
    'a refusal of %s stays in the dialog with DeleteStateMachine, and the name stays typed',
    async (_, failure, shown) => {
      const view = render(dialog());
      const before = await controls();
      fireEvent.change(before.field, { target: { value: NAME } });
      view.rerender(dialog({ failure }));
      await waitFor(() => {
        for (const text of shown) {
          expect(contentText()).toContain(text);
        }
      });
      const { field, action } = await controls();
      expect(field).toHaveValue(NAME);
      expect(action).toBeEnabled();
    },
  );

  it('a 501 names DeleteStateMachine, keeps the typed name, and disables the action: Enter sends nothing', async () => {
    const onConfirm = vi.fn();
    const view = render(dialog({ onConfirm }));
    const before = await controls();
    fireEvent.change(before.field, { target: { value: NAME } });
    view.rerender(dialog({ onConfirm, unavailable: true }));
    await waitFor(() => {
      expect(contentText()).toContain('Not implemented by the emulator');
    });
    expect(contentText()).toContain('The emulator answered 501 Not Implemented for DeleteStateMachine.');
    const { field, action } = await controls();
    expect(field).toHaveValue(NAME);
    expect(action).toBeDisabled();
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(action);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
