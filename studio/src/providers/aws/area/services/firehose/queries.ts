import type { DeliveryStreamEncryptionConfigurationInput, DeliveryStreamType } from '@aws-sdk/client-firehose';
import {
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryFilters,
  type QueryKey,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';

import {
  bindAwsMutationAuthorization,
  RequestError,
  requestFailure,
  type RequestFailure,
} from '../../../../../lib/aws/request';
import { targetOf } from '../../../../../lib/engine/engine-client';
import type { AreaConnection } from '../../components/emulator-line';
import type { Tag } from '../../components/tags';
import { failureOf, noEndpoint, useTokenListing, type TokenPage } from '../../components/use-token-listing';
import { OPERATIONS } from './requests/client';
import { putRecord, putRecordBatch } from './requests/records';
import {
  createDeliveryStream,
  deleteDeliveryStream,
  describeDeliveryStream,
  listDeliveryStreams,
  startDeliveryStreamEncryption,
  stopDeliveryStreamEncryption,
  STREAM_PAGE_SIZE,
  updateDestination,
  type CreateStreamInput,
  type StreamRead,
  type UpdateDestinationRequest,
} from './requests/streams';
import { listTagsForDeliveryStream, TAG_PAGE_SIZE, tagDeliveryStream, untagDeliveryStream } from './requests/tags';

const FIREHOSE_KEY = ['aws', 'firehose'] as const;

/** Where a page's requests go. One engine address can lead to another target later. */
interface Scope {
  endpoint: string | undefined;
  /** `undefined` until an answer of the engine names it. */
  target: string | undefined;
}

/** A time without a gap in which a Firehose hook is mounted. Between two of them, a switch goes unseen. */
interface Watch {
  /** Whether an answer of the engine named the target in it. */
  named: boolean;
}

/** What the mounted Firehose hooks last saw of the target behind one engine address. */
interface Sighting {
  /** The target last named, in this watch or an earlier one. */
  target: string | undefined;
  /** How often another target took the place of the one before. */
  switches: number;
  /** The hooks mounted now. */
  viewers: number;
  /** The watch of the hooks mounted now, or the last one. */
  watch: Watch;
}

/** By engine address, outside React: a change of target unmounts the page whose write can still wait for a session. */
const sightings = new Map<string, Sighting>();

function sightingOf(endpoint: string): Sighting {
  let sighting = sightings.get(endpoint);
  if (sighting === undefined) {
    sighting = { target: undefined, switches: 0, viewers: 0, watch: { named: false } };
    sightings.set(endpoint, sighting);
  }
  return sighting;
}

/**
 * Whether what is sent to `endpoint` still reaches the target of this moment. Not once another target was seen, even
 * if the first one is back, nor while no Firehose page is open to see a change. In a later watch, only once the engine
 * named the target there too: until then a switch made in between is still unknown.
 */
function targetCheck(endpoint: string): () => boolean {
  const sighting = sightingOf(endpoint);
  const { switches, watch } = sighting;
  return () =>
    sighting.viewers > 0 &&
    sighting.switches === switches &&
    (sighting.watch === watch || (watch.named && sighting.watch.named));
}

/** The connection's target. While the engine names none, the page stays with the one last named. */
function useScope({ engineOrigin, result }: AreaConnection): Scope {
  const named = result === undefined ? undefined : targetOf(result);
  const [held, setHeld] = useState(named);
  if (named !== undefined && named !== held) setHeld(named);
  const target = named ?? held;
  // Apart from the naming below, so a target named or changed while the hook stays mounted does not end the watch.
  useLayoutEffect(() => {
    if (engineOrigin === undefined) return;
    const sighting = sightingOf(engineOrigin);
    if (sighting.viewers === 0) sighting.watch = { named: false };
    sighting.viewers += 1;
    return () => {
      sighting.viewers -= 1;
    };
  }, [engineOrigin]);
  useLayoutEffect(() => {
    if (engineOrigin === undefined || target === undefined) return;
    const sighting = sightingOf(engineOrigin);
    if (!sameTarget(sighting.target, target)) sighting.switches += 1;
    sighting.target = target;
    sighting.watch.named = true;
  }, [engineOrigin, target]);
  return { endpoint: engineOrigin, target };
}

function sameTarget(one: string | undefined, other: string | undefined): boolean {
  return one === undefined || other === undefined || one === other;
}

function keyIn({ endpoint, target }: Scope, ...read: readonly unknown[]): QueryKey {
  return [...FIREHOSE_KEY, endpoint, target, ...read];
}

const LISTS: QueryKey = [OPERATIONS.listDeliveryStreams];
const descriptionOf = (name: string): QueryKey => [OPERATIONS.describeDeliveryStream, name];
const tagsOf = (name: string): QueryKey => [OPERATIONS.listTagsForDeliveryStream, name];

/**
 * Read again what is on the screen among `reads`. An earlier read still pending is dropped first: it can carry an
 * answer from before the change, and invalidating alone would let a first read finish.
 */
async function reread(client: QueryClient, reads: QueryFilters): Promise<void> {
  await client.cancelQueries(reads);
  await client.invalidateQueries(reads);
}

/** Read again, on whichever page shows it now, what a write sent in `scope` changed. Other targets are left alone. */
function rereadAffected(client: QueryClient, scope: Scope, affected: readonly QueryKey[]): void {
  void reread(client, {
    predicate: ({ queryKey: [area, service, endpoint, target, ...read] }) =>
      area === FIREHOSE_KEY[0] &&
      service === FIREHOSE_KEY[1] &&
      endpoint === scope.endpoint &&
      sameTarget(target as string | undefined, scope.target) &&
      affected.some((key) => key.every((part, at) => part === read[at])),
  });
}

export interface FirehoseRead<T> {
  /** The latest answer. It stays while the same thing is read again, and never stands in for a failed read. */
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

function useMount(): number {
  const [mount] = useState(() => (mounts += 1));
  return mount;
}

function streamQuery(scope: Scope, name: string, mount: number) {
  const { endpoint } = scope;
  return {
    queryKey: keyIn(scope, ...descriptionOf(name), mount),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      endpoint === undefined ? noEndpoint() : describeDeliveryStream(endpoint, name, signal),
    enabled: endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  };
}

function streamRead(client: QueryClient, queryKey: QueryKey, query: UseQueryResult<StreamRead>) {
  const failure =
    query.isError && !query.isFetching ? failureOf(query.error, OPERATIONS.describeDeliveryStream) : undefined;
  return {
    value: query.isSuccess ? query.data : undefined,
    failure,
    loading: !query.isSuccess && failure === undefined,
    reading: query.isFetching,
    refresh: () => void reread(client, { queryKey }),
  } satisfies FirehoseRead<StreamRead>;
}

/** One stream, read afresh on every mount. */
export function useStream(connection: AreaConnection, name: string): FirehoseRead<StreamRead> {
  const client = useQueryClient();
  const options = streamQuery(useScope(connection), name, useMount());
  return streamRead(client, options.queryKey, useQuery(options));
}

/** A listing in pages. Another filter or size starts from the first page, since a cursor belongs to both. */
function useFirehoseListing<T>(
  scope: Scope,
  key: QueryKey,
  operation: string,
  read: (endpoint: string, after: string | undefined, signal: AbortSignal) => Promise<TokenPage<T>>,
) {
  const [start, setStart] = useState(0);
  const listed = JSON.stringify(key);
  const [shown, setShown] = useState(listed);
  // A new start as well as a new key, so going back to an earlier filter or size cannot bring its page back.
  if (shown !== listed) {
    setShown(listed);
    setStart(start + 1);
  }
  return useTokenListing({ key: keyIn(scope, ...key, start), endpoint: scope.endpoint, operation, read });
}

export interface StreamRow extends FirehoseRead<StreamRead> {
  /** The name as listed, which identifies the row. */
  name: string;
}

export interface StreamListingOptions {
  /** One source type, or every type when absent. */
  type?: DeliveryStreamType | undefined;
  pageSize?: number;
}

/** A page of stream names alone. */
export function useStreamNames(
  connection: AreaConnection,
  { type, pageSize = STREAM_PAGE_SIZE }: StreamListingOptions = {},
) {
  return useFirehoseListing(
    useScope(connection),
    [...LISTS, type ?? null, pageSize],
    OPERATIONS.listDeliveryStreams,
    (endpoint, after, signal) => listDeliveryStreams(endpoint, { type, after, limit: pageSize }, signal),
  );
}

/**
 * A page of stream names with a read of each one's description. `rows` is `undefined` until the names are known. A
 * failed row keeps its name. Refresh and another page read both the names and the rows again.
 */
export function useStreamListing(connection: AreaConnection, options?: StreamListingOptions) {
  const client = useQueryClient();
  const scope = useScope(connection);
  const mount = useMount();
  const listing = useStreamNames(connection, options);
  const names = listing.items;
  const queries = (names ?? []).map((name) => streamQuery(scope, name, mount));
  const reads = useQueries({ queries });
  const rows = names?.map((name, at): StreamRow | undefined => {
    const query = reads[at];
    const read = queries[at];
    return query && read && { name, ...streamRead(client, read.queryKey, query) };
  });
  return { ...listing, rows: rows?.filter((row) => row !== undefined) };
}

export function useStreamTags(connection: AreaConnection, name: string, pageSize = TAG_PAGE_SIZE) {
  return useFirehoseListing<Tag>(
    useScope(connection),
    [...tagsOf(name), pageSize],
    OPERATIONS.listTagsForDeliveryStream,
    (endpoint, after, signal) => listTagsForDeliveryStream(endpoint, name, { after, limit: pageSize }, signal),
  );
}

export interface FirehoseWrite<Input, Result> {
  /**
   * Send the write once. Ignored while one is pending. `accepted` runs before the reads the write changed start
   * again. It runs even when the component is gone or shows another subject or target by then, with `here` false.
   */
  submit: (input: Input, accepted?: (result: Result, here: boolean) => void) => void;
  pending: boolean;
  failure: RequestFailure | undefined;
  /** Forget a shown failure, as when its dialog opens again. */
  clear: () => void;
}

interface WriteOptions<Input, Result> {
  connection: AreaConnection;
  operation: string;
  /** What the write is about. Another subject starts with nothing pending and no failure. */
  subject?: string;
  send: (endpoint: string, input: Input, signal: AbortSignal) => Promise<Result>;
  /** The reads an accepted write changed. A refused one changed nothing. */
  affected: (input: Input) => readonly QueryKey[];
}

/** A write that is pending, or that failed. */
interface Attempt extends Scope {
  subject: string | undefined;
  failure?: RequestFailure;
}

/**
 * Held in the component and not as a TanStack mutation, whose cache would keep the input, which can hold a secret,
 * and which would send a write paused offline by itself later.
 */
function useFirehoseWrite<Input, Result>({
  connection,
  operation,
  subject,
  send,
  affected,
}: WriteOptions<Input, Result>): FirehoseWrite<Input, Result> {
  const client = useQueryClient();
  const { endpoint, target } = useScope(connection);
  const [attempts, setAttempts] = useState<readonly Attempt[]>([]);
  const running = useRef(new Set<Attempt>());
  const isCurrent = (attempt: Attempt) =>
    attempt.endpoint === endpoint && attempt.subject === subject && sameTarget(attempt.target, target);
  const current = attempts.find(isCurrent);

  // What the component shows now. Leaving a subject and coming back to it is another visit.
  const visit = useRef<{ target: string | undefined } | null>(null);
  useLayoutEffect(() => {
    visit.current = { target: undefined };
    return () => {
      visit.current = null;
    };
  }, [endpoint, subject]);
  useLayoutEffect(() => {
    if (visit.current !== null) visit.current.target = target;
  });

  return {
    submit: (input, accepted) => {
      if (endpoint === undefined || [...running.current].some(isCurrent)) return;
      const attempt: Attempt = { endpoint, target, subject };
      const started = visit.current;
      const controller = new AbortController();
      // Checked at each dispatch. A write that still waits for a session, its first or a renewed one, when the
      // browser reconnects or the target changes is dropped, not sent late or to another target.
      const release = bindAwsMutationAuthorization(controller, { isEmulatorCurrent: targetCheck(endpoint) });
      const settle = (failure?: RequestFailure) => {
        release();
        running.current.delete(attempt);
        setAttempts((held) =>
          held.flatMap((other) =>
            other !== attempt ? [other] : failure === undefined ? [] : [{ ...attempt, failure }],
          ),
        );
      };
      running.current.add(attempt);
      setAttempts((held) => [...held.filter((other) => !isCurrent(other)), attempt]);
      void send(endpoint, input, controller.signal).then(
        (result) => {
          settle();
          const here = started !== null && visit.current === started && sameTarget(started.target, target);
          accepted?.(result, here);
          rereadAffected(client, attempt, affected(input));
        },
        (error: unknown) => settle(error instanceof RequestError ? error.failure : requestFailure(operation, error)),
      );
    },
    pending: current !== undefined && current.failure === undefined,
    failure: current?.failure,
    clear: () => setAttempts((held) => held.filter((other) => !isCurrent(other) || other.failure === undefined)),
  };
}

export function useCreateStream(connection: AreaConnection) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.createDeliveryStream,
    send: (endpoint, input: CreateStreamInput, signal) => createDeliveryStream(endpoint, input, signal),
    affected: ({ DeliveryStreamName: name }) => [LISTS, descriptionOf(name), tagsOf(name)],
  });
}

export function useUpdateDestination(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.updateDestination,
    subject: name,
    send: (endpoint, change: Omit<UpdateDestinationRequest, 'name'>, signal) =>
      updateDestination(endpoint, { ...change, name }, signal),
    affected: () => [descriptionOf(name)],
  });
}

export function useDeleteStream(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.deleteDeliveryStream,
    subject: name,
    send: (endpoint, _input: undefined, signal) => deleteDeliveryStream(endpoint, name, signal),
    affected: () => [LISTS, descriptionOf(name), tagsOf(name)],
  });
}

export function useTagStream(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.tagDeliveryStream,
    subject: name,
    send: (endpoint, tags: readonly Tag[], signal) => tagDeliveryStream(endpoint, name, tags, signal),
    affected: () => [tagsOf(name)],
  });
}

export function useUntagStream(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.untagDeliveryStream,
    subject: name,
    send: (endpoint, keys: readonly string[], signal) => untagDeliveryStream(endpoint, name, keys, signal),
    affected: () => [tagsOf(name)],
  });
}

export function useStartEncryption(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.startDeliveryStreamEncryption,
    subject: name,
    send: (endpoint, encryption: DeliveryStreamEncryptionConfigurationInput, signal) =>
      startDeliveryStreamEncryption(endpoint, name, encryption, signal),
    affected: () => [descriptionOf(name)],
  });
}

export function useStopEncryption(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.stopDeliveryStreamEncryption,
    subject: name,
    send: (endpoint, _input: undefined, signal) => stopDeliveryStreamEncryption(endpoint, name, signal),
    affected: () => [descriptionOf(name)],
  });
}

/** An accepted record changes nothing that Studio reads. */
export function usePutRecord(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.putRecord,
    subject: name,
    send: (endpoint, record: string, signal) => putRecord(endpoint, name, record, signal),
    affected: () => [],
  });
}

export function usePutRecordBatch(connection: AreaConnection, name: string) {
  return useFirehoseWrite({
    connection,
    operation: OPERATIONS.putRecordBatch,
    subject: name,
    send: (endpoint, records: readonly string[], signal) => putRecordBatch(endpoint, name, records, signal),
    affected: () => [],
  });
}
