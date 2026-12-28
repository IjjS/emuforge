import { useQuery, useQueryClient, type QueryClient, type QueryFilters, type QueryKey } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import {
  bindAwsMutationAuthorization,
  RequestError,
  requestFailure,
  type RequestFailure,
} from '../../../../../lib/aws/request';
import {
  failureOf,
  noEndpoint,
  useTokenListing,
  type TokenListing,
  type TokenPage,
} from '../../components/use-token-listing';
import { GET_WORK_GROUP, getWorkGroup, LIST_WORK_GROUPS, listWorkGroups } from './shared/work-groups';
import { useAthenaPage, type Visit } from './shared/visit';

const ATHENA_KEY = ['aws', 'athena'] as const;

/**
 * What a read is known by: its operation, then the identity, filters and result mode it asks for. Never SQL or another
 * request body. A write names the reads it changed by the start of this list.
 */
export type ReadKey = readonly [operation: string, ...asked: (string | number | boolean | null)[]];

/** The shared reads a write can change. The first covers every list and scope of work groups. */
export const WORK_GROUP_LISTS: ReadKey = [LIST_WORK_GROUPS];
export const workGroupRead = (name: string): ReadKey => [GET_WORK_GROUP, name];

/** The visit is in the key, so nothing read on an earlier visit is shown on this one. */
function keyIn({ endpoint, id }: Visit, read: ReadKey): QueryKey {
  return [...ATHENA_KEY, endpoint, id, ...read];
}

/** An earlier read still pending can carry an answer from before the change, so it is dropped first. */
async function reread(client: QueryClient, reads: QueryFilters): Promise<void> {
  await client.cancelQueries(reads);
  await client.invalidateQueries(reads);
}

/** Read again, on whichever page shows it now, what a write changed. */
function rereadAffected(client: QueryClient, endpoint: string, affected: readonly ReadKey[]): void {
  void reread(client, {
    predicate: ({ queryKey: [area, service, at, , ...read] }) =>
      area === ATHENA_KEY[0] &&
      service === ATHENA_KEY[1] &&
      at === endpoint &&
      affected.some((key) => key.every((part, index) => part === read[index])),
  });
}

export interface AthenaRead<T> {
  /** The latest answer. It stays while the same thing is read again, and never stands in for a failed read. */
  value: T | undefined;
  failure: RequestFailure | undefined;
  /** Nothing to show yet: the first read, or a retry after a failure. */
  loading: boolean;
  /** A read is in flight, with or without an earlier answer shown. */
  reading: boolean;
  /** Read again, also after a failure. */
  refresh: () => void;
}

interface ReadOptions<T> {
  key: ReadKey;
  /** `false` for a read that waits for a request of the developer or for an earlier read. */
  enabled?: boolean;
  read: (endpoint: string, signal: AbortSignal) => Promise<T>;
}

/** One read of the page's visit. It fails, is retried and is refreshed on its own. */
export function useAthenaRead<T>({ key, enabled = true, read }: ReadOptions<T>): AthenaRead<T> {
  const { visit } = useAthenaPage();
  const client = useQueryClient();
  const { endpoint } = visit;
  const queryKey = keyIn(visit, key);
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => ({ answer: endpoint === undefined ? noEndpoint() : await read(endpoint, signal) }),
    enabled: enabled && endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const failure = query.isError && !query.isFetching ? failureOf(query.error, key[0]) : undefined;
  return {
    value: query.isSuccess ? query.data.answer : undefined,
    failure,
    loading: enabled && !query.isSuccess && failure === undefined,
    reading: query.isFetching,
    refresh: () => void reread(client, { queryKey, exact: true }),
  };
}

interface ListingOptions<T> {
  /** Every filter, mode and page size is in it. Another key starts from its first page. */
  key: ReadKey;
  enabled?: boolean;
  read: (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<TokenPage<T>>;
}

/** A list of the page's visit, a page at a time on the API's own tokens. */
export function useAthenaListing<T>({ key, enabled = true, read }: ListingOptions<T>): TokenListing<T> {
  const { visit } = useAthenaPage();
  const [start, setStart] = useState(0);
  const listed = JSON.stringify(key);
  const [shown, setShown] = useState(listed);
  // A new start as well as a new key, so going back to an earlier filter or mode cannot bring its page back.
  if (shown !== listed) {
    setShown(listed);
    setStart(start + 1);
  }
  return useTokenListing({
    key: [...ATHENA_KEY, visit.endpoint, visit.id, ...key, start],
    endpoint: visit.endpoint,
    enabled,
    operation: key[0],
    read,
  });
}

export interface AthenaWrite<Input, Result> {
  /**
   * Send the write once. Ignored while one is pending. `accepted` runs only while the visit it was sent from is on the
   * screen, before the reads the write changed start again.
   */
  submit: (input: Input, accepted?: (result: Result) => void) => void;
  pending: boolean;
  failure: RequestFailure | undefined;
  /** Forget a shown failure, as when its dialog opens again. */
  clear: () => void;
}

interface WriteOptions<Input, Result> {
  operation: string;
  /** Sends through `sendAthenaOnce`. */
  send: (endpoint: string, input: Input, signal: AbortSignal) => Promise<Result>;
  /** The reads an accepted write changed. */
  affected: (input: Input, result: Result) => readonly ReadKey[];
}

/** A write that is pending, or that failed, on one visit. */
interface Attempt {
  visit: number;
  failure?: RequestFailure;
}

/**
 * A write of the page's visit. Call it where it stays mounted while a dialog closes and opens. It is held in the
 * component and not as a TanStack mutation, whose cache would keep the SQL, and which would send a write paused offline
 * by itself later.
 */
export function useAthenaWrite<Input, Result>({
  operation,
  send,
  affected,
}: WriteOptions<Input, Result>): AthenaWrite<Input, Result> {
  const { visit } = useAthenaPage();
  const client = useQueryClient();
  const { id, endpoint } = visit;
  const [attempt, setAttempt] = useState<Attempt>();
  const running = useRef<Attempt>(undefined);
  const current = attempt?.visit === id ? attempt : undefined;

  return {
    submit: (input, accepted) => {
      if (endpoint === undefined || running.current?.visit === id) return;
      const own: Attempt = { visit: id };
      const controller = new AbortController();
      // Checked at dispatch. A write that still waits for a session when the browser reconnects or the target changes
      // is dropped, not sent late or to another target.
      const release = bindAwsMutationAuthorization(controller, { isEmulatorCurrent: visit.reachesTarget });
      const settle = (failure?: RequestFailure) => {
        release();
        if (running.current === own) running.current = undefined;
        setAttempt((shown) => (shown !== own ? shown : failure && { ...own, failure }));
      };
      running.current = own;
      setAttempt(own);
      void send(endpoint, input, controller.signal).then(
        (result) => {
          settle();
          if (visit.isCurrent()) accepted?.(result);
          rereadAffected(client, endpoint, affected(input, result));
        },
        (error: unknown) => settle(error instanceof RequestError ? error.failure : requestFailure(operation, error)),
      );
    },
    pending: current !== undefined && current.failure === undefined,
    failure: current?.failure,
    clear: () => setAttempt((shown) => (shown?.failure === undefined ? shown : undefined)),
  };
}

/** One group with its configuration, read by its exact name. */
export function useWorkGroup(name: string, enabled = true) {
  return useAthenaRead({
    key: workGroupRead(name),
    enabled,
    read: (endpoint, signal) => getWorkGroup(endpoint, name, signal),
  });
}

export function useWorkGroupListing(limit: number) {
  return useAthenaListing({
    key: [...WORK_GROUP_LISTS, limit],
    read: (endpoint, token, signal) => listWorkGroups(endpoint, { token, limit }, signal),
  });
}
