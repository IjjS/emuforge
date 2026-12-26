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
/** The space left between the bars and a list that opens upward. */
const LIST_GAP = 8;
/** The height "Load more" keeps for the filter, some options and the footer, scrolling the page for it. */
const LEAST_LIST_HEIGHT = 160;

/** Where the page can be seen from: below Studio's bar, which `html`'s scroll padding states, and the area's own. */
function visibleTop(): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const toolbar = document.querySelector(MOBILE_BAR_SELECTOR)?.getBoundingClientRect().bottom ?? 0;
  return Math.max(Number.isNaN(padding) ? 0 : padding, toolbar);
}

/**
 * Keep the start of the open list, where its filter is, clear of the bars fixed over the page. Cloudscape measures the
 * room above a field to the viewport's edge, so a list that opens upward is limited here to the room under the bars.
 * As a list opens the page must stay where it is: the list opens on the press, and a field moved from under the pointer
 * makes the release a click outside, which closes it.
 */
function keepListClear(field: HTMLElement, mayScroll: boolean) {
  const list = field.querySelector<HTMLElement>(OPEN_LIST_SELECTOR);
  const content = list?.querySelector<HTMLElement>(LIST_CONTENT_SELECTOR);
  const trigger = field.querySelector(TRIGGER_SELECTOR)?.getBoundingClientRect();
  // An open dialog is drawn above the bars, and the page behind it does not scroll.
  if (!list || !content || !trigger || field.closest('[role="dialog"]') !== null) return;

  const clear = visibleTop();
  let top = trigger.bottom;
  if (list.className.includes('awsui_dropdown-drop-up_')) {
    const room = Math.max(trigger.top - clear - LIST_GAP, mayScroll ? LEAST_LIST_HEIGHT : 0);
    const placed = Number.parseFloat(content.style.maxBlockSize);
    if (room < placed) content.style.maxBlockSize = `${String(room)}px`;
    // The list may still grow to its limit as its options arrive, and it is not placed again then.
    top = trigger.top - Math.min(placed, room);
  }
  if (mayScroll && top < clear) window.scrollBy({ top: top - clear, behavior: 'instant' });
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
  const filtering = source.filtering ?? 'none';
  const choices = usePagedChoices(source, opened && lockedBy === undefined, text);

  const readsOnOpen = source.readAgainOnOpen === true;
  const handleExpansion = useEffectEvent((expanded: boolean) => {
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
    const field = fieldRef.current;
    if (field === null) return;
    // Cloudscape places the list again as it opens and as its options come and go, each time writing its height.
    const observer = new MutationObserver((records) => {
      const placed = records.some(({ target }) => target instanceof Element && target.matches(LIST_CONTENT_SELECTOR));
      if (placed) keepListClear(field, false);
    });
    observer.observe(field, { subtree: true, attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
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
    if (field !== null) keepListClear(field, true);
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
  const empty = typed === '' ? (none ?? `No ${things}`) : `No ${things} match`;
  // With a fixed first choice the list is never empty, so the words that it holds nothing stand at its end.
  const finishedText =
    fixedOption !== undefined && choices.choices !== undefined && items.length === 0 ? empty : undefined;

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
      noMatch: `No ${things} match`,
      ...(filtering === 'none'
        ? {}
        : {
            filteringType: 'manual' as const,
            filteringPlaceholder: `Find ${things}`,
            filteringAriaLabel: `Find ${things}`,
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
