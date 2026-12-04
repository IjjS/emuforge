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
