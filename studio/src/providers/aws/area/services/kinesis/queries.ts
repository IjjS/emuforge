import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState } from 'react';

import {
  failureOf,
  noEndpoint,
  useTokenListing,
  type TokenListing,
  type TokenPage,
} from '../../components/use-token-listing';
import { isInBetween } from './format';
import { isStreamName } from './paths';
import { POLICY_OPERATIONS, readResourcePolicy } from './policy-api';
import { readAccountSettings, SETTINGS_OPERATIONS } from './settings-updates';
import { listStreams, readStream, OPERATIONS, type StreamRow } from './streams-api';

export const KINESIS_KEY = ['aws', 'kinesis'] as const;
const STREAMS_KEY = [...KINESIS_KEY, 'streams'] as const;
const streamKey = (name: string) => [...KINESIS_KEY, 'stream', name] as const;

export const READ_AGAIN_MS = 3_000;

function readAgainAfter(items: readonly StreamRow[]): number | false {
  return items.some(({ status }) => isInBetween(status)) ? READ_AGAIN_MS : false;
}

export function useStreamListing(endpoint: string | undefined): TokenListing<StreamRow> {
  const [generation, setGeneration] = useState(0);
  // A backward move can use the last answer from this visit. Polling still reads the current page from the emulator.
  const history = useRef({
    endpoint,
    generation,
    pages: new Map<string | undefined, TokenPage<StreamRow>>(),
  });
  const goingBack = useRef(false);
  const listing = useTokenListing({
    key: [...STREAMS_KEY, generation],
    endpoint,
    operation: OPERATIONS.listStreams,
    read: async (at, token, signal) => {
      if (history.current.endpoint !== at || history.current.generation !== generation) {
        history.current = { endpoint: at, generation, pages: new Map() };
      }
      const { pages } = history.current;
      const previous = goingBack.current ? pages.get(token) : undefined;
      goingBack.current = false;
      if (previous !== undefined) return previous;

      const page = await listStreams(at, token, signal);
      signal.throwIfAborted();
      pages.set(token, page);
      return page;
    },
    readAgainAfter,
  });

  return {
    ...listing,
    goToPage: (page) => {
      goingBack.current = page < listing.currentPage;
      listing.goToPage(page);
    },
    refresh: () => setGeneration((current) => current + 1),
  };
}

let mounts = 0;

export function useStream(endpoint: string | undefined, name: string, { poll = true }: { poll?: boolean } = {}) {
  const [mount] = useState(() => (mounts += 1));
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration((current) => current + 1), []);
  const valid = isStreamName(name);
  const query = useQuery({
    queryKey: [...streamKey(name), endpoint, mount, generation],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : readStream(endpoint, name, signal)),
    enabled: valid && endpoint !== undefined,
    refetchInterval: ({ state }) =>
      poll && state.status === 'success' && state.data?.found === true && isInBetween(state.data.stream.status)
        ? READ_AGAIN_MS
        : false,
    refetchIntervalInBackground: true,
    gcTime: 0,
    retry: false,
  });
  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.describeStreamSummary) : undefined,
    loading: valid && query.isPending,
    refresh,
  };
}

export function useStreamPolicy(endpoint: string | undefined, arn: string | undefined) {
  const [mount] = useState(() => (mounts += 1));
  const [generation, setGeneration] = useState(0);
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'resource-policy', endpoint, arn, mount, generation],
    queryFn: ({ signal }) =>
      endpoint === undefined || arn === undefined ? noEndpoint() : readResourcePolicy(endpoint, arn, signal),
    enabled: endpoint !== undefined && arn !== undefined,
    gcTime: 0,
    retry: false,
  });
  const failure = useMemo(
    () => (query.error === null ? undefined : failureOf(query.error, POLICY_OPERATIONS.read)),
    [query.error],
  );

  return {
    value: query.isSuccess && !query.isFetching ? query.data : undefined,
    failure,
    loading: endpoint !== undefined && arn !== undefined && query.isFetching,
    refresh: () => setGeneration((current) => current + 1),
  };
}

export function useWarmAccountSettings(endpoint: string | undefined) {
  const [mount] = useState(() => (mounts += 1));
  const [generation, setGeneration] = useState(0);
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'account-settings', endpoint, mount, generation],
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : readAccountSettings(endpoint, signal)),
    gcTime: 0,
    retry: false,
  });
  return {
    status: query.data?.commitmentStatus,
    loading: query.isPending,
    failure: query.isError ? failureOf(query.error, SETTINGS_OPERATIONS.accountSettings) : undefined,
    retry: () => setGeneration((current) => current + 1),
  };
}

export function useInvalidateStreamReads() {
  const client = useQueryClient();
  return (name: string) => {
    void client.invalidateQueries({ queryKey: STREAMS_KEY, refetchType: 'none' });
    void client.invalidateQueries({ queryKey: streamKey(name), refetchType: 'none' });
  };
}
