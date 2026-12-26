import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { flushSync } from 'react-dom';

import type { RequestFailure } from '../../../../lib/aws/request';
import { MOBILE_BAR_SELECTOR } from './area-flash';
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

const TRIGGER_SELECTOR = 'button[aria-haspopup][aria-expanded]';
const OPEN_LIST_SELECTOR = '[data-open="true"]';
/** The part of the open list whose height Cloudscape limits; the filter, the options and the footer are in it. */
const LIST_CONTENT_SELECTOR = '[class*="awsui_dropdown-content_"]';
const DROP_UP = 'awsui_dropdown-drop-up_';
/** The space left between the open list and the bars, or the end of the window. */
const LIST_GAP = 8;
/** The height an open list is given, by scrolling the page: its filter, some options and "Load more". */
const USABLE_LIST_HEIGHT = 240;
/** The keys that scroll the page when the list or its filter does not take them. */
const PAGE_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);
/** The height below which the list is given the room of its field too, in a window too short for both. */
const LEAST_LIST_HEIGHT = 160;

/** Where the page can be seen from: below Studio's bar, which `html`'s scroll padding states, and the area's own. */
function visibleTop(): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const toolbar = document.querySelector(MOBILE_BAR_SELECTOR)?.getBoundingClientRect().bottom ?? 0;
  return Math.max(Number.isNaN(padding) ? 0 : padding, toolbar);
}

/**
 * Keeps the open list of `field` clear of the bars fixed over the page and high enough to use. Cloudscape measures the
 * room above a field to the viewport's edge, takes what room there is however little, and does not measure again when
 * the page is scrolled or the window resized. So the list is limited here to the room between its field and the bars, or
 * the end of the window, and in a short window the page is scrolled until the list has a usable height.
 *
 * The list opens on the press, and a field moved from under the pointer makes the release a click outside, which
 * closes it: the page is scrolled once the click is over, and not again after the developer has moved it.
 */
class ListRoom {
  /** The height Cloudscape gave the list; without limit once the window has another size than it was measured in. */
  private placed = 0;
  /** Cloudscape places the list again as it opens and as its options come and go, each time writing its height. */
  private readonly placings = new MutationObserver((records) => {
    if (this.readPlaced(records)) this.refit();
  });
  /** A mouse button is down, or its click is still to come. */
  private pressed = false;
  /** The developer has scrolled since the list opened. */
  private moved = false;
  /** The page may have been scrolled for the list, which then keeps its usable height at least. */
  private raised = false;

  constructor(private readonly field: HTMLElement) {}

  /** Follows the field until the function returned is called. */
  follow(): () => void {
    const controller = new AbortController();
    const listen = (type: string, handler: () => void) =>
      window.addEventListener(type, handler, { capture: true, passive: true, signal: controller.signal });
    listen('mousedown', () => {
      this.pressed = true;
    });
    // A press released outside the window has no click.
    listen('keydown', () => {
      this.pressed = false;
    });
    for (const type of ['wheel', 'touchmove']) {
      listen(type, () => {
        this.moved = true;
      });
    }
    // Heard after the field has handled the key: one it took, as an arrow moving the highlight, scrolls nothing.
    window.addEventListener(
      'keydown',
      (event) => {
        if (PAGE_KEYS.has(event.key) && !event.defaultPrevented) this.moved = true;
      },
      { signal: controller.signal },
    );
    window.addEventListener(
      'click',
      () => {
        this.pressed = false;
        this.refit();
      },
      { signal: controller.signal },
    );
    window.addEventListener('scroll', () => this.fit(false), { passive: true, signal: controller.signal });
    window.addEventListener(
      'resize',
      () => {
        // An open list takes the room there is now; a closed one is placed by Cloudscape as it opens.
        this.placed = Infinity;
        this.refit();
      },
      { signal: controller.signal },
    );
    this.placings.observe(this.field, { subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => {
      controller.abort();
      this.placings.disconnect();
    };
  }

  /** A list newly opened has nothing of the one before. */
  opened() {
    this.moved = false;
    this.raised = false;
  }

  /** Fits the list after a change of its own, scrolling unless that would move the page under the developer. */
  refit() {
    this.fit(!this.pressed && !this.moved);
  }

  fit(mayScroll: boolean) {
    this.readPlaced(this.placings.takeRecords());
    const list = this.field.querySelector<HTMLElement>(OPEN_LIST_SELECTOR);
    const content = list?.querySelector<HTMLElement>(LIST_CONTENT_SELECTOR);
    const trigger = this.field.querySelector(TRIGGER_SELECTOR);
    // An open dialog is drawn above the bars, and the page behind it does not scroll.
    if (!list || !content || !trigger || this.field.closest('[role="dialog"]') !== null) return;

    const start = visibleTop() + LIST_GAP;
    const end = window.innerHeight - LIST_GAP;
    const opensUp = () => list.className.includes(DROP_UP);
    const room = () => {
      const { top, bottom } = trigger.getBoundingClientRect();
      return opensUp() ? top - start : end - bottom;
    };
    const visible = end - start;
    const beside = visible - trigger.getBoundingClientRect().height;
    const usable = Math.min(USABLE_LIST_HEIGHT, Math.max(beside, Math.min(LEAST_LIST_HEIGHT, visible)));

    if (mayScroll) this.raised = true;
    // A window made shorter can end above the field, and with it above the end of an upward list.
    const below = Math.min(trigger.getBoundingClientRect().bottom - end, room() - usable);
    if (mayScroll && opensUp() && below > 0) window.scrollBy({ top: below, behavior: 'instant' });
    if (mayScroll && room() < usable) {
      if (opensUp()) {
        window.scrollBy({ top: room() - usable, behavior: 'instant' });
        // At the top of the page there is nothing to scroll back to: the list goes below its field instead.
        if (room() < usable) {
          list.classList.remove(...[...list.classList].filter((name) => name.startsWith(DROP_UP)));
          list.style.insetBlockEnd = '';
        }
      }
      if (!opensUp()) {
        // The height comes first, as the end of the list may be what the page can then be scrolled to.
        this.give(content, usable);
        window.scrollBy({ top: usable - room(), behavior: 'instant' });
      }
    }
    const least = this.raised ? usable : 0;
    this.give(content, Math.max(Math.min(this.placed, room()), least));
  }

  /** Takes the height Cloudscape wrote, if `records` hold a placing of the list. */
  private readPlaced(records: MutationRecord[]): boolean {
    for (const { target } of records) {
      if (!(target instanceof HTMLElement) || !target.matches(LIST_CONTENT_SELECTOR)) continue;
      this.placed = Number.parseFloat(target.style.maxBlockSize);
      return true;
    }
    return false;
  }

  private give(content: HTMLElement, height: number) {
    const size = `${String(height)}px`;
    if (content.style.maxBlockSize === size) return;
    content.style.maxBlockSize = size;
    // The height written here is not one Cloudscape gave.
    this.placings.takeRecords();
  }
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

/** Apply Cloudscape's current input text before the browser can select from the dropdown. */
function LocalFilterText({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  useLayoutEffect(() => {
    onChange(text);
  }, [text, onChange]);
  return null;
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
  const listRoom = useRef<ListRoom>(null);
  const filtering = source.filtering ?? 'none';
  const choices = usePagedChoices(source, opened && lockedBy === undefined, text);

  const readsOnOpen = source.readAgainOnOpen === true;
  const handleExpansion = useEffectEvent((expanded: boolean) => {
    if (expanded) listRoom.current?.opened();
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

  useEffect(() => {
    const trigger = fieldRef.current?.querySelector(TRIGGER_SELECTOR);
    if (trigger === undefined || trigger === null) return;

    // Cloudscape only requests items when the filtering text changes. Its trigger reports every opening.
    const observer = new MutationObserver((records) => {
      const finalValue = trigger.getAttribute('aria-expanded');
      for (const [index, record] of records.entries()) {
        const next = index + 1 < records.length ? records[index + 1]?.oldValue : finalValue;
        const expanded = next === 'true';
        if ((record.oldValue === 'true') !== expanded) handleExpansion(expanded);
      }
    });
    observer.observe(trigger, { attributes: true, attributeOldValue: true, attributeFilter: ['aria-expanded'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (fieldRef.current === null) return;
    const room = new ListRoom(fieldRef.current);
    listRoom.current = room;
    return room.follow();
  }, []);

  // "Load more" leaves the list while its page is read. Focus moves as it is pressed, never when the page arrives, to
  // where Cloudscape puts it after "Retry": the filter, or the list of a field without one. Both stand before "Retry".
  const handleLoadMore = () => {
    const field = fieldRef.current;
    const target =
      field?.querySelector<HTMLElement>('input[role="combobox"]') ??
      field?.querySelector<HTMLElement>('[role="listbox"]');
    target?.focus({ preventScroll: true });
    // The page may have been scrolled since the list opened, leaving the filter under the bars.
    listRoom.current?.fit(true);
    choices.loadMore();
  };
  const items = choices.choices ?? [];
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
    fixedOption !== undefined && choices.choices !== undefined && items.length === 0 ? empty : undefined;

  // Cloudscape does not place the list again for options added to others, though the page may end lower with them.
  const shownCount = flat.length;
  useLayoutEffect(() => listRoom.current?.refit(), [shownCount, statusType]);

  return {
    choices,
    fieldRef,
    fixedOption,
    items,
    options,
    shown,
    props: {
      statusType,
      loadingText: `Loading ${things}`,
      errorText:
        choices.failure === undefined
          ? ''
          : `The ${things} could not be loaded: ${failureWords(choices.failure, connection, things)}`,
      recoveryText: 'Retry',
      empty,
      disabled: lockedBy !== undefined,
      ...(finishedText === undefined ? {} : { finishedText }),
      noMatch,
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
          // "Retry" asks again for the page that failed, the first or a further one.
          choices.retry();
        }
        if (filtering === 'sent' && (!readsOnOpen || opened)) {
          setText(detail.filteringText);
        }
      },
      // Cloudscape publishes each input change to the dropdown renderer. onLoadItems is delayed for remote reads.
      renderDropdownFooter: ({ filterText }) => {
        const syncText = filtering === 'local' && filterText !== text;
        if (!syncText && !more) return null;
        return (
          <>
            {syncText && <LocalFilterText text={filterText} onChange={setText} />}
            {more && (
              <Box padding={{ vertical: 'xs', horizontal: 's' }}>
                <Button variant="inline-link" formAction="none" onClick={handleLoadMore}>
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
  const { fieldRef, fixedOption, items, options, shown: listed, props: parts } = useChoiceField(props);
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
        renderOption={({ item }) =>
          item.type === 'trigger' && description ? (
            <Box variant="span" display="block" padding={{ vertical: 'xxxs', left: 's' }} color="inherit">
              {item.option.label}
              <FixedChoiceDescription>{description}</FixedChoiceDescription>
            </Box>
          ) : null
        }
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
