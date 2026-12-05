import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { failureOf, noEndpoint, useTokenListing, type TokenListing } from '../../components/use-token-listing';
import {
  CONSUMER_OPERATIONS,
  listConsumers,
  listConsumerTags,
  readConsumer,
  type ConsumerRead,
  type ConsumerRow,
} from './consumer-api';
import { isInBetween } from './format';
import { isConsumerName } from './paths';
import { KINESIS_KEY, READ_AGAIN_MS } from './queries';
import type { StreamTagsState } from './stream-queries';

function isConsumerInBetween(status: string | undefined): boolean {
  return status !== 'UPDATING' && isInBetween(status);
}

export function useConsumerListing(
  endpoint: string | undefined,
  streamName: string,
  streamArn: string | undefined,
  enabled: boolean,
  generation: number,
): TokenListing<ConsumerRow> {
  return useTokenListing({
    key: [...KINESIS_KEY, 'consumers', streamName, streamArn, generation],
    endpoint,
    enabled: enabled && streamArn !== undefined,
    operation: CONSUMER_OPERATIONS.listConsumers,
    read: (at, token, signal) => (streamArn === undefined ? noEndpoint() : listConsumers(at, streamArn, token, signal)),
    readAgainAfter: (items) => (items.some(({ status }) => isConsumerInBetween(status)) ? READ_AGAIN_MS : false),
  });
}

const NOT_FOUND: ConsumerRead = { found: false };
let mounts = 0;

export function useConsumer(endpoint: string | undefined, streamArn: string | undefined, consumerName: string) {
  const [mount] = useState(() => (mounts += 1));
  const [generation, setGeneration] = useState(0);
  const valid = isConsumerName(consumerName);
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'consumer', streamArn, consumerName, endpoint, mount, generation],
    enabled: valid && streamArn !== undefined && endpoint !== undefined,
    queryFn: ({ signal }) =>
      endpoint === undefined || streamArn === undefined
        ? noEndpoint()
        : readConsumer(endpoint, streamArn, consumerName, signal),
    refetchInterval: ({ state }) =>
      state.status === 'success' && state.data?.found === true && isConsumerInBetween(state.data.consumer.status)
        ? READ_AGAIN_MS
        : false,
    refetchIntervalInBackground: true,
    gcTime: 0,
    retry: false,
  });
  return {
    value: !valid ? NOT_FOUND : query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, CONSUMER_OPERATIONS.readConsumer) : undefined,
    loading: valid && query.isPending,
    refresh: () => setGeneration((current) => current + 1),
  };
}

export function useConsumerTags(
  endpoint: string | undefined,
  consumerArn: string | undefined,
  generation: number,
): StreamTagsState {
  const [mount] = useState(() => (mounts += 1));
  const query = useQuery({
    queryKey: [...KINESIS_KEY, 'consumer-tags', consumerArn, endpoint, mount, generation],
    enabled: consumerArn !== undefined && endpoint !== undefined,
    queryFn: ({ signal }) =>
      endpoint === undefined || consumerArn === undefined
        ? noEndpoint()
        : listConsumerTags(endpoint, consumerArn, signal),
    gcTime: 0,
    retry: false,
  });

  if (query.isError) {
    return { kind: 'failed', failure: failureOf(query.error, CONSUMER_OPERATIONS.listConsumerTags) };
  }
  if (query.data !== undefined) return { kind: 'ready', tags: query.data };
  return { kind: 'loading' };
}
