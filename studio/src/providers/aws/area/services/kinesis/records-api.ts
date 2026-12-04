import { GetRecordsCommand, GetShardIteratorCommand, PutRecordCommand } from '@aws-sdk/client-kinesis';

import { RequestError, sendRequest, UNREADABLE_ANSWER } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const RECORD_OPERATIONS = {
  startRead: 'GetShardIterator',
  readRecords: 'GetRecords',
  putRecord: 'PutRecord',
} as const;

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

export interface PutRecordResult {
  shardId: string;
  sequenceNumber: string;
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
  const types = { oldest: 'TRIM_HORIZON', new: 'LATEST', time: 'AT_TIMESTAMP' } as const;
  const command = new GetShardIteratorCommand({
    StreamName: name,
    ShardId: shardId,
    ShardIteratorType: types[start.kind],
    ...(start.kind === 'time' ? { Timestamp: start.timestamp } : {}),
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
): Promise<PutRecordResult> {
  const operation = RECORD_OPERATIONS.putRecord;
  const command = new PutRecordCommand({
    StreamName: name,
    PartitionKey: partitionKey,
    Data: new TextEncoder().encode(text),
  });
  const answer = await sendRequest(
    operation,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  if (answer.ShardId === undefined || answer.SequenceNumber === undefined) {
    throw unreadableAnswer(operation, 'No shard ID or sequence number returned.');
  }
  return { shardId: answer.ShardId, sequenceNumber: answer.SequenceNumber };
}
