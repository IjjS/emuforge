import Alert from '@cloudscape-design/components/alert';
import Button from '@cloudscape-design/components/button';
import ModalWrapper from '@cloudscape-design/components/test-utils/dom/modal';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useRef, useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { AreaRootContext } from '../area-root';
import { AreaModal } from './area-modal';
import { ConfirmDialog } from './confirm-dialog';
import { ConfirmNameDialog } from './confirm-name-dialog';
import { DialogRefusal } from './dialog-refusal';

const REFUSAL = 'Saving failed. The request was refused.';

function Area({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  return (
    <div ref={root}>
      <AreaRootContext value={root}>{children}</AreaRootContext>
    </div>
  );
}

type Slot = 'modal' | 'confirmation body' | 'named feedback' | 'named unavailable';

function RefusedSubmission({ slot, revision }: { slot: Slot; revision: number }) {
  const [failure, setFailure] = useState<number>();
  const handleSubmit = () => {
    setFailure((previous) => (previous ?? 0) + 1);
  };
  const refusal =
    failure === undefined ? undefined : (
      <DialogRefusal occurrence={failure} as="span">
        <strong>Saving failed.</strong> The request was refused.
      </DialogRefusal>
    );
  const body = `Current revision: ${String(revision)}`;
  if (slot === 'modal') {
    return (
      <AreaModal visible header="Action" footer={<Button onClick={handleSubmit}>Submit</Button>}>
        {body}
        {refusal}
      </AreaModal>
    );
  }
  const props = {
    visible: true,
    header: 'Action',
    action: 'Submit',
    pending: false,
    onConfirm: handleSubmit,
    onDismiss: () => undefined,
  };
  if (slot === 'confirmation body') {
    return (
      <ConfirmDialog
        {...props}
        body={
          <>
            {body}
            {refusal}
          </>
        }
        word="confirm"
      />
    );
  }
  return (
    <ConfirmNameDialog
      {...props}
      body={body}
      label="Name"
      name="confirm"
      feedback={slot === 'named feedback' ? refusal : undefined}
      unavailable={slot === 'named unavailable' ? refusal : undefined}
    />
  );
}

function renderCase(slot: Slot, revision = 1) {
  return (
    <StrictMode>
      <Area>
        <RefusedSubmission slot={slot} revision={revision} />
      </Area>
    </StrictMode>
  );
}

describe('AWS dialog refusal announcements', () => {
  it.each<Slot>(['modal', 'confirmation body', 'named feedback', 'named unavailable'])(
    'announces the displayed refusal once per submission in the %s',
    async (slot) => {
      const view = render(renderCase(slot));
      const dialog = await screen.findByRole('dialog');
      const content = within(new ModalWrapper(dialog).findContent().getElement());
      expect(content.queryByRole('group', { name: REFUSAL })).not.toBeInTheDocument();
      const textbox = within(dialog).queryByRole('textbox');
      if (textbox !== null) fireEvent.change(textbox, { target: { value: 'confirm' } });
      const submit = within(dialog).getByRole('button', { name: 'Submit' });

      const focused: EventTarget[] = [];
      const onFocus = (event: FocusEvent) => {
        if (event.target !== null) focused.push(event.target);
      };
      dialog.addEventListener('focusin', onFocus);
      try {
        fireEvent.click(submit);
        const refusal = content.getByRole('group', { name: REFUSAL });
        expect(refusal).toHaveFocus();
        expect(within(refusal).getByText('Saving failed.')).toBeInTheDocument();
        expect(within(refusal).getByText('The request was refused.')).toBeInTheDocument();
        expect(focused).toEqual([refusal]);

        view.rerender(renderCase(slot, 2));
        expect(content.getByText('Current revision: 2')).toBeInTheDocument();
        expect(focused).toEqual([refusal]);

        if (slot === 'named unavailable') {
          expect(submit).toBeDisabled();
        } else {
          fireEvent.click(submit);
          expect(refusal).toHaveFocus();
          expect(focused).toEqual([refusal, refusal]);
        }
      } finally {
        dialog.removeEventListener('focusin', onFocus);
      }
    },
  );

  it('leaves validation, progress and information alone and adds no announcement to existing focus or live feedback', async () => {
    function Dialog() {
      const focused = useRef<HTMLDivElement>(null);
      const [feedback, setFeedback] = useState('');
      return (
        <AreaModal visible header="Feedback">
          <Alert type="error">Choose a policy.</Alert>
          <Alert type="info">Loading the list.</Alert>
          <Alert type="info">Changes apply locally.</Alert>
          <div ref={focused} tabIndex={-1}>
            The first request was refused.
          </div>
          <Button onClick={() => focused.current?.focus()}>Show focused refusal</Button>
          <div role="status">{feedback}</div>
          <Button onClick={() => setFeedback('The second request was refused.')}>Show live refusal</Button>
        </AreaModal>
      );
    }

    render(
      <Area>
        <Dialog />
      </Area>,
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('group', { name: /choose|loading|changes apply/i })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Show focused refusal' }));
    const focused = within(dialog).getByText('The first request was refused.');
    expect(focused).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show live refusal' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('The second request was refused.');
    expect(focused).toHaveFocus();
    expect(within(dialog).queryByRole('group', { name: /request was refused/i })).not.toBeInTheDocument();
  });

  it('keeps a refusal that closes the dialog in the page feedback only', async () => {
    function Dialog() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <AreaModal visible={open} header="Action" footer={<Button onClick={() => setOpen(false)}>Submit</Button>} />
          {!open && <div role="alert">{REFUSAL}</div>}
        </>
      );
    }

    render(
      <Area>
        <Dialog />
      </Area>,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL);
    expect(screen.getAllByText(REFUSAL)).toHaveLength(1);
  });
});
