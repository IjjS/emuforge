import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';

/**
 * Keeps the keyboard in a dialog whose Retry goes as its read starts, or as the connection is lost. The dialog's status
 * takes the focus and holds it while the read goes on, has `failed` again or waits for the connection; the form takes
 * it, before the fields, once the dialog is `ready` and `connected`. A focus that was moved elsewhere in the meantime is
 * left where it is.
 */
export function useDialogRetryFocus({
  ready,
  connected,
  failed,
}: {
  ready: boolean;
  connected: boolean;
  failed: boolean;
}) {
  const form = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLDivElement>(null);
  /** From the removal of a focused Retry for as long as the status holds the focus in its place. */
  const waiting = useRef(false);
  const [held, setHeld] = useState<'form' | 'status'>();

  const retryRegion = useCallback((region: HTMLDivElement | null) => {
    if (region === null) return;
    return () => {
      if (region.contains(region.ownerDocument.activeElement)) waiting.current = true;
    };
  }, []);

  useLayoutEffect(() => {
    if (!waiting.current || status.current === null) return;
    const { ownerDocument } = status.current;
    if (ownerDocument.activeElement === ownerDocument.body) {
      status.current.focus({ preventScroll: true });
      status.current.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    }
    if (ownerDocument.activeElement !== status.current) {
      waiting.current = false;
      return;
    }
    const target = form.current;
    // A form without fields is nowhere to resume. The status then says why there are none.
    if (!ready || !connected || target === null || target.textContent === '') return;
    // Focusable for this alone: a press between the fields is not to put the focus on their form.
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    // Only the title is above the form, so the start of the dialog shows both.
    const dialog = target.closest('[role="dialog"]');
    if (dialog !== null) dialog.scrollTop = 0;
  });

  // A failure is taller than the line it takes the place of, and an answer can bring fields that push the status down.
  useLayoutEffect(() => {
    if ((failed || ready) && waiting.current) status.current?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }, [failed, ready]);

  return {
    /** Which of the two has the focus itself, and shows it. */
    held,
    form,
    formEvents: {
      onFocus: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
        if (target === currentTarget) setHeld('form');
      },
      onBlur: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
        if (target !== currentTarget) return;
        setHeld(undefined);
        currentTarget.removeAttribute('tabindex');
      },
    },
    status,
    statusEvents: {
      onFocus: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
        // A press on the text of the status shows nothing.
        if (target === currentTarget && waiting.current) setHeld('status');
      },
      onBlur: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
        if (target !== currentTarget) return;
        waiting.current = false;
        setHeld(undefined);
      },
    },
    retryRegion,
  };
}
