import { useLayoutEffect, useRef, type RefObject } from 'react';

const nameOf = (button: Element) => button.getAttribute('aria-label') ?? button.textContent;

/**
 * Cloudscape gives the focus back to what opened a dialog, which fails when that is natively disabled by then (a lost
 * connection, a read) or its row was drawn anew. The focus then goes to the control of the same name in `section`, or
 * to the panel's heading, which is always there. A focus that is anywhere else already is left alone.
 */
export function useFocusAfterDialog(open: boolean, section?: RefObject<HTMLElement | null>) {
  const heading = useRef<HTMLSpanElement>(null);
  const opener = useRef<Element>(null);

  useLayoutEffect(() => {
    if (open) {
      // The modal takes the focus only after this commit.
      opener.current = document.activeElement;
      return;
    }
    const from = opener.current;
    if (from === null) return;
    opener.current = null;
    // Let the modal give the focus back first.
    const frame = requestAnimationFrame(() => {
      const lost = () => {
        const { activeElement, body } = document;
        // A browser may keep a button that was just disabled as the active element until it next renders.
        return activeElement === null || activeElement === body || activeElement.matches(':disabled');
      };
      if (!lost()) return;
      const buttons = [...(section?.current?.querySelectorAll('button') ?? [])];
      const again =
        from instanceof HTMLButtonElement ? buttons.find((button) => nameOf(button) === nameOf(from)) : null;
      for (const target of [from, again, heading.current]) {
        if (target instanceof HTMLElement) target.focus();
        if (!lost()) return;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, section]);

  return heading;
}
