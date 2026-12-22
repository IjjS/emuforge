import {
  DescribeAccountSettingsCommand,
  DisableEnhancedMonitoringCommand,
  EnableEnhancedMonitoringCommand,
  UpdateMaxRecordSizeCommand,
  UpdateStreamWarmThroughputCommand,
  type MetricsName,
} from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const SETTINGS_OPERATIONS = {
  recordSize: 'UpdateMaxRecordSize',
  enableMetrics: 'EnableEnhancedMonitoring',
  disableMetrics: 'DisableEnhancedMonitoring',
  accountSettings: 'DescribeAccountSettings',
  warmThroughput: 'UpdateStreamWarmThroughput',
} as const;

export type ShardMetric = Exclude<MetricsName, 'ALL'>;

export async function updateMaxRecordSize(endpoint: string, arn: string, size: number, signal: AbortSignal) {
  const command = new UpdateMaxRecordSizeCommand({ StreamARN: arn, MaxRecordSizeInKiB: size });
  await sendRequest(
    SETTINGS_OPERATIONS.recordSize,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function enableShardMetrics(endpoint: string, arn: string, metrics: ShardMetric[], signal: AbortSignal) {
  const command = new EnableEnhancedMonitoringCommand({ StreamARN: arn, ShardLevelMetrics: metrics });
  await sendRequest(
    SETTINGS_OPERATIONS.enableMetrics,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function disableShardMetrics(endpoint: string, arn: string, metrics: ShardMetric[], signal: AbortSignal) {
  const command = new DisableEnhancedMonitoringCommand({ StreamARN: arn, ShardLevelMetrics: metrics });
  await sendRequest(
    SETTINGS_OPERATIONS.disableMetrics,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}

export async function readAccountSettings(endpoint: string, signal: AbortSignal) {
  const command = new DescribeAccountSettingsCommand({});
  const answer = await sendRequest(
    SETTINGS_OPERATIONS.accountSettings,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
  return { commitmentStatus: answer.MinimumThroughputBillingCommitment?.Status };
}

export function allowsWarmThroughput(status: string | undefined): boolean {
  return status === 'ENABLED' || status === 'ENABLED_UNTIL_EARLIEST_ALLOWED_END';
}

export async function updateWarmThroughput(endpoint: string, arn: string, target: number, signal: AbortSignal) {
  const command = new UpdateStreamWarmThroughputCommand({ StreamARN: arn, WarmThroughputMiBps: target });
  await sendRequest(
    SETTINGS_OPERATIONS.warmThroughput,
    (abortSignal) => kinesisClient(endpoint).send(command, { abortSignal }),
    signal,
  );
}
