import { useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import { failureOf, noEndpoint, useTokenListing, type TokenPage } from '../../components/use-token-listing';
import { LIST_PAGE_SIZE, OPERATIONS } from './requests/client';
import {
  associateEncryptionConfig,
  createCluster,
  deleteCluster,
  deregisterCluster,
  describeCluster,
  listClusters,
  registerCluster,
  updateClusterConfig,
  type CreateClusterInput,
  type RegisterClusterInput,
  type UpdateClusterConfigInput,
} from './requests/clusters';
import { describeInsight, describeInsightsRefresh, listInsights, startInsightsRefresh } from './requests/insights';
import { listTagsForResource, tagResource, untagResource, type ClusterTags } from './requests/tags';
import {
  cancelUpdate,
  describeUpdate,
  listUpdates,
  updateClusterVersion,
  type UpdateClusterVersionInput,
} from './requests/updates';
import { describeClusterVersions, type VersionSelector } from './requests/versions';

const EKS_KEY = ['aws', 'eks'] as const;

/** The start of the key of each read. A key without its last part covers every read below it. */
export const EKS_KEYS = {
  clusters: [...EKS_KEY, OPERATIONS.listClusters],
  cluster: (name: string | undefined) => [...EKS_KEY, OPERATIONS.describeCluster, name],
  tags: (arn: string | undefined) => [...EKS_KEY, OPERATIONS.listTagsForResource, arn],
  versions: (selector: VersionSelector | undefined) => [...EKS_KEY, OPERATIONS.describeClusterVersions, selector],
  updates: (name: string | undefined) => [...EKS_KEY, OPERATIONS.listUpdates, name],
  clusterUpdates: (name: string) => [...EKS_KEY, OPERATIONS.describeUpdate, name],
  update: (name: string | undefined, id: string | undefined) => [...EKS_KEY, OPERATIONS.describeUpdate, name, id],
  insights: (name: string | undefined) => [...EKS_KEY, OPERATIONS.listInsights, name],
  clusterInsights: (name: string) => [...EKS_KEY, OPERATIONS.describeInsight, name],
  insight: (name: string | undefined, id: string | undefined) => [...EKS_KEY, OPERATIONS.describeInsight, name, id],
  insightsRefresh: (name: string | undefined) => [...EKS_KEY, OPERATIONS.describeInsightsRefresh, name],
} as const;

/**
 * Read again what is on the screen under `keys`. An earlier read still pending is dropped first: it can carry an
 * answer from before the change, and invalidating alone would let a first read finish.
 */
async function reread(client: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
  await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

export interface EksRead<T> {
  /** The latest answer. It stays while the same record is read again, and never stands in for a failed read. */
  value: T | undefined;
  failure: RequestFailure | undefined;
  /** Nothing to show yet: the first read, or a retry after a failure. */
  loading: boolean;
  /** A read is in flight, with or without an earlier answer shown. */
  reading: boolean;
  refresh: () => void;
}

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/** One record or section, read afresh on every mount. Without `read` (its identity is not known) nothing is asked. */
function useEksRead<T>(
  key: QueryKey,
  endpoint: string | undefined,
  operation: string,
  read: ((endpoint: string, signal: AbortSignal) => Promise<T>) | undefined,
): EksRead<T> {
  const client = useQueryClient();
  const [mount] = useState(() => (mounts += 1));
  const queryKey = [...key, endpoint, mount];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => (endpoint === undefined || read === undefined ? noEndpoint() : read(endpoint, signal)),
    enabled: endpoint !== undefined && read !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const failure = query.isError && !query.isFetching ? failureOf(query.error, operation) : undefined;
  const value = query.isSuccess ? query.data : undefined;
  return {
    value,
    failure,
    loading: read !== undefined && !query.isSuccess && failure === undefined,
    reading: query.isFetching,
    refresh: () => void reread(client, [queryKey]),
  };
}

/** A listing in pages of `pageSize`. Another size starts from the first page, since a token belongs to its size. */
function useEksListing<T>(
  key: QueryKey,
  endpoint: string | undefined,
  operation: string,
  pageSize: number,
  read: (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<TokenPage<T>>,
) {
  const [start, setStart] = useState(0);
  const [size, setSize] = useState(pageSize);
  // A new start as well as a new key, so going back to an earlier size cannot bring its page and tokens back.
  if (size !== pageSize) {
    setSize(pageSize);
    setStart(start + 1);
  }
  const listing = useTokenListing({ key: [...key, pageSize, start], endpoint, operation, read });
  return { ...listing, refreshFromStart: () => setStart((current) => current + 1) };
}

export function useClusterListing(endpoint: string | undefined, pageSize = LIST_PAGE_SIZE) {
  return useEksListing(EKS_KEYS.clusters, endpoint, OPERATIONS.listClusters, pageSize, (at, token, signal) =>
    listClusters(at, token, signal, pageSize),
  );
}

export function useCluster(endpoint: string | undefined, name: string) {
  return useEksRead(EKS_KEYS.cluster(name), endpoint, OPERATIONS.describeCluster, (at, signal) =>
    describeCluster(at, name, signal),
  );
}

export function useClusterTags(endpoint: string | undefined, arn: string | undefined) {
  return useEksRead(
    EKS_KEYS.tags(arn),
    endpoint,
    OPERATIONS.listTagsForResource,
    arn === undefined ? undefined : (at, signal) => listTagsForResource(at, arn, signal),
  );
}

/** The default version or a selected one: its one entry, or none when the emulator lists no such version. */
export function useClusterVersion(
  endpoint: string | undefined,
  selector: Exclude<VersionSelector, { kind: 'supported' }> | undefined,
) {
  return useEksRead(
    EKS_KEYS.versions(selector),
    endpoint,
    OPERATIONS.describeClusterVersions,
    selector === undefined
      ? undefined
      : async (at, signal) => (await describeClusterVersions(at, selector, undefined, signal)).items,
  );
}

/** The size of a page of updates or insights for a caller that passes none. */
const ACTIVITY_PAGE_SIZE = 2;

export function useUpdateListing(endpoint: string | undefined, name: string, pageSize = ACTIVITY_PAGE_SIZE) {
  return useEksListing(EKS_KEYS.updates(name), endpoint, OPERATIONS.listUpdates, pageSize, (at, token, signal) =>
    listUpdates(at, name, token, signal, pageSize),
  );
}

export function useUpdate(endpoint: string | undefined, name: string, id: string | undefined) {
  return useEksRead(
    EKS_KEYS.update(name, id),
    endpoint,
    OPERATIONS.describeUpdate,
    id === undefined ? undefined : (at, signal) => describeUpdate(at, name, id, signal),
  );
}

export function useInsightListing(endpoint: string | undefined, name: string, pageSize = ACTIVITY_PAGE_SIZE) {
  return useEksListing(EKS_KEYS.insights(name), endpoint, OPERATIONS.listInsights, pageSize, (at, token, signal) =>
    listInsights(at, name, token, signal, pageSize),
  );
}

export function useInsight(endpoint: string | undefined, name: string, id: string | undefined) {
  return useEksRead(
    EKS_KEYS.insight(name, id),
    endpoint,
    OPERATIONS.describeInsight,
    id === undefined ? undefined : (at, signal) => describeInsight(at, name, id, signal),
  );
}

export function useInsightsRefresh(endpoint: string | undefined, name: string) {
  return useEksRead(EKS_KEYS.insightsRefresh(name), endpoint, OPERATIONS.describeInsightsRefresh, (at, signal) =>
    describeInsightsRefresh(at, name, signal),
  );
}

export interface EksWrite<Input, Result> {
  /**
   * Send the write once. Ignored while one is pending. `accepted` runs before the reads the write changed start
   * again, and runs even if the component is gone by then, so a page checks its visit there (`useVisit`).
   */
  submit: (input: Input, accepted?: (result: Result) => void) => void;
  pending: boolean;
  failure: RequestFailure | undefined;
  /** Forget a shown failure, as when its dialog opens again. */
  clear: () => void;
}

interface WriteOptions<Input, Result> {
  endpoint: string | undefined;
  operation: string;
  /** What the write is about. Another target starts with nothing pending and no failure. */
  target?: readonly (string | undefined)[];
  send: (endpoint: string, input: Input, signal: AbortSignal) => Promise<Result>;
  affected: (input: Input) => readonly QueryKey[];
  /** Read again after a refusal too: the refusal itself says the shown record is out of date. */
  rereadOnRefusal?: boolean;
}

interface WriteState {
  scope: string;
  pending: boolean;
  failure?: RequestFailure;
}

/**
 * Held in the component and not as a TanStack mutation, whose cache would keep the answer (a registration's one-time
 * code) and which would send a write paused offline by itself later.
 */
function useEksWrite<Input, Result>({
  endpoint,
  operation,
  target = [],
  send,
  affected,
  rereadOnRefusal = false,
}: WriteOptions<Input, Result>): EksWrite<Input, Result> {
  const client = useQueryClient();
  const scope = JSON.stringify([endpoint ?? null, ...target]);
  const [state, setState] = useState<WriteState>();
  const running = useRef(new Set<string>());
  const current = state?.scope === scope ? state : undefined;

  function settle(failure?: RequestFailure) {
    running.current.delete(scope);
    setState((latest) =>
      latest?.scope === scope ? { scope, pending: false, ...(failure === undefined ? {} : { failure }) } : latest,
    );
  }

  return {
    submit: (input, accepted) => {
      if (endpoint === undefined || running.current.has(scope)) return;
      running.current.add(scope);
      setState({ scope, pending: true });
      void send(endpoint, input, new AbortController().signal).then(
        (result) => {
          settle();
          accepted?.(result);
          void reread(client, affected(input));
        },
        (error: unknown) => {
          settle(failureOf(error, operation));
          if (rereadOnRefusal) void reread(client, affected(input));
        },
      );
    },
    pending: current?.pending ?? false,
    failure: current?.failure,
    clear: () => setState((latest) => (latest?.pending ? latest : undefined)),
  };
}

const updateKeys = (name: string): QueryKey[] => [
  EKS_KEYS.cluster(name),
  EKS_KEYS.updates(name),
  EKS_KEYS.clusterUpdates(name),
];

const insightKeys = (name: string): QueryKey[] => [
  EKS_KEYS.insightsRefresh(name),
  EKS_KEYS.insights(name),
  EKS_KEYS.clusterInsights(name),
];

const inventoryKeys = (name: string | undefined): QueryKey[] => [EKS_KEYS.clusters, EKS_KEYS.cluster(name)];

export function useCreateCluster(endpoint: string | undefined) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.createCluster,
    send: (at, input: CreateClusterInput, signal) => createCluster(at, input, signal),
    affected: ({ name }) => inventoryKeys(name),
  });
}

/** The answer is the one-time receipt. It reaches `accepted` alone. */
export function useRegisterCluster(endpoint: string | undefined) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.registerCluster,
    send: (at, input: RegisterClusterInput, signal) => registerCluster(at, input, signal),
    affected: ({ name }) => inventoryKeys(name),
  });
}

export function useDeleteCluster(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.deleteCluster,
    target: [name],
    send: (at, _input: undefined, signal) => deleteCluster(at, name, signal),
    affected: () => inventoryKeys(name),
  });
}

export function useDeregisterCluster(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.deregisterCluster,
    target: [name],
    send: (at, _input: undefined, signal) => deregisterCluster(at, name, signal),
    affected: () => inventoryKeys(name),
  });
}

export function useUpdateClusterConfig(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.updateClusterConfig,
    target: [name],
    send: (at, changes: Omit<UpdateClusterConfigInput, 'name'>, signal) =>
      updateClusterConfig(at, { ...changes, name }, signal),
    affected: () => updateKeys(name),
  });
}

/** A new version also changes what the insights say about the next one. */
export function useUpdateClusterVersion(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.updateClusterVersion,
    target: [name],
    send: (at, change: Omit<UpdateClusterVersionInput, 'name'>, signal) =>
      updateClusterVersion(at, { ...change, name }, signal),
    affected: () => [...updateKeys(name), ...insightKeys(name)],
  });
}

export function useAssociateEncryption(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.associateEncryptionConfig,
    target: [name],
    send: (at, keyArn: string, signal) => associateEncryptionConfig(at, name, keyArn, signal),
    affected: () => updateKeys(name),
  });
}

/** A refusal usually means the rollback settled first, so its reads start again either way. */
export function useCancelUpdate(endpoint: string | undefined, name: string, updateId: string | undefined) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.cancelUpdate,
    target: [name, updateId],
    send: (at, id: string, signal) => cancelUpdate(at, name, id, signal),
    affected: () => updateKeys(name),
    rereadOnRefusal: true,
  });
}

export function useStartInsightsRefresh(endpoint: string | undefined, name: string) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.startInsightsRefresh,
    target: [name],
    send: (at, _input: undefined, signal) => startInsightsRefresh(at, name, signal),
    affected: () => insightKeys(name),
  });
}

interface TaggedCluster {
  name: string;
  arn: string;
}

export function useTagCluster(endpoint: string | undefined, { name, arn }: TaggedCluster) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.tagResource,
    target: [name, arn],
    send: (at, tags: ClusterTags, signal) => tagResource(at, arn, tags, signal),
    affected: () => [EKS_KEYS.tags(arn), EKS_KEYS.cluster(name)],
  });
}

export function useUntagCluster(endpoint: string | undefined, { name, arn }: TaggedCluster) {
  return useEksWrite({
    endpoint,
    operation: OPERATIONS.untagResource,
    target: [name, arn],
    send: (at, keys: readonly string[], signal) => untagResource(at, arn, keys, signal),
    affected: () => [EKS_KEYS.tags(arn), EKS_KEYS.cluster(name)],
  });
}

/**
 * The visit a write starts in. Call the returned function when submitting: it gives a check that is true only while
 * this page is still mounted for the same `subject`. Leaving and coming back is another visit.
 */
export function useVisit(subject: string): () => () => boolean {
  const visit = useRef<object | null>(null);
  useLayoutEffect(() => {
    visit.current = { subject };
    return () => {
      visit.current = null;
    };
  }, [subject]);
  return useCallback(() => {
    const started = visit.current;
    return () => started !== null && visit.current === started;
  }, []);
}
