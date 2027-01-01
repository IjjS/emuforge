import type { KeyMetadata } from '@aws-sdk/client-kms';
import {
  useQueries,
  useQuery,
  useQueryClient,
  type Query,
  type QueryFunctionContext,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { reportedServiceCode, type RequestFailure } from '../../../../../lib/aws/request';
import type { AreaConnection } from '../../components/emulator-line';
import { readFailureState as areaReadFailureState } from '../../components/failure-states';
import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { describeKey, KMS_OPERATIONS, listCustomerKeys } from './api';
import { listAllKeyMaterials, listKeyMaterials, MATERIAL_OPERATIONS } from './material-api';
import { DEFAULT_REGION } from './region';
import { listAllKeyRotations } from './rotation-api';

/** What a key's panels read, each under a key of its own in one Region. */
function panelKey(panel: string) {
  return (keyId: string, region?: string) => ['kms', panel, keyId, region ?? DEFAULT_REGION];
}

/** The query keys of the KMS screens. The same key ID can name a related key in another Region. */
export const KMS_KEYS = {
  /** The key lists of every Region. */
  list: ['kms', 'keys'],
  listIn: (region?: string) => ['kms', 'keys', region ?? DEFAULT_REGION],
  detail: panelKey('key'),
  /** A key's row among the related keys of another Region. */
  related: panelKey('related-key'),
  /** The rows of every Region's key with this ID. */
  relatedTo: (keyId: string) => ['kms', 'related-key', keyId],
  aliases: panelKey('aliases'),
  tags: panelKey('tags'),
  policyNames: panelKey('policy-names'),
  defaultPolicy: panelKey('default-policy'),
  grants: panelKey('grants'),
  rotationStatus: panelKey('rotation-status'),
  rotationHistory: panelKey('rotation-history'),
  /** Every read of the records of a key's material, a page or all of them. */
  materials: panelKey('materials'),
};

/** The key list of `region`. Another `visit` of the same Region starts from its first page again. */
export function useCustomerKeys(
  endpoint: string | undefined,
  enabled: boolean,
  generation: number,
  region?: string,
  visit = 0,
) {
  return useTokenListing({
    key: [...KMS_KEYS.listIn(region), visit, generation],
    endpoint,
    enabled,
    operation: KMS_OPERATIONS.listKeys,
    read: (at, marker, signal) => listCustomerKeys(at, marker, signal, region),
  });
}

// One key description has several readers: the query that shows it, a dialog, a readback. Every DescribeKey for it takes
// its place in one order as it starts, so an answer that arrives late never replaces that of a read started after it.
let reads = 0;
/** The read whose outcome each query holds, its own or one shown in it. */
const heldRead = new WeakMap<Query, number>();
/** The latest read each query started itself. */
const ownRead = new WeakMap<Query, number>();

/** The query function of a query that shows a key's description. */
function describeShownKey(endpoint: string | undefined, keyId: string, region: string | undefined) {
  return async ({ client, queryKey, signal }: QueryFunctionContext) => {
    const query = client.getQueryCache().find({ queryKey, exact: true });
    const order = (reads += 1);
    if (query !== undefined) ownRead.set(query, order);
    try {
      return await describeKey(endpoint ?? noEndpoint(), keyId, signal, region);
    } finally {
      // A failure is an outcome too: an earlier answer does not hide it.
      if (query !== undefined && !signal.aborted) heldRead.set(query, Math.max(order, heldRead.get(query) ?? 0));
    }
  };
}

let visits = 0;

export function useKmsKey(endpoint: string | undefined, keyId: string, enabled: boolean, region?: string) {
  const [visit] = useState(() => (visits += 1));
  const [generation, setGeneration] = useState(0);
  const queryKey = [...KMS_KEYS.detail(keyId, region), endpoint, visit, generation];
  const show = useShownKey();
  const shown = useRef(queryKey);
  useLayoutEffect(() => {
    shown.current = queryKey;
  });
  const query = useQuery({
    queryKey,
    queryFn: describeShownKey(endpoint, keyId, region),
    enabled: enabled && endpoint !== undefined,
    retry: false,
    gcTime: 0,
  });
  return {
    key: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, KMS_OPERATIONS.describeKey) : undefined,
    refresh: () => setGeneration((current) => current + 1),
    /** For another reader of the same regional key: called as its read starts, it gives what shows the answer here. */
    observe: useCallback(() => show(shown.current), [show]),
  };
}

export type ShowKey = (metadata: KeyMetadata | null, signal: AbortSignal) => Promise<void>;

/**
 * Shows a DescribeKey answer read elsewhere in the query that holds the key. Called as that read starts, which is its
 * place in the order: the answer replaces what earlier reads gave or would still give, and nothing of a later one.
 */
export function useShownKey(): (queryKey: QueryKey) => ShowKey {
  const queryClient = useQueryClient();
  return useCallback(
    (queryKey) => {
      const order = (reads += 1);
      return async (metadata, signal) => {
        const exact = { queryKey, exact: true };
        const cache = queryClient.getQueryCache();
        const query = cache.find(exact);
        if (query === undefined || signal.aborted || order < (heldRead.get(query) ?? 0)) return;
        // A read the query started after this one goes on, and its answer follows.
        const replaces = query.state.fetchStatus !== 'idle' && (ownRead.get(query) ?? 0) < order;
        const outcome = heldRead.get(query);
        if (replaces) await queryClient.cancelQueries(exact);
        // While the cancellation settled the reader can have been left, and the query removed or given a later outcome.
        if (cache.find(exact) !== query) return;
        if (signal.aborted) {
          // The query reads again unless another reader's answer took the place of the read cancelled for this one.
          if (replaces && heldRead.get(query) === outcome && query.state.fetchStatus === 'idle') {
            void queryClient.refetchQueries({ ...exact, type: 'active' });
          }
          return;
        }
        if (order < (heldRead.get(query) ?? 0)) return;
        heldRead.set(query, order);
        queryClient.setQueryData(queryKey, metadata);
      };
    },
    [queryClient],
  );
}

/** The related keys of other Regions, each described in its own. One that fails says nothing of the others. */
export function useRelatedKeyStates(
  endpoint: string | undefined,
  keys: readonly { keyId: string; region: string }[],
  offline: RequestFailure | undefined,
) {
  return useQueries({
    queries: keys.map(({ keyId, region }) => ({
      queryKey: [...KMS_KEYS.related(keyId, region), endpoint],
      queryFn: describeShownKey(endpoint, keyId, region),
      enabled: endpoint !== undefined && offline === undefined,
      retry: false,
      gcTime: 0,
    })),
  }).map((query) => ({
    /** `null` when KMS does not find the key in that Region. */
    key: query.isError ? undefined : query.data,
    failure: query.isError
      ? failureOf(query.error, KMS_OPERATIONS.describeKey)
      : query.data === undefined && !query.isFetching
        ? offline
        : undefined,
    reading: query.isFetching,
    retry: () => void query.refetch(),
  }));
}

/** The records of a key's material, a page at a time. Another `revision` starts from the first page again. */
export function useKeyMaterials(
  endpoint: string | undefined,
  keyId: string,
  enabled: boolean,
  revision: number,
  region?: string,
) {
  return useTokenListing({
    key: [...KMS_KEYS.materials(keyId, region), 'page', revision],
    endpoint,
    enabled,
    operation: MATERIAL_OPERATIONS.list,
    read: (at, marker, signal) => listKeyMaterials(at, keyId, marker, signal, region),
  });
}

/** Every record of a key's material, for what a page of them cannot tell. Another `revision` reads them again. */
export function useMaterialInventory(
  endpoint: string | undefined,
  keyId: string,
  enabled: boolean,
  revision: number,
  region?: string,
) {
  const query = useQuery({
    queryKey: [...KMS_KEYS.materials(keyId, region), 'inventory', endpoint, revision],
    queryFn: ({ signal }) => listAllKeyMaterials(endpoint ?? noEndpoint(), keyId, signal, region),
    enabled: enabled && endpoint !== undefined,
    retry: false,
    gcTime: 0,
  });
  return {
    /** Nothing while a read is under way or after one failed. */
    materials: query.isFetching || query.isError ? undefined : query.data,
    failed: query.isError && !query.isFetching,
  };
}

/** What decides on a rotation of imported material: every record of it and every completed rotation. */
export function useRotationMaterial(
  endpoint: string | undefined,
  keyId: string,
  enabled: boolean,
  revision: number,
  region?: string,
) {
  const query = useQuery({
    queryKey: [...KMS_KEYS.materials(keyId, region), 'rotation', endpoint, revision],
    queryFn: async ({ signal }) => {
      const at = endpoint ?? noEndpoint();
      const [materials, completed] = await Promise.all([
        listAllKeyMaterials(at, keyId, signal, region),
        listAllKeyRotations(at, keyId, signal, region),
      ]);
      return { materials, completed };
    },
    enabled: enabled && endpoint !== undefined,
    retry: false,
    gcTime: 0,
  });
  return {
    /** Nothing while a read is under way or after one failed: an earlier answer decides nothing. */
    answer: query.isFetching || query.isError ? undefined : query.data,
    failure: query.isError && !query.isFetching ? failureOf(query.error, MATERIAL_OPERATIONS.list) : undefined,
    retry: () => void query.refetch(),
  };
}

/** A connection failure reported by the frame before the page issues a read. */
export function connectionFailure(connection: AreaConnection, operation: string): RequestFailure | undefined {
  switch (connection.result?.kind) {
    case 'engine-unreachable':
      return { kind: 'engine-did-not-answer', operation };
    case 'emulator-unreachable':
      return { kind: 'emulator-did-not-answer', operation, message: connection.result.message };
    case 'engine-error':
      return {
        kind: 'other',
        operation,
        code: connection.result.code ?? `HTTP ${String(connection.result.status)}`,
      };
    default:
      return undefined;
  }
}

/** A failed request can observe a connection problem before the frame's next poll. */
export function readFailureState(failure: RequestFailure, connection: AreaConnection, thing: string) {
  const { result } = connection;
  if (
    failure.kind === 'engine-did-not-answer' &&
    connection.engineOrigin !== undefined &&
    (result === undefined || result.kind === 'connected')
  ) {
    return areaReadFailureState(
      failure,
      {
        ...connection,
        result: {
          kind: 'engine-unreachable',
          checkedAt: result?.checkedAt ?? Date.now(),
          lastEmulatorPort: result?.emulator.port,
        },
      },
      thing,
    );
  }
  if (failure.kind === 'emulator-did-not-answer' && result?.kind === 'connected') {
    const reportedStartPort =
      reportedServiceCode(failure) === 'EmulatorUnavailable'
        ? /^the emulator at \S+ is not reachable \(not_started\): .*\bstart the emulator on port (\d{1,5})\b/.exec(
            failure.message,
          )?.[1]
        : undefined;
    const port = Number(reportedStartPort);
    const notStarted = port > 0 && port <= 65_535;
    const state = areaReadFailureState(
      failure,
      {
        ...connection,
        result: {
          ...result,
          kind: 'emulator-unreachable',
          reason: notStarted ? 'not_started' : 'timeout',
          emulator: notStarted ? { ...result.emulator, port } : result.emulator,
          message: failure.message,
        },
      },
      thing,
    );
    return notStarted ? { ...state, detail: failure.message } : state;
  }
  const state = areaReadFailureState(failure, connection, thing);
  // Before the first health result, only the engine's request diagnostic can name the emulator.
  return failure.kind === 'emulator-did-not-answer' && result === undefined ? { ...state, recovery: true } : state;
}
