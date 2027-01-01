import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { AreaRootContext } from '../../../../area-root';
import { AccessDialog } from './access-dialog';

const INSTRUCTION = 'Not connected. Reconnect to submit.';

async function open(initial: Partial<ComponentProps<typeof AccessDialog>> = {}) {
  const onDismiss = vi.fn();
  const onSubmit = vi.fn();
  function Page(props: Partial<ComponentProps<typeof AccessDialog>>) {
    const root = useRef<HTMLDivElement>(null);
    return (
      <div ref={root}>
        <AreaRootContext.Provider value={root}>
          <AccessDialog
            title="Change key"
            submitLabel="Save"
            pending={false}
            disabled={false}
            onDismiss={onDismiss}
            onSubmit={onSubmit}
            {...props}
          >
            <input aria-label="Reason" />
            <div data-testid="file">
              <input type="file" aria-label="Choose file" />
            </div>
          </AccessDialog>
        </AreaRootContext.Provider>
      </div>
    );
  }
  const view = render(<Page {...initial} />);
  await screen.findByRole('dialog');
  return {
    onDismiss,
    onSubmit,
    submit: screen.getByRole('button', { name: 'Save' }),
    update: (props: Partial<ComponentProps<typeof AccessDialog>>) => view.rerender(<Page {...props} />),
  };
}

const instruction = () => screen.queryAllByText(INSTRUCTION).find((each) => !each.closest('button, [role="tooltip"]'));

/** From what has the focus, with the key code that Cloudscape's modal reads and user-event leaves out. */
const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape', keyCode: 27 });

it('keeps the focused submit and Escape through a lost connection', async () => {
  const { onDismiss, onSubmit, submit, update } = await open();
  const user = userEvent.setup();
  act(() => submit.focus());

  update({ disconnected: true });
  expect(submit).toHaveFocus();
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  expect(submit).toHaveAccessibleDescription(INSTRUCTION);
  await user.keyboard('{Enter}');
  await user.click(submit);
  expect(onSubmit).not.toHaveBeenCalled();

  // The pointer shows the reason in a tooltip, which takes an Escape of its own.
  await user.unhover(submit);
  await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  expect(submit).toHaveFocus();
  pressEscape();
  expect(onDismiss).toHaveBeenCalledOnce();
});

it('keeps the focused submit over the read that a reconnection starts', async () => {
  const { onSubmit, submit, update } = await open();
  const user = userEvent.setup();
  act(() => submit.focus());
  update({ disabled: true, disconnected: true });

  update({ disabled: true });
  expect(instruction()).toBeUndefined();
  expect(submit).toHaveFocus();
  expect(submit).toHaveAttribute('aria-disabled', 'true');
  expect(submit).not.toHaveAccessibleDescription(INSTRUCTION);
  await user.keyboard('{Enter}');
  expect(onSubmit).not.toHaveBeenCalled();

  update({});
  expect(submit).toHaveFocus();
  expect(submit).toBeEnabled();
  expect(submit).not.toHaveAttribute('aria-disabled');
  await user.keyboard('{Enter}');
  expect(onSubmit).toHaveBeenCalledOnce();

  // Recovered, it is disabled as in any other dialog.
  update({ disabled: true });
  expect(submit).toBeDisabled();
});

it('shows the instruction before the buttons, outside a live region, and leaves the field in use alone', async () => {
  const { submit, update } = await open();
  const user = userEvent.setup();
  const field = screen.getByRole('textbox', { name: 'Reason' });
  await user.type(field, 'rot');
  const scroll = vi.fn();
  field.scrollIntoView = scroll;

  update({ disconnected: true });
  const shown = instruction();
  expect(shown).toBeVisible();
  expect(shown?.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(shown?.compareDocumentPosition(cancel)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(shown?.compareDocumentPosition(field)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  expect(field).toHaveFocus();
  expect(scroll).not.toHaveBeenCalled();
  await user.keyboard('ation');
  expect(field).toHaveValue('rotation');
  expect(submit).toHaveAttribute('aria-disabled', 'true');

  update({});
  expect(instruction()).toBeUndefined();
  expect(field).toHaveFocus();
});

it('leaves a pending submit as it is and gives the instruction once it has ended', async () => {
  const { onDismiss, submit, update } = await open({ pending: true });
  act(() => submit.focus());

  update({ pending: true, disconnected: true });
  expect(instruction()).toBeUndefined();
  expect(submit).toHaveFocus();
  expect(submit).not.toHaveAccessibleDescription();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  pressEscape();
  expect(onDismiss).not.toHaveBeenCalled();

  update({ disconnected: true });
  expect(instruction()).toBeVisible();
  expect(submit).toHaveFocus();
  pressEscape();
  expect(onDismiss).toHaveBeenCalledOnce();
});

it('disables the submit natively and says nothing of the connection by default', async () => {
  const { submit } = await open({ disabled: true });
  expect(submit).toBeDisabled();
  expect(submit).not.toHaveAccessibleDescription();
  expect(instruction()).toBeUndefined();
});

describe('with the sticky footer over the content', () => {
  const FOOTER_TOP = 500;

  /** Lays out what jsdom does not: the dialog from 0, the footer at FOOTER_TOP and `control` up to `bottom`. */
  function place(control: Element, bottom: number, height = 32) {
    const footer = screen.getByRole('button', { name: 'Cancel' }).parentElement?.parentElement?.parentElement;
    const rect = (top: number, end: number) => () => new DOMRect(0, top, 300, end - top);
    if (!footer) throw new Error('Expected the footer.');
    footer.getBoundingClientRect = rect(FOOTER_TOP, 585);
    screen.getByRole('dialog').getBoundingClientRect = rect(0, 585);
    control.getBoundingClientRect = rect(bottom - height, bottom);
  }

  it('keeps the room of the instruction while connected, so the footer does not grow', async () => {
    const { update } = await open();
    update({ disconnected: true });
    // Its width is what puts it on a line of its own in a narrow footer, with or without the instruction.
    const room = instruction()?.closest('[style*="36ch"]');
    expect(room).toBeInTheDocument();
    update({});
    expect(room).toBeInTheDocument();
    expect(room).toBeEmptyDOMElement();
  });

  it('scrolls a file control that takes the focus clear of the footer, with its outline', async () => {
    await open();
    const file = screen.getByLabelText('Choose file');
    // The browser has the input of one pixel in view; its button is what is covered.
    place(screen.getByTestId('file'), FOOTER_TOP + 20);
    act(() => file.focus());
    expect(screen.getByRole('dialog').scrollTop).toBe(28);
    expect(file).toHaveFocus();
  });

  it('scrolls a covered field clear when it is typed into, and leaves one in view and a press alone', async () => {
    await open();
    const dialog = screen.getByRole('dialog');
    const field = screen.getByRole('textbox', { name: 'Reason' });
    place(field, FOOTER_TOP);
    act(() => field.focus());
    fireEvent.input(field, { target: { value: 'a' } });
    expect(dialog.scrollTop).toBe(0);

    place(field, FOOTER_TOP + 12);
    act(() => field.blur());
    act(() => field.focus());
    expect(dialog.scrollTop).toBe(0);
    fireEvent.input(field, { target: { value: 'ab' } });
    expect(dialog.scrollTop).toBe(12);
    expect(field).toHaveFocus();
  });

  it('keeps the start of a field taller than the room above the footer in view', async () => {
    await open();
    const field = screen.getByRole('textbox', { name: 'Reason' });
    place(field, FOOTER_TOP + 100, 580);
    fireEvent.input(field, { target: { value: 'a' } });
    expect(screen.getByRole('dialog').scrollTop).toBe(20);
  });

  it('follows a footer that grows, and never undoes a scroll that covered the field before', async () => {
    let resize: ((height: number) => void) | undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly #report: ResizeObserverCallback;
        constructor(report: ResizeObserverCallback) {
          this.#report = report;
        }
        observe(element: Element) {
          if (!element.contains(screen.queryByRole('button', { name: 'Cancel' }))) return;
          if (element.getAttribute('style')?.includes('flex') !== true) return;
          resize = (height) =>
            this.#report(
              [{ target: element, contentRect: new DOMRect(0, 0, 300, height) } as unknown as ResizeObserverEntry],
              this as unknown as ResizeObserver,
            );
        }
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      await open();
      const dialog = screen.getByRole('dialog');
      const field = screen.getByRole('textbox', { name: 'Reason' });
      act(() => field.focus());
      resize?.(60);
      place(field, FOOTER_TOP + 20);
      resize?.(80);
      expect(dialog.scrollTop).toBe(20);
      expect(field).toHaveFocus();

      place(field, FOOTER_TOP + 200);
      resize?.(100);
      expect(dialog.scrollTop).toBe(20);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
