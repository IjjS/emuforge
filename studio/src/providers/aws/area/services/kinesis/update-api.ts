import {
  AddTagsToStreamCommand,
  DecreaseStreamRetentionPeriodCommand,
  IncreaseStreamRetentionPeriodCommand,
  RemoveTagsFromStreamCommand,
  UpdateShardCountCommand,
  UpdateStreamModeCommand,
  type StreamMode,
} from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const UPDATE_OPERATIONS = {
  increaseRetention: 'IncreaseStreamRetentionPeriod',
  decreaseRetention: 'DecreaseStreamRetentionPeriod',
  updateShardCount: 'UpdateShardCount',
  updateStreamMode: 'UpdateStreamMode',
  addStreamTags: 'AddTagsToStream',
  removeStreamTags: 'RemoveTagsFromStream',
} as const;

export async function increaseRetention(endpoint: string, name: string, hours: number, signal: AbortSignal) {
  const command = new IncreaseStreamRetentionPeriodCommand({ StreamName: name, RetentionPeriodHours: hours });
  await sendRequest(
    UPDATE_OPERATIONS.increaseRetention,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function decreaseRetention(endpoint: string, name: string, hours: number, signal: AbortSignal) {
  const command = new DecreaseStreamRetentionPeriodCommand({ StreamName: name, RetentionPeriodHours: hours });
  await sendRequest(
    UPDATE_OPERATIONS.decreaseRetention,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function updateShardCount(endpoint: string, name: string, count: number, signal: AbortSignal) {
  const command = new UpdateShardCountCommand({
    StreamName: name,
    TargetShardCount: count,
    ScalingType: 'UNIFORM_SCALING',
  });
  await sendRequest(
    UPDATE_OPERATIONS.updateShardCount,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function updateStreamMode(endpoint: string, arn: string, mode: StreamMode, signal: AbortSignal) {
  const command = new UpdateStreamModeCommand({ StreamARN: arn, StreamModeDetails: { StreamMode: mode } });
  await sendRequest(
    UPDATE_OPERATIONS.updateStreamMode,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function addStreamTags(endpoint: string, name: string, tags: Record<string, string>, signal: AbortSignal) {
  const command = new AddTagsToStreamCommand({ StreamName: name, Tags: tags });
  await sendRequest(
    UPDATE_OPERATIONS.addStreamTags,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function removeStreamTags(endpoint: string, name: string, keys: string[], signal: AbortSignal) {
  const command = new RemoveTagsFromStreamCommand({ StreamName: name, TagKeys: keys });
  await sendRequest(
    UPDATE_OPERATIONS.removeStreamTags,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
