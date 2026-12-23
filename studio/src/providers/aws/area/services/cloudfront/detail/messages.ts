import type { DistributionConfig } from '@aws-sdk/client-cloudfront';

export const MANAGE_WITH_API = 'Manage this configuration with the CloudFront API.';
export const VERSION_CHANGED = 'The distribution changed. Reload it before saving or deleting.';

export function distributionModeReason(
  config: Pick<DistributionConfig, 'ConnectionMode' | 'Staging'> | undefined,
): string | undefined {
  const reasons = [];
  if (config?.Staging === true) reasons.push('This is a staging distribution.');
  const mode = config?.ConnectionMode;
  if (mode === 'tenant-only') reasons.push('This distribution is tenant-only.');
  else if (mode !== undefined && mode !== 'direct') reasons.push(`Connection mode: ${mode}.`);
  return reasons.length > 0 ? reasons.join(' ') : undefined;
}
