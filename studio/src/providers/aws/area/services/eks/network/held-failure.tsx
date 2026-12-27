import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';
import { readFailureState } from '../../../components/failure-states';
import type { HeldChoices } from './held-choices';

interface HeldFailureProps<T> {
  held: HeldChoices<T>;
  connection: AreaConnection;
  things: string;
  /** Takes the focus when a retry succeeds and removes the button that had it. */
  pickerRef: RefObject<{ focus: () => void } | null>;
}

export function HeldFailure<T>({ held, connection, things, pickerRef }: HeldFailureProps<T>) {
  const removedFocus = useRef(false);
  const failureRef = useCallback((element: HTMLDivElement | null) => {
    if (element === null) return undefined;
    // Runs before the removal, while the browser still knows what has the focus.
    return () => {
      removedFocus.current = element.contains(document.activeElement);
    };
  }, []);
  useLayoutEffect(() => {
    if (removedFocus.current) pickerRef.current?.focus();
    removedFocus.current = false;
  });

  if (held.failure === undefined) return null;
  const { type, first, detail } = readFailureState(held.failure, connection, things);
  return (
    <div ref={failureRef}>
      <StatusIndicator type={type}>{first}</StatusIndicator>
      {detail !== undefined && <Box color="text-body-secondary">{detail}</Box>}
      <Button formAction="none" loading={held.retrying} loadingText={`Loading ${things}`} onClick={held.retry}>
        Retry
      </Button>
    </div>
  );
}
