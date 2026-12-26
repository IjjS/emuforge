import { notifyManager, useQueryClient, type Query, type QueryKey } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';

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

/**
 * The answers held at this moment for the reads under a key. When a write is accepted these are the ones from before
 * it, those not rendered yet included, and they are out of date until another answer comes.
 */
export function useHeldAnswers(): (queryKey: QueryKey) => ReadonlySet<unknown> {
  const client = useQueryClient();
  return (queryKey) => new Set(client.getQueriesData({ queryKey }).map(([, answer]) => answer));
}

/** How often a read has settled, with an answer or a failure. A read that was dropped does not count. */
const timesSettled = ({ state }: Query) => state.dataUpdateCount + state.errorUpdateCount;

/**
 * Whether a read under `queryKey` has settled since `mark` was last called, with a failure as well as an answer. A
 * write marks the moment it is accepted, and what it answered is out of date once this is true.
 */
export function useSettledSince(queryKey: QueryKey): { settled: boolean; mark: () => void } {
  const cache = useQueryClient().getQueryCache();
  const [marked, setMarked] = useState<ReadonlyMap<string, number>>();
  const settled = useSyncExternalStore(
    useCallback((changed) => cache.subscribe(notifyManager.batchCalls(changed)), [cache]),
    () =>
      marked !== undefined &&
      cache.findAll({ queryKey }).some((read) => timesSettled(read) > (marked.get(read.queryHash) ?? 0)),
  );
  return {
    settled,
    mark: () => setMarked(new Map(cache.findAll({ queryKey }).map((read) => [read.queryHash, timesSettled(read)]))),
  };
}

/**
 * Keeps the first 501 of a read for the rest of the visit. `unavailable` is given to the read, which is then asked
 * without an endpoint, so nothing sends its operation again: no refresh, page, page size or write.
 */
export function useKeptUnavailable() {
  const [unavailable, setUnavailable] = useState<RequestFailure>();
  return {
    unavailable,
    /** `read` as it is, or with the kept 501 as its failure. */
    kept: <Read extends { failure: RequestFailure | undefined; loading: boolean }>(read: Read): Read => {
      if (unavailable !== undefined) return { ...read, failure: unavailable, loading: false };
      if (read.failure?.kind === 'not-implemented') setUnavailable(read.failure);
      return read;
    },
  };
}

/** Room above a detail brought into view: on a narrow page the area's toolbar, 40 px high, sticks below Studio's bar. */
export const REVEAL_MARGIN = { scrollMarginTop: 48 } as const;

/**
 * Takes focus to the detail the user asked for and brings its start into view. The detail grows when its read
 * answers, so it is placed once more then, unless focus has left it. Nothing else moves the view: not a refresh, and
 * not another read of the same record.
 */
export function useReveal(ready: boolean) {
  const target = useRef<HTMLDivElement>(null);
  const waiting = useRef(false);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (asked === 0) return;
    waiting.current = true;
    target.current?.focus({ preventScroll: true });
  }, [asked]);
  useEffect(() => {
    const element = target.current;
    if (!waiting.current || element === null) return;
    if (ready) waiting.current = false;
    if (element.contains(document.activeElement)) element.scrollIntoView?.({ block: 'start' });
  }, [asked, ready]);
  return { target, reveal: () => setAsked((count) => count + 1) };
}

const isRadio = (target: EventTarget): target is HTMLInputElement =>
  target instanceof HTMLInputElement && target.type === 'radio';

/** Where the sticky bars end: the area's toolbar where it sticks, on a narrow page, and else Studio's bar. */
function barsEnd(): number {
  let row = document.querySelector('nav[aria-label="Breadcrumbs"]');
  while (row !== null && getComputedStyle(row).position !== 'sticky') row = row.parentElement;
  return (
    row?.getBoundingClientRect().bottom ??
    Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
  );
}

/**
 * Moves a radio that took focus out from under the sticky bars. The browser counts it as in view there, since the
 * page's scroll padding covers Studio's bar and not the area's toolbar. A radio clear of both stays where it is.
 */
function clearOfBars(radio: HTMLInputElement): void {
  const room = 8; // For the focus ring, and what REVEAL_MARGIN leaves below the toolbar.
  if (!(radio.getBoundingClientRect().top < barsEnd() + room)) return;
  radio.style.scrollMarginTop = `${String(REVEAL_MARGIN.scrollMarginTop)}px`;
  radio.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  // Left on, it would move a clear radio the next time the browser scrolls to it.
  radio.style.scrollMarginTop = '';
}

/**
 * The handlers of the element around a list whose rows are radios: a click or Space on a row runs `reveal`, also when
 * the row is chosen already. An arrow key chooses the next row with a click of the browser's own, which does not run
 * it, so focus stays in the list and the next arrow goes on from there. A row that takes focus without a
 * pointer is kept clear of the sticky bars.
 */
export function useRowActivation(reveal: () => void) {
  const arrow = useRef(false);
  const pressed = useRef(false);
  return {
    onFocus: ({ target, currentTarget }: FocusEvent<HTMLElement>) => {
      // A pressed pointer focuses too. Moving the row from under it then would lose its click.
      if (!pressed.current && isRadio(target) && currentTarget.contains(target)) clearOfBars(target);
    },
    onPointerDownCapture: () => {
      pressed.current = true;
    },
    onPointerUpCapture: () => {
      pressed.current = false;
    },
    onKeyDownCapture: ({ key }: KeyboardEvent) => {
      arrow.current = key.startsWith('Arrow');
      // The pointer can have been let go outside the list.
      pressed.current = false;
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      arrow.current = false;
      // Not every browser clicks a radio that is checked. Where one does, the default is stopped for a single reveal.
      if (event.key !== ' ' || !isRadio(event.target) || !event.target.checked) return;
      if (!event.currentTarget.contains(event.target)) return;
      event.preventDefault();
      reveal();
    },
    onClick: ({ target, currentTarget }: MouseEvent<HTMLElement>) => {
      const byArrow = arrow.current;
      arrow.current = false;
      // The list's preferences are a React child too, with radios of their own, but outside the element.
      if (!byArrow && isRadio(target) && currentTarget.contains(target)) reveal();
    },
  };
}

/** Why an action cannot be used, from its first 501 on, also after the failure itself is cleared. */
export function useUnavailable(operation: string, failure: RequestFailure | undefined): string | undefined {
  const [unavailable, setUnavailable] = useState(false);
  if (failure?.kind === 'not-implemented' && !unavailable) setUnavailable(true);
  return unavailable ? `${operation} is not implemented by the emulator.` : undefined;
}
