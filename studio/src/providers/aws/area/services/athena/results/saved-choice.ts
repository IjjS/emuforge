import type { RequestFailure } from '../../../../../../lib/aws/request';
import type { ChoiceOption, ChoiceSource } from '../../../components/use-paged-choices';
import { useAthenaRead } from '../queries';

/**
 * What the emulator's list says of a reference a form holds:
 * - `checking`: the pages are read until it is found;
 * - `listed`: `option` is the choice it names;
 * - `missing`: no page holds it;
 * - `failed`: a page could not be read, so nothing is known of it.
 */
export type SavedChoice =
  | { state: 'checking' | 'missing' }
  | { state: 'listed'; option: ChoiceOption }
  | { state: 'failed'; failure: RequestFailure };

/** The first choice that `matches`, on whichever page it is. `undefined` only once every page was read. */
async function findChoice<T>(
  source: ChoiceSource<T>,
  matches: (item: T) => boolean,
  endpoint: string,
  signal: AbortSignal,
): Promise<T | undefined> {
  let page = await source.read(endpoint, '', undefined, signal);
  for (;;) {
    const found = page.items.find(matches);
    const { next, readNext } = page;
    if (found !== undefined || next === undefined) return found;
    page = await (readNext?.(signal) ?? source.read(endpoint, '', next, signal));
    // As in the list itself, a further page that comes back empty is the end, whatever token it carries.
    if (page.items.length === 0) return undefined;
  }
}

/** Looks `reference` up in the whole list of `source`. Nothing is read for `undefined`. */
export function useSavedChoice<T>(
  source: ChoiceSource<T>,
  reference: string | undefined,
  matches: (item: T, reference: string) => boolean,
): { choice: SavedChoice; refresh: () => void } {
  const { value, failure, refresh } = useAthenaRead({
    key: [source.operation, 'saved', JSON.stringify(source.key), reference ?? null],
    enabled: reference !== undefined,
    read: async (endpoint, signal) => {
      if (reference === undefined) return { option: undefined };
      const found = await findChoice(source, (item) => matches(item, reference), endpoint, signal);
      return { option: found === undefined ? undefined : source.optionOf(found) };
    },
  });
  if (failure !== undefined) return { choice: { state: 'failed', failure }, refresh };
  if (value === undefined) return { choice: { state: 'checking' }, refresh };
  const { option } = value;
  return { choice: option === undefined ? { state: 'missing' } : { state: 'listed', option }, refresh };
}
