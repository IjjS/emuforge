import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { NOT_IN_LIST } from '../../../../components/choice-select';
import type { ChoiceOption } from '../../../../components/use-paged-choices';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import type { HeldChoiceSource } from '../../choices/sources';

export interface StoredChoice {
  /** The listed choice, or the ID marked as missing once the list has ended without it. */
  choice: ChoiceOption | undefined;
  failure: RequestFailure | undefined;
  retry: () => void;
}

/**
 * Finds the choice of a stored `id` before its picker opens. The behaviors of one form share the pages read, and pages
 * are read only until each has its choice. The picker's own reads are separate, so each opening still reads afresh.
 */
export function useStoredChoice(source: HeldChoiceSource, id: string | undefined): StoredChoice {
  const { key, endpoint, operation, read } = source;
  const query = useInfiniteQuery({
    queryKey: [...key, 'stored', endpoint],
    queryFn: ({ signal, pageParam }) => (endpoint === undefined ? noEndpoint() : read(endpoint, '', pageParam, signal)),
    initialPageParam: undefined as string | undefined,
    // A repeated marker would read the same pages for ever.
    getNextPageParam: ({ next }, _pages, _last, tokens) => (tokens.includes(next) ? undefined : next),
    enabled: id !== undefined && endpoint !== undefined,
    // Each form reads afresh when it opens; its behaviors then keep the same answer.
    refetchOnMount: 'always',
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const { data, isError, isFetching, hasNextPage, fetchNextPage, refetch } = query;
  const match = data?.pages.flatMap(({ items }) => items).find(({ value }) => value === id);
  const searching = id !== undefined && match === undefined;
  const marker = data?.pages.at(-1)?.next;
  // The marker, and not only that a page follows: a page that answers at once can arrive with no render between that
  // shows it being read, and only its marker then tells it from the page before.
  const following = searching && hasNextPage && !isFetching && !isError ? marker : undefined;

  useEffect(() => {
    if (following !== undefined) void fetchNextPage({ cancelRefetch: false });
  }, [following, fetchNextPage]);

  const ended = data !== undefined && marker === undefined;
  return {
    choice: match ?? (searching && ended ? { value: id, label: id, description: NOT_IN_LIST } : undefined),
    failure: searching && isError && !isFetching ? failureOf(query.error, operation) : undefined,
    retry: () => void (data === undefined ? refetch() : fetchNextPage({ cancelRefetch: false })),
  };
}
