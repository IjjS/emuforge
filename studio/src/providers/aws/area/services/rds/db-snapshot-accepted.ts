import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useHandOverNote, type HandOverNote } from '../../components/page-flash';

// A write the emulator accepted, kept by the list it changed until the list is read again: a read that fails after it
// says so beside its own failure, and never as the write's.

/** The note that hands the accepted `operation` to the list page it leads to. */
export function acceptedNote(operation: string): HandOverNote {
  return { accepted: operation };
}

/** What a failed read says while the accepted `operation` has not been read back; `undefined` without one. */
export function refreshGuidance(operation: string | undefined, resources: string): string | undefined {
  return operation === undefined ? undefined : `${operation} succeeded. Could not refresh ${resources}.`;
}

/**
 * The operation accepted here or on the page that led here, until `items`, the list's answer, is a newer one; and what
 * records one accepted here.
 */
export function useAcceptedOperation(
  items: readonly unknown[] | undefined,
): [string | undefined, (operation: string) => void] {
  const note = useHandOverNote()?.['accepted'];
  const [handedRead, setHandedRead] = useState(false);
  const [here, setHere] = useState<{ operation: string; before: readonly unknown[] | undefined }>();
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  }, [items]);

  if (items !== undefined) {
    if (!handedRead) setHandedRead(true);
    if (here !== undefined && here.before !== items) setHere(undefined);
  }
  const accept = useCallback((operation: string) => {
    setHere({ operation, before: latest.current });
  }, []);
  const handed = !handedRead && typeof note === 'string' ? note : undefined;
  return [here?.operation ?? handed, accept];
}
