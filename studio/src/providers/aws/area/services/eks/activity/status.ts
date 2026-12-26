import type { InsightsRefreshStatus, InsightStatusValue, UpdateStatus } from '@aws-sdk/client-eks';
import type { StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';

// How a returned status is drawn. A status not listed here keeps its text and is drawn as neutral.

type StatusType = StatusIndicatorProps.Type;

const UPDATE: Readonly<Record<UpdateStatus, StatusType>> = {
  InProgress: 'in-progress',
  Successful: 'success',
  Failed: 'error',
  Cancelled: 'stopped',
};

const INSIGHT: Readonly<Record<InsightStatusValue, StatusType>> = {
  PASSING: 'success',
  WARNING: 'warning',
  ERROR: 'error',
  UNKNOWN: 'info',
};

const REFRESH: Readonly<Record<InsightsRefreshStatus, StatusType>> = {
  IN_PROGRESS: 'in-progress',
  COMPLETED: 'success',
  FAILED: 'error',
};

export function updateStatusType(status: UpdateStatus): StatusType {
  return UPDATE[status] ?? 'info';
}

export function insightStatusType(status: InsightStatusValue): StatusType {
  return INSIGHT[status] ?? 'info';
}

export function refreshStatusType(status: InsightsRefreshStatus): StatusType {
  return REFRESH[status] ?? 'info';
}
