import { MOBILE_BAR_SELECTOR } from './area-flash';

// Where a choice field's open list stands on the page (issue 891). Cloudscape opens the list upward from a field in the
// lower half of the window, measures the room to the window's edge and not to the bars fixed over the page, and measures
// again only when the page scrolls just after the opening. So the page is moved as the list opens, until the field has
// the room for its list below it; Cloudscape's own measure then opens the list downward, clear of the bars. A window
// without a layout has nothing to move: every distance in it is zero.

/** The height a list is given below its field where the window has it: its filter, some choices and "Load more". */
const USABLE_ROOM = 240;

/** The part of the window the page is seen in: below the bars fixed over it, Studio's and the area's own. */
function seenArea(): { top: number; bottom: number } {
  // Studio states its bar's height as the page's scroll padding.
  const bar = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const toolbar = document.querySelector(MOBILE_BAR_SELECTOR)?.getBoundingClientRect().bottom ?? 0;
  return {
    top: Math.max(Number.isNaN(bar) ? 0 : bar, toolbar),
    bottom: window.visualViewport?.height ?? window.innerHeight,
  };
}

function scrollPage(distance: number) {
  if (Math.abs(distance) >= 1) window.scrollBy({ top: distance, behavior: 'instant' });
}

/** An open dialog is drawn over the bars, and the page behind it does not scroll. */
function onPage(field: HTMLElement): boolean {
  return field.closest('[role="dialog"]') === null;
}

/** The room added below a field at the page's end, and what ends its being taken back once the list has closed. */
const pageEnds = new WeakMap<HTMLElement, { end: HTMLElement; release: AbortController }>();

/**
 * Lets the page scroll `distance` further down than its content may allow, and on from there until the field is under
 * the bars, so the developer can still scroll past the open list.
 */
function extendPage(field: HTMLElement, distance: number, seen: { top: number; bottom: number }) {
  const present = pageEnds.get(field);
  present?.release.abort();
  const end = present?.end ?? document.createElement('div');
  if (present === undefined) {
    end.setAttribute('aria-hidden', 'true');
    // Out of the flow and one pixel wide: it moves nothing, and only the page's scrollable height takes it in.
    Object.assign(end.style, { position: 'absolute', inlineSize: '1px', visibility: 'hidden', pointerEvents: 'none' });
    field.append(end);
  }
  pageEnds.set(field, { end, release: new AbortController() });
  const { top, height } = end.getBoundingClientRect();
  end.style.blockSize = `${String(Math.max(height, seen.bottom + distance - top, seen.bottom - seen.top))}px`;
}

/**
 * Takes back the room added at the page's end as far as it is out of sight, now and as the page is scrolled, so that the
 * page never jumps as the list closes: a control pressed to leave the list stays under the pointer.
 */
export function releasePageEnd(field: HTMLElement) {
  const added = pageEnds.get(field);
  if (added === undefined || added.release.signal.aborted) return;
  const { end, release } = added;
  const trim = () => {
    const { top, height } = end.getBoundingClientRect();
    const inSight = Math.min(height, seenArea().bottom - top);
    if (end.isConnected && inSight > 0) {
      end.style.blockSize = `${String(inSight)}px`;
      return;
    }
    end.remove();
    pageEnds.delete(field);
    release.abort();
  };
  window.addEventListener('scroll', trim, { signal: release.signal });
  trim();
}

/**
 * Moves the page, as the list of `field` opens, by the least that gives the list its room below the field. `moved` says
 * that it did, and `tight` that the window is too short for the field and its list together.
 */
export function makeRoomBelow(field: HTMLElement, trigger: Element): { moved: boolean; tight: boolean } {
  if (!onPage(field)) return { moved: false, tight: false };
  const seen = seenArea();
  const { bottom, height } = trigger.getBoundingClientRect();
  // Cloudscape opens the list downward from a field whose middle is not below the window's.
  const lowest = Math.min((seen.bottom + height) / 2, seen.bottom - USABLE_ROOM);
  // The field stays in sight above its list, except in a window too short for both, where the list has all the room.
  const highest = seen.top + height;
  const tight = highest > lowest;
  const wanted = tight ? Math.max(lowest, seen.top) : Math.min(Math.max(bottom, highest), lowest);
  const distance = bottom - wanted;
  if (Math.abs(distance) < 1) return { moved: false, tight };
  if (distance > 0) extendPage(field, distance, seen);
  scrollPage(distance);
  return { moved: true, tight };
}

/**
 * The page moved while the mouse button is down, so the pointer may stand on a choice that Cloudscape would take as
 * the button is released: the release of the press that opened the list chooses nothing.
 */
export function ignoreRelease(field: HTMLElement) {
  window.addEventListener(
    'mouseup',
    (event) => {
      if (event.target instanceof Element && event.target.closest('[role="listbox"]') !== null) {
        if (field.contains(event.target)) event.stopPropagation();
      }
    },
    { capture: true, once: true },
  );
}

/** Moves the page by the least that takes `target` out from under the bars or the window's end; not when it is clear. */
export function clearOfBars(field: HTMLElement, target: Element) {
  if (!onPage(field)) return;
  const seen = seenArea();
  const { top, bottom } = target.getBoundingClientRect();
  if (top < seen.top) scrollPage(top - seen.top);
  else if (bottom > seen.bottom) scrollPage(Math.min(bottom - seen.bottom, top - seen.top));
}

/** Whether the whole of the open list can be seen: within the window's width, below the bars and above its end. */
export function listInSight(field: HTMLElement): boolean {
  const options = field.querySelector('[role="listbox"]');
  // The dialog holds the filter and the footer with the options.
  const list = options?.closest('[role="dialog"]') ?? options;
  if (!onPage(field) || list === null) return true;
  const seen = seenArea();
  const { top, bottom, left, right } = list.getBoundingClientRect();
  return top >= seen.top && bottom <= seen.bottom && left >= 0 && right <= document.documentElement.clientWidth;
}
