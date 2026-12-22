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
const LIVE_REGION = '[aria-live="polite"][aria-atomic="true"]';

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

function regionOf(dialog: HTMLElement) {
  const region = new ModalWrapper(dialog).findContent().find(LIVE_REGION)?.getElement();
  if (region === undefined) throw new Error('The open dialog has no refusal live region.');
  return region;
}

describe('AWS dialog refusal announcements', () => {
  it.each<Slot>(['modal', 'confirmation body', 'named feedback', 'named unavailable'])(
    'announces the displayed refusal once per submission in the %s',
    async (slot) => {
      const view = render(renderCase(slot));
      const dialog = await screen.findByRole('dialog');
      const region = regionOf(dialog);
      expect(region).toBeEmptyDOMElement();
      const textbox = within(dialog).queryByRole('textbox');
      if (textbox !== null) fireEvent.change(textbox, { target: { value: 'confirm' } });
      const submit = within(dialog).getByRole('button', { name: 'Submit' });

      const changes = new MutationObserver(() => undefined);
      changes.observe(region, { childList: true, subtree: true, characterData: true });
      const additions = () => changes.takeRecords().flatMap((change) => [...change.addedNodes]);
      try {
        fireEvent.click(submit);
        expect(regionOf(dialog)).toBe(region);
        expect(within(dialog).getByText('Saving failed.')).toBeInTheDocument();
        expect(within(dialog).getByText('The request was refused.')).toBeInTheDocument();
        const first = additions();
        expect(first.map((node) => node.textContent)).toEqual([REFUSAL]);

        view.rerender(renderCase(slot, 2));
        expect(within(dialog).getByText('Current revision: 2')).toBeInTheDocument();
        expect(additions()).toEqual([]);

        if (slot === 'named unavailable') {
          expect(submit).toBeDisabled();
        } else {
          fireEvent.click(submit);
          const second = additions();
          expect(second.map((node) => node.textContent)).toEqual([REFUSAL]);
          expect(second[0]).not.toBe(first[0]);
        }
      } finally {
        changes.disconnect();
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
    const region = regionOf(dialog);
    expect(region).toBeEmptyDOMElement();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Show focused refusal' }));
    expect(within(dialog).getByText('The first request was refused.')).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show live refusal' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('The second request was refused.');
    expect(region).toBeEmptyDOMElement();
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
    const region = regionOf(dialog);
    expect(region).toBeEmptyDOMElement();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(region).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL);
  });
});
