import { useEffect, useEffectEvent, useRef, useState } from 'react';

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

/** Why an action cannot be used, from its first 501 on, also after the failure itself is cleared. */
export function useUnavailable(operation: string, failure: RequestFailure | undefined): string | undefined {
  const [unavailable, setUnavailable] = useState(false);
  if (failure?.kind === 'not-implemented' && !unavailable) setUnavailable(true);
  return unavailable ? `${operation} is not implemented by the emulator.` : undefined;
}
