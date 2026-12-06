import { useState } from 'react';

import { NOT_IN_LIST } from './choice-select';
import type { ChoiceSource } from './use-paged-choices';

type ChoicePage<T> = Awaited<ReturnType<ChoiceSource<T>['read']>>;

/** Keep the starting selection visible while the field reads the choices a page at a time. */
export function useHeldChoice<T>(
  source: ChoiceSource<T>,
  start: T | undefined,
  value: T | undefined,
  same: (a: T, b: T) => boolean,
): ChoiceSource<T> {
  const [listed, setListed] = useState<{ endpoint: string; start: T; match: T | undefined; ended: boolean }>();
  if (start === undefined) return source;

  const current =
    listed !== undefined && listed.endpoint === source.endpoint && same(listed.start, start) ? listed : undefined;

  return {
    ...source,
    read: async (endpoint, text, token, signal) => {
      const first = await source.read(endpoint, text, token, signal);
      if (text !== '' || token !== undefined) return first;

      let match: T | undefined;
      const watch = (page: ChoicePage<T>, pageSignal: AbortSignal, further: boolean): ChoicePage<T> => {
        match ??= page.items.find((item) => same(item, start));
        const { next, readNext } = page;
        const ended = next === undefined || (further && page.items.length === 0);
        if (!pageSignal.aborted) setListed({ endpoint, start, match, ended });
        if (ended) return page;
        return {
          ...page,
          readNext: async (nextSignal) =>
            watch(await (readNext?.(nextSignal) ?? source.read(endpoint, text, next, nextSignal)), nextSignal, true),
        };
      };
      return watch(first, signal, false);
    },
    optionOf: (choice) => {
      if (value === undefined || choice !== value || !same(choice, start)) return source.optionOf(choice);
      if (current?.match !== undefined) return source.optionOf(current.match);
      const option = source.optionOf(choice);
      return current?.ended === true ? { ...option, description: NOT_IN_LIST } : option;
    },
  };
}
