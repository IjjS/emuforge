import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import type { RequestFailure } from '../../../../../lib/aws/request';
import type { Tag } from '../../components/tags';
import { failureOf, noEndpoint, useTokenListing } from '../../components/use-token-listing';
import { isReady } from './format';
import { KINESIS_KEY } from './queries';
import { listShards, listStreamTags, STREAM_OPERATIONS } from './stream-api';
import type { StreamRead } from './streams-api';

export function useShardListing(
  endpoint: string | undefined,
  name: string,
  stream: StreamRead | undefined,
  generation: number,
) {
  return useTokenListing({
    key: [...KINESIS_KEY, 'shards', name, generation],
    endpoint,
    enabled: stream?.found === true && isReady(stream.stream.status),
    operation: STREAM_OPERATIONS.listShards,
    read: async (at, token, signal) => {
      const page = await listShards(at, name, token, signal);
      signal.throwIfAborted();
      return page;
    },
  });
}

export type StreamTagsState =
  { kind: 'loading' } | { kind: 'ready'; tags: Tag[] } | { kind: 'failed'; failure: RequestFailure };

let tagMounts = 0;

export function useStreamTags(
  endpoint: string | undefined,
  name: string,
  stream: StreamRead | undefined,
  generation: number,
) {
  const [mount] = useState(() => (tagMounts += 1));
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'tags', name, endpoint, mount, generation],
    enabled: stream?.found === true && endpoint !== undefined,
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : listStreamTags(endpoint, name, signal)),
    gcTime: 0,
    retry: false,
  });

  if (query.isError) {
    return {
      kind: 'failed',
      failure: failureOf(query.error, STREAM_OPERATIONS.listStreamTags),
    } satisfies StreamTagsState;
  }
  if (query.data !== undefined) return { kind: 'ready', tags: query.data } satisfies StreamTagsState;
  return { kind: 'loading' } satisfies StreamTagsState;
}
