import { expect, it } from 'vitest';

import { retentionChange, retentionHours, shardCountRange, streamTagChanges, targetShardCount } from './stream-changes';

it.each([
  [24, 48, 'increaseRetention'],
  [48, 24, 'decreaseRetention'],
  [24, 24, undefined],
])('chooses the retention change from %s to %s', (current, hours, expected) => {
  expect(retentionChange(current, hours)).toBe(expected);
});

it.each(['23', '8761', '24.5', '', 'abc'])('rejects %j as retention hours', (value) => {
  expect(retentionHours(value)).toBeUndefined();
});

it.each([24, 8760])('accepts %s retention hours', (hours) => {
  expect(retentionHours(String(hours))).toBe(hours);
});

it.each([
  [1, 1, 2],
  [3, 2, 6],
  [4, 2, 8],
  [5, 3, 10],
  [7, 4, 14],
])('uses the emulator range for %s open shards', (open, min, max) => {
  expect(shardCountRange(open)).toEqual({ min, max });
});

it.each(['1', '7', '2.5', ''])('rejects %j as a target from three open shards', (value) => {
  expect(targetShardCount(value, 3)).toBeUndefined();
});

it.each([2, 6, 3])('accepts %s as a target from three open shards', (count) => {
  expect(targetShardCount(String(count), 3)).toBe(count);
});

const keep = { key: 'keep', value: '1' };
const original = { key: 'change', value: 'old' };
const changed = { key: 'change', value: 'new' };
const drop = { key: 'drop', value: 'x' };
const added = { key: 'added', value: 'y' };
const empty = { key: '', value: 'outside' };

it('removes absent keys and writes only new or changed tags', () => {
  expect(streamTagChanges([keep, original, drop], [keep, changed, added])).toEqual({
    remove: ['drop'],
    put: { change: 'new', added: 'y' },
  });
});

it('has no writes for identical rows', () => {
  expect(streamTagChanges([keep, original], [keep, original])).toEqual({ remove: [], put: {} });
});

it('sends only a removal for a removed row', () => {
  expect(streamTagChanges([keep, drop], [keep])).toEqual({ remove: ['drop'], put: {} });
});

it('replaces a changed value without removing its key', () => {
  expect(streamTagChanges([original], [changed])).toEqual({ remove: [], put: { change: 'new' } });
});

it('never adds, removes or changes an empty key', () => {
  expect(streamTagChanges([empty, keep], [keep])).toEqual({ remove: [], put: {} });
  expect(streamTagChanges([empty], [{ ...empty, value: 'edited' }])).toEqual({ remove: [], put: {} });
  expect(streamTagChanges([], [empty])).toEqual({ remove: [], put: {} });
});
