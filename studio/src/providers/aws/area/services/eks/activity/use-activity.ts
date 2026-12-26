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

/** Why an action cannot be used, from its first 501 on, also after the failure itself is cleared. */
export function useUnavailable(operation: string, failure: RequestFailure | undefined): string | undefined {
  const [unavailable, setUnavailable] = useState(false);
  if (failure?.kind === 'not-implemented' && !unavailable) setUnavailable(true);
  return unavailable ? `${operation} is not implemented by the emulator.` : undefined;
}
