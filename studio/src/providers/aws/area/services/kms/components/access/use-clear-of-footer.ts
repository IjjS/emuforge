import { useCallback, useRef, type SyntheticEvent } from 'react';

/** The room of the outline that a file control draws around its button. */
const FILE_OUTLINE = 8;

/** How far `control` lies under the footer, but no further than its start can stay in view. */
function coveredBy(footer: HTMLElement, control: HTMLElement, dialog: Element): number {
  const isFile = control instanceof HTMLInputElement && control.type === 'file';
  // The focus of a file control is on an input of one pixel, which the browser brings into view without the button.
  const box = (isFile ? (control.parentElement ?? control) : control).getBoundingClientRect();
  // The element that sticks holds the footer's paddings, around what the dialog puts in it.
  const { top } = (footer.parentElement ?? footer).getBoundingClientRect();
  const covered = box.bottom + (isFile ? FILE_OUTLINE : 0) - top;
  return Math.max(0, Math.min(covered, box.top - dialog.getBoundingClientRect().top));
}

/**
 * Keeps the control in use clear of the sticky footer of its dialog where the browser alone does not: a file control
 * that takes the focus, a field typed into, and a footer that grows. It scrolls the dialog and never moves the focus.
 */
export function useClearOfFooter() {
  const content = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);

  const reveal = useCallback((control: EventTarget | null, most = Infinity) => {
    const dialog = content.current?.closest('[role="dialog"]');
    if (!dialog || footer.current === null) return;
    if (!(control instanceof HTMLElement) || !content.current?.contains(control)) return;
    const covered = coveredBy(footer.current, control, dialog);
    if (covered > 0 && covered <= most) dialog.scrollTop += covered;
  }, []);

  const footerRef = useCallback(
    (element: HTMLDivElement | null) => {
      footer.current = element;
      if (element === null || typeof ResizeObserver === 'undefined') return;
      let height: number | undefined;
      const observer = new ResizeObserver(([entry]) => {
        if (entry === undefined) return;
        const growth = entry.contentRect.height - (height ?? entry.contentRect.height);
        height = entry.contentRect.height;
        // What was covered before the footer grew was scrolled there, and is left where it is.
        if (growth > 0) reveal(element.ownerDocument.activeElement, growth);
      });
      observer.observe(element);
      return () => {
        footer.current = null;
        observer.disconnect();
      };
    },
    [reveal],
  );

  return {
    content,
    footer: footerRef,
    contentEvents: {
      // The browser brings any other control into view itself, and a press must not move what it is on.
      onFocus: ({ target }: SyntheticEvent) => {
        if (target instanceof HTMLInputElement && target.type === 'file') reveal(target);
      },
      onInput: ({ target }: SyntheticEvent) => reveal(target),
    },
  };
}
