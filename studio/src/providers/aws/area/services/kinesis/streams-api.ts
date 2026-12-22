import {
  DeleteStreamCommand,
  DescribeStreamSummaryCommand,
  ListStreamsCommand,
  type StreamDescriptionSummary,
  type StreamSummary,
} from '@aws-sdk/client-kinesis';

import { RequestError, UNREADABLE_ANSWER, sendRequest, type RequestFailure } from '../../../../../lib/aws/request';
import type { TokenPage } from '../../components/use-token-listing';
import { kinesisClient } from './client';

export const OPERATIONS = {
  listStreams: 'ListStreams',
  describeStreamSummary: 'DescribeStreamSummary',
  deleteStream: 'DeleteStream',
} as const;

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
  shardLevelMetrics: string[] | undefined;
  warmThroughput?: { current: number | undefined; target: number | undefined };
}

export type StreamRead = { found: true; stream: StreamDetails } | { found: false };

export function isMissingKinesisResource(failure: RequestFailure): boolean {
  return failure.kind === 'other' && failure.code === 'ResourceNotFoundException';
}

function rowOf(summary: StreamSummary, name: string): StreamRow {
  return {
    name,
    arn: summary.StreamARN,
    status: summary.StreamStatus,
    mode: summary.StreamModeDetails?.StreamMode,
    createdAt: summary.StreamCreationTimestamp,
  };
}

export async function listStreams(
  endpoint: string,
  token: string | undefined,
  signal: AbortSignal,
): Promise<TokenPage<StreamRow>> {
  const command = new ListStreamsCommand({ Limit: 25, ...(token === undefined ? {} : { NextToken: token }) });
  const answer = await sendRequest(
    OPERATIONS.listStreams,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  const items = (answer.StreamSummaries ?? []).flatMap((summary) =>
    summary.StreamName === undefined ? [] : [rowOf(summary, summary.StreamName)],
  );
  return {
    items,
    ...(answer.HasMoreStreams && answer.NextToken !== undefined ? { next: answer.NextToken } : {}),
  };
}

function shardMetrics(entries: StreamDescriptionSummary['EnhancedMonitoring']): string[] | undefined {
  if (
    entries === undefined ||
    (entries.length > 0 && entries.every((entry) => entry.ShardLevelMetrics === undefined))
  ) {
    return undefined;
  }
  return entries.flatMap((entry) => entry.ShardLevelMetrics ?? []);
}

export async function readStream(endpoint: string, name: string, signal: AbortSignal): Promise<StreamRead> {
  const operation = OPERATIONS.describeStreamSummary;
  const command = new DescribeStreamSummaryCommand({ StreamName: name });
  const answer = await sendRequest(
    operation,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  ).catch((error: unknown) => {
    if (error instanceof RequestError && isMissingKinesisResource(error.failure)) {
      return undefined;
    }
    throw error;
  });
  if (answer === undefined) return { found: false };
  const summary = answer.StreamDescriptionSummary;
  if (summary === undefined) {
    throw new RequestError({
      kind: 'other',
      operation,
      code: UNREADABLE_ANSWER,
      message: 'No stream summary returned.',
    });
  }
  const warm = summary.WarmThroughput;
  return {
    found: true,
    stream: {
      ...rowOf(summary, summary.StreamName ?? name),
      openShardCount: summary.OpenShardCount,
      retentionHours: summary.RetentionPeriodHours,
      encryptionType: summary.EncryptionType,
      keyId: summary.KeyId,
      consumerCount: summary.ConsumerCount,
      maxRecordSizeInKiB: summary.MaxRecordSizeInKiB,
      shardLevelMetrics: shardMetrics(summary.EnhancedMonitoring),
      ...(warm === undefined ? {} : { warmThroughput: { current: warm.CurrentMiBps, target: warm.TargetMiBps } }),
    },
  };
}

export async function deleteStream(
  endpoint: string,
  name: string,
  withConsumers: boolean,
  signal: AbortSignal,
): Promise<void> {
  const command = new DeleteStreamCommand({
    StreamName: name,
    ...(withConsumers ? { EnforceConsumerDeletion: true } : {}),
  });
  await sendRequest(
    OPERATIONS.deleteStream,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
