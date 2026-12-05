import { expect, it } from 'vitest';

import { checkZoneTagRows, zoneTagChanges } from './zone-tags';

const tag = (key: string, value = '') => ({ key, value });
const existingEmptyKey = tag('', 'e');

it('accepts tag keys and values within the limits', () => {
  expect(checkZoneTagRows([], [tag('a'), tag('k'.repeat(128), 'v'.repeat(256))])).toEqual({
    errors: [undefined, undefined],
    valueErrors: [undefined, undefined],
    firstInvalid: undefined,
  });
});

it('reports missing, duplicate and overlong fields at their row indices', () => {
  expect(
    checkZoneTagRows([], [tag('a'), tag('', 'text'), tag('a'), tag('k'.repeat(129)), tag('b', 'v'.repeat(257))]),
  ).toEqual({
    errors: [undefined, 'Enter a key.', 'This key is already used.', 'A key can have up to 128 characters.', undefined],
    valueErrors: [undefined, undefined, undefined, undefined, 'A value can have up to 256 characters.'],
    firstInvalid: 1,
  });
});

it('retains an unchanged empty key and reports subsequent errors at their original indices', () => {
  expect(checkZoneTagRows([existingEmptyKey], [existingEmptyKey, tag('a', 'v'.repeat(257)), tag('a')])).toEqual({
    errors: [undefined, undefined, 'This key is already used.'],
    valueErrors: [undefined, 'A value can have up to 256 characters.', undefined],
    firstInvalid: 1,
  });
  expect(checkZoneTagRows([existingEmptyKey], [existingEmptyKey]).firstInvalid).toBeUndefined();
});

it.each(['different', ''])('refuses an empty key changed to %j', (value) => {
  expect(checkZoneTagRows([existingEmptyKey], [tag('', value)]).errors).toEqual(['Enter a key.']);
});

it('refuses an empty key with a value when it did not come from the emulator', () => {
  expect(checkZoneTagRows([], [existingEmptyKey]).errors).toEqual(['Enter a key.']);
});

it('adds new and changed tags, removes absent keys and treats a rename as one of each', () => {
  const original = [tag('stay'), tag('change'), tag('old'), tag('remove'), existingEmptyKey];
  const rows = [tag('stay'), tag('change', 'new value'), tag('renamed'), tag('new')];
  expect(zoneTagChanges(original, rows)).toEqual({
    addTags: [tag('change', 'new value'), tag('renamed'), tag('new')],
    removeKeys: ['old', 'remove', ''],
  });
  expect(zoneTagChanges(original, original)).toEqual({ addTags: [], removeKeys: [] });
});
