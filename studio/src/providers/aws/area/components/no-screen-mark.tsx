import './no-screen-mark.css';

import Icon from '@cloudscape-design/components/icon';
import {
  borderRadiusPopover,
  borderWidthPopover,
  colorBackgroundPopover,
  colorBorderControlDefault,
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
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useInRouterContext, useLocation } from 'react-router';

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
  '--aws-area-no-screen-mark-border-colour': colorBorderControlDefault,
  '--aws-area-no-screen-mark-border-width': borderWidthPopover,
  '--aws-area-no-screen-mark-radius': borderRadiusPopover,
  '--aws-area-no-screen-mark-colour': colorTextBodyDefault,
  '--aws-area-no-screen-mark-font-family': fontFamilyBase,
  '--aws-area-no-screen-mark-font-size': fontSizeBodyS,
  '--aws-area-no-screen-mark-line-height': lineHeightBodyS,
  '--aws-area-no-screen-mark-padding-block': spaceStaticXxxs,
  '--aws-area-no-screen-mark-padding-inline': spaceStaticXs,
} as CSSProperties;

/**
 * A touch never hovers: a tap's pointer events would show the words between press and release, under the finger, and
 * the release would land on them instead of the link (issue 699, R5.7). The words are shown by a mouse or a pen alone.
 */
function byTouch(event: { pointerType?: string }): boolean {
  return event.pointerType === 'touch';
}

/** The listeners the words are shown and hidden by, on the entry's list item and its link. */
function watchEntry(
  item: HTMLElement,
  anchor: HTMLAnchorElement,
  words: () => HTMLElement | null,
  onChange: (change: Partial<Shown>) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  item.addEventListener(
    'pointerenter',
    (event) => {
      if (!byTouch(event)) onChange({ pointer: true, superseded: false });
    },
    { signal },
  );
  // Esc's dismissal holds until the pointer leaves both the entry and the words, or the link loses focus.
  item.addEventListener(
    'pointerleave',
    (event) => {
      if (byTouch(event)) return;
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

/**
 * How far, in CSS pixels, the bridge reaches back into the row's end, so no point on the row's edge belongs to neither
 * (the row's end holds no text when the words go past the panel: the name's last line ends before it).
 */
const BRIDGE_OVERLAP = 4;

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

/** Every reason the words are shown, ended at once: the route changed, or the entry is no longer drawn. */
const HIDDEN: Partial<Shown> = { pointer: false, onWords: false, focus: false };

/** Calls `onChange` when the route changes after mount; rendered only inside a router. */
function RouteWatch({ onChange }: { onChange: () => void }) {
  const location = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    onChange();
  }, [location.key, location.pathname, onChange]);
  return null;
}

interface Entry {
  item: HTMLElement;
  anchor: HTMLAnchorElement;
  root: HTMLElement;
}

/**
 * The box of the last line of the link's text, where its name ends, and the bottom of the lines above it: a long name
 * wraps in the navigation, and the words go after its last line when that line has room, below the lines above.
 */
function textBox(anchor: HTMLAnchorElement): { last: DOMRect; above: number | undefined } {
  if (typeof document.createRange === 'function') {
    const range = document.createRange();
    range.selectNodeContents(anchor);
    const lines = typeof range.getClientRects === 'function' ? [...range.getClientRects()] : [];
    const drawn = lines.filter((line) => line.width > 0);
    const last = drawn.at(-1);
    if (last) {
      const above = drawn.filter((line) => line.bottom <= last.top + 1).map((line) => line.bottom);
      return { last, above: above.length > 0 ? Math.max(...above) : undefined };
    }
    if (typeof range.getBoundingClientRect === 'function')
      return { last: range.getBoundingClientRect(), above: undefined };
  }
  return { last: anchor.getBoundingClientRect(), above: undefined };
}

/**
 * Where the shown words go: out of the rows' flow (fixed, in the area's root), so showing them reflows nothing and the
 * entry keeps all its width at rest; never over the name. After the name, at its last line's height, when that line
 * has room for them. Otherwise wholly past the navigation panel's edge, at the entry's height, with a transparent
 * bridge back to the row's end so the pointer reaches them from the entry. Only a narrow window, where the navigation
 * is a drawer as wide as the window, leaves no room past its edge: there they lie at the window's end, at the entry's
 * height, over the end of the name's last line (`output/report.md` of issue 699 records it).
 */
function wordsPosition(
  { last: text, above }: { last: DOMRect; above: number | undefined },
  row: DOMRect,
  panel: DOMRect,
  words: { width: number; height: number },
  viewportWidth: number,
): { left: number; top: number; bridge: number } {
  const centred = text.top + (text.height - words.height) / 2;
  const top = Math.min(Math.max(centred, row.top), Math.max(row.top, row.bottom - words.height));
  // After the last line, below the lines above it, inside the row.
  const after = Math.min(Math.max(top, above ?? row.top), Math.max(row.top, row.bottom - words.height));
  const clear = above === undefined || after >= above;
  if (clear && row.right - text.right >= words.width + WORDS_GAP) {
    return { left: text.right + WORDS_GAP, top: after, bridge: 0 };
  }
  const edge = Math.max(row.right, panel.right);
  if (viewportWidth - edge >= words.width) return { left: edge, top, bridge: edge - row.right + BRIDGE_OVERLAP };
  return { left: Math.max(row.left, viewportWidth - words.width), top, bridge: 0 };
}

/**
 * The words "No screen yet" of an entry without a screen, in the link's `info` slot (issue 699, R5.4, R5.5): the
 * link's accessible description at every moment, set on the link as the status was (`SideNavigation` has no
 * link-level ARIA prop); shown while a mouse or pen pointer is over the entry or the words (a touch never shows
 * them), or the link has focus; hidden at rest, by Esc while shown, when another entry's words are shown, and when the
 * route changes or the entry is no longer drawn. They are drawn in the area's root, out of the rows'
 * flow (`wordsPosition`), so showing them moves no entry: after the name, or past the navigation panel's edge, never
 * over another entry nor, but in the narrow drawer, over the name. Shown by the pointer, a press on them follows the
 * entry's link; shown by focus alone, they take no click.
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
      setEntry({ item, anchor, root });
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
  // Shown by focus alone, the words take no click: a press under them reaches the content there, and the link's blur
  // hides them. Shown by the pointer, they are hoverable and a press on them follows the link.
  const focusOnly = visible && !shown.pointer && !shown.onWords;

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

  // Placed before paint, and again while the page or the navigation scrolls or the window is resized.
  useLayoutEffect(() => {
    const words = wordsRef.current;
    if (!visible || !entry || !words) return;
    const place = () => {
      // The entry is no longer drawn (its drawer closed): nothing to stand beside. Only a browser draws, so only where
      // `checkVisibility` exists.
      if (typeof entry.anchor.checkVisibility === 'function' && entry.anchor.getClientRects().length === 0) {
        change(HIDDEN);
        return;
      }
      const box = words.getBoundingClientRect();
      const row = entry.item.getBoundingClientRect();
      const { left, top, bridge } = wordsPosition(
        textBox(entry.anchor),
        row,
        entry.anchor.closest('nav')?.getBoundingClientRect() ?? row,
        {
          width: box.width,
          height: box.height,
        },
        document.documentElement.clientWidth || window.innerWidth,
      );
      words.style.left = `${String(left)}px`;
      words.style.top = `${String(top)}px`;
      words.style.setProperty('--aws-area-no-screen-mark-bridge', `${String(bridge)}px`);
    };
    place();
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [visible, entry, change]);

  const inRouter = useInRouterContext();
  const hide = useCallback(() => change(HIDDEN), [change]);

  // Leaving the words for the entry keeps Esc's dismissal: the words hid under a still pointer, which the entry is now
  // under. Leaving them for anything else ends it, unless the link has focus, whose blur ends it.
  const handleWordsLeave = (event: PointerEvent<HTMLSpanElement>) => {
    if (byTouch(event)) return;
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
      {/* A route change hides the words: the page they stood beside is gone, and no pointer leave may follow. */}
      {inRouter && <RouteWatch onChange={hide} />}
      {entry &&
        createPortal(
          // A press on the words is a press on the entry's link; the link itself is what a keyboard reaches.
          <span
            ref={wordsRef}
            id={id}
            className="aws-area-no-screen-mark-words"
            style={focusOnly ? { ...WORDS_STYLE, pointerEvents: 'none' } : WORDS_STYLE}
            hidden={!visible}
            onClick={handleWordsClick}
            onPointerEnter={(event) => {
              if (!byTouch(event)) change({ onWords: true });
            }}
            onPointerLeave={handleWordsLeave}
          >
            {NO_SCREEN_WORDS}
          </span>,
          entry.root,
        )}
    </span>
  );
}
