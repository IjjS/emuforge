import { useQueryClient } from '@tanstack/react-query';

import { noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import type { TagRow } from '../../lib/tag-rows';
import {
  createDbSnapshot,
  DB_SNAPSHOT_OPERATIONS,
  deleteDbSnapshot,
  listDbSnapshots,
  type DbSnapshot,
} from './db-snapshot-api';
import { RDS_KEYS } from './queries';
import { isInProgress, READ_AGAIN_MS } from './status';

/** The DB snapshots, a page at a time, read again in place while one shown is in progress. */
export function useDbSnapshotListing(endpoint: string | undefined): TokenListing<DbSnapshot> {
  return useTokenListing({
    key: RDS_KEYS.snapshots(),
    endpoint,
    operation: DB_SNAPSHOT_OPERATIONS.list,
    read: listDbSnapshots,
    readAgainAfter: (items) => (items.some(({ status }) => isInProgress(status)) ? READ_AGAIN_MS : false),
  });
}

export function useDbSnapshotActions(endpoint: string | undefined) {
  const client = useQueryClient();

  /** Reads the DB snapshots again once `request` is answered; a list read that started before it is dropped. */
  const thenRefresh = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await request;
    } finally {
      const filters = { queryKey: RDS_KEYS.snapshots() };
      await client.cancelQueries(filters);
      void client.invalidateQueries(filters);
    }
  };

  return {
    create: async (sourceId: string, id: string, tags: readonly TagRow[], signal: AbortSignal) =>
      thenRefresh(createDbSnapshot(endpoint ?? noEndpoint(), sourceId, id, tags, signal)),
    remove: async (id: string, signal: AbortSignal) =>
      thenRefresh(deleteDbSnapshot(endpoint ?? noEndpoint(), id, signal)),
  };
}
