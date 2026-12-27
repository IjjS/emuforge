import { useQueries, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../../components/use-token-listing';
import { EKS_KEYS, type EksRead } from '../queries';
import { OPERATIONS, type RecordRead } from '../requests/client';
import { describeUpdate, type UpdateRecord } from '../requests/updates';

export interface UpdateRead extends EksRead<RecordRead<UpdateRecord, 'update'>> {
  /** The operation a 501 to another ID stopped, when this ID failed for a reason of its own. It has no Retry then. */
  stopped: string | undefined;
}

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/**
 * One read for each of `ids`, however often an ID is named: a row of the list and the selected update share it. An
 * ID named anew is read afresh, and one no longer named drops its read. After a 501 the operation is not sent again
 * for any ID. An ID last answered with another failure keeps that reason for the visit, also after it was not named
 * for a while. Any other ID without an answer has the 501 as its failure.
 */
export function useUpdateReads(
  endpoint: string | undefined,
  name: string,
  ids: readonly string[],
): ReadonlyMap<string, UpdateRead> {
  const client = useQueryClient();
  const [mount] = useState(() => (mounts += 1));
  const [unavailable, setUnavailable] = useState<RequestFailure>();
  // The error each ID was last answered with, other than a 501. It outlives the read, which goes with its row.
  const [refusals, setRefusals] = useState<ReadonlyMap<string, Error>>(new Map());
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
      enabled: endpoint !== undefined && unavailable === undefined,
      staleTime: 0,
      gcTime: 0,
      retry: false,
      structuralSharing: false,
    })),
  });

  const failures = queries.map((query, index) => {
    if (query.isFetching || query.isSuccess) return undefined;
    if (query.isError) return failureOf(query.error, OPERATIONS.describeUpdate);
    const refusal = refusals.get(distinct[index] ?? '');
    return unavailable && refusal ? failureOf(refusal, OPERATIONS.describeUpdate) : unavailable;
  });
  const missing = failures.find((failure) => failure?.kind === 'not-implemented');
  if (missing !== undefined && unavailable === undefined) setUnavailable(missing);

  const latest = new Map(refusals);
  queries.forEach((query, index) => {
    const id = distinct[index] ?? '';
    if (query.isFetching || query.isPending) return;
    if (query.isError && failures[index]?.kind !== 'not-implemented') latest.set(id, query.error);
    else latest.delete(id);
  });
  if (latest.size !== refusals.size || [...latest].some(([id, error]) => refusals.get(id) !== error)) {
    setRefusals(latest);
  }

  return new Map(
    queries.map((query, index): [string, UpdateRead] => {
      const id = distinct[index] ?? '';
      const failure = failures[index];
      return [
        id,
        {
          value: query.isSuccess ? query.data : undefined,
          failure,
          stopped:
            unavailable !== undefined && failure !== undefined && failure.kind !== 'not-implemented'
              ? unavailable.operation
              : undefined,
          loading: !query.isSuccess && failure === undefined,
          reading: query.isFetching,
          refresh: () => void reread(keyOf(id)),
        },
      ];
    }),
  );
}
