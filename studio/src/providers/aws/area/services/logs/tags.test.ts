import { expect, it } from 'vitest';

import { checkLogGroupTags, MAX_TAGS, tagChanges } from './tags';

it.each([
  { row: { key: '', value: '' }, error: 'Enter a key.' },
  { row: { key: 'a'.repeat(129), value: '' }, error: 'A key can have up to 128 characters.' },
  { row: { key: 'aws:team', value: '' }, error: 'A key cannot begin with “aws:”.' },
])('refuses the row $row.key.length-character key $row.key with its message', ({ row, error }) => {
  const check = checkLogGroupTags([row]);
  expect(check.errors).toEqual([error]);
  expect(check.firstInvalid).toBe(0);
  expect(check.tags).toEqual([]);
});

it('refuses a value of 257 characters and takes one of 256', () => {
  const refused = checkLogGroupTags([{ key: 'team', value: 'a'.repeat(257) }]);
  expect(refused.valueErrors).toEqual(['A value can have up to 256 characters.']);
  expect(refused.tags).toEqual([]);
  expect(checkLogGroupTags([{ key: 'team', value: 'a'.repeat(256) }]).firstInvalid).toBeUndefined();
});

it('refuses a key used twice at the second row, whatever the values', () => {
  const check = checkLogGroupTags([
    { key: 'team', value: '' },
    { key: 'team', value: 'core' },
  ]);
  expect(check.errors).toEqual([undefined, 'This key is already used.']);
  expect(check.firstInvalid).toBe(1);
});

it('keeps a tag with an empty value and counts 50 tags as the most', () => {
  expect(MAX_TAGS).toBe(50);
  const rows = Array.from({ length: 50 }, (_, index) => ({ key: `tag-${index.toString()}`, value: '' }));
  const check = checkLogGroupTags(rows);
  expect(check.firstInvalid).toBeUndefined();
  expect(check.tags).toEqual(rows);
});

it('removes missing keys and puts only new or changed values', () => {
  expect(
    tagChanges({ removed: 'old', changed: 'old', same: 'keep' }, { changed: 'new', same: 'keep', added: '' }),
  ).toEqual({ remove: ['removed'], put: { changed: 'new', added: '' } });
});
