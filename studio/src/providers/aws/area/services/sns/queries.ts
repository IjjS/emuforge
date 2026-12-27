import { skipToken, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { RequestError, type RequestFailure } from '../../../../../lib/aws/request';
import {
  allowDelivery,
  confirmSubscription,
  createTopic,
  deleteTopic,
  getSubscriptionSettings,
  getTopic,
  isQueueHeld,
  listSubscriptions,
  listTopicTags,
  listTopics,
  OPERATIONS,
  publish,
  publishBatch,
  readDelivery,
  setSubscriptionSetting,
  setTopicSetting,
  subscribe,
  tagTopic,
  unsubscribe,
  untagTopic,
  type AllowOutcome,
  type AllowTarget,
  type BatchAnswer,
  type Delivery,
  type DeliveryProtocol,
  type NewSubscription,
  type NewTopic,
  type OutgoingBatch,
  type OutgoingMessage,
  type Published,
  type Subscription,
  type SubscriptionConfirmation,
  type SubscriptionPage,
  type SubscriptionSetting,
  type SubscriptionSettingsAttributes,
  type TopicRead,
  type TopicTag,
} from './api';
import {
  EMPTY_BATCH,
  EMPTY_FORM,
  type BatchEntry,
  type PublishForm,
  type PublishMode,
  type PublishResult,
} from './publish-form';

// The TanStack Query hooks of SNS's screens (issue 536, design "States and reading again"). Every read is a request of
// its own on every mount, "Refresh" and "Retry", under a key that begins with the service's key and the engine's
// address and holds every token and argument; a read no longer wanted is aborted, and its late answer, under a key
// nobody shows any more, changes nothing shown. Most successful actions invalidate all SNS reads. Saving a
// subscription setting invalidates the affected subscription settings and its topic's subscription list.

/** The start of every key of SNS's reads. */
const SNS_KEY = ['aws', 'sns'] as const;

/** A number per mount, so a read of an earlier mount is never shown. */
let mounts = 0;

/** The failure of a rejected read or action of `operation`. */
export function failureOf(error: unknown, operation: string): RequestFailure {
  return error instanceof RequestError ? error.failure : { kind: 'other', operation, code: String(error) };
}

/**
 * The operations the emulator behind `endpoint` answered 501 to, and how to add one: shared by SNS's pages, so every
 * control of such an operation is unavailable wherever it is shown. Any other failure is not remembered.
 */
export function useUnavailableOperations(endpoint: string | undefined) {
  const client = useQueryClient();
  const { data: unavailable = [] } = useQuery<readonly string[]>({
    queryKey: [...SNS_KEY, 'unavailable', endpoint],
    queryFn: skipToken,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const remember = useCallback(
    ({ kind, operation }: RequestFailure) => {
      if (kind === 'not-implemented') {
        client.setQueryData<readonly string[]>([...SNS_KEY, 'unavailable', endpoint], (known = []) =>
          known.includes(operation) ? known : [...known, operation],
        );
      }
    },
    [client, endpoint],
  );
  return { unavailable, remember };
}

function noEndpoint(): never {
  throw new Error('The engine endpoint is not known yet.');
}

/**
 * A signal for an action of a page: aborted once the page is left, so an action's answer changes nothing shown after
 * it.
 */
export function usePageSignal(): () => AbortSignal {
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    controller.current = new AbortController();
    return () => {
      controller.current?.abort();
      controller.current = null;
    };
  }, []);
  return useCallback(() => {
    if (controller.current === null) {
      controller.current = new AbortController();
    }
    return controller.current.signal;
  }, []);
}

// ---------------------------------------------------------------------------------------------------------------
// Listings by the API's token

/** One listing of pages by token, as a table shows it. */
export interface Listing<T> {
  /** The shown page's items, in the emulator's order; `undefined` until its answer arrives or when it failed. */
  items: T[] | undefined;
  /** Why the shown page's read failed. */
  failure: RequestFailure | undefined;
  /** A read of the shown page is in flight, or waits for the engine's address. */
  loading: boolean;
  /** The shown page, from 1. */
  currentPage: number;
  /** The pages this listing knows of: those read, and the shown one while it is read. */
  pagesCount: number;
  /** The last page read carried a token: a next page follows. */
  openEnd: boolean;
  /** Shows page `page` (from 1), read again; a page this listing has no token for is ignored. */
  goToPage: (page: number) => void;
  /**
   * Reads the shown page again with the token it was reached by, keeping the page and the tokens ("Refresh"). Its items
   * stay shown while it is read; after a failed read there are none to keep.
   */
  refresh: () => void;
  /** Goes from an emptied later page to the first page, read afresh with no token of this listing kept. */
  returnToFirst: () => void;
  /** How many times the listing went back to its first page because a later one was empty. */
  returns: number;
}

/** Where the user is in one listing: the shown page, and the token each page read gave, from page 0. */
interface Position {
  listing: string;
  page: number;
  /** One more on every move, so a page shown again is read again. */
  visit: number;
  /** The visit reads the shown page again, so the page's items stay shown until its answer. */
  again: boolean;
  tokens: readonly (string | undefined)[];
  /** One more each time an empty later page sent the listing back to its first page. */
  returns: number;
}

function fresh(listing: string): Position {
  return { listing, page: 0, visit: 0, again: false, tokens: [], returns: 0 };
}

/** From a later page to the first, its tokens forgotten; the first page has nowhere to return to. */
function returned(at: Position): Position {
  return at.page === 0
    ? at
    : { ...at, page: 0, visit: at.visit + 1, again: false, tokens: [], returns: at.returns + 1 };
}

/** `tokens` with page `page`'s answer; the later pages are kept only while its token is the same. */
function withToken(tokens: readonly (string | undefined)[], page: number, next: string | undefined) {
  const later = tokens[page] === next && next !== undefined ? tokens.slice(page + 1) : [];
  return [...tokens.slice(0, page), next, ...later];
}

interface PagedOptions<T> {
  /** The key's parts after the service's key: what the listing is of. */
  key: readonly unknown[];
  endpoint: string | undefined;
  enabled: boolean;
  operation: string;
  read: (endpoint: string, token: string | undefined, signal: AbortSignal) => Promise<{ items: T[]; next?: string }>;
}

function usePagedListing<T>({ key, endpoint, enabled, operation, read }: PagedOptions<T>): Listing<T> {
  const [mount] = useState(() => (mounts += 1));
  const listing = JSON.stringify([...key, endpoint ?? null]);
  const [stored, setPosition] = useState<Position>(fresh(listing));
  const position = stored.listing === listing ? stored : fresh(listing);
  const token = position.page === 0 ? undefined : position.tokens[position.page - 1];

  const pageKey = [...SNS_KEY, ...key, endpoint, mount, position.page, token];
  const query = useQuery({
    queryKey: [...pageKey, position.visit],
    queryFn: async ({ signal }) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      const page = position.page;
      const answer = await read(endpoint, token, signal);
      // Kept as this page's token only while the user is still on it in the same listing. A page after the first
      // read empty (its last row deleted, here or elsewhere) is never shown: the listing goes to its first page.
      setPosition((current) => {
        const at = current.listing === listing ? current : fresh(listing);
        if (signal.aborted || at.page !== page) {
          return current;
        }
        if (page > 0 && answer.items.length === 0) {
          return returned(at);
        }
        return { ...at, tokens: withToken(at.tokens, page, answer.next) };
      });
      return answer;
    },
    enabled: enabled && endpoint !== undefined,
    // Only the same page's own answer stands in, and only while that page is read again.
    placeholderData: (previous, previousQuery) =>
      position.again && JSON.stringify(previousQuery?.queryKey.slice(0, -1)) === JSON.stringify(pageKey)
        ? previous
        : undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  // A page whose last read failed shows no items of an earlier read, and an empty page after the first is not shown
  // while the listing moves to its first page.
  const { isError } = query;
  const answer =
    isError || (query.data !== undefined && position.page > 0 && query.data.items.length === 0)
      ? undefined
      : query.data;
  const tokens = answer === undefined ? position.tokens : withToken(position.tokens, position.page, answer.next);
  const openEnd = tokens.length > 0 && tokens[tokens.length - 1] !== undefined;

  const goToPage = useCallback(
    (page: number) => {
      setPosition((current) => {
        const at = current.listing === listing ? current : fresh(listing);
        const index = page - 1;
        const known = index === 0 || at.tokens[index - 1] !== undefined;
        return Number.isInteger(index) && index >= 0 && known
          ? { ...at, page: index, visit: at.visit + 1, again: false }
          : current;
      });
    },
    [listing, setPosition],
  );
  const refresh = useCallback(() => {
    setPosition((current) => {
      const at = current.listing === listing ? current : fresh(listing);
      return { ...at, visit: at.visit + 1, again: !isError };
    });
  }, [listing, setPosition, isError]);
  const returnToFirst = useCallback(() => {
    setPosition((current) => (current.listing === listing ? returned(current) : current));
  }, [listing, setPosition]);

  return {
    items: answer?.items,
    failure: isError ? failureOf(query.error, operation) : undefined,
    loading: query.isFetching || (enabled && endpoint === undefined && answer === undefined),
    currentPage: position.page + 1,
    pagesCount: Math.max(tokens.length, position.page + 1),
    openEnd,
    goToPage,
    refresh,
    returnToFirst,
    returns: position.returns,
  };
}

/** S1: the topics' ARNs, a page of `ListTopics` at a time on its own tokens; not asked again once it answered 501. */
export function useTopicListing(endpoint: string | undefined): Listing<string> {
  const operation = OPERATIONS.listTopics;
  const { unavailable, remember } = useUnavailableOperations(endpoint);
  const notImplemented = unavailable.includes(operation);
  const listing = usePagedListing({
    key: ['topics'],
    endpoint,
    enabled: !notImplemented,
    operation,
    read: async (at, token, signal) => {
      try {
        const page = await listTopics(at, token, signal);
        return page.nextToken === undefined ? { items: page.arns } : { items: page.arns, next: page.nextToken };
      } catch (error) {
        remember(failureOf(error, operation));
        throw error;
      }
    },
  });
  return notImplemented
    ? { ...listing, items: undefined, failure: { kind: 'not-implemented', operation }, loading: false }
    : listing;
}

/**
 * S3 "Subscriptions": a topic's subscriptions, a page of `ListSubscriptionsByTopic` at a time on its own tokens; not
 * asked again once it answered 501, here or to the read made for a published message.
 */
export function useSubscriptionListing(endpoint: string | undefined, topicArn: string): Listing<Subscription> {
  const operation = OPERATIONS.listSubscriptionsByTopic;
  const { unavailable, remember } = useUnavailableOperations(endpoint);
  const notImplemented = unavailable.includes(operation);
  const listing = usePagedListing({
    key: ['subscriptions', topicArn],
    endpoint,
    enabled: !notImplemented,
    operation,
    read: async (at, token, signal) => {
      try {
        const page = await listSubscriptions(at, topicArn, token, signal);
        return page.nextToken === undefined
          ? { items: page.subscriptions }
          : { items: page.subscriptions, next: page.nextToken };
      } catch (error) {
        remember(failureOf(error, operation));
        throw error;
      }
    },
  });
  return notImplemented
    ? { ...listing, items: undefined, failure: { kind: 'not-implemented', operation }, loading: false }
    : listing;
}

// ---------------------------------------------------------------------------------------------------------------
// A topic, a delivery

/** One read as a screen shows it. */
export interface SnsRead<T> {
  /** The answer of the current read; `undefined` while it is first in flight or when it failed. */
  value: T | undefined;
  /** Why the current read failed. */
  failure: RequestFailure | undefined;
  /** A read is in flight, or waits for the engine's address. */
  loading: boolean;
  /** Reads again, from nothing shown ("Refresh", "Retry"). */
  refresh: () => void;
}

function topicKey(endpoint: string | undefined, arn: string) {
  return [...SNS_KEY, 'topic', arn, endpoint];
}

/**
 * `GetTopicAttributes` for a read of its own, and whether the emulator behind `endpoint` answered 501 to it, to any
 * reader and for any topic: then no reader sends it again.
 */
function useTopicRequest(endpoint: string | undefined, arn: string) {
  const operation = OPERATIONS.getTopicAttributes;
  const { unavailable, remember } = useUnavailableOperations(endpoint);
  const request = async ({ signal }: { signal: AbortSignal }) => {
    if (endpoint === undefined) {
      noEndpoint();
    }
    try {
      return await getTopic(endpoint, arn, signal);
    } catch (error) {
      remember(failureOf(error, operation));
      throw error;
    }
  };
  return { request, notImplemented: unavailable.includes(operation) };
}

/**
 * What a reader of the topic shows once `GetTopicAttributes` answered 501, here or elsewhere: `value`, what it had read
 * before, beside the failure. A read of its own still in flight then is waited for, and decides.
 */
function topicNotImplemented(value: TopicRead | undefined, reading: boolean): SnsRead<TopicRead> {
  const waits = reading && value !== undefined;
  return {
    value,
    failure: waits ? undefined : { kind: 'not-implemented', operation: OPERATIONS.getTopicAttributes },
    loading: waits,
    refresh: () => undefined,
  };
}

/**
 * The topic's attributes, or "not found"; not asked again once `GetTopicAttributes` answered 501, on this page or
 * another. A 501 to another reader leaves the value this one has read, beside the failure; a 501 to this one leaves
 * none. With `keeps`, a found topic stays the value while "Refresh" reads that same topic again; after a failed read,
 * "not found" or a change of topic there is nothing to keep.
 */
export function useTopic(endpoint: string | undefined, arn: string, enabled = true, keeps = false): SnsRead<TopicRead> {
  const [mount] = useState(() => (mounts += 1));
  const topicOf = JSON.stringify([endpoint ?? null, arn]);
  const [stored, setReading] = useState({ topicOf, generation: 0, again: false });
  let reading = stored;
  if (stored.topicOf !== topicOf) {
    // Another topic, or this one once more after another: read from nothing shown.
    reading = { topicOf, generation: stored.generation + 1, again: false };
    setReading(reading);
  }
  const { generation, again } = reading;
  const { request, notImplemented } = useTopicRequest(endpoint, arn);
  const key = [...topicKey(endpoint, arn), mount];
  const query = useQuery({
    queryKey: [...key, generation],
    queryFn: request,
    enabled: enabled && !notImplemented && endpoint !== undefined,
    placeholderData: (previous, previousQuery) =>
      again && JSON.stringify(previousQuery?.queryKey.slice(0, -1)) === JSON.stringify(key) ? previous : undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const canKeep = keeps && !query.isError && query.data?.found === true;
  const refresh = useCallback(() => {
    if (enabled) {
      setReading((current) => ({ ...current, generation: current.generation + 1, again: canKeep }));
    }
  }, [enabled, canKeep]);
  if (notImplemented) {
    return topicNotImplemented(query.isError ? undefined : query.data, query.isFetching);
  }
  return {
    value: query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.getTopicAttributes) : undefined,
    loading: query.isFetching || (enabled && endpoint === undefined),
    refresh,
  };
}

function topicTypeKey(endpoint: string | undefined, arn: string) {
  return [...SNS_KEY, 'topic-type', arn, endpoint];
}

/**
 * The topic as a subscription's settings need it, for its type: a read of their own beside the page's, not asked again
 * once `GetTopicAttributes` answered 501 to either. The value of an earlier answer stays beside that failure, as beside
 * any other.
 */
export function useTopicType(endpoint: string | undefined, arn: string): SnsRead<TopicRead> {
  const { request, notImplemented } = useTopicRequest(endpoint, arn);
  const query = useQuery({
    queryKey: topicTypeKey(endpoint, arn),
    queryFn: request,
    enabled: endpoint !== undefined && !notImplemented,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    void refetch();
  }, [refetch]);
  if (notImplemented) {
    return topicNotImplemented(query.data, query.isFetching);
  }
  return {
    value: query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.getTopicAttributes) : undefined,
    loading: query.isFetching || endpoint === undefined,
    refresh,
  };
}

function topicTagsKey(endpoint: string | undefined, arn: string) {
  return [...SNS_KEY, 'topic-tags', arn, endpoint];
}

/** The selected topic's tags, read only while enabled. */
export function useTopicTags(endpoint: string | undefined, arn: string, enabled = true): SnsRead<TopicTag[]> {
  const canRead = enabled && endpoint !== undefined;
  const query = useQuery({
    queryKey: topicTagsKey(endpoint, arn),
    queryFn: ({ signal }) => (endpoint === undefined ? noEndpoint() : listTopicTags(endpoint, arn, signal)),
    enabled: canRead,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    if (canRead) {
      void refetch();
    }
  }, [canRead, refetch]);
  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.listTagsForResource) : undefined,
    loading: query.isFetching || (enabled && endpoint === undefined),
    refresh,
  };
}

function subscriptionSettingsKey(endpoint: string | undefined, arn: string) {
  return [...SNS_KEY, 'subscription-settings', endpoint, arn];
}

/**
 * A subscription's settings; not asked again once `GetSubscriptionAttributes` answered 501, whatever is read again
 * around them. The value of an earlier answer stays beside that failure, as beside any other.
 */
export function useSubscriptionSettings(
  endpoint: string | undefined,
  arn: string,
): SnsRead<SubscriptionSettingsAttributes> {
  const operation = OPERATIONS.getSubscriptionAttributes;
  const { unavailable, remember } = useUnavailableOperations(endpoint);
  const notImplemented = unavailable.includes(operation);
  const query = useQuery({
    queryKey: subscriptionSettingsKey(endpoint, arn),
    queryFn: async ({ signal }) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      try {
        return await getSubscriptionSettings(endpoint, arn, signal);
      } catch (error) {
        remember(failureOf(error, operation));
        throw error;
      }
    },
    enabled: endpoint !== undefined && !notImplemented,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    if (!notImplemented) {
      void refetch();
    }
  }, [notImplemented, refetch]);
  const failure = query.isError ? failureOf(query.error, operation) : undefined;
  return {
    value: query.data,
    failure: notImplemented ? { kind: 'not-implemented', operation } : failure,
    loading: !notImplemented && (query.isFetching || endpoint === undefined),
    refresh,
  };
}

/**
 * Whether the emulator holds the queue `arn`, a subscription's saved dead-letter queue (issue 546, R1). `reading` numbers
 * the settings' answers, so each answer's queue is looked up afresh and an earlier lookup never stands for it; not read
 * while there is no ARN or `enabled` is false.
 */
export function useSavedQueue(
  endpoint: string | undefined,
  arn: string | undefined,
  reading: number,
  enabled: boolean,
): SnsRead<boolean> {
  const query = useQuery({
    queryKey: [...SNS_KEY, 'saved-queue', endpoint, arn, reading],
    queryFn: ({ signal }) =>
      endpoint === undefined || arn === undefined ? noEndpoint() : isQueueHeld(endpoint, arn, signal),
    enabled: enabled && endpoint !== undefined && arn !== undefined,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const { refetch } = query;
  const refresh = useCallback(() => {
    void refetch();
  }, [refetch]);
  return {
    value: query.isError ? undefined : query.data,
    failure: query.isError ? failureOf(query.error, OPERATIONS.getQueueUrl) : undefined,
    loading: query.isFetching || (enabled && arn !== undefined && endpoint === undefined),
    refresh,
  };
}

/**
 * The delivery of one subscription's endpoint for a topic, keyed by the topic, the protocol and the endpoint, so two
 * rows of one endpoint share one read. Not read while `enabled` is false (a row of another protocol).
 */
export function useDelivery(
  endpoint: string | undefined,
  topicArn: string,
  protocol: DeliveryProtocol,
  endpointArn: string,
  enabled = true,
): SnsRead<Delivery> {
  const client = useQueryClient();
  const key = [...SNS_KEY, 'delivery', endpoint, topicArn, protocol, endpointArn];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      endpoint === undefined
        ? noEndpoint()
        : readDelivery(endpoint, { topicArn, protocol, endpoint: endpointArn }, signal),
    enabled: enabled && endpoint !== undefined,
    staleTime: 0,
    retry: false,
    structuralSharing: false,
  });
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: [...SNS_KEY, 'delivery', endpoint, topicArn, protocol, endpointArn] });
  }, [client, endpoint, topicArn, protocol, endpointArn]);
  return {
    value: query.data,
    failure: query.isError
      ? failureOf(query.error, protocol === 'sqs' ? OPERATIONS.getQueueAttributes : OPERATIONS.getPolicy)
      : undefined,
    loading: query.isFetching || (enabled && endpoint === undefined),
    refresh,
  };
}

/**
 * Reads again what the topic's "Subscriptions" tab shows beside its list, for a tab that stays mounted while its topic
 * is read again: the deliveries, and the open settings with the topic's type. Each keeps its value until its answer.
 */
export function useReadTabAgain(endpoint: string | undefined, topicArn: string): () => void {
  const client = useQueryClient();
  return useCallback(() => {
    const keys = [
      [...SNS_KEY, 'delivery', endpoint, topicArn],
      [...SNS_KEY, 'subscription-settings', endpoint],
      topicTypeKey(endpoint, topicArn),
    ];
    // Invalidating alone can reuse an initial read that is still in flight.
    for (const queryKey of keys) {
      void client.cancelQueries({ queryKey });
      void client.invalidateQueries({ queryKey });
    }
  }, [client, endpoint, topicArn]);
}

// ---------------------------------------------------------------------------------------------------------------
// Actions

/** `action` at the engine's address; once it has succeeded, and only then, every shown SNS read is read again. */
function useAction<Args extends unknown[], Result>(
  endpoint: string | undefined,
  action: (endpoint: string, ...args: Args) => Promise<Result>,
  readAgain = true,
): (...args: Args) => Promise<Result> {
  const client = useQueryClient();
  return useCallback(
    async (...args: Args) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      const result = await action(endpoint, ...args);
      if (readAgain) {
        void client.invalidateQueries({ queryKey: SNS_KEY });
      }
      return result;
    },
    [endpoint, action, readAgain, client],
  );
}

/** "Create topic": the new topic's ARN. */
export function useCreateTopic(
  endpoint: string | undefined,
): (topic: NewTopic, signal: AbortSignal) => Promise<string> {
  return useAction(endpoint, createTopic);
}

/** "Delete" of a topic. */
export function useDeleteTopic(endpoint: string | undefined): (arn: string, signal: AbortSignal) => Promise<void> {
  return useAction(endpoint, deleteTopic);
}

function useTopicWrite<Value>(
  endpoint: string | undefined,
  write: (endpoint: string, arn: string, value: Value, signal: AbortSignal) => Promise<void>,
  refreshTags = false,
) {
  const client = useQueryClient();
  const save = useAction(endpoint, write, false);
  return useCallback(
    async (arn: string, value: Value, signal: AbortSignal) => {
      await save(arn, value, signal);
      const keys = [topicKey(endpoint, arn), [...SNS_KEY, 'topics', endpoint]];
      if (refreshTags) {
        keys.push(topicTagsKey(endpoint, arn));
      }
      // Invalidating alone can reuse an in-flight initial read started before the write.
      for (const queryKey of keys) {
        void client.cancelQueries({ queryKey });
        void client.invalidateQueries({ queryKey });
      }
    },
    [client, endpoint, refreshTags, save],
  );
}

export function useSetTopicSetting(endpoint: string | undefined) {
  return useTopicWrite(endpoint, setTopicSetting);
}

export function useTagTopic(endpoint: string | undefined) {
  return useTopicWrite(endpoint, tagTopic, true);
}

export function useUntagTopic(endpoint: string | undefined) {
  return useTopicWrite(endpoint, untagTopic, true);
}

/** "Create subscription": the subscription's ARN. */
export function useSubscribe(
  endpoint: string | undefined,
): (subscription: NewSubscription, signal: AbortSignal) => Promise<string | undefined> {
  return useAction(endpoint, subscribe);
}

/** "Confirm subscription": the confirmed subscription's ARN; then fresh reads of the topic's counts and list start. */
export function useConfirmSubscription(
  endpoint: string | undefined,
): (confirmation: SubscriptionConfirmation, signal: AbortSignal) => Promise<string | undefined> {
  const client = useQueryClient();
  const confirm = useAction(endpoint, confirmSubscription, false);
  return useCallback(
    async (confirmation: SubscriptionConfirmation, signal: AbortSignal) => {
      const arn = await confirm(confirmation, signal);
      const { topicArn } = confirmation;
      // A first read started before the write is otherwise reused when invalidated while still in flight.
      for (const queryKey of [topicKey(endpoint, topicArn), [...SNS_KEY, 'subscriptions', topicArn, endpoint]]) {
        void client.cancelQueries({ queryKey });
        void client.invalidateQueries({ queryKey });
      }
      return arn;
    },
    [client, confirm, endpoint],
  );
}

/** Saves one attribute, then starts fresh reads of that subscription and its topic's subscription list. */
export function useSetSubscriptionSetting(endpoint: string | undefined, topicArn: string) {
  const client = useQueryClient();
  const save = useAction(endpoint, setSubscriptionSetting, false);
  return useCallback(
    async (arn: string, setting: SubscriptionSetting, signal: AbortSignal) => {
      await save(arn, setting, signal);
      if (signal.aborted) {
        return;
      }
      const detail = { queryKey: subscriptionSettingsKey(endpoint, arn) };
      const list = { queryKey: [...SNS_KEY, 'subscriptions', topicArn, endpoint] };
      // An initial read can otherwise be reused when invalidated while it is still in flight.
      void client.cancelQueries(detail);
      void client.cancelQueries(list);
      void client.invalidateQueries(detail);
      void client.invalidateQueries(list);
    },
    [client, endpoint, save, topicArn],
  );
}

/** "Delete" of a subscription. */
export function useUnsubscribe(
  endpoint: string | undefined,
): (subscriptionArn: string, signal: AbortSignal) => Promise<void> {
  return useAction(endpoint, unsubscribe);
}

/** "Allow delivery", and S4's permission after `Subscribe`: what it did. */
export function useAllowDelivery(
  endpoint: string | undefined,
): (target: AllowTarget, signal: AbortSignal) => Promise<AllowOutcome> {
  return useAction(endpoint, allowDelivery);
}

/** "Publish": what the emulator answered. Changes nothing a screen reads, so reads nothing again. */
export function usePublish(
  endpoint: string | undefined,
): (message: OutgoingMessage, signal: AbortSignal) => Promise<Published> {
  return useAction(endpoint, publish, false);
}

/** "Publish batch": what the emulator answered for its entries. Reads nothing again, as "Publish". */
export function usePublishBatch(
  endpoint: string | undefined,
): (batch: OutgoingBatch, signal: AbortSignal) => Promise<BatchAnswer> {
  return useAction(endpoint, publishBatch, false);
}

// ---------------------------------------------------------------------------------------------------------------
// The "Publish" tab's state, which outlives the tab (issue 546, design "Publish lifetime and stale resources")

/** One topic's drafts, its publish in flight and its last result. */
interface PublishState {
  form: PublishForm;
  entries: readonly BatchEntry[];
  mode: PublishMode;
  publishing: PublishMode | undefined;
  result: PublishResult | undefined;
  /** The number of the result, unique in the document: what the snapshot read for it is keyed by. */
  resultId: number;
  /** The publish operations the emulator answered 501 to. */
  unavailable: ReadonlySet<string>;
}

const NOTHING_PUBLISHED: PublishState = {
  form: EMPTY_FORM,
  entries: EMPTY_BATCH,
  mode: 'single',
  publishing: undefined,
  result: undefined,
  resultId: 0,
  unavailable: new Set(),
};

let results = 0;

/** The subscriptions as one read made for a published message found them, each with its delivery as read then. */
export interface PublishSnapshot {
  page: SnsRead<SubscriptionPage>;
  /** The delivery reads, by `deliveryTargetKey`. */
  deliveries: Readonly<Record<string, SnsRead<Delivery>>>;
}

/** What names one delivery read: subscriptions of one protocol and endpoint share it. */
export function deliveryTargetKey(subscription: Pick<Subscription, 'protocol' | 'endpoint'>): string {
  return `${subscription.protocol}\n${subscription.endpoint}`;
}

/** What the topic's page keeps for its "Publish" tab and hands it. */
export interface PublishSession extends Omit<PublishState, 'resultId'> {
  onFormChange: (form: PublishForm) => void;
  onEntriesChange: (entries: readonly BatchEntry[]) => void;
  onModeChange: (mode: PublishMode) => void;
  /** Takes the topic's one place for a publish; `false` while another is in flight, and nothing may be sent. */
  onPublishStart: (mode: PublishMode) => boolean;
  /** The outcome of the publish in flight, which it ends. */
  onResultChange: (result: PublishResult | undefined) => void;
  /** The subscriptions read once the last result was a published message; `undefined` without one. */
  snapshot: PublishSnapshot | undefined;
}

/** Read once: nothing but its own "Retry" reads a snapshot again, so it is under no key an action invalidates. */
const SNAPSHOT_KEY = ['aws', 'sns-published'] as const;
const READ_ONCE = {
  staleTime: Infinity,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  structuralSharing: false,
} as const;

/**
 * What the subscriptions were when message `resultId` was published. A snapshot that was read stays as it is; one that
 * was not is not asked for once `ListSubscriptionsByTopic` answered 501, here or on "Subscriptions".
 */
function usePublishSnapshot(
  endpoint: string | undefined,
  topicArn: string,
  resultId: number,
  enabled: boolean,
): PublishSnapshot | undefined {
  const operation = OPERATIONS.listSubscriptionsByTopic;
  const { unavailable, remember } = useUnavailableOperations(endpoint);
  const notImplemented = unavailable.includes(operation);
  const key = [...SNAPSHOT_KEY, endpoint, topicArn, resultId];
  const page = useQuery({
    ...READ_ONCE,
    queryKey: key,
    queryFn: async ({ signal }) => {
      if (endpoint === undefined) {
        noEndpoint();
      }
      try {
        return await listSubscriptions(endpoint, topicArn, undefined, signal);
      } catch (error) {
        remember(failureOf(error, operation));
        throw error;
      }
    },
    enabled: enabled && !notImplemented,
  });
  const targets = new Map<string, { protocol: DeliveryProtocol; endpoint: string }>();
  for (const subscription of enabled ? (page.data?.subscriptions ?? []) : []) {
    const { protocol } = subscription;
    if (protocol === 'sqs' || protocol === 'lambda') {
      targets.set(deliveryTargetKey(subscription), { protocol, endpoint: subscription.endpoint });
    }
  }
  const deliveries = useQueries({
    queries: [...targets.values()].map((target) => ({
      ...READ_ONCE,
      queryKey: [...key, target.protocol, target.endpoint],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        endpoint === undefined ? noEndpoint() : readDelivery(endpoint, { topicArn, ...target }, signal),
    })),
  });
  if (!enabled) {
    return undefined;
  }
  const read = <T>(
    query: { data: T | undefined; error: Error | null; isFetching: boolean; refetch: () => unknown },
    operation: string,
  ): SnsRead<T> => ({
    value: query.error === null ? query.data : undefined,
    failure: query.error === null ? undefined : failureOf(query.error, operation),
    loading: query.isFetching,
    refresh: () => void query.refetch(),
  });
  // A read already sent when the operation was found unavailable still has its own answer to show.
  const pageRead: SnsRead<SubscriptionPage> =
    notImplemented && page.data === undefined && !page.isFetching
      ? { value: undefined, failure: { kind: 'not-implemented', operation }, loading: false, refresh: () => undefined }
      : read(page, operation);
  return {
    page: pageRead,
    deliveries: Object.fromEntries(
      [...targets].flatMap(([target, { protocol }], index) => {
        const query = deliveries[index];
        return query === undefined
          ? []
          : [[target, read(query, protocol === 'sqs' ? OPERATIONS.getQueueAttributes : OPERATIONS.getPolicy)]];
      }),
    ),
  };
}

/**
 * The state of the "Publish" tab of `topicArn`, held by the topic's page: the tab may be left and opened again while a
 * publish is in flight. Each topic has its own, so an outcome that comes late is kept with the topic it was sent to.
 */
export function usePublishSession(endpoint: string | undefined, topicArn: string): PublishSession {
  const scope = JSON.stringify([endpoint, topicArn]);
  const [states, setStates] = useState<Readonly<Record<string, PublishState>>>({});
  const inFlight = useRef(new Set<string>());
  const { resultId, ...state } = states[scope] ?? NOTHING_PUBLISHED;
  const snapshot = usePublishSnapshot(endpoint, topicArn, resultId, state.result?.kind === 'published');

  const update = (change: (state: PublishState) => Partial<PublishState>) => {
    setStates((current) => {
      const own = current[scope] ?? NOTHING_PUBLISHED;
      return { ...current, [scope]: { ...own, ...change(own) } };
    });
  };
  return {
    ...state,
    snapshot,
    onFormChange: (form) => {
      update(() => ({ form }));
    },
    onEntriesChange: (entries) => {
      update(() => ({ entries }));
    },
    onModeChange: (mode) => {
      update(() => ({ mode }));
    },
    onPublishStart: (mode) => {
      if (inFlight.current.has(scope)) {
        return false;
      }
      inFlight.current.add(scope);
      update(() => ({ publishing: mode }));
      return true;
    },
    onResultChange: (result) => {
      inFlight.current.delete(scope);
      results += 1;
      const id = results;
      update(({ unavailable }) => ({
        publishing: undefined,
        result,
        resultId: id,
        ...(result?.kind === 'refused' && result.failure.kind === 'not-implemented'
          ? { unavailable: new Set([...unavailable, result.failure.operation]) }
          : {}),
      }));
    },
  };
}
