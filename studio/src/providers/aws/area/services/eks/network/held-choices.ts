import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../components/choice-select';
import type { ChoiceSource } from '../../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';

export interface HeldChoices<T> {
  /** The listed choices among the IDs asked for. `undefined` until every page needed was read. */
  found: ReadonlyMap<string, T> | undefined;
  /** Stays through a retry, so that Retry keeps its place until the read succeeds. */
  failure: RequestFailure | undefined;
  retrying: boolean;
  retry: () => void;
}

/** Look up what a cluster already uses, which it returns as IDs alone, in the pages of `source`. */
export function useHeldChoices<T extends { id: string }>(
  source: ChoiceSource<T>,
  ids: readonly string[],
): HeldChoices<T> {
  const { endpoint, operation, read } = source;
  const [retried, setRetried] = useState<RequestFailure>();
  const query = useQuery({
    queryKey: [...source.key, 'held', endpoint, ids],
    enabled: endpoint !== undefined && ids.length > 0,
    queryFn: async ({ signal }) => {
      if (endpoint === undefined) return noEndpoint();
      const found = new Map<string, T>();
      let token: string | undefined;
      do {
        const page = await read(endpoint, '', token, signal);
        for (const choice of page.items) if (ids.includes(choice.id)) found.set(choice.id, choice);
        token = page.next;
      } while (token !== undefined && found.size < ids.length);
      return found;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const failure = query.isError ? failureOf(query.error, operation) : undefined;
  return {
    found: query.data,
    failure: failure ?? retried,
    retrying: retried !== undefined,
    retry: () => {
      if (failure === undefined) return;
      setRetried(failure);
      void query.refetch().finally(() => setRetried(undefined));
    },
  };
}

/** Say which of the cluster's own choices the emulator no longer lists. */
export function markUnlisted<T extends { id: string }>(
  source: ChoiceSource<T>,
  ids: readonly string[],
  found: ReadonlyMap<string, T> | undefined,
): ChoiceSource<T> {
  if (found === undefined) return source;
  return {
    ...source,
    optionOf: (choice) => {
      const option = source.optionOf(choice);
      return ids.includes(choice.id) && !found.has(choice.id) ? { ...option, description: NOT_IN_LIST } : option;
    },
  };
}
