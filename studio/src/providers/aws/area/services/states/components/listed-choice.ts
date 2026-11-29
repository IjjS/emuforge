import { useRef, useState } from 'react';

import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { NOT_IN_LIST } from '../format';

// A choice that stays chosen when a later answer of its list lacks it (`create-forms.md`, C2a; requirement S4): the
// source's pages are watched as the field reads them, and once a read from the first page has reached the list's end
// without the chosen value, the chosen option is described "Not in the emulator's list" until another is chosen.

type Page<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

/** `page`, its values added to `seen`, `ended` called at the list's end; each further page it reads watched alike. */
function watchedPage<T>(page: Page<T>, valueOf: (item: T) => string, seen: Set<string>, ended: () => void): Page<T> {
  for (const item of page.items) seen.add(valueOf(item));
  if (page.next === undefined) ended();
  const { readNext } = page;
  return readNext === undefined
    ? page
    : { ...page, readNext: async (signal) => watchedPage(await readNext(signal), valueOf, seen, ended) };
}

/** `source` watched for the values its last whole read held, and whether `chosen` was missing from them. */
export function useListedChoice<T>(
  source: ChoiceSource<T>,
  chosen: T | undefined,
): { source: ChoiceSource<T>; missing: boolean } {
  const seen = useRef(new Set<string>());
  const [listed, setListed] = useState<ReadonlySet<string>>();

  const watch = (page: Page<T>): Page<T> =>
    watchedPage(
      page,
      (item) => source.optionOf(item).value,
      seen.current,
      () => {
        setListed(new Set(seen.current));
      },
    );

  const chosenValue = chosen === undefined ? undefined : source.optionOf(chosen).value;
  const missing = chosenValue !== undefined && listed !== undefined && !listed.has(chosenValue);

  return {
    missing,
    source: {
      ...source,
      read: async (endpoint, text, token, signal) => {
        if (token === undefined) seen.current = new Set();
        return watch(await source.read(endpoint, text, token, signal));
      },
      optionOf: (choice): ChoiceOption => {
        const option = source.optionOf(choice);
        if (!missing || option.value !== chosenValue) return option;
        const marked: ChoiceOption = { ...option, description: NOT_IN_LIST };
        delete marked.tags;
        return marked;
      },
    },
  };
}
