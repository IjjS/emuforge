import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { useAthenaListing, useAthenaRead, useAthenaWrite, type ReadKey } from '../queries';
import { MAX_PAGE_SIZE, tokenPage } from '../shared/pages';
import { useAthenaPage } from '../shared/visit';
import {
  BATCH_GET_QUERY_EXECUTION,
  batchGetQueryExecution,
  canStopQueryExecution,
  GET_QUERY_EXECUTION,
  GET_QUERY_RESULTS,
  GET_QUERY_RUNTIME_STATISTICS,
  getQueryExecution,
  getQueryResults,
  getQueryRuntimeStatistics,
  LIST_QUERY_EXECUTIONS,
  listQueryExecutions,
  STOP_QUERY_EXECUTION,
  stopQueryExecution,
  type ResultMode,
} from './requests';
import { afterRereadWait } from './reread';
import { unavailableReason } from './unavailable';

/** Every list of executions, in every group. */
export const QUERY_EXECUTION_LISTS: ReadKey = [LIST_QUERY_EXECUTIONS];
export const queryExecutionRead = (id: string): ReadKey => [GET_QUERY_EXECUTION, id];

let pagesRead = 0;

/**
 * The executions of a group: the IDs a page at a time, and a read of its own for what is known of the shown ones.
 * That one belongs to one answer of the list, so it is made once for each, a refresh included. Once the emulator said
 * that it does not implement it, it is not made again on the visit, and its failure stays for every page.
 */
export function useQueryExecutionHistory(workGroup: string, limit: number) {
  const { visit } = useAthenaPage();
  const [unimplemented, setUnimplemented] = useState<{ visit: number; failure: RequestFailure }>();
  const held = unimplemented?.visit === visit.id ? unimplemented.failure : undefined;
  const listing = useAthenaListing({
    key: [...QUERY_EXECUTION_LISTS, workGroup, limit],
    read: async (endpoint, token, signal) => {
      const { items, next } = await listQueryExecutions(endpoint, { workGroup, token, limit }, signal);
      pagesRead += 1;
      const answer = pagesRead;
      return tokenPage(
        items.map((id) => ({ id, answer })),
        next,
      );
    },
  });
  const shown = listing.items ?? [];
  const ids = shown.map(({ id }) => id);
  const summaries = useAthenaRead({
    key: [BATCH_GET_QUERY_EXECUTION, shown[0]?.answer ?? null, ...ids],
    enabled: ids.length > 0 && held === undefined,
    read: (endpoint, signal) => batchGetQueryExecution(endpoint, ids, signal),
  });
  const { failure } = summaries;
  if (held === undefined && failure !== undefined && unavailableReason(failure) !== undefined) {
    setUnimplemented({ visit: visit.id, failure });
  }
  return { listing, summaries: { ...summaries, failure: held ?? failure } };
}

/**
 * One execution, read again by itself until it has ended, each time after a longer wait. A failed read ends that until
 * the developer asks again. Only the read is repeated, never the query.
 */
export function useQueryExecution(id: string) {
  const { value, failure, loading, reading, refresh } = useAthenaRead({
    key: queryExecutionRead(id),
    read: (endpoint, signal) => getQueryExecution(endpoint, id, signal),
  });
  const pending = canStopQueryExecution(value?.Status?.State);
  const round = useRef(0);
  const [byItself, setByItself] = useState(false);
  const readAgain = useEffectEvent(() => {
    round.current += 1;
    setByItself(true);
    refresh();
  });
  // Every answer is a new `value`, so each one that says it has not ended starts one more wait.
  useEffect(
    () => (pending && !reading ? afterRereadWait(round.current, () => readAgain()) : undefined),
    [value, pending, reading],
  );
  /** Something changed, so the waits start from the shortest again. */
  const watchClosely = () => {
    round.current = 0;
    setByItself(false);
  };
  return {
    value,
    failure,
    loading,
    /** A read that the developer's action started is in flight, with the answer before it still shown. */
    refreshing: reading && !loading && !byItself,
    refresh: () => {
      watchClosely();
      refresh();
    },
    watchClosely,
  };
}

/** `pending` is whether the execution has not ended. What was read before its end is read anew after it. */
export function useQueryRuntimeStatistics(id: string, pending: boolean, enabled: boolean) {
  return useAthenaRead({
    key: [GET_QUERY_RUNTIME_STATISTICS, id, pending],
    enabled,
    read: (endpoint, signal) => getQueryRuntimeStatistics(endpoint, id, signal),
  });
}

/**
 * The results a page at a time. Its one item is the shown page, since a page says more than its rows. `pending` is as
 * for the runtime statistics.
 */
export function useQueryResults(id: string, mode: ResultMode, pending: boolean, enabled: boolean) {
  return useAthenaListing({
    key: [GET_QUERY_RESULTS, id, mode, pending],
    enabled,
    read: async (endpoint, token, signal) => {
      const page = await getQueryResults(endpoint, { id, mode, token, limit: MAX_PAGE_SIZE }, signal);
      return tokenPage([page], page.next);
    },
  });
}

export function useStopQueryExecution() {
  return useAthenaWrite({
    operation: STOP_QUERY_EXECUTION,
    send: stopQueryExecution,
    affected: (id: string) => [queryExecutionRead(id), QUERY_EXECUTION_LISTS],
  });
}
