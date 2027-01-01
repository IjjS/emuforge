import type { KeyMetadata } from '@aws-sdk/client-kms';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../../../lib/aws/request';
import { failureOf, noEndpoint } from '../../../../components/use-token-listing';
import { describeKey, KMS_OPERATIONS } from '../../api';
import {
  primaryOf,
  replicaImport,
  takesPrimaryMaterial,
  type RegionalMaterial,
  type ReplicaImport,
} from '../../import-api';
import { listAllKeyMaterials, MATERIAL_OPERATIONS } from '../../material-api';
import { KMS_KEYS } from '../../queries';
import type { Participant, UnverifiedRead } from '../../reconcile';
import type { RelatedKey } from '../../replica-api';
import type { MaterialPlace } from './material-change';

/** A replica and its primary, each described and listed in its own Region. */
export type ReplicaReading =
  /** Every read answered. There is no `primary` when the key names none but itself. */
  | { outcome: 'complete'; replica: RegionalMaterial; primary: RegionalMaterial | undefined }
  | { outcome: 'incomplete'; reads: readonly UnverifiedRead[] };

type Answer<T> = { value: T } | { read: UnverifiedRead };

/** What `read` answered, or why it says nothing. It never rejects, because an incomplete pair leaves reads behind. */
async function answerOf<T>(operation: string, region: string, read: () => Promise<T | null>): Promise<Answer<T>> {
  try {
    const value = await read();
    return value === null ? { read: { operation, region } } : { value };
  } catch (error) {
    return { read: { operation, region, failure: failureOf(error, operation) } };
  }
}

function startReads(endpoint: string, { keyId, region, observe }: Participant, home: string, signal: AbortSignal) {
  return {
    described: answerOf(KMS_OPERATIONS.describeKey, home, async () => {
      const show = observe();
      const metadata = await describeKey(endpoint, keyId, signal, region);
      await show(metadata, signal);
      return metadata;
    }),
    listed: answerOf(MATERIAL_OPERATIONS.list, home, () => listAllKeyMaterials(endpoint, keyId, signal, region)),
  };
}

/**
 * Reads a replica and its primary once. The reads of `expected`, the primary last known, start beside the replica's; a
 * replica that names another primary by now has that one read instead. A key that is missing or cannot be described
 * ends the reading at once, because nothing else could make it complete.
 */
export async function readReplicaPair(
  endpoint: string,
  { source, home, observeRelated }: Pick<MaterialPlace, 'source' | 'home' | 'observeRelated'>,
  expected: RelatedKey | undefined,
  signal: AbortSignal,
): Promise<ReplicaReading> {
  const incomplete = (...answers: Answer<unknown>[]): ReplicaReading => ({
    outcome: 'incomplete',
    reads: answers.flatMap((answer) => ('read' in answer ? [answer.read] : [])),
  });
  const startPrimary = ({ arn, keyId, region }: RelatedKey) => {
    const participant = { keyId, region, observe: observeRelated(keyId, region) };
    return { arn, ...startReads(endpoint, participant, region, signal) };
  };

  const own = startReads(endpoint, source, home, signal);
  let other = expected === undefined || expected.region === home ? undefined : startPrimary(expected);
  const replica = await own.described;
  signal.throwIfAborted();
  if ('read' in replica) return incomplete(replica);

  const named = primaryOf(replica.value);
  if (named === undefined || named.region === home) {
    const listed = await own.listed;
    signal.throwIfAborted();
    if ('read' in listed) return incomplete(listed);
    return {
      outcome: 'complete',
      replica: { metadata: replica.value, materials: listed.value },
      primary: undefined,
    };
  }
  if (other?.arn !== named.arn) other = startPrimary(named);
  const primary = await other.described;
  signal.throwIfAborted();
  if ('read' in primary) return incomplete(primary);

  const [replicaList, primaryList] = await Promise.all([own.listed, other.listed]);
  signal.throwIfAborted();
  if ('read' in replicaList || 'read' in primaryList) return incomplete(replicaList, primaryList);
  return {
    outcome: 'complete',
    replica: { metadata: replica.value, materials: replicaList.value },
    primary: { metadata: primary.value, materials: primaryList.value },
  };
}

/** What a complete reading lets the replica take, `undefined` for one that is not complete. */
export function importOf(reading: ReplicaReading | undefined): ReplicaImport | undefined {
  if (reading?.outcome !== 'complete') return undefined;
  const { replica, primary } = reading;
  return primary === undefined
    ? { action: 'none', reason: 'This key names no other key as its primary.' }
    : replicaImport(replica, primary);
}

/** The first read that failed, as a dialog shows it. */
function failureIn(reading: ReplicaReading | undefined): RequestFailure | undefined {
  const [first] = reading?.outcome === 'incomplete' ? reading.reads : [];
  if (first === undefined) return undefined;
  const { operation, region, failure } = first;
  return failure ?? { kind: 'other', operation, code: 'NotFoundException', message: `No key in ${region}.` };
}

/**
 * The pair of an Enabled symmetric replica, for the one decision every import into it follows. Nothing is given while a
 * read is under way, so what an earlier one allowed is withheld. The key page holds it, above its panels.
 */
export function useReplicaMaterial(
  endpoint: string | undefined,
  place: MaterialPlace,
  metadata: KeyMetadata | null | undefined,
  canRead: boolean,
  revision: number,
) {
  const { keyId, region } = place.source;
  const [opening, setOpening] = useState(0);
  const active = canRead && endpoint !== undefined && !!metadata && takesPrimaryMaterial(metadata);
  const expected = metadata ? primaryOf(metadata) : undefined;
  const query = useQuery({
    // Another current material or primary, whoever read it, makes an earlier pair say nothing.
    queryKey: [
      ...KMS_KEYS.materials(keyId, region),
      'replica',
      endpoint,
      revision,
      opening,
      metadata?.CurrentKeyMaterialId,
      expected?.arn,
    ],
    queryFn: ({ signal }) => readReplicaPair(endpoint ?? noEndpoint(), place, expected, signal),
    enabled: active,
    gcTime: 0,
    retry: false,
    // Choosing a file leaves the window and comes back to it.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // What is known of a failure belongs to the object it came as.
    structuralSharing: false,
  });
  const reading = query.isFetching;
  const answer = !active || reading ? undefined : query.data;
  /** Reads the pair once more. Nothing comes back when the pair changed on the way and is read again. */
  const readAgain = async (): Promise<ReplicaReading | undefined> => {
    const latest = await query.refetch();
    return latest.isFetching ? undefined : latest.data;
  };
  return {
    reading,
    answer,
    decision: importOf(answer),
    reads: answer?.outcome === 'incomplete' ? answer.reads : [],
    failure: failureIn(answer),
    retry: () => void query.refetch(),
    /** Starts over for a dialog that opens: from the same render on, nothing read before is given. */
    startOver: () => setOpening((current) => current + 1),
    readAgain,
  };
}

export type ReplicaMaterialRead = ReturnType<typeof useReplicaMaterial>;
