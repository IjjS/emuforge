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
import { useCallback, useEffect, useId, useState, type CSSProperties } from 'react';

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
function watchEntry(item: HTMLElement, anchor: HTMLAnchorElement, onChange: (change: Partial<Shown>) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  item.addEventListener('mouseenter', () => onChange({ pointer: true, superseded: false }), { signal });
  item.addEventListener('mouseleave', () => onChange({ pointer: false, dismissed: false }), { signal });
  anchor.addEventListener('focus', () => onChange({ focus: true, superseded: false }), { signal });
  anchor.addEventListener('blur', () => onChange({ focus: false, dismissed: false }), { signal });
  return () => controller.abort();
}

/** Sent on `window` when an entry's words are shown, with their id: every other entry's words hide. */
const WORDS_SHOWN_EVENT = 'aws-area-no-screen-words-shown';

interface Shown {
  pointer: boolean;
  focus: boolean;
  /** Hidden by Esc, until the pointer leaves the entry or the link loses focus. */
  dismissed: boolean;
  /** Hidden because another entry's words were shown after these, until the entry is entered or focused again. */
  superseded: boolean;
}

/**
 * The words "No screen yet" of an entry without a screen, in the link's `info` slot (issue 699, R5.4, R5.5): the
 * link's accessible description at every moment, set on the link as the status was (`SideNavigation` has no
 * link-level ARIA prop); shown while the pointer is over the entry or the words, or the link has focus; hidden at rest,
 * by Esc while shown, and when another entry's words are shown. They are drawn inside the entry, so they stay inside the area.
 */
export function NoScreenWords() {
  const id = useId();
  const [shown, setShown] = useState<Shown>({ pointer: false, focus: false, dismissed: false, superseded: false });
  const change = useCallback((next: Partial<Shown>) => {
    setShown((current) => ({ ...current, ...next }));
  }, []);

  const associate = useCallback(
    (words: HTMLSpanElement | null) => {
      const item = words?.closest('li');
      const anchor = item?.querySelector('a');
      if (!item || !anchor) return;
      const previous = anchor.getAttribute('aria-describedby');
      anchor.setAttribute('aria-describedby', previous ? `${previous} ${id}` : id);
      const unwatch = watchEntry(item, anchor, change);
      return () => {
        unwatch();
        if (previous === null) anchor.removeAttribute('aria-describedby');
        else anchor.setAttribute('aria-describedby', previous);
      };
    },
    [id, change],
  );

  const visible = (shown.pointer || shown.focus) && !shown.dismissed && !shown.superseded;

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

  return (
    <span className="aws-area-no-screen-mark" style={WORDS_STYLE}>
      <span ref={associate} id={id} className="aws-area-no-screen-mark-words" hidden={!visible}>
        {NO_SCREEN_WORDS}
      </span>
    </span>
  );
}
