import { tagChanges, tagsToRecord, type Tag } from '../../components/tags';
import { hasEmptyTagKey } from './stream-format';

export function retentionChange(current: number, hours: number) {
  if (hours > current) return 'increaseRetention';
  if (hours < current) return 'decreaseRetention';
  return undefined;
}

function numberInRange(value: string, min: number, max: number): number | undefined {
  if (!/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return number >= min && number <= max ? number : undefined;
}

export function retentionHours(value: string): number | undefined {
  return numberInRange(value, 24, 8760);
}

export function shardCountRange(open: number) {
  return { min: Math.ceil(open / 2), max: open * 2 };
}

export function targetShardCount(value: string, open: number): number | undefined {
  const { min, max } = shardCountRange(open);
  return numberInRange(value, min, max);
}

export function streamTagChanges(before: readonly Tag[], after: readonly Tag[]) {
  return tagChanges(
    tagsToRecord(before.filter((tag) => !hasEmptyTagKey(tag))),
    tagsToRecord(after.filter((tag) => !hasEmptyTagKey(tag))),
  );
}
