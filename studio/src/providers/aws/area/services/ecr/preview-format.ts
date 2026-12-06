import type { PreviewAction, PreviewStatus, PreviewStorageClass, PreviewSummary } from './preview-api';

const STATUS_WORDS = { IN_PROGRESS: 'In progress', COMPLETE: 'Complete', EXPIRED: 'Expired', FAILED: 'Failed' };
const ACTION_WORDS = { EXPIRE: 'Expire', TRANSITION: 'Transition to archive' };
const STORAGE_CLASS_WORDS = { STANDARD: 'Standard', ARCHIVE: 'Archive' };

export function previewStatusText(status: PreviewStatus): string {
  return status.kind === 'known' ? STATUS_WORDS[status.value] : (status.value ?? '-');
}

export function previewActionText(action: PreviewAction): string {
  if (action.kind === 'known') return ACTION_WORDS[action.value];
  const type = action.value?.type ?? '-';
  const target = action.value?.targetStorageClass;
  return target === undefined ? type : `${type} ${target}`;
}

export function previewStorageClassText(storageClass: PreviewStorageClass): string {
  return storageClass.kind === 'known' ? STORAGE_CLASS_WORDS[storageClass.value] : (storageClass.value ?? '-');
}

export function previewSummaryLines(summary: PreviewSummary): string[] {
  return [
    ...(summary.expiringImageTotalCount === undefined
      ? []
      : [`Images that would expire: ${String(summary.expiringImageTotalCount)}`]),
    ...summary.transitioningImageTotalCounts.map(
      ({ targetStorageClass, imageTotalCount }) =>
        `Images that would move to ${previewStorageClassText(targetStorageClass)}: ${imageTotalCount ?? '-'}`,
    ),
  ];
}
