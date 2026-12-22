import { createContext, useCallback, useContext, useEffect, useId, useRef, type ReactNode } from 'react';

export type DialogRefusalOccurrence = object | number | string;

const ClaimRefusal = createContext<((occurrence: DialogRefusalOccurrence) => boolean) | null>(null);

/** Keeps track of the last refusal even when a discard prompt temporarily hides the modal. */
export function DialogRefusalScope({ children }: { children: ReactNode }) {
  const lastRefusal = useRef<DialogRefusalOccurrence>(undefined);
  const claim = useCallback((occurrence: DialogRefusalOccurrence) => {
    if (Object.is(lastRefusal.current, occurrence)) return false;
    lastRefusal.current = occurrence;
    return true;
  }, []);

  return <ClaimRefusal value={claim}>{children}</ClaimRefusal>;
}

/**
 * Move focus to the displayed refusal, using its own text as the accessible name. Pass a stored result object or
 * submission ID that stays the same across renders and changes for each refusal. Use a span in inline slots,
 * such as a field error. A refusal with working focus or a pre-existing live region needs no wrapper.
 */
export function DialogRefusal({
  occurrence,
  as: Element = 'div',
  children,
}: {
  occurrence: DialogRefusalOccurrence | undefined;
  as?: 'div' | 'span';
  children: ReactNode;
}) {
  const target = useRef<HTMLElement>(null);
  const textId = useId();
  const claim = useContext(ClaimRefusal);

  useEffect(() => {
    const element = target.current;
    if (claim === null || occurrence === undefined || element === null || !claim(occurrence)) return;
    // A second submission can return another refusal while this same element still has focus.
    if (element === element.ownerDocument.activeElement) element.blur();
    element.focus();
  }, [claim, occurrence]);

  return (
    <Element
      ref={(element) => {
        target.current = element;
      }}
      role="group"
      tabIndex={-1}
      aria-labelledby={textId}
    >
      <Element id={textId}>{children}</Element>
    </Element>
  );
}
