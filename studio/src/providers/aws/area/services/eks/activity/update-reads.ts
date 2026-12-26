import { useQueries, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import { EKS_KEYS, type EksRead } from '../queries';
import { OPERATIONS, type RecordRead } from '../requests/client';
import { describeUpdate, type UpdateRecord } from '../requests/updates';

export type UpdateRead = EksRead<RecordRead<UpdateRecord, 'update'>>;

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/**
 * One read for each of `ids`, however often an ID is named: a row of the list and the selected update share it. An
 * ID named anew is read afresh, and one no longer named drops its read.
 */
export function useUpdateReads(
  endpoint: string | undefined,
  name: string,
  ids: readonly string[],
): ReadonlyMap<string, UpdateRead> {
  const client = useQueryClient();
  const [mount] = useState(() => (mounts += 1));
  const distinct = [...new Set(ids)];
  const keyOf = (id: string): QueryKey => [...EKS_KEYS.update(name, id), endpoint, 'activity', mount];

  // An earlier read still pending is dropped first: it can carry an answer from before a change.
  async function reread(queryKey: QueryKey) {
    await client.cancelQueries({ queryKey });
    await client.invalidateQueries({ queryKey });
  }

  const queries = useQueries({
    queries: distinct.map((id) => ({
      queryKey: keyOf(id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        endpoint === undefined ? noEndpoint() : describeUpdate(endpoint, name, id, signal),
      enabled: endpoint !== undefined,
      staleTime: 0,
      gcTime: 0,
      retry: false,
      structuralSharing: false,
    })),
  });

  return new Map(
    queries.map((query, index): [string, UpdateRead] => {
      const id = distinct[index] ?? '';
      const failure =
        query.isError && !query.isFetching ? failureOf(query.error, OPERATIONS.describeUpdate) : undefined;
      return [
        id,
        {
          value: query.isSuccess ? query.data : undefined,
          failure,
          loading: !query.isSuccess && failure === undefined,
          reading: query.isFetching,
          refresh: () => void reread(keyOf(id)),
        },
      ];
    }),
  );
}
