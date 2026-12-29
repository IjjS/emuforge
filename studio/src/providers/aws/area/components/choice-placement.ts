import { AREA_ROOT_CLASS } from '../styles/root-class';
import { MOBILE_BAR_SELECTOR } from './area-flash';

// Where a choice field's open list stands on the page (issue 891). Cloudscape opens the list upward from a field in the
// lower half of the window, measures the room to the window's edge and not to the bars fixed over the page, and measures
// again only when the page scrolls just after the opening. So the page is moved as the list opens, until the field has
// the room for its list below it; Cloudscape's own measure then opens the list downward, clear of the bars. A window
// without a layout has nothing to move: every distance in it is zero.

/** The height a list is given below its field where the window has it: its filter, some choices and "Load more". */
const USABLE_ROOM = 240;

/** The height of a choice of one line, the least of the list in which a choice can be read. */
const ROW = 44;

/**
 * Marks the element around a choice field, whose open list then adds nothing to the page's width (choice-placement.css).
 * Set on the element itself, so every field over the shared hook has it, whatever form draws the field.
 */
export function containList(field: HTMLElement) {
  field.classList.add('aws-area-choice-field');
}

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

/**
 * The room added at the end of a page's content: the block that gives it, the field it was last given for, and what ends
 * its being taken back once that field's list has closed.
 */
const pageEnds = new WeakMap<Element, { end: HTMLElement; field: HTMLElement; release: AbortController }>();
/** The content whose end a field was given room at, found again when the field itself has left the page. */
const contents = new WeakMap<HTMLElement, Element>();

/** How far the area, which fills the page below Studio's bar, goes beyond the window's end; negative if it ends above. */
function beyondWindow(content: Element, seen: { bottom: number }): number {
  return (content.closest(`.${AREA_ROOT_CLASS}`) ?? content).getBoundingClientRect().bottom - seen.bottom;
}

/**
 * Lets the page scroll `distance` further down than its content may allow, and on from there until the field is under
 * the bars, so the developer can still scroll past the open list.
 */
function extendPage(field: HTMLElement, distance: number, seen: { top: number; bottom: number }) {
  // The area grows with the page's content, so the room added there is painted as the area is.
  const content = field.closest('.aws-area-content');
  if (content === null) return;
  contents.set(field, content);
  const present = pageEnds.get(content);
  present?.release.abort();
  const end = present?.end ?? document.createElement('div');
  if (present === undefined) {
    end.setAttribute('aria-hidden', 'true');
    content.append(end);
  }
  pageEnds.set(content, { end, field, release: new AbortController() });
  const wanted = Math.max(distance, field.getBoundingClientRect().bottom - seen.top);
  // A page shorter than the window takes the first of the room into the space it had left, so what is missing is added.
  for (let pass = 0; pass < 2; pass += 1) {
    const missing = wanted - beyondWindow(content, seen);
    if (missing > 0) end.style.blockSize = `${String(end.getBoundingClientRect().height + missing)}px`;
  }
}

/**
 * Takes back the room added at the page's end as far as it is out of sight, now and as the page is scrolled, so that the
 * page never jumps as the list closes: a control pressed to leave the list stays under the pointer.
 */
export function releasePageEnd(field: HTMLElement) {
  const content = contents.get(field);
  const added = content === undefined ? undefined : pageEnds.get(content);
  if (content === undefined || added === undefined || added.field !== field || added.release.signal.aborted) return;
  const { end, release } = added;
  const trim = () => {
    const left = end.getBoundingClientRect().height - Math.max(beyondWindow(content, seenArea()), 0);
    if (end.isConnected && left > 0) {
      end.style.blockSize = `${String(left)}px`;
      return;
    }
    end.remove();
    pageEnds.delete(content);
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
  // Cloudscape opens the list downward from a field whose middle is not below the window's, and measures again as the
  // page scrolls just after the opening: a row above that, the list stays below the field for a small scroll.
  const lowest = Math.min((seen.bottom + height) / 2 - ROW, seen.bottom - USABLE_ROOM);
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
 * the button is released: the release of the press that opened the list chooses nothing. It holds for that press alone:
 * one released outside the window is never told here, and the next press ends the wait for it.
 */
export function ignoreRelease(field: HTMLElement) {
  const waiting = new AbortController();
  const { signal } = waiting;
  window.addEventListener(
    'mouseup',
    (event) => {
      waiting.abort();
      if (event.target instanceof Element && event.target.closest('[role="listbox"]') !== null) {
        if (field.contains(event.target)) event.stopPropagation();
      }
    },
    { capture: true, signal },
  );
  window.addEventListener('mousedown', () => waiting.abort(), { capture: true, signal });
}

/** Where the page stands, and the furthest it could be scrolled to then. The browser tells the end in whole pixels. */
export interface PagePlace {
  at: number;
  end: number;
}

export function placeOfPage(): PagePlace {
  const at = window.scrollY;
  const { scrollHeight, clientHeight } = document.documentElement;
  return { at, end: scrollHeight - clientHeight };
}

/**
 * Whether the browser itself moved the page up from `from`: the document got shorter since, the page could not stay where
 * it stood, and it stands at the new end. Where that is not certain the developer scrolled it.
 */
export function broughtUpByEnd(from: PagePlace): boolean {
  const { at, end } = placeOfPage();
  if (end >= from.end || at >= from.at || at <= end - 1) return false;
  // The page's position has parts of a pixel, so the true end is less than a pixel from the one told: a place less than
  // a pixel past the one told may still have fitted. Of a page that stood at its end before, that end was the place.
  return from.at >= end + 1 || from.at > from.end - 1;
}

/** Where a field stands in the window, and the page with it. */
export interface FieldPlace {
  page: PagePlace;
  top: number;
}

export function placeOfField(trigger: Element): FieldPlace {
  return { page: placeOfPage(), top: trigger.getBoundingClientRect().top };
}

/**
 * Whether the developer may have scrolled the page since the field stood at `from`. The page's own layout brings the page
 * up to a new end, or moves it by as much as the field moved in the document, which so keeps its place in the window. A
 * page that moved in any other way may have been scrolled as the layout moved the field: how far each went does not tell
 * what moved them, so it counts as scrolled.
 */
export function scrolledFrom(from: FieldPlace, trigger: Element): boolean {
  const now = placeOfField(trigger);
  const scrolled = now.page.at - from.page.at;
  if (scrolled === 0 || broughtUpByEnd(from.page)) return false;
  const moved = Math.abs(now.top - from.top);
  const inDocument = Math.abs(now.top - from.top + scrolled);
  // Less than a pixel is what the rounding of a layout leaves, but not when the field stayed in the document.
  return moved >= 1 || inDocument <= moved;
}

/** Whether the whole of `target` can be seen: below the bars and above the window's end. */
export function isClearOfBars(target: Element): boolean {
  const seen = seenArea();
  const { top, bottom } = target.getBoundingClientRect();
  return top >= seen.top && bottom <= seen.bottom;
}

/** Moves the page by the least that takes `target` out from under the bars or the window's end; not when it is clear. */
export function clearOfBars(field: HTMLElement, target: Element) {
  if (!onPage(field)) return;
  const seen = seenArea();
  const { top, bottom } = target.getBoundingClientRect();
  if (top < seen.top) scrollPage(top - seen.top);
  else if (bottom > seen.bottom) scrollPage(Math.min(bottom - seen.bottom, top - seen.top));
}

/** The open list of `field`: the dialog that holds the filter and the footer with the options. */
function openListOf(field: HTMLElement): Element | null {
  const options = field.querySelector('[role="listbox"]');
  return options?.closest('[role="dialog"]') ?? options;
}

/** Whether the open list stands above its field. */
export function standsAbove(field: HTMLElement, trigger: Element): boolean {
  const list = openListOf(field);
  return list !== null && list.getBoundingClientRect().top < trigger.getBoundingClientRect().top;
}

/**
 * Whether the open list stands above its field and goes under the bars, its filter first. Cloudscape turns it up when it
 * measures it for a field that the page's scroll has taken lower.
 */
export function turnedUpUnderBars(field: HTMLElement, trigger: Element): boolean {
  const list = openListOf(field);
  return (
    onPage(field) && list !== null && standsAbove(field, trigger) && list.getBoundingClientRect().top < seenArea().top
  );
}

/**
 * Calls `onLayout` for each layout in which the page may have moved `field`: nothing moves it but an element around it
 * that takes another size. The caller ends it.
 */
export function followLayout(field: HTMLElement, onLayout: () => void): { disconnect: () => void } {
  // A document without a layout has nothing to follow.
  if (typeof ResizeObserver === 'undefined') return { disconnect: () => undefined };
  const observer = new ResizeObserver(onLayout);
  for (let around: Element | null = field; around !== null; around = around.parentElement) observer.observe(around);
  return observer;
}

/** Whether the whole of the open list can be seen: within the window's width, below the bars and above its end. */
export function listInSight(field: HTMLElement): boolean {
  const list = openListOf(field);
  if (!onPage(field) || list === null) return true;
  const seen = seenArea();
  const { top, bottom, left, right } = list.getBoundingClientRect();
  return top >= seen.top && bottom <= seen.bottom && left >= 0 && right <= document.documentElement.clientWidth;
}

/** Resolves once the open list of `field` has ended the move with which it comes into its place. */
export async function listAtRest(field: HTMLElement): Promise<void> {
  const options = field.querySelector('[role="listbox"]');
  // A document without a layout has no animations to ask for.
  const animations = (field as Partial<HTMLElement>).getAnimations?.call(field, { subtree: true }) ?? [];
  const moves = animations.filter(
    ({ effect }) => effect instanceof KeyframeEffect && effect.target?.contains(options) === true,
  );
  await Promise.allSettled(moves.map((move) => move.finished));
}

/** The list of `field` and the choice the keyboard is on in it, if it is on one. */
function highlightedIn(field: HTMLElement): { options: Element; choice: HTMLElement } | null {
  const options = field.querySelector('[role="listbox"]');
  const id = field.querySelector('[aria-activedescendant]')?.getAttribute('aria-activedescendant') ?? '';
  const choice = id === '' ? null : document.getElementById(id);
  return options === null || choice === null ? null : { options, choice };
}

/** Whether `event` is on the options of the list of `field`. */
export function inOptions(field: HTMLElement, event: Event): boolean {
  if (!(event.target instanceof Element)) return false;
  const options = event.target.closest('[role="listbox"]');
  return options !== null && field.contains(options);
}

/** The highlighted choice that the developer scrolled out of a field's list, which is not brought back. */
const leftOutOfSight = new WeakMap<HTMLElement, HTMLElement>();

/** Notes, until `signal`, when the developer scrolls the options of `field` away from the highlighted choice. */
export function followOptions(field: HTMLElement, signal: AbortSignal) {
  // Cloudscape scrolls the options too, for a key and as it measures the list again.
  let byHand = false;
  for (const name of ['wheel', 'touchmove', 'pointerdown']) {
    field.addEventListener(name, (event) => (byHand = inOptions(field, event)), {
      signal,
      capture: true,
      passive: true,
    });
  }
  field.addEventListener('keydown', () => (byHand = false), { signal, capture: true });
  // The options' own scroll event does not bubble.
  field.addEventListener(
    'scroll',
    (event) => {
      const highlighted = inOptions(field, event) ? highlightedIn(field) : null;
      if (highlighted === null) return;
      const list = highlighted.options.getBoundingClientRect();
      const { top, bottom } = highlighted.choice.getBoundingClientRect();
      if (bottom > list.top && top < list.bottom) leftOutOfSight.delete(field);
      else if (byHand) leftOutOfSight.set(field, highlighted.choice);
    },
    { signal, capture: true },
  );
}

/**
 * Scrolls the options, and never the page, by the least that shows the highlighted choice again in a list that has
 * become lower; of a choice higher than the list, its name.
 */
export function keepHighlighted(field: HTMLElement) {
  const highlighted = highlightedIn(field);
  if (highlighted === null || leftOutOfSight.get(field) === highlighted.choice) return;
  const { options, choice } = highlighted;
  const list = options.getBoundingClientRect();
  const { top, bottom } = choice.getBoundingClientRect();
  if (top < list.top) options.scrollTop += top - list.top;
  else if (bottom > list.bottom) options.scrollTop += Math.min(bottom - list.bottom, top - list.top);
}

/**
 * Whether a choice can be read in the open list: the one the keyboard is on, or any while it is on none. The list keeps
 * the height it opened with, so what stands under the choices takes their room as it grows with the window. Of a choice
 * of several lines the first counts, which holds its name.
 */
export function choiceInSight(field: HTMLElement): boolean {
  const options = field.querySelector('[role="listbox"]');
  if (options === null) return true;
  const choice = highlightedIn(field)?.choice;
  if (choice === undefined) return options.clientHeight >= Math.min(options.scrollHeight, ROW);
  const { top, height } = choice.getBoundingClientRect();
  if (height === 0) return true;
  const list = options.getBoundingClientRect();
  // Parts of a pixel are left out of account.
  return top >= list.top - 1 && top + Math.min(height, ROW) <= list.bottom + 1;
}

/**
 * Whether the choices of the open list have less room than one of a single line takes, wherever the keyboard is in
 * them: none can be read whole, though they are there.
 */
export function choicesSqueezed(field: Element): boolean {
  const options = field.querySelector('[role="listbox"]');
  return options !== null && options.clientHeight < Math.min(options.scrollHeight, ROW);
}

/**
 * Calls `onRoom` each time the choices of the open list get another height. Cloudscape gives the list its height only
 * after an answer that comes at once is rendered, so what was measured then does not hold.
 */
export function followChoicesRoom(field: Element, onRoom: () => void): () => void {
  const options = field.querySelector('[role="listbox"]');
  // A document without a layout has nothing to follow.
  if (options === null || typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(onRoom);
  observer.observe(options);
  return () => observer.disconnect();
}

/**
 * Whether what an open list without choices says goes past its end, over the page below. The list keeps the height it
 * opened with, while the words take more room in a narrower window and their box does in a higher one.
 */
export function wordsSpill(field: HTMLElement): boolean {
  const list = field.querySelector('[role="listbox"]')?.closest('[role="dialog"]');
  if (list === null || list === undefined || list.querySelector('[role="option"]') !== null) return false;
  // The heights are rounded to whole pixels, each on its own.
  return list.scrollHeight > list.clientHeight + 1;
}

/**
 * Whether what stands around the choices of the open list takes more of it than they do, while they need more room; of a
 * list without choices, whether what it says goes past its end.
 */
export function choicesCrowded(field: HTMLElement): boolean {
  const options = field.querySelector('[role="listbox"]');
  const list = options?.closest('[role="dialog"]');
  if (options === null || list === null || list === undefined) return false;
  if (options.querySelector('[role="option"]') === null) return wordsSpill(field);
  return options.scrollHeight > options.clientHeight && options.clientHeight < list.clientHeight / 2;
}
