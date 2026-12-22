import {
  GetRecordsCommand,
  GetShardIteratorCommand,
  KinesisClient,
  PutRecordCommand,
  PutRecordsCommand,
} from '@aws-sdk/client-kinesis';

import { createAwsClient } from '../../../../../lib/aws/client-factory';
import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';
import { recordInputFields, type RecordInput } from './record-input';

export const RECORD_OPERATIONS = {
  startRead: 'GetShardIterator',
  readRecords: 'GetRecords',
  putRecord: 'PutRecord',
  putRecords: 'PutRecords',
} as const;

export type RecordStart =
  | { kind: 'oldest' }
  | { kind: 'new' }
  | { kind: 'time'; timestamp: Date }
  | { kind: 'at-sequence' | 'after-sequence'; sequenceNumber: string };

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

export interface PutRecordResult {
  shardId: string;
  sequenceNumber: string;
}

export interface PutBatchEntry {
  record: number;
  shardId?: string | undefined;
  sequenceNumber?: string | undefined;
  errorCode?: string | undefined;
  errorMessage?: string | undefined;
}

export interface PutBatchResult {
  failedCount: number | undefined;
  entries: PutBatchEntry[];
}

export function isMissingPutResult({ shardId, sequenceNumber, errorCode, errorMessage }: PutBatchEntry): boolean {
  return !shardId && !sequenceNumber && !errorCode && !errorMessage;
}

function unreadableAnswer(operation: string, message: string): RequestError {
  return new RequestError({ kind: 'other', operation, code: UNREADABLE_ANSWER, message });
}

export async function startRead(
  endpoint: string,
  name: string,
  shardId: string,
  start: RecordStart,
  signal: AbortSignal,
): Promise<string> {
  const operation = RECORD_OPERATIONS.startRead;
  const types = {
    oldest: 'TRIM_HORIZON',
    new: 'LATEST',
    time: 'AT_TIMESTAMP',
    'at-sequence': 'AT_SEQUENCE_NUMBER',
    'after-sequence': 'AFTER_SEQUENCE_NUMBER',
  } as const;
  const command = new GetShardIteratorCommand({
    StreamName: name,
    ShardId: shardId,
    ShardIteratorType: types[start.kind],
    ...(start.kind === 'time' ? { Timestamp: start.timestamp } : {}),
    ...('sequenceNumber' in start ? { StartingSequenceNumber: start.sequenceNumber } : {}),
  });
  const answer = await sendRequest(
    operation,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (!answer.ShardIterator) throw unreadableAnswer(operation, 'No shard iterator returned.');
  return answer.ShardIterator;
}

export async function readRecords(endpoint: string, iterator: string, signal: AbortSignal): Promise<RecordsPage> {
  const command = new GetRecordsCommand({ ShardIterator: iterator, Limit: 25 });
  const answer = await sendRequest(
    RECORD_OPERATIONS.readRecords,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return {
    records: (answer.Records ?? []).map((record) => ({
      sequenceNumber: record.SequenceNumber,
      partitionKey: record.PartitionKey,
      arrival: record.ApproximateArrivalTimestamp,
      data: record.Data ?? new Uint8Array(),
    })),
    nextIterator: answer.NextShardIterator,
    childShardIds: (answer.ChildShards ?? []).flatMap(({ ShardId }) => (ShardId === undefined ? [] : [ShardId])),
  };
}

export async function putRecord(
  endpoint: string,
  name: string,
  partitionKey: string,
  text: string,
  signal: AbortSignal,
  explicitHashKey?: string,
): Promise<PutRecordResult> {
  const operation = RECORD_OPERATIONS.putRecord;
  const command = new PutRecordCommand({
    StreamName: name,
    ...recordInputFields(partitionKey, text, explicitHashKey),
  });
  const answer = await sendRequest(
    operation,
    (abortSignal) => createAwsClient(KinesisClient, { endpoint }, { maxAttempts: 1 }).send(command, { abortSignal }),
    signal,
  );
  if (answer.ShardId === undefined || answer.SequenceNumber === undefined) {
    throw unreadableAnswer(operation, 'No shard ID or sequence number returned.');
  }
  return { shardId: answer.ShardId, sequenceNumber: answer.SequenceNumber };
}

export async function putRecords(
  endpoint: string,
  name: string,
  records: RecordInput[],
  signal: AbortSignal,
): Promise<PutBatchResult> {
  const command = new PutRecordsCommand({
    StreamName: name,
    Records: records.map(({ partitionKey, data, explicitHashKey }) =>
      recordInputFields(partitionKey, data, explicitHashKey),
    ),
  });
  const answer = await sendRequest(
    RECORD_OPERATIONS.putRecords,
    (abortSignal) => createAwsClient(KinesisClient, { endpoint }, { maxAttempts: 1 }).send(command, { abortSignal }),
    signal,
  );
  return {
    failedCount: answer.FailedRecordCount,
    entries: records.map((_, index) => {
      const entry = answer.Records?.[index];
      return {
        record: index + 1,
        shardId: entry?.ShardId,
        sequenceNumber: entry?.SequenceNumber,
        errorCode: entry?.ErrorCode,
        errorMessage: entry?.ErrorMessage,
      };
    }),
  };
}
