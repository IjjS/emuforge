import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useCallback, useId } from 'react';

import { requestFailure, type RequestFailure } from '../../../../../lib/aws/request';
import { noEndpoint } from '../../components/use-token-listing';
import { GET_CONSOLE_OUTPUT, getConsoleOutput, type ConsoleOutput } from './console-api';
import { EC2_KEYS } from './queries';

const CONSOLE_OUTPUT = 'console-output';

/** How a refresh ended; `undefined` when another read took its place. */
export type ConsoleRefresh = { kind: 'refreshed' } | { kind: 'failed'; failure: RequestFailure };

export interface ConsoleOutputRead {
  /** The last answer, kept while it is read again; `undefined` before the first and after a failure. */
  value: ConsoleOutput | undefined;
  /** Why the last read failed; `undefined` while it is read again. */
  failure: RequestFailure | undefined;
  /** A read is in flight, or waits for the engine's address. */
  reading: boolean;
  /** Reads the console output alone again. */
  refresh: () => Promise<ConsoleRefresh | undefined>;
}

const failed = (error: unknown) => requestFailure(GET_CONSOLE_OUTPUT, error);

/**
 * The console output of the instance `id`, a read of its own on each opening. Its key is one of the instance's, so an
 * action on the instance reads it again with the rest of the page; `refresh` reads nothing else.
 */
export function useConsoleOutput(endpoint: string | undefined, id: string): ConsoleOutputRead {
  const opening = useId();
  const query = useQuery({
    queryKey: EC2_KEYS.instance(id, CONSOLE_OUTPUT, endpoint, opening),
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : getConsoleOutput(endpoint, id, signal)),
    enabled: endpoint !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    structuralSharing: false,
  });
  const { refetch } = query;
  const refresh = useCallback(async (): Promise<ConsoleRefresh | undefined> => {
    const result = await refetch();
    if (result.isFetching) return undefined;
    if (result.isError) return { kind: 'failed', failure: failed(result.error) };
    return result.isSuccess ? { kind: 'refreshed' } : undefined;
  }, [refetch]);
  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError && !query.isFetching ? failed(query.error) : undefined,
    reading: endpoint === undefined || query.isFetching,
    refresh,
  };
}

/**
 * Makes every console output shown or held of the instance `id` be read again, after an action that can add to it. A
 * read already in flight began before the action, so it is dropped first, an initial one without data included.
 */
export async function invalidateConsoleOutput(client: QueryClient, id: string): Promise<void> {
  const reads = { queryKey: EC2_KEYS.instance(id, CONSOLE_OUTPUT) };
  await client.cancelQueries(reads);
  await client.invalidateQueries(reads);
}
