// What Kinesis's request checks share (issue 76, test-criteria/kinesis.md, "Request checks"): Studio's own modules
// of the service, loaded from `studio/src` as they are on disk and typed by what the checks call of them, and the
// Given of a request check on the run's emulator. Nothing here takes a `page`.
//
// It never imports a module of `studio/src` statically (`support/request-check.ts`).

import type { Ctx } from '../../support/check';
import type { StudioCode } from '../../support/request-check';
import { given, type Given } from './kinesis';

const SOURCE = 'providers/aws/area/services/kinesis';

export interface TokenPage<T> {
  items: T[];
  next?: string;
}

export interface StreamRow {
  name: string;
  arn: string | undefined;
  status: string | undefined;
  mode: string | undefined;
  createdAt: Date | undefined;
}

export interface StreamDetails extends StreamRow {
  openShardCount: number | undefined;
  retentionHours: number | undefined;
  encryptionType: string | undefined;
  keyId: string | undefined;
  consumerCount: number | undefined;
  maxRecordSizeInKiB: number | undefined;
}

export type StreamRead = { found: true; stream: StreamDetails } | { found: false };

export interface StreamShard {
  id: string;
  startHashKey: string | undefined;
  endHashKey: string | undefined;
  parentId: string | undefined;
  closed: boolean;
}

export interface StudioTag {
  key: string;
  value: string;
}

/** The create form of S2 (`stream-form.ts`). */
export interface StreamForm {
  name: string;
  mode: 'PROVISIONED' | 'ON_DEMAND';
  shardCount: string;
  recordSize: string;
  tags: readonly StudioTag[];
}

export type CreateStreamResult =
  { kind: 'created' } | { kind: 'name-held' | 'shard-limit'; failure: { kind: string; code?: string; message?: string } };

export type RecordStart = { kind: 'oldest' } | { kind: 'new' } | { kind: 'time'; timestamp: Date };

export interface ShardRecord {
  sequenceNumber: string | undefined;
  partitionKey: string | undefined;
  arrival: Date | undefined;
  data: Uint8Array;
}

export interface RecordsPage {
  records: ShardRecord[];
  nextIterator: string | undefined;
  childShardIds: string[];
}

/** A consumer as Studio reads it (`consumer-api.ts`, issue 766). */
export interface ConsumerRow {
  name: string;
  arn: string;
  status: string | undefined;
  registeredAt: Date | undefined;
}

export type ConsumerRead = { found: true; consumer: ConsumerRow & { streamArn: string | undefined } } | { found: false };

export type RegisterResult =
  | { kind: 'registered'; consumer: ConsumerRow }
  | { kind: 'in-use'; failure: { kind: string; code?: string; message?: string } };

/** The request functions of Kinesis's screens and the functions of theirs that read an answer. */
export interface Api {
  // streams-api.ts, stream-api.ts
  listStreams(e: string, token: string | undefined, s: AbortSignal): Promise<TokenPage<StreamRow>>;
  readStream(e: string, name: string, s: AbortSignal): Promise<StreamRead>;
  deleteStream(e: string, name: string, withConsumers: boolean, s: AbortSignal): Promise<void>;
  listShards(e: string, name: string, token: string | undefined, s: AbortSignal): Promise<TokenPage<StreamShard>>;
  listStreamTags(e: string, name: string, s: AbortSignal): Promise<StudioTag[]>;
  // create-api.ts, stream-form.ts
  INITIAL_STREAM_FORM: StreamForm;
  createStreamInput(form: StreamForm): Record<string, unknown>;
  createStream(e: string, input: Record<string, unknown>, s: AbortSignal): Promise<CreateStreamResult>;
  // update-api.ts, stream-changes.ts
  increaseRetention(e: string, name: string, hours: number, s: AbortSignal): Promise<void>;
  decreaseRetention(e: string, name: string, hours: number, s: AbortSignal): Promise<void>;
  updateShardCount(e: string, name: string, count: number, s: AbortSignal): Promise<void>;
  updateStreamMode(e: string, arn: string, mode: 'PROVISIONED' | 'ON_DEMAND', s: AbortSignal): Promise<void>;
  addStreamTags(e: string, name: string, tags: Record<string, string>, s: AbortSignal): Promise<void>;
  removeStreamTags(e: string, name: string, keys: string[], s: AbortSignal): Promise<void>;
  shardCountRange(open: number): { min: number; max: number };
  // records-api.ts, record-data.ts
  startRead(e: string, name: string, shardId: string, start: RecordStart, s: AbortSignal): Promise<string>;
  readRecords(e: string, iterator: string, s: AbortSignal): Promise<RecordsPage>;
  putRecord(
    e: string,
    name: string,
    partitionKey: string,
    text: string,
    s: AbortSignal,
  ): Promise<{ shardId: string; sequenceNumber: string }>;
  recordData(bytes: Uint8Array): { kind: 'text' | 'base64'; value: string };
  // consumer-api.ts
  listConsumers(e: string, streamArn: string, token: string | undefined, s: AbortSignal): Promise<TokenPage<ConsumerRow>>;
  readConsumer(e: string, streamArn: string, name: string, s: AbortSignal): Promise<ConsumerRead>;
  registerConsumer(
    e: string,
    streamArn: string,
    name: string,
    tags: readonly StudioTag[],
    s: AbortSignal,
  ): Promise<RegisterResult>;
  deregisterConsumer(e: string, consumerArn: string, s: AbortSignal): Promise<void>;
  listConsumerTags(e: string, consumerArn: string, s: AbortSignal): Promise<StudioTag[]>;
  tagConsumer(e: string, consumerArn: string, tags: Record<string, string>, s: AbortSignal): Promise<void>;
  untagConsumer(e: string, consumerArn: string, keys: string[], s: AbortSignal): Promise<void>;
  // format.ts, stream-format.ts
  statusText(status: string | undefined): string;
  modeText(mode: string | undefined): string;
  isActive(status: string | undefined): boolean;
  isInBetween(status: string | undefined): boolean;
  isReady(status: string | undefined): boolean;
  isOnDemand(mode: string | undefined): boolean;
  encryptionDetails(type: string | undefined, key: string | undefined): { label: string; key: string | undefined };
  hasEmptyTagKey(tag: StudioTag): boolean;
}

const MODULES = [
  'streams-api',
  'stream-api',
  'create-api',
  'stream-form',
  'update-api',
  'stream-changes',
  'records-api',
  'record-data',
  'format',
  'stream-format',
  'consumer-api',
];

/** Studio's Kinesis modules, loaded and read as one. */
export async function kinesisApi(studio: StudioCode): Promise<Api> {
  const modules = await Promise.all(MODULES.map((name) => studio.load<object>(`${SOURCE}/${name}.ts`)));
  return Object.assign({}, ...modules) as Api;
}

/** The Given of a request check: on the run's emulator, under the check's own prefix. */
export function seeded(ctx: Ctx, tag: string): Given {
  return given(ctx, ctx.emulatorPort, `rq-${tag}`);
}

/** The time of a date as a number, for a comparison of two instants. */
export const time = (date: Date | undefined): number | undefined => date?.getTime();

/** A found consumer of a `readConsumer`; the check fails when it was not found. */
export function foundConsumer(read: ConsumerRead, name: string): ConsumerRow & { streamArn: string | undefined } {
  if (!read.found) throw new Error(`readConsumer of ${name}: not found`);
  return read.consumer;
}

/** The failure a request function threw (`RequestError.failure`); the check fails when it threw something else. */
export function failureOf(error: unknown): { kind: string; code?: string; message?: string } {
  const failure = (error as { failure?: unknown } | null)?.failure;
  if (typeof failure !== 'object' || failure === null || typeof (failure as { kind?: unknown }).kind !== 'string') {
    throw new Error(`the request function threw no request failure: ${String(error)}`);
  }
  return failure as { kind: string; code?: string; message?: string };
}

/** A found stream of a `readStream`; the check fails when it was not found. */
export function found(read: StreamRead, name: string): StreamDetails {
  if (!read.found) throw new Error(`readStream of ${name}: not found`);
  return read.stream;
}
