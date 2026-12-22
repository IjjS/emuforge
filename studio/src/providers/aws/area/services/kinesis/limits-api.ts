import { DescribeLimitsCommand } from '@aws-sdk/client-kinesis';

import { sendRequest } from '../../../../../lib/aws/request';
import { kinesisClient } from './client';

export const DESCRIBE_LIMITS = 'DescribeLimits';

interface Usage {
  used: number | undefined;
  limit: number | undefined;
}

export interface AccountUsage {
  shards: Usage;
  onDemandStreams: Usage;
  channels: Usage;
}

export async function describeLimits(endpoint: string, signal: AbortSignal): Promise<AccountUsage> {
  const answer = await sendRequest(
    DESCRIBE_LIMITS,
    (abortSignal) => kinesisClient(endpoint).send(new DescribeLimitsCommand({}), { abortSignal }),
    signal,
  );
  return {
    shards: { used: answer.OpenShardCount, limit: answer.ShardLimit },
    onDemandStreams: { used: answer.OnDemandStreamCount, limit: answer.OnDemandStreamCountLimit },
    channels: { used: answer.ChannelCount, limit: answer.ChannelCountLimit },
  };
}
