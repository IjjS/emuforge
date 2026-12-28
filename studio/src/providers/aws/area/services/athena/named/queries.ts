import { useState } from 'react';

import { useAthenaListing, useAthenaRead, useAthenaWrite, type ReadKey } from '../queries';
import {
  BATCH_GET_NAMED_QUERY,
  batchGetNamedQuery,
  CREATE_NAMED_QUERY,
  createNamedQuery,
  DELETE_NAMED_QUERY,
  deleteNamedQuery,
  GET_NAMED_QUERY,
  getNamedQuery,
  LIST_NAMED_QUERIES,
  listNamedQueries,
  UPDATE_NAMED_QUERY,
  updateNamedQuery,
} from './requests';

const LISTS: ReadKey = [LIST_NAMED_QUERIES];
const SUMMARIES: ReadKey = [BATCH_GET_NAMED_QUERY];
const detail = (id: string): ReadKey => [GET_NAMED_QUERY, id];

/** One group's IDs, a page at a time, and what the emulator says of the page shown. Each fails on its own. */
export function useNamedQueryList(workGroup: string | undefined, limit: number) {
  const listing = useAthenaListing({
    key: [...LISTS, workGroup ?? null, limit],
    enabled: workGroup !== undefined,
    read: async (endpoint, token, signal) =>
      workGroup === undefined ? { items: [] } : listNamedQueries(endpoint, workGroup, { token, limit }, signal),
  });
  const { items: ids } = listing;
  // A page read again can hold the same IDs. Its summaries are read again too, with none of the earlier ones shown.
  const [page, setPage] = useState({ ids, count: 0 });
  if (page.ids !== ids) setPage({ ids, count: page.count + 1 });
  const summaries = useAthenaRead({
    key: [...SUMMARIES, page.count, ...(ids ?? [])],
    enabled: ids !== undefined && ids.length > 0,
    read: async (endpoint, signal) => (ids === undefined ? [] : batchGetNamedQuery(endpoint, ids, signal)),
  });
  return { listing, summaries };
}

export function useNamedQuery(id: string) {
  return useAthenaRead({ key: detail(id), read: (endpoint, signal) => getNamedQuery(endpoint, id, signal) });
}

export function useCreateNamedQuery() {
  return useAthenaWrite({ operation: CREATE_NAMED_QUERY, send: createNamedQuery, affected: () => [LISTS] });
}

export function useUpdateNamedQuery() {
  return useAthenaWrite({
    operation: UPDATE_NAMED_QUERY,
    send: updateNamedQuery,
    affected: ({ id }) => [SUMMARIES, detail(id)],
  });
}

export function useDeleteNamedQuery() {
  return useAthenaWrite({
    operation: DELETE_NAMED_QUERY,
    send: deleteNamedQuery,
    affected: (id) => [LISTS, detail(id)],
  });
}
