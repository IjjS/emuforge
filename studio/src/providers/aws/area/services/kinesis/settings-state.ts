import { isActive, isOnDemand } from './format';
import type { StreamDetails } from './streams-api';

export function settingsUnavailableReason(stream: StreamDetails | undefined): string | undefined {
  if (!isActive(stream?.status)) return 'Available once the stream is active.';
  if (!stream?.arn) return 'The stream ARN is unavailable.';
}

export const SETTING_ACTIONS = {
  recordSize: 'Edit largest record size',
  metrics: 'Edit shard-level metrics',
  warm: 'Edit warm throughput',
} as const;

export type StreamSetting = keyof typeof SETTING_ACTIONS;

export function settingUnavailableReason(
  setting: StreamSetting,
  stream: StreamDetails | undefined,
): string | undefined {
  if (setting === 'warm' && stream?.mode === 'PROVISIONED') return 'Warm throughput requires on-demand mode.';
  const unavailable = settingsUnavailableReason(stream);
  if (unavailable !== undefined || stream === undefined) return unavailable;

  switch (setting) {
    case 'recordSize':
      if (stream.maxRecordSizeInKiB === undefined) return 'Largest record size is unavailable.';
      break;
    case 'metrics':
      if (stream.shardLevelMetrics === undefined) return 'Shard-level metrics are unavailable.';
      break;
    case 'warm':
      if (!isOnDemand(stream.mode)) return 'Capacity mode is unavailable.';
      if (stream.warmThroughput?.target === undefined) return 'Target throughput is unavailable.';
      break;
  }
}
