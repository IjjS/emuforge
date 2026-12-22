import { isActive } from './format';
import type { StreamDetails } from './streams-api';

export function settingsUnavailableReason(stream: StreamDetails | undefined): string | undefined {
  if (!isActive(stream?.status)) return 'Available once the stream is active.';
  if (!stream?.arn) return 'The stream ARN is unavailable.';
}
