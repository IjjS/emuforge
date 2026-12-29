import './choice-placement.css';

import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Icon from '@cloudscape-design/components/icon';
import Link from '@cloudscape-design/components/link';
import LiveRegion from '@cloudscape-design/components/live-region';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import { useEffect, useEffectEvent, useLayoutEffect, useId, useRef, useState, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../lib/aws/request';
import {
  broughtUpByEnd,
  choiceInSight,
  choicesCrowded,
  choicesSqueezed,
  clearOfBars,
  containList,
  followChoicesRoom,
  followLayout,
  followOptions,
  ignoreRelease,
  inOptions,
  isClearOfBars,
  keepHighlighted,
  listAtRest,
  listInSight,
  makeRoomBelow,
  placeOfField,
  placeOfPage,
  releasePageEnd,
  scrolledFrom,
  standsAbove,
  turnedUpUnderBars,
  wordsSpill,
  type FieldPlace,
  type PagePlace,
} from './choice-placement';
import type { AreaConnection } from './emulator-line';
import { readFailureState } from './failure-states';
import { identityOption, optionMatches } from './name-identity';
import { usePagedChoices, type ChoiceSource, type PagedChoices } from './use-paged-choices';

// A form's field of one choice, read a page at a time (issue 553, design "What is shared"): a Cloudscape `Select`
// over `use-paged-choices.ts`, given its words, its fixed first choice and its source by the form. The first page is
// read when the field first opens; "Load more" stands at the list's end while a token remains; a typed text, for a
// source that sends it, starts the choices again; a failed page says so with "Retry" and keeps the choices shown. A
// choice made stays shown as chosen whatever the list then shows. It names no service.

/** The description of a value a modify form starts on that the emulator's list no longer holds (C2a), for the four services. */
export const NOT_IN_LIST = "Not in the emulator's list";

/** The option value of the fixed first choice; no source's value is empty. */
const FIXED = '';

/**
 * What failed in a page of the choices, as one line (the select's error status takes a string): a 501 with the
 * operation's name, a refusal with the engine's reason, a code with its message, else the first line of the read
 * failure state.
 */
function failureWords(failure: RequestFailure, connection: AreaConnection, things: string): string {
  switch (failure.kind) {
    case 'other':
      return failure.message === undefined ? failure.code : `${failure.code}: ${failure.message}`;
    case 'not-implemented':
      return `Not implemented by the emulator. The emulator answered 501 Not Implemented for ${failure.operation}.`;
    case 'access-denied':
      return `Access denied. ${failure.operation} was refused: ${failure.message}`;
    default:
      break;
  }
  return readFailureState(failure, connection, things).firstText;
}

/** The props of `values` that are given, so an absent one is left out rather than passed as `undefined`. */
// eslint-disable-next-line react-refresh/only-export-components -- the single and the multiple field are one part over one hook
export function optional<T extends object>(values: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}

/** What both fields are given besides their value. */
export interface ChoiceFieldProps<T> {
  source: ChoiceSource<T>;
  connection: AreaConnection;
  /** The plural of what is chosen, as the states name it: "images" → "Loading images", "No images match". */
  things: string;
  placeholder?: string | undefined;
  /** The fixed first choice, selected when no choice from the source is selected. */
  fixed?: string | undefined;
  /** The sentence shown with the fixed first choice. */
  fixedDescription?: string | undefined;
  /** The field is shown as failing a check. */
  invalid?: boolean | undefined;
  ariaLabel?: string | undefined;
  /** The label of a parent that must be chosen before the field can open. */
  lockedBy?: string | undefined;
  /** The words of an empty, unfiltered list. */
  none?: string | undefined;
  /** A status shown while the form checks which choices are valid. */
  held?: string | undefined;
  /** Runs on every opening, including the first. */
  onOpen?: (() => void) | undefined;
}

/** What the two fields share of Cloudscape's props, from the choices read. */
interface FieldParts<T> {
  choices: PagedChoices<T>;
  fieldRef: RefObject<HTMLDivElement | null>;
  fixedOption: SelectProps.Option | undefined;
  items: T[];
  options: SelectProps.Option[];
  /** The options as the list shows them: `options`, those that name a group gathered under its heading. */
  shown: SelectProps.Options;
  /** The window is too short for the field and its open list together, so the list says what it can in fewer lines. */
  tight: boolean;
  props: Pick<
    SelectProps,
    | 'statusType'
    | 'loadingText'
    | 'errorText'
    | 'recoveryText'
    | 'empty'
    | 'finishedText'
    | 'noMatch'
    | 'filteringType'
    | 'filteringPlaceholder'
    | 'filteringAriaLabel'
    | 'onLoadItems'
    | 'renderDropdownFooter'
    | 'disabled'
  >;
}

const RETRY = 'Retry';

/**
 * Whether the open list of `field` says `words` with "Retry". A form may give Cloudscape's status words of its own, or
 * take "Retry" from it, after this hook has given its props: only what the list then shows tells.
 */
function offersRetry(field: HTMLElement, words: string): boolean {
  if (!field.textContent.includes(words)) return false;
  return [...field.querySelectorAll('button, [role="button"]')].some((control) => control.textContent === RETRY);
}

/** What has the focus in the open list of `field`: its filter, or the list of a field without one. */
function focusTargetOf(field: HTMLElement | null): HTMLElement | null {
  return (
    field?.querySelector<HTMLElement>('input[role="combobox"]') ??
    field?.querySelector<HTMLElement>('[role="listbox"]') ??
    null
  );
}

/** What "Load more" or "Retry" gave the focus to, where the page then stood, and whether the developer scrolled it since. */
interface AwaitedChoices {
  target: HTMLElement;
  page: PagePlace;
  scrolled: boolean;
}

/** What happened to the window and the page while the open list had no choices yet. */
interface FirstRead {
  resized: boolean;
  /** The page was scrolled by the developer, and not by the browser for its new layout or by the opening. */
  scrolled: boolean;
}

/** Apply Cloudscape's current input text before the browser can select from the dropdown. */
function LocalFilterText({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  useLayoutEffect(() => {
    onChange(text);
  }, [text, onChange]);
  return null;
}

interface SmallFailureProps {
  words: string;
  /** No choice stands above the words, which then take its room. */
  alone: boolean;
  onRetry: () => void;
  onPlaced: () => void;
}

/** What the box of the words is besides its own class, by how many times it gave up lines to the choices. */
const LOW_BOX = ['', ' aws-area-choice-failure-low', ' aws-area-choice-failure-lowest'] as const;

/**
 * The words and "Retry" of a failed page at the end of a list with little room. Cloudscape's own error status takes a
 * string and shows all of it at once, in which a long reason can leave no room for the choices kept above it. Here words
 * too long for their box scroll in it, by the keyboard too, and "Retry" stands below it, always in sight. The box
 * gives up lines, twice at the most, while no choice above it can be read. `onPlaced` runs before each height it takes
 * is painted.
 */
function SmallFailure({ words, alone, onRetry, onPlaced }: SmallFailureProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  /** How many times the box gave up lines to the choices; never taken back, or the two would push each other. */
  const [givenUp, setGivenUp] = useState(0);
  useLayoutEffect(() => {
    // Only ever from fitting to scrolling: "Retry" leaves the box then, so what is left could seem to fit again.
    const measure = () => {
      if (box.current !== null && box.current.scrollHeight > box.current.clientHeight) setScrolls(true);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [words, givenUp]);
  useLayoutEffect(() => {
    const list = box.current?.closest('[role="dialog"]');
    if (alone || givenUp === LOW_BOX.length - 1 || list === null || list === undefined) return;
    const giveRoom = () => {
      if (choicesSqueezed(list)) setGivenUp(givenUp + 1);
    };
    giveRoom();
    return followChoicesRoom(list, giveRoom);
  }, [words, alone, scrolls, givenUp]);
  const placed = useEffectEvent(onPlaced);
  useLayoutEffect(() => {
    placed();
  }, [words, scrolls, givenUp]);
  const retry = (
    <Link fontSize="body-s" onFollow={onRetry}>
      {RETRY}
    </Link>
  );
  return (
    <Box padding={{ horizontal: 's', bottom: 'xxxs' }} fontSize="body-s" color="text-status-error">
      <div
        ref={box}
        id={id}
        className={`aws-area-choice-failure${alone ? ' aws-area-choice-failure-alone' : (LOW_BOX[givenUp] ?? '')}`}
        {...(scrolls ? { tabIndex: 0, role: 'region', 'aria-labelledby': id } : {})}
      >
        <LiveRegion tagName="span">
          <Icon name="status-negative" size="inherit" ariaLabel="Error" /> {words}
        </LiveRegion>{' '}
        {!scrolls && retry}
      </div>
      {scrolls && retry}
    </Box>
  );
}

/** Brings `element` into view by the shortest way, where the document can scroll (one without a layout cannot). */
function scrollToNearest(element: Partial<Pick<HTMLElement, 'scrollIntoView'>> | null | undefined): void {
  element?.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Notes whether the page was scrolled from where `awaited` has it. A long reason that gives way to "Loading" can leave
 * the document shorter than that, and the browser then brings the page up to its new end. That is no scroll of the
 * developer's: what has the focus is brought back into view at once, since a page left at its end is moved down again
 * by the browser as the document grows with the choices.
 */
function followPage(field: HTMLElement, awaited: AwaitedChoices) {
  if (awaited.scrolled) return;
  const { at, end } = placeOfPage();
  if (at === awaited.page.at) {
    // A document that got shorter and left the page where it was brings it up only by getting shorter still.
    awaited.page.end = Math.min(awaited.page.end, end);
    return;
  }
  if (!broughtUpByEnd(awaited.page)) {
    awaited.scrolled = true;
    return;
  }
  if (awaited.target === awaited.target.ownerDocument.activeElement) {
    scrollToNearest(awaited.target);
    clearOfBars(field, awaited.target);
  }
  awaited.page = placeOfPage();
}

/** An option as Cloudscape takes it, without the heading the source named for it. */
function withoutGroup(option: SelectProps.Option & { group?: string }): SelectProps.Option {
  const rest = { ...option };
  delete rest.group;
  return rest;
}

/**
 * The options with those that name a group gathered under it, the group standing where its first option stood;
 * options that name none stay as they are, so a source that names no group lists exactly as before.
 */
function grouped(flat: readonly (SelectProps.Option & { group?: string })[]): SelectProps.Options {
  if (!flat.some((option) => option.group !== undefined)) return flat as SelectProps.Option[];
  const result: (SelectProps.Option | SelectProps.OptionGroup)[] = [];
  const groups = new Map<string, SelectProps.Option[]>();
  for (const option of flat) {
    if (option.group === undefined) {
      result.push(option);
      continue;
    }
    const members = groups.get(option.group);
    if (members === undefined) {
      const created: SelectProps.Option[] = [withoutGroup(option)];
      groups.set(option.group, created);
      result.push({ label: option.group, options: created });
    } else {
      members.push(withoutGroup(option));
    }
  }
  return result;
}

/** The choices of `source` and the props a `Select` or `Multiselect` shows them with. */
// eslint-disable-next-line react-refresh/only-export-components -- the single and the multiple field are one part over one hook
export function useChoiceField<T>(
  { source, connection, things, fixed, fixedDescription, lockedBy, none, held, onOpen }: ChoiceFieldProps<T>,
  fixedOption: SelectProps.Option | undefined = fixed === undefined
    ? undefined
    : { value: FIXED, label: fixed, ...optional({ description: fixedDescription }) },
): FieldParts<T> {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState('');
  const fieldRef = useRef<HTMLDivElement>(null);
  const filtering = source.filtering ?? 'none';
  const choices = usePagedChoices(source, opened && lockedBy === undefined, text);

  const readsOnOpen = source.readAgainOnOpen === true;
  /** Held until the choices asked for are rendered or the list closes. */
  const awaitingChoices = useRef<AwaitedChoices>(null);
  /** Held until the first choices, or the failure to read them, are rendered or the list closes. */
  const firstRead = useRef<FirstRead>(null);
  /** Looks at the open list again once what a read ended with is laid out. */
  const lookAfterRead = useRef<() => void>(null);
  const pressed = useRef(false);
  const [tight, setTight] = useState(false);
  /** The failure whose words, in Cloudscape's own status, left the choices too little room, or did not fit in the list. */
  const [crowding, setCrowding] = useState<RequestFailure>();
  /** The failure that the open list was seen to say in the words given here, with "Retry". */
  const [offered, setOffered] = useState<RequestFailure>();
  const failureText =
    choices.failure === undefined
      ? ''
      : `The ${things} could not be loaded: ${failureWords(choices.failure, connection, things)}`;
  const canOfferRetry = (field: HTMLElement) =>
    choices.failure !== undefined && choices.failure.kind !== 'not-implemented' && offersRetry(field, failureText);
  const handleExpansion = useEffectEvent((expanded: boolean, trigger: HTMLElement, leavePage: boolean) => {
    const field = fieldRef.current;
    firstRead.current = null;
    if (!expanded) awaitingChoices.current = null;
    if (field !== null) {
      if (expanded) {
        const room = makeRoomBelow(field, trigger);
        setTight(room.tight);
        if (room.moved && pressed.current) ignoreRelease(field);
        // A page can fail while the list is closed, which then shows nothing of it.
        if (canOfferRetry(field)) {
          setOffered(choices.failure);
          if (choicesCrowded(field)) setCrowding(choices.failure);
        }
      } else {
        releasePageEnd(field);
        // The room given to the list may have taken the field, which has the focus again, under the bars.
        if (!leavePage && trigger === trigger.ownerDocument.activeElement) clearOfBars(field, trigger);
      }
    }
    if (readsOnOpen) {
      if (expanded) {
        setOpened(true);
      } else {
        // Retire the previous list before another opening can expose it.
        flushSync(() => {
          setOpened(false);
          setText('');
          choices.restart('');
        });
      }
    }
    if (expanded) onOpen?.();
  });
  const followFirstRead = useEffectEvent(() => {
    if (choices.choices !== undefined || choices.failure !== undefined) return;
    firstRead.current ??= { resized: false, scrolled: false };
  });

  useEffect(() => {
    const field = fieldRef.current;
    const trigger = field?.querySelector<HTMLElement>('button[aria-haspopup][aria-expanded]');
    if (field === null || trigger === undefined || trigger === null) return;
    containList(field);

    const isOpen = () => trigger.getAttribute('aria-expanded') === 'true';
    /** The list closes where the developer scrolled the page to, which then stays there. */
    let leavePage = false;
    /** Where the opening left the page: the browser tells of that move only later. */
    let openedAt = 0;
    /** The developer has done anything since the opening, or since the window was last resized. */
    let acted = false;
    // Cloudscape only requests items when the filtering text changes. Its trigger reports every opening.
    const observer = new MutationObserver((records) => {
      const finalValue = trigger.getAttribute('aria-expanded');
      for (const [index, record] of records.entries()) {
        const next = index + 1 < records.length ? records[index + 1]?.oldValue : finalValue;
        const expanded = next === 'true';
        if ((record.oldValue === 'true') !== expanded) handleExpansion(expanded, trigger, leavePage);
      }
      if (!isOpen()) leaveLayout();
      openedAt = window.scrollY;
      acted = false;
      leavePage = false;
    });
    observer.observe(trigger, { attributes: true, attributeOldValue: true, attributeFilter: ['aria-expanded'] });

    const listeners = new AbortController();
    const { signal } = listeners;
    trigger.addEventListener('mousedown', () => (pressed.current = true), { signal, capture: true });
    // In the capture phase: the release that `ignoreRelease` keeps from the list ends the press too.
    window.addEventListener('mouseup', () => (pressed.current = false), { signal, capture: true });

    // A page scrolled away and back while a further page is read has been moved by the developer all the same. The scroll
    // of an element inside the page, as the options, does not come here, and the page's own move as "Load more" was
    // pressed is told only later, with the page where that move left it.
    const noteScroll = () => {
      if (awaitingChoices.current !== null) followPage(field, awaitingChoices.current);
      if (held !== null && window.scrollY !== held.page.at) {
        // The page's own layout can move it too, and is then still to be looked at.
        if (laidOut) followHeld();
        else leaveLayout();
      } else if (held !== null && window.scrollY !== toldAt) {
        // The browser can tell of the wheel or the finger only after it has scrolled the page for it.
        leaveLayout();
      }
      toldAt = window.scrollY;
      if (!acted || window.scrollY === openedAt) return;
      if (firstRead.current !== null) firstRead.current.scrolled = true;
      lookForTurn();
    };
    window.addEventListener('scroll', noteScroll, { signal });

    // Cloudscape does not fit an open list to a window of another size. One that is no longer wholly in sight, shows no
    // choice any more, or says more than it has room for, closes to its field, to be opened again with the room there is
    // now. It is looked at once the page has its new layout.
    let frame = 0;
    // The page may take its layout for the new width only after the list has closed, which moves the field again: it is
    // brought back into view then, unless the developer has done anything since.
    let settling = false;
    /** Held from a resize with the list open until the list closes or the developer scrolls more than its options. */
    let layout: { disconnect: () => void } | null = null;
    /** Where the field stood as the developer scrolled the options, or as the page last took a part of its layout since. */
    let held: FieldPlace | null = null;
    /** Where the page stood as a scroll or a part of its layout was last told. */
    let toldAt = window.scrollY;
    /** The page has taken a part of its layout, at which the list is looked at in the next frame. */
    let laidOut = false;
    const leaveLayout = () => {
      layout?.disconnect();
      layout = null;
      held = null;
    };
    // A scroll of the options that goes on to the page can come together with a part of the layout, before the list is
    // looked at: unless the layout alone explains where the page and the field stand, the page is the developer's.
    const followHeld = () => {
      if (held === null) return;
      if (scrolledFrom(held, trigger)) leaveLayout();
      else held = placeOfField(trigger);
    };
    for (const name of ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const) {
      const noteAct = (event: Event) => {
        settling = false;
        // Any other key goes on in the list, as a wheel or a finger on the options does, and the page's new layout can
        // still carry the list out of sight.
        const key = event instanceof KeyboardEvent ? event.key : null;
        if (key === null ? !inOptions(field, event) : key.startsWith('Page')) leaveLayout();
        else if (key !== null) held = null;
        else if (layout !== null) held ??= placeOfField(trigger);
        if (isOpen()) followFirstRead();
        acted = true;
      };
      window.addEventListener(name, noteAct, { signal, capture: true, passive: true });
    }
    const settle = () => {
      if (settling && trigger === trigger.ownerDocument.activeElement) clearOfBars(field, trigger);
      settling = false;
    };
    const closeOutOfSight = () => {
      if (!isOpen() || (listInSight(field) && choiceInSight(field) && !wordsSpill(field))) return;
      // Cloudscape closes the list as its field takes the focus.
      trigger.focus({ preventScroll: true });
      settling = !leavePage;
    };
    // While the first choices are read the list is short and can be in sight in a window that has no room for what ends
    // the read, so it is looked at again then if the window was resized or the page scrolled meanwhile. A page the
    // developer has scrolled is not moved, and a list scrolled away with its field stays open, unless its words stand
    // over the page or it was turned up over it, the filter under the bars.
    let readFrame = 0;
    const closeWhereItStands = (scrolled: boolean) => {
      leavePage = scrolled;
      closeOutOfSight();
      readFrame = requestAnimationFrame(() => {
        leavePage = false;
        settle();
      });
    };
    const hasFocus = () => field.contains(field.ownerDocument.activeElement);
    const look = () => {
      const first = firstRead.current;
      if (first === null || !(first.resized || first.scrolled) || !isOpen() || !hasFocus()) return;
      const overPage = turnedUpUnderBars(field, trigger) || wordsSpill(field);
      // A scroll alone leaves the list as high as it was given room for: its end just past the window's is no reason to
      // close it, and a further scroll shows it.
      if (overPage || (first.resized && (!first.scrolled || isClearOfBars(trigger))))
        closeWhereItStands(first.scrolled);
    };
    lookAfterRead.current = () => {
      cancelAnimationFrame(readFrame);
      readFrame = requestAnimationFrame(() => {
        const first = firstRead.current;
        look();
        // Cloudscape slides the list into its place, so it can still be on its way there.
        void listAtRest(field).then(() => {
          if (signal.aborted || firstRead.current !== first) return;
          look();
          firstRead.current = null;
        });
      });
    };
    // Cloudscape also measures the list again as the page scrolls soon after the opening or the first choices, and can
    // turn it up over the page then. It is told of the scroll after this field, which so sees where the list stood. What a
    // further page brings leaves the list open where the developer scrolled it to.
    let turnFrame = 0;
    const lookForTurn = () => {
      if (!isOpen() || awaitingChoices.current !== null || standsAbove(field, trigger)) return;
      const closeTurnedUp = () => {
        if (isOpen() && hasFocus() && turnedUpUnderBars(field, trigger)) closeWhereItStands(true);
      };
      cancelAnimationFrame(turnFrame);
      turnFrame = requestAnimationFrame(closeTurnedUp);
    };
    // The page can take a part of its new layout later than the frames after the resize, as a form's columns do, and
    // carry the open list with it: the list is looked at after each such part.
    let layoutFrame = 0;
    const lookAtLayout = () => {
      laidOut = true;
      followHeld();
      toldAt = window.scrollY;
      cancelAnimationFrame(layoutFrame);
      layoutFrame = requestAnimationFrame(() => {
        laidOut = false;
        const followed = layout;
        const lookAgain = () => {
          if (followed === null || layout !== followed) return;
          closeOutOfSight();
          layoutFrame = requestAnimationFrame(settle);
        };
        lookAgain();
        // The new width can have the list measured again too, and it then slides into its place.
        void listAtRest(field).then(lookAgain);
      });
    };
    const handleResize = () => {
      acted = false;
      held = null;
      if (isOpen()) {
        followFirstRead();
        if (firstRead.current !== null) firstRead.current.resized = true;
        layout ??= followLayout(field, lookAtLayout);
        toldAt = window.scrollY;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        closeOutOfSight();
        // The frame's own bars follow the window's width in the render after the resize.
        frame = requestAnimationFrame(() => {
          closeOutOfSight();
          frame = requestAnimationFrame(settle);
        });
      });
    };
    window.addEventListener('resize', handleResize, { signal });
    followOptions(field, signal);
    return () => {
      observer.disconnect();
      listeners.abort();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(readFrame);
      cancelAnimationFrame(turnFrame);
      cancelAnimationFrame(layoutFrame);
      leaveLayout();
      releasePageEnd(field);
    };
  }, []);

  // "Load more", and "Retry" in a list with little room, leave the list while their page is read. Focus moves as they are
  // pressed, never when the page arrives, to where Cloudscape puts it after its own "Retry": the filter, or the list of a
  // field without one. Both stand before "Retry".
  // The page may have been scrolled since the list opened: what takes the focus is brought into view by the shortest way,
  // clear of Studio's bar by the page's own scroll padding. The browser's own scroll on focus is left out: it moves the
  // page too far for a key and not at all for a pointer.
  const readOn = (read: () => void) => {
    const field = fieldRef.current;
    const target = focusTargetOf(field);
    target?.focus({ preventScroll: true });
    if (field !== null && target !== null) {
      scrollToNearest(target);
      clearOfBars(field, target);
      awaitingChoices.current = { target, page: placeOfPage(), scrolled: false };
    }
    read();
  };
  const items = choices.choices ?? [];

  // The choices or the failure that end the read change the list's height, which can take the filter under the bars. It is
  // brought back only while the same opening still has the focus there and the page was not scrolled since the request: one
  // that was, even back to where it stood, is left where the developer put it. The focus itself is not moved. After a
  // failure the target is kept for "Retry".
  const failed = choices.failure !== undefined;
  // Looked at as each state is rendered too: an answer can come before the browser tells of the page it brought up.
  useLayoutEffect(() => {
    if (fieldRef.current !== null && awaitingChoices.current !== null) {
      followPage(fieldRef.current, awaitingChoices.current);
    }
  }, [choices.loading, failed]);
  useEffect(() => {
    if (choices.loading) return;
    const field = fieldRef.current;
    const awaited = awaitingChoices.current;
    if (!failed) awaitingChoices.current = null;
    if (field === null || awaited === null) return;
    followPage(field, awaited);
    const { target, scrolled } = awaited;
    if (target !== target.ownerDocument.activeElement || scrolled) return;
    if (!failed) scrollToNearest(target);
    clearOfBars(field, target);
    awaited.page = placeOfPage();
  }, [choices.loading, failed, items.length]);
  // After the page was moved for what has the focus, above.
  useEffect(() => {
    if (!choices.loading && firstRead.current !== null) lookAfterRead.current?.();
  }, [choices.loading]);

  const suppliedOptions = [...(fixedOption === undefined ? [] : [fixedOption]), ...items.map(source.optionOf)];
  // The local filter sees the original label so it can find a pasted name without displaying it twice.
  const available = (
    filtering === 'local' ? suppliedOptions.filter((option) => optionMatches(option, text)) : suppliedOptions
  ).map(identityOption);
  const flat = held === undefined ? available : available.map((option) => ({ ...option, disabled: true }));
  const options = flat.map(withoutGroup);
  const shown = grouped(flat);

  let statusType: NonNullable<SelectProps['statusType']> = 'finished';
  if (choices.failure !== undefined) {
    statusType = 'error';
  } else if (choices.loading || ((opened || readsOnOpen) && choices.choices === undefined)) {
    statusType = 'loading';
  }
  // A further page is read when the developer asks for it with "Load more" at the list's end, never by itself.
  const more = statusType === 'finished' && choices.more;
  // The failure leaves room for the choices it stands under, and with none stays inside the list, which Cloudscape's own
  // status leaves for the page below it. That status still says an operation the emulator lacks, and the words of a form
  // that has its own or offers no "Retry".
  const alone = options.length === 0;
  const smallFailure =
    statusType === 'error' && offered === choices.failure && ((tight && !alone) || crowding === choices.failure);
  // A refused further page takes room from the choices, which can hide the highlighted one while a key still chooses it.
  const keepChoiceInSight = () => {
    const target = awaitingChoices.current?.target;
    if (fieldRef.current === null || target === undefined || target !== target.ownerDocument.activeElement) return;
    keepHighlighted(fieldRef.current);
  };
  // Cloudscape's status is tried first, and what it says and the room it leaves are looked at before it is painted.
  const lookAtFailure = useEffectEvent((failure: RequestFailure, field: HTMLElement) => {
    const offers = canOfferRetry(field);
    const crowded = offers && choicesCrowded(field);
    if (offers) setOffered(failure);
    if (crowded) setCrowding(failure);
    if (!offers || !(tight || crowded)) keepChoiceInSight();
  });
  const lookAtRoom = useEffectEvent((failure: RequestFailure, field: HTMLElement) => {
    if (canOfferRetry(field) && choicesCrowded(field)) lookAtFailure(failure, field);
  });
  useLayoutEffect(() => {
    const field = fieldRef.current;
    const failure = choices.failure;
    if (failure === undefined || smallFailure || field === null) return;
    lookAtFailure(failure, field);
    // The list may get its height only after this.
    return followChoicesRoom(field, () => lookAtRoom(failure, field));
  }, [choices.failure, smallFailure]);
  // A local filter narrows the choices read here, so its text is the field's own, not the text read for.
  const typed = filtering === 'local' ? text : choices.text;
  const findWords = source.byPrefix === true ? `Find ${things} by name prefix` : `Find ${things}`;
  const noMatch =
    source.byPrefix === true && typed !== ''
      ? `No ${things} have a name that starts with "${typed}"`
      : `No ${things} match`;
  const empty = typed === '' ? (none ?? `No ${things}`) : noMatch;
  // With a fixed first choice the list is never empty, so the words that it holds nothing stand at its end.
  const finishedText =
    fixedOption !== undefined && choices.choices !== undefined && items.length === 0 && !smallFailure
      ? empty
      : undefined;

  return {
    choices,
    fieldRef,
    fixedOption,
    items,
    options,
    shown,
    tight,
    props: {
      statusType: smallFailure ? 'finished' : statusType,
      loadingText: `Loading ${things}`,
      errorText: failureText,
      recoveryText: RETRY,
      // The list's own words that it holds nothing would stand beside those of the failure.
      empty: smallFailure ? null : empty,
      disabled: lockedBy !== undefined,
      ...(finishedText === undefined ? {} : { finishedText }),
      noMatch: smallFailure ? null : noMatch,
      ...(filtering === 'none'
        ? {}
        : {
            filteringType: 'manual' as const,
            filteringPlaceholder: findWords,
            filteringAriaLabel: findWords,
          }),
      onLoadItems: ({ detail }) => {
        if (!readsOnOpen) setOpened(true);
        if (detail.samePage) {
          // "Retry" asks again for the page that failed, the first or a further one. A long reason has the page scrolled
          // down to its "Retry", which can take what gets the focus, and the choices with it, under the bars.
          const target = awaitingChoices.current?.target ?? focusTargetOf(fieldRef.current);
          awaitingChoices.current = target === null ? null : { target, page: placeOfPage(), scrolled: false };
          choices.retry();
        }
        if (filtering === 'sent' && (!readsOnOpen || opened)) {
          setText(detail.filteringText);
        }
      },
      // Cloudscape publishes each input change to the dropdown renderer. onLoadItems is delayed for remote reads.
      renderDropdownFooter: ({ filterText }) => {
        const syncText = filtering === 'local' && filterText !== text;
        if (!syncText && !more && !smallFailure) return null;
        return (
          <>
            {syncText && <LocalFilterText text={filterText} onChange={setText} />}
            {smallFailure && (
              <SmallFailure
                words={failureText}
                alone={alone}
                onRetry={() => readOn(choices.retry)}
                onPlaced={keepChoiceInSight}
              />
            )}
            {more && (
              <Box padding={{ vertical: tight ? 'xxs' : 'xs', horizontal: 's' }}>
                <Button variant="inline-link" formAction="none" onClick={() => readOn(choices.loadMore)}>
                  Load more
                </Button>
              </Box>
            )}
          </>
        );
      },
    },
  };
}

export interface ChoiceSelectProps<T> extends ChoiceFieldProps<T> {
  /** The choice made; `undefined` for none, or for the fixed first choice when there is one. */
  value: T | undefined;
  onChange: (choice: T | undefined) => void;
  selectRef?: Ref<SelectProps.Ref> | undefined;
  /**
   * What the closed field shows of the choice made: its label alone (`label`, the default), or its label with its
   * description and tags (`option`), for choices that differ only in a few characters of their label.
   */
  triggerVariant?: SelectProps.TriggerVariant | undefined;
}

export function FixedChoiceDescription({ children }: { children: string }) {
  return (
    <Box
      variant="span"
      display="block"
      fontSize="body-s"
      color="text-body-secondary"
      nativeAttributes={{ style: { whiteSpace: 'normal', overflowWrap: 'anywhere' } }}
    >
      {children}
    </Box>
  );
}

/** A field of one choice of `source`, read a page at a time. */
export function ChoiceSelect<T>(props: ChoiceSelectProps<T>) {
  const { source, value, onChange, placeholder, invalid, ariaLabel, selectRef, triggerVariant, lockedBy, held } = props;
  const { fieldRef, fixedOption, items, options, shown: listed, tight, props: parts } = useChoiceField(props);
  const shown = value === undefined ? fixedOption : source.optionOf(value);
  const selected = shown === undefined ? null : identityOption(shown);
  const description = value === undefined && lockedBy === undefined ? fixedOption?.description : undefined;

  return (
    <div ref={fieldRef}>
      <Select
        ref={selectRef}
        {...parts}
        selectedOption={lockedBy === undefined ? selected : null}
        options={listed}
        {...optional({
          placeholder: lockedBy === undefined ? placeholder : `Choose ${lockedBy} first`,
          invalid,
          // Cloudscape's custom trigger content does not get the ID it uses to name the selected value.
          ariaLabel: description ? [ariaLabel, fixedOption?.label, description].filter(Boolean).join(' ') : ariaLabel,
          triggerVariant: description ? ('option' as const) : triggerVariant,
        })}
        renderOption={({ item }) => {
          if (item.type === 'trigger' && description) {
            return (
              <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
                {item.option.label}
                <FixedChoiceDescription>{description}</FixedChoiceDescription>
              </Box>
            );
          }
          // The fixed choice leaves the room to the first choice, or to the words that there is none.
          if (tight && item.type === 'item' && item.option.value === FIXED && item.option.description !== undefined) {
            return (
              <Box variant="span" display="block" padding={{ horizontal: 's' }} color="inherit">
                {item.option.label}{' '}
                <Box variant="span" margin={{ left: 'xxs' }} fontSize="body-s" color="text-body-secondary">
                  {item.option.description}
                </Box>
              </Box>
            );
          }
          return null;
        }}
        dropdownRole="dialog"
        onChange={({ detail }) => {
          const selectedValue = detail.selectedOption.value;
          if (!options.some((option) => option.value === selectedValue && option.disabled !== true)) return;
          if (selectedValue === FIXED && fixedOption !== undefined) {
            onChange(undefined);
            return;
          }
          const chosen = items.find((each) => source.optionOf(each).value === selectedValue);
          if (chosen !== undefined) onChange(chosen);
        }}
      />
      {held !== undefined && (
        <Box color="text-status-inactive" padding={{ top: 'xxs' }} nativeAttributes={{ role: 'status' }}>
          {held}
        </Box>
      )}
    </div>
  );
}
