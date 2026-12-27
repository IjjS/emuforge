import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useHandOverNote, type HandOverNote } from '../../components/page-flash';

// A write the emulator accepted, kept by the page that shows what it changed until that is read again: a read that
// fails after it says so beside its own failure, and never as the write's.

/** The note that hands the accepted `operation` to the page it leads to. */
export function acceptedNote(operation: string): HandOverNote {
  return { accepted: operation };
}

/** What a failed read says while the accepted `operation` has not been read back; `undefined` without one. */
export function refreshGuidance(operation: string | undefined, resources: string): string | undefined {
  return operation === undefined ? undefined : `${operation} succeeded. Could not refresh ${resources}.`;
}

/**
 * The operation accepted here or on the page that led here, until `answer`, the page's read, is a newer one; and what
 * records one accepted here.
 */
export function useAcceptedOperation(answer: unknown): [string | undefined, (operation: string) => void] {
  const note = useHandOverNote()?.['accepted'];
  const [handedRead, setHandedRead] = useState(false);
  const [here, setHere] = useState<{ operation: string; before: unknown }>();
  const latest = useRef(answer);
  useLayoutEffect(() => {
    latest.current = answer;
  }, [answer]);

  if (answer !== undefined) {
    if (!handedRead) setHandedRead(true);
    if (here !== undefined && here.before !== answer) setHere(undefined);
  }
  const accept = useCallback((operation: string) => {
    setHere({ operation, before: latest.current });
  }, []);
  const handed = !handedRead && typeof note === 'string' ? note : undefined;
  return [here?.operation ?? handed, accept];
}
