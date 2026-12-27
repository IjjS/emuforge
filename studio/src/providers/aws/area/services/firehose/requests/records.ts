import { PutRecordBatchCommand, PutRecordCommand, type PutRecordBatchResponseEntry } from '@aws-sdk/client-firehose';

import { OPERATIONS, sendRecordsOnce } from './client';

/** What the emulator answered for one record. It accepts a record before it delivers it. */
export type RecordOutcome =
  | { kind: 'accepted'; recordId: string }
  | { kind: 'failed'; code: string | undefined; message: string | undefined }
  /** The answer holds neither an ID nor an error for this record. */
  | { kind: 'unreported' };

export interface PutRecordResult {
  outcome: RecordOutcome;
  /** As returned, `undefined` when the emulator said nothing about encryption. */
  encrypted: boolean | undefined;
}

export interface PutRecordBatchResult {
  /** One outcome per record sent, in the order sent. */
  outcomes: RecordOutcome[];
  failedCount: number | undefined;
  encrypted: boolean | undefined;
}

/**
 * The record's exact UTF-8 bytes: nothing trimmed and no line break added. They are this realm's `Uint8Array`, the
 * only one the SDK sends as a blob.
 */
export function recordBytes(text: string): Uint8Array {
  return Uint8Array.from(new TextEncoder().encode(text));
}

function outcomeOf(entry: PutRecordBatchResponseEntry | undefined): RecordOutcome {
  if (entry?.ErrorCode !== undefined || entry?.ErrorMessage !== undefined) {
    return { kind: 'failed', code: entry.ErrorCode, message: entry.ErrorMessage };
  }
  return entry?.RecordId === undefined ? { kind: 'unreported' } : { kind: 'accepted', recordId: entry.RecordId };
}

export async function putRecord(
  endpoint: string,
  name: string,
  record: string,
  signal: AbortSignal,
): Promise<PutRecordResult> {
  const command = new PutRecordCommand({ DeliveryStreamName: name, Record: { Data: recordBytes(record) } });
  const answer = await sendRecordsOnce(
    endpoint,
    OPERATIONS.putRecord,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return { outcome: outcomeOf({ RecordId: answer.RecordId }), encrypted: answer.Encrypted };
}

/** Send the records in order. A record that failed is reported and never sent again. */
export async function putRecordBatch(
  endpoint: string,
  name: string,
  records: readonly string[],
  signal: AbortSignal,
): Promise<PutRecordBatchResult> {
  const command = new PutRecordBatchCommand({
    DeliveryStreamName: name,
    Records: records.map((record) => ({ Data: recordBytes(record) })),
  });
  const answer = await sendRecordsOnce(
    endpoint,
    OPERATIONS.putRecordBatch,
    (client, abortSignal) => client.send(command, { abortSignal }),
    signal,
  );
  return {
    outcomes: records.map((_, at) => outcomeOf(answer.RequestResponses?.[at])),
    failedCount: answer.FailedPutCount,
    encrypted: answer.Encrypted,
  };
}
