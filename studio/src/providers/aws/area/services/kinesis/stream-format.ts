import type { Tag } from '../../components/tags';

export function shardStatusText(closed: boolean): string {
  return closed ? 'Closed' : 'Open';
}

export function hashKeyRange(start: string | undefined, end: string | undefined): [string, string] {
  return [start ?? '-', end ?? '-'];
}

export function retentionText(hours: number | undefined): string {
  return hours === undefined ? '-' : `${hours} hours`;
}

export function recordSizeText(size: number | undefined): string {
  return size === undefined ? '-' : `${size} KiB`;
}

export function encryptionDetails(type: string | undefined, key: string | undefined) {
  return { label: type === 'NONE' ? 'None' : (type ?? '-'), key: type === 'KMS' ? key : undefined };
}

export function shardMetricsText(metrics: readonly string[] | undefined): string {
  return metrics === undefined ? '-' : metrics.join(', ') || 'None';
}

export function warmThroughputText(throughput: number | undefined): string {
  return throughput === undefined ? '-' : `${throughput} MiB/s`;
}

export function hasEmptyTagKey(tag: Tag): boolean {
  return tag.key === '';
}
