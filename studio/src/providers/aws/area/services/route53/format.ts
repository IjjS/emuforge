export function typeText(isPrivate: boolean): string {
  return isPrivate ? 'Private' : 'Public';
}

export function commentText(comment: string | undefined): string {
  return comment || '-';
}

export function recordCountText(recordCount: number | undefined): string {
  return recordCount === undefined ? '-' : String(recordCount);
}
