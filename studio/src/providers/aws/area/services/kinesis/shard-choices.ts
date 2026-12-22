import type { ChoiceSource } from '../../components/use-paged-choices';
import { type TokenPage } from '../../components/use-token-listing';
import { KINESIS_KEY } from './queries';
import { listShards, STREAM_OPERATIONS, type StreamShard } from './stream-api';
import { shardStatusText } from './stream-format';

export const RESHARD_LABELS = { split: 'Split shard', merge: 'Merge shards' } as const;

export function reshardUnavailableReason(status: string | undefined, mode: string | undefined) {
  if (mode === 'ON_DEMAND') return 'An on-demand stream manages its own shards.';
  if (status !== 'ACTIVE') return 'Available once the stream is active.';
  if (mode !== 'PROVISIONED') return 'Available on provisioned streams.';
}

function decimal(value: string | undefined) {
  return value !== undefined && /^(?:0|[1-9][0-9]*)$/.test(value) ? BigInt(value) : undefined;
}

function rangeOf({ startHashKey, endHashKey }: StreamShard) {
  const start = decimal(startHashKey);
  const end = decimal(endHashKey);
  return start !== undefined && end !== undefined && start <= end ? { start, end } : undefined;
}

export function splitBounds(shard: StreamShard) {
  const range = rangeOf(shard);
  if (range !== undefined) return { min: range.start + 2n, max: range.end - 1n };
}

export function validSplitKey(text: string, { min, max }: NonNullable<ReturnType<typeof splitBounds>>) {
  const key = decimal(text);
  return key !== undefined && min <= key && key <= max;
}

export function adjacentTo(shard: StreamShard, candidate: StreamShard) {
  if (shard.closed || candidate.closed || shard.id === candidate.id) return false;
  const a = rangeOf(shard);
  const b = rangeOf(candidate);
  return a !== undefined && b !== undefined && (a.end + 1n === b.start || b.end + 1n === a.start);
}

export function shardIdentity(shard: StreamShard | undefined) {
  return [shard?.id, shard?.startHashKey, shard?.endHashKey];
}

export async function readMatchingShards(
  endpoint: string,
  name: string,
  token: string | undefined,
  signal: AbortSignal,
  matches: (shard: StreamShard) => boolean,
): Promise<TokenPage<StreamShard>> {
  for (let next = token; ;) {
    const page = await listShards(endpoint, name, next, signal);
    signal.throwIfAborted();
    const items = page.items.filter(matches);
    if (items.length > 0 || page.next === undefined) return { ...page, items };
    next = page.next;
  }
}

export const openShard = (shard: StreamShard) => !shard.closed;

export function reshardChoices(
  endpoint: string | undefined,
  name: string,
  kind: 'open' | 'adjacent',
  parent?: StreamShard,
): ChoiceSource<StreamShard> {
  return {
    key: [...KINESIS_KEY, 'reshard-choices', name, kind, ...shardIdentity(parent)],
    endpoint,
    operation: STREAM_OPERATIONS.listShards,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) =>
      readMatchingShards(
        at,
        name,
        token,
        signal,
        kind === 'open' ? openShard : (shard) => parent !== undefined && adjacentTo(parent, shard),
      ),
    optionOf: ({ id, startHashKey, endHashKey }) => ({
      value: id,
      label: id,
      ...(startHashKey === undefined || endHashKey === undefined
        ? {}
        : { description: `${startHashKey} to ${endHashKey}` }),
    }),
  };
}

export function recordShardChoices(
  endpoint: string | undefined,
  name: string,
  generation: number,
): ChoiceSource<StreamShard> {
  return {
    key: [...KINESIS_KEY, 'record-shard-choices', name, generation],
    endpoint,
    operation: STREAM_OPERATIONS.listShards,
    readAgainOnOpen: true,
    read: (at, _text, token, signal) => listShards(at, name, token, signal),
    optionOf: ({ id, closed }) => ({ label: id, value: id, description: shardStatusText(closed) }),
  };
}
