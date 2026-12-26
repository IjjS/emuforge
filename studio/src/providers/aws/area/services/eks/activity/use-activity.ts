import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';

/** Runs `refresh` each time the page's count of refreshes grows, and not for the count the section opened with. */
export function useRefreshes(refreshes: number, refresh: () => void): void {
  const last = useRef(refreshes);
  const run = useEffectEvent(refresh);
  useEffect(() => {
    if (last.current === refreshes) return;
    last.current = refreshes;
    run();
  }, [refreshes]);
}

/** Room above a detail brought into view: on a narrow page the area's toolbar, 40 px high, sticks below Studio's bar. */
export const REVEAL_MARGIN = { scrollMarginTop: 48 } as const;

/**
 * Takes focus to the detail the user asked for and brings its start into view. The detail grows when its read
 * answers, so it is placed once more then, unless focus has left it. Nothing else moves the view: not a refresh, and
 * not another read of the same record.
 */
export function useReveal(ready: boolean) {
  const target = useRef<HTMLDivElement>(null);
  const waiting = useRef(false);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (asked === 0) return;
    waiting.current = true;
    target.current?.focus({ preventScroll: true });
  }, [asked]);
  useEffect(() => {
    const element = target.current;
    if (!waiting.current || element === null) return;
    if (ready) waiting.current = false;
    if (element.contains(document.activeElement)) element.scrollIntoView?.({ block: 'start' });
  }, [asked, ready]);
  return { target, reveal: () => setAsked((count) => count + 1) };
}

const isRadio = (target: EventTarget): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.type === 'radio';

/**
 * The handlers of the element around a list whose rows are radios: a click or Space on a row runs `reveal`, also when
 * the row is chosen already. An arrow key chooses the next row with a click of the browser's own, which does not run
 * it, so focus stays in the list and the next arrow goes on from there.
 */
export function useRowActivation(reveal: () => void) {
  const arrow = useRef(false);
  return {
    onKeyDownCapture: ({ key }: KeyboardEvent) => {
      arrow.current = key.startsWith('Arrow');
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      arrow.current = false;
      // Not every browser clicks a radio that is checked. Where one does, the default is stopped for a single reveal.
      if (event.key !== ' ' || !isRadio(event.target) || !event.target.checked) return;
      if (!event.currentTarget.contains(event.target)) return;
      event.preventDefault();
      reveal();
    },
    onClick: ({ target, currentTarget }: MouseEvent<HTMLElement>) => {
      const byArrow = arrow.current;
      arrow.current = false;
      // The list's preferences are a React child too, with radios of their own, but outside the element.
      if (!byArrow && isRadio(target) && currentTarget.contains(target)) reveal();
    },
  };
}

/** Why an action cannot be used, from its first 501 on, also after the failure itself is cleared. */
export function useUnavailable(operation: string, failure: RequestFailure | undefined): string | undefined {
  const [unavailable, setUnavailable] = useState(false);
  if (failure?.kind === 'not-implemented' && !unavailable) setUnavailable(true);
  return unavailable ? `${operation} is not implemented by the emulator.` : undefined;
}
