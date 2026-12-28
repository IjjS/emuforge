import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { useAthenaListing, useAthenaRead, useAthenaWrite, type ReadKey } from '../queries';
import { useAthenaPage } from '../shared/visit';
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
import { unavailableReason } from './unavailable';

const LISTS: ReadKey = [LIST_NAMED_QUERIES];
const SUMMARIES: ReadKey = [BATCH_GET_NAMED_QUERY];
const detail = (id: string): ReadKey => [GET_NAMED_QUERY, id];

/**
 * One group's IDs, a page at a time, and what the emulator says of the page shown. Each fails on its own. Once the
 * emulator said that it does not implement the summaries, they are not asked for again on the visit, and that failure
 * stays for every page.
 */
export function useNamedQueryList(workGroup: string | undefined, limit: number) {
  const { visit } = useAthenaPage();
  const [unimplemented, setUnimplemented] = useState<{ visit: number; failure: RequestFailure }>();
  const held = unimplemented?.visit === visit.id ? unimplemented.failure : undefined;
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
    enabled: ids !== undefined && ids.length > 0 && held === undefined,
    read: async (endpoint, signal) => (ids === undefined ? [] : batchGetNamedQuery(endpoint, ids, signal)),
  });
  const { failure } = summaries;
  if (held === undefined && failure !== undefined && unavailableReason(failure) !== undefined) {
    setUnimplemented({ visit: visit.id, failure });
  }
  return { listing, summaries: { ...summaries, failure: held ?? failure } };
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
