import type { Classified } from './classify';
import type { ImageStatus } from './image-api';
import type { ImageTaskStatus } from './image-status-api';
import type { ScanStatus, Severity } from './scan-api';

const STATUSES = new Map([
  ['ACTIVE', 'Active'],
  ['ARCHIVED', 'Archived'],
  ['ACTIVATING', 'Activating'],
]);

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
const sizeNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false });

export function imageStatusText(status: string | undefined): string {
  return status === undefined ? '-' : (STATUSES.get(status) ?? status);
}

export function imageSizeText(bytes: number | undefined): string {
  if (bytes === undefined) return '-';
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1000 && unitIndex < SIZE_UNITS.length - 1) {
    size /= 1000;
    unitIndex += 1;
  }
  return `${sizeNumber.format(size)} ${SIZE_UNITS[unitIndex]}`;
}

export function imageTagsText(tags: readonly string[]): readonly string[] {
  return tags.length === 0 ? ['Untagged'] : tags;
}

function classifiedText<T extends string>(status: Classified<T, string | undefined>, words: Record<T, string>) {
  return status.kind === 'known' ? words[status.value] : (status.value ?? '-');
}

const SCAN_STATUS_TEXT = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In progress',
  COMPLETE: 'Complete',
  FAILED: 'Failed',
  UNSUPPORTED_IMAGE: 'Unsupported image',
  ACTIVE: 'Active',
  SCAN_ELIGIBILITY_EXPIRED: 'Scan eligibility expired',
  FINDINGS_UNAVAILABLE: 'Findings unavailable',
  LIMIT_EXCEEDED: 'Limit exceeded',
  IMAGE_ARCHIVED: 'Image archived',
};

const SEVERITY_TEXT = {
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  INFORMATIONAL: 'Informational',
  UNDEFINED: 'Undefined',
};

const TASK_STATUS_TEXT = { IN_PROGRESS: 'In progress', COMPLETE: 'Complete', FAILED: 'Failed' };

export function scanStatusText(status: ScanStatus): string {
  return classifiedText(status, SCAN_STATUS_TEXT);
}

export function severityText(severity: Severity): string {
  return classifiedText(severity, SEVERITY_TEXT);
}

export function signingStatusText(status: ImageTaskStatus): string {
  return classifiedText(status, TASK_STATUS_TEXT);
}

export function replicationStatusText(status: ImageTaskStatus): string {
  return classifiedText(status, TASK_STATUS_TEXT);
}

export function referrerStatusText(status: ImageStatus): string {
  return status.kind === 'known' ? imageStatusText(status.value) : (status.value ?? '-');
}
