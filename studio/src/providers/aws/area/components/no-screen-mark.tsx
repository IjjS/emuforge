import './no-screen-mark.css';

import Icon from '@cloudscape-design/components/icon';
import {
  borderRadiusPopover,
  borderWidthPopover,
  colorBackgroundPopover,
  colorBorderPopover,
  colorTextBodyDefault,
  fontFamilyBase,
  fontSizeBodyS,
  lineHeightBodyS,
  spaceStaticXs,
  spaceStaticXxxs,
} from '@cloudscape-design/design-tokens';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { AREA_ROOT_CLASS } from '../styles/root-class';

/** The status of an entry without a screen (issue 650): the mark's words, and the link's description (issue 699). */
export const NO_SCREEN_WORDS = 'No screen yet';

/**
 * The mark's colour: Cloudscape's status-error text token, which `Icon`'s `error` variant draws with. Of the
 * status-error tokens it is the lightest red that keeps 3:1 against the side navigation's background in both modes
 * (issue 699, R5.2); `no-screen-mark.test.tsx` holds the ratio.
 */
export const NO_SCREEN_MARK_VARIANT = 'error';

/**
 * The quiet mark's colour, where many parts without a screen stand side by side (the landing page, issue 699): the
 * subtle icon token, which `Icon`'s `subtle` variant draws with, so the run reads as "not started" rather than as
 * failures and leaves the cards with a screen to stand out. `landing-page.test.ts` holds its 3:1.
 */
export const NO_SCREEN_QUIET_MARK_VARIANT = 'subtle';

/**
 * The mark of an entry without a screen (issue 699, R5.2, R5.3); `quiet` draws it in the subtle colour instead: Cloudscape's "not started" status icon in the link's
 * `icon` slot, which `SideNavigation` draws at the far left of the link, before its name. Hidden from assistive
 * technology: the link's description says it (R5.5).
 */
export function NoScreenMark({ quiet = false }: { quiet?: boolean }) {
  return <Icon name="status-not-started" variant={quiet ? NO_SCREEN_QUIET_MARK_VARIANT : NO_SCREEN_MARK_VARIANT} />;
}

/** The words' own custom properties, from Cloudscape's tokens; `no-screen-mark.css` reads only these. */
const WORDS_STYLE = {
  '--aws-area-no-screen-mark-background': colorBackgroundPopover,
  '--aws-area-no-screen-mark-border-colour': colorBorderPopover,
  '--aws-area-no-screen-mark-border-width': borderWidthPopover,
  '--aws-area-no-screen-mark-radius': borderRadiusPopover,
  '--aws-area-no-screen-mark-colour': colorTextBodyDefault,
  '--aws-area-no-screen-mark-font-family': fontFamilyBase,
  '--aws-area-no-screen-mark-font-size': fontSizeBodyS,
  '--aws-area-no-screen-mark-line-height': lineHeightBodyS,
  '--aws-area-no-screen-mark-padding-block': spaceStaticXxxs,
  '--aws-area-no-screen-mark-padding-inline': spaceStaticXs,
} as CSSProperties;

/** The listeners the words are shown and hidden by, on the entry's list item and its link. */
function watchEntry(
  item: HTMLElement,
  anchor: HTMLAnchorElement,
  words: () => HTMLElement | null,
  onChange: (change: Partial<Shown>) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  item.addEventListener('mouseenter', () => onChange({ pointer: true, superseded: false }), { signal });
  // Esc's dismissal holds until the pointer leaves both the entry and the words, or the link loses focus.
  item.addEventListener(
    'mouseleave',
    (event) => {
      const onWords = event.relatedTarget instanceof Node && words()?.contains(event.relatedTarget) === true;
      // Onto the words: one change, so they are never hidden between the entry and the words.
      onChange(onWords ? { pointer: false, onWords: true } : { pointer: false, dismissed: false });
    },
    { signal },
  );
  anchor.addEventListener('focus', () => onChange({ focus: true, superseded: false }), { signal });
  anchor.addEventListener('blur', () => onChange({ focus: false, dismissed: false }), { signal });
  return () => controller.abort();
}

/** Sent on `window` when an entry's words are shown, with their id: every other entry's words hide. */
const WORDS_SHOWN_EVENT = 'aws-area-no-screen-words-shown';

/** The room, in CSS pixels, between the end of an entry's name and the words drawn after it. */
const WORDS_GAP = 8;

interface Shown {
  /** The pointer is over the entry's list item. */
  pointer: boolean;
  /** The pointer is over the words. */
  onWords: boolean;
  focus: boolean;
  /** Hidden by Esc, until the pointer leaves the entry or the link loses focus. */
  dismissed: boolean;
  /** Hidden because another entry's words were shown after these, until the entry is entered or focused again. */
  superseded: boolean;
}

interface Entry {
  item: HTMLElement;
  anchor: HTMLAnchorElement;
  root: HTMLElement;
  /** The empty slot after the link, which keeps the words' room at the row's end. */
  slot: HTMLElement;
}

/** The box of the link's text: its name and the mark before it, not the link's whole row. */
function textBox(anchor: HTMLAnchorElement): DOMRect {
  if (typeof document.createRange === 'function') {
    const range = document.createRange();
    range.selectNodeContents(anchor);
    if (typeof range.getBoundingClientRect === 'function') return range.getBoundingClientRect();
  }
  return anchor.getBoundingClientRect();
}

/**
 * Where the shown words go: out of the rows' flow (fixed, in the area's root), at the entry's height, in the room the
 * entry's slot keeps at the row's end (`reserveRoom`), so they lie inside the navigation at every width and cover no
 * link's text: just after the name. A row with less room than the words (before the room is measured) puts them at
 * its own end, still inside the navigation.
 */
function wordsPosition(
  text: DOMRect,
  row: DOMRect,
  words: { width: number; height: number },
): { left: number; top: number } {
  const top = text.top + (text.height - words.height) / 2;
  if (row.right - text.right >= words.width + WORDS_GAP) return { left: text.right + WORDS_GAP, top };
  return { left: Math.max(row.left, row.right - words.width), top };
}

/**
 * Keeps the words' room at the row's end: the slot as wide as the words and the gap before them, no wider, so a long
 * name wraps before it. The words are measured as they are drawn, hidden from sight for the measure.
 */
function reserveRoom(slot: HTMLElement, words: HTMLElement) {
  const { hidden } = words;
  const { visibility } = words.style;
  words.hidden = false;
  words.style.visibility = 'hidden';
  const width = words.getBoundingClientRect().width;
  words.hidden = hidden;
  words.style.visibility = visibility;
  slot.style.minInlineSize = `${String(Math.ceil(width) + WORDS_GAP)}px`;
}

/**
 * The words "No screen yet" of an entry without a screen, in the link's `info` slot (issue 699, R5.4, R5.5): the
 * link's accessible description at every moment, set on the link as the status was (`SideNavigation` has no
 * link-level ARIA prop); shown while the pointer is over the entry or the words, or the link has focus; hidden at rest,
 * by Esc while shown, and when another entry's words are shown. They are drawn in the area's root, out of the rows'
 * flow (`wordsPosition`), so showing them moves no entry and covers no link's text; a press on them follows the
 * entry's link.
 */
export function NoScreenWords() {
  const id = useId();
  const [entry, setEntry] = useState<Entry | undefined>(undefined);
  const [shown, setShown] = useState<Shown>({
    pointer: false,
    onWords: false,
    focus: false,
    dismissed: false,
    superseded: false,
  });
  const wordsRef = useRef<HTMLSpanElement>(null);
  const change = useCallback((next: Partial<Shown>) => {
    setShown((current) => ({ ...current, ...next }));
  }, []);

  const associate = useCallback(
    (slot: HTMLSpanElement | null) => {
      const item = slot?.closest('li');
      const anchor = item?.querySelector('a');
      const root = slot?.closest<HTMLElement>(`.${AREA_ROOT_CLASS}`) ?? slot?.ownerDocument.body;
      if (!slot || !item || !anchor || !root) return;
      const previous = anchor.getAttribute('aria-describedby');
      anchor.setAttribute('aria-describedby', previous ? `${previous} ${id}` : id);
      const unwatch = watchEntry(item, anchor, () => wordsRef.current, change);
      setEntry({ item, anchor, root, slot });
      return () => {
        unwatch();
        setEntry(undefined);
        if (previous === null) anchor.removeAttribute('aria-describedby');
        else anchor.setAttribute('aria-describedby', previous);
      };
    },
    [id, change],
  );

  const visible = (shown.pointer || shown.onWords || shown.focus) && !shown.dismissed && !shown.superseded;

  // One box of words at a time (focus on one entry, the pointer on another): the one shown last hides the others.
  useEffect(() => {
    const handleShown = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) change({ superseded: true });
    };
    window.addEventListener(WORDS_SHOWN_EVENT, handleShown);
    return () => window.removeEventListener(WORDS_SHOWN_EVENT, handleShown);
  }, [id, change]);
  useEffect(() => {
    if (visible) window.dispatchEvent(new CustomEvent(WORDS_SHOWN_EVENT, { detail: id }));
  }, [visible, id]);

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        change({ dismissed: true });
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [visible, change]);

  // The words' room, before paint, and again once the page's fonts have loaded.
  useLayoutEffect(() => {
    const words = wordsRef.current;
    if (!entry || !words) return;
    reserveRoom(entry.slot, words);
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) reserveRoom(entry.slot, words);
    });
    return () => {
      active = false;
      entry.slot.style.removeProperty('min-inline-size');
    };
  }, [entry]);

  // Placed before paint, and again while the page or the navigation scrolls or the window is resized.
  useLayoutEffect(() => {
    const words = wordsRef.current;
    if (!visible || !entry || !words) return;
    const place = () => {
      const box = words.getBoundingClientRect();
      const { left, top } = wordsPosition(textBox(entry.anchor), entry.item.getBoundingClientRect(), {
        width: box.width,
        height: box.height,
      });
      words.style.left = `${String(left)}px`;
      words.style.top = `${String(top)}px`;
    };
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [visible, entry]);

  // Leaving the words for the entry keeps Esc's dismissal: the words hid under a still pointer, which the entry is now
  // under. Leaving them for anything else ends it, unless the link has focus, whose blur ends it.
  const handleWordsLeave = (event: MouseEvent<HTMLSpanElement>) => {
    const related = event.relatedTarget;
    const toEntry = related instanceof Node && entry?.item.contains(related) === true;
    if (toEntry) change({ onWords: false, pointer: true });
    else change(shown.focus ? { onWords: false } : { onWords: false, dismissed: false });
  };

  const handleWordsClick = (event: MouseEvent<HTMLSpanElement>) => {
    event.preventDefault();
    entry?.anchor.click();
  };

  return (
    <span ref={associate} className="aws-area-no-screen-mark">
      {entry &&
        createPortal(
          // A press on the words is a press on the entry's link; the link itself is what a keyboard reaches.
          <span
            ref={wordsRef}
            id={id}
            className="aws-area-no-screen-mark-words"
            style={WORDS_STYLE}
            hidden={!visible}
            onClick={handleWordsClick}
            onMouseEnter={() => change({ onWords: true })}
            onMouseLeave={handleWordsLeave}
          >
            {NO_SCREEN_WORDS}
          </span>,
          entry.root,
        )}
    </span>
  );
}
