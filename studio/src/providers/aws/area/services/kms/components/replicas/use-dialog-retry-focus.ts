import { useLayoutEffect, useRef, useState, type FocusEvent } from 'react';

import { useRotationRetryFocus } from '../rotation/use-rotation-retry-focus';

/**
 * Keeps the keyboard in a dialog whose Retry goes as its read starts: on the dialog's status line while the read goes
 * on or has failed again, then on its form, before the fields, once everything is `ready`. A focus that was moved
 * elsewhere in the meantime is left where it is.
 */
export function useDialogRetryFocus(ready: boolean) {
  const { heading: line, retryRegion } = useRotationRetryFocus();
  const form = useRef<HTMLDivElement>(null);
  const waiting = useRef(false);
  const [resumed, setResumed] = useState(false);

  // Follows the effect that gives the line the focus, so a read that is ready at once is resumed from too.
  useLayoutEffect(() => {
    if (!ready || !waiting.current) return;
    waiting.current = false;
    const target = form.current;
    if (target === null || line.current === null || target.ownerDocument.activeElement !== line.current) return;
    // Focusable for this alone: a press between the fields is not to put the focus on their form.
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'start', inline: 'nearest' });
  });

  return {
    form,
    /** The form itself has the focus, which it then shows. */
    resumed,
    formEvents: {
      onFocus: ({ target, currentTarget }: FocusEvent<HTMLElement>) => setResumed(target === currentTarget),
      onBlur: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
        if (target !== currentTarget) return;
        setResumed(false);
        currentTarget.removeAttribute('tabindex');
      },
    },
    line,
    lineEvents: {
      onBlur: () => {
        waiting.current = false;
      },
    },
    retryRegion,
    /** A Retry was pressed. */
    retrying: () => {
      waiting.current = true;
    },
  };
}
