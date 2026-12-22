import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

import '../styles/emulator-line.css';

export type DialogRefusalOccurrence = object | number | string;

const AnnounceRefusal = createContext<((occurrence: DialogRefusalOccurrence, text: string) => void) | null>(null);

/** A live region in the open modal, present before a submission can be refused. */
export function DialogRefusalAnnouncer({
  children,
  lastRefusalRef,
}: {
  children: ReactNode;
  lastRefusalRef: RefObject<DialogRefusalOccurrence | undefined>;
}) {
  const [announcement, setAnnouncement] = useState({ id: 0, text: '' });
  const announce = useCallback(
    (occurrence: DialogRefusalOccurrence, text: string) => {
      if (Object.is(lastRefusalRef.current, occurrence) || text === '') return;
      lastRefusalRef.current = occurrence;
      setAnnouncement((previous) => ({ id: previous.id + 1, text }));
    },
    [lastRefusalRef],
  );

  return (
    <AnnounceRefusal value={announce}>
      {children}
      <div className="aws-area-announcer aws-area-dialog-refusal-announcer" aria-live="polite" aria-atomic="true">
        {announcement.text !== '' && <span key={announcement.id}>{announcement.text}</span>}
      </div>
    </AnnounceRefusal>
  );
}

/**
 * Mark the displayed result of a refused submission. Pass the stored result object or a submission ID that
 * stays the same across renders and changes for each refusal. Use a span in inline slots, such as a field error.
 * A refusal with working focus or a pre-existing live region keeps that announcement and needs no marker.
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
  const content = useRef<HTMLElement>(null);
  const announce = useContext(AnnounceRefusal);

  useEffect(() => {
    const element = content.current;
    if (announce === null || occurrence === undefined || element === null) return;
    // Read the displayed heading and detail together, preserving breaks between rendered blocks.
    const text = (element.innerText ?? element.textContent ?? '').trim();
    announce(occurrence, text);
  }, [announce, occurrence]);

  return (
    <Element
      ref={(element) => {
        content.current = element;
      }}
    >
      {children}
    </Element>
  );
}
