import { useEffect, useEffectEvent, useState } from 'react';

import { NOT_IN_LIST } from '../../../components/choice-select';
import type { ChoiceSource } from '../../../components/use-paged-choices';

// A setting's choice that starts on the resource's own value (`create-forms.md`, C2a; issue 681, T2 and T4): the value
// is shown at once as a choice made, before the list is read; once the list has been read to its end, the start is the
// list's own choice when the list holds it, else it keeps its place described "Not in the emulator's list". Only a
// choice other than the start counts as a change. Secrets Manager holds the same part for its own forms; a service
// folder imports nothing from another, so SNS's settings have theirs.

export interface StartedChoice<T> {
  /** The source to give the field: what it lists noted, and the start described when the list lacks it. */
  source: ChoiceSource<T>;
  /** What the field shows as chosen; `undefined` for the fixed first choice. */
  value: T | undefined;
  /** The field's `onChange`. */
  choose: (choice: T | undefined) => void;
  /** The choice differs from the start. */
  changed: boolean;
  /** The chosen choice, unless it is the start. */
  made: T | undefined;
  /** The start is the choice and the finished list lacks it. */
  missing: boolean;
}

/**
 * @param base the source of the field
 * @param start the resource's own value as a choice, or `undefined` when it starts on the fixed first choice
 * @param matches whether a listed choice is the start
 * A start that is a choice has the first page read when the setting opens, so it is known as listed or not before the
 * field is opened.
 */
export function useStartedChoice<T>(
  base: ChoiceSource<T>,
  start: T | undefined,
  matches: (listed: T, start: T) => boolean,
): StartedChoice<T> {
  const [startChoice] = useState(start);
  const [chosen, setChosen] = useState(start);
  const [listed, setListed] = useState<{ items: readonly T[]; ended: boolean }>();

  const found = startChoice === undefined ? undefined : listed?.items.find((item) => matches(item, startChoice));
  const atStart = chosen === startChoice;
  const missing = startChoice !== undefined && atStart && listed?.ended === true && found === undefined;

  const source: ChoiceSource<T> = {
    ...base,
    read: async (at, text, token, signal) => {
      const page = await base.read(at, text, token, signal);
      // Only the unfiltered list is the one the start is matched against: a typed prefix that the start does not match
      // gives an empty page that says nothing about whether the emulator holds it.
      if (text === '') {
        setListed((current) => ({
          items: [...(token === undefined || current === undefined ? [] : current.items), ...page.items],
          ended: page.next === undefined,
        }));
      }
      return page;
    },
    optionOf: (choice) => {
      const option = base.optionOf(choice);
      return missing && choice === startChoice ? { ...option, description: NOT_IN_LIST } : option;
    },
  };

  const readFirst = useEffectEvent((endpoint: string, signal: AbortSignal) => {
    void source.read(endpoint, '', undefined, signal).catch(() => undefined);
  });
  const endpoint = base.endpoint;
  useEffect(() => {
    if (endpoint === undefined || startChoice === undefined) return;
    const controller = new AbortController();
    readFirst(endpoint, controller.signal);
    return () => {
      controller.abort();
    };
  }, [endpoint, startChoice]);

  return {
    source,
    value: atStart && found !== undefined ? found : chosen,
    choose: (choice) => {
      // The listed choice that is the start is the start itself: choosing it again changes nothing.
      setChosen(
        choice !== undefined && startChoice !== undefined && matches(choice, startChoice) ? startChoice : choice,
      );
    },
    changed: !atStart,
    made: atStart ? undefined : chosen,
    missing,
  };
}
