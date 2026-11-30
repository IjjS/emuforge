import { expect, it } from 'vitest';

import { checkTagRows } from './tag-rows';

it('has no errors or tags with no rows', () => {
  expect(checkTagRows([])).toEqual({ errors: [], valueErrors: [], firstInvalid: undefined, tags: [] });
});

it('requires a key when the row has a value', () => {
  expect(checkTagRows([{ key: '', value: 'test' }])).toEqual({
    errors: ['Enter a key.'],
    valueErrors: [undefined],
    firstInvalid: 0,
    tags: [],
  });
});

it('marks only the later use of a key', () => {
  const first = { key: 'env', value: 'dev' };
  expect(checkTagRows([first, { key: 'env', value: 'prod' }])).toEqual({
    errors: [undefined, 'This key is already used.'],
    valueErrors: [undefined, undefined],
    firstInvalid: 1,
    tags: [first],
  });
});

it('drops a row with both fields empty', () => {
  expect(checkTagRows([{ key: '', value: '' }])).toEqual({
    errors: [undefined],
    valueErrors: [undefined],
    firstInvalid: undefined,
    tags: [],
  });
});

it('counts a reserved first key when checking for duplicates', () => {
  expect(checkTagRows([{ key: 'Name', value: 'app' }], 'Name')).toEqual({
    errors: ['This key is already used.'],
    valueErrors: [undefined],
    firstInvalid: 0,
    tags: [],
  });
});

it('keeps tag order and empty values', () => {
  const rows = [
    { key: 'team', value: '' },
    { key: 'env', value: 'dev' },
  ];
  expect(checkTagRows(rows)).toEqual({
    errors: [undefined, undefined],
    valueErrors: [undefined, undefined],
    firstInvalid: undefined,
    tags: rows,
  });
});

it('refuses a key beginning "aws:" only with that check on, as S3 does', () => {
  expect(checkTagRows([{ key: 'aws:x', value: '' }], undefined, { awsPrefix: true })).toMatchObject({
    errors: ['A key cannot begin with “aws:”.'],
    firstInvalid: 0,
    tags: [],
  });
  expect(checkTagRows([{ key: 'AWS:x', value: '' }], undefined, { awsPrefix: true })).toMatchObject({
    errors: [undefined],
    tags: [{ key: 'AWS:x', value: '' }],
  });
});

it('with every option off, keeps "aws:x", drops a blank row and keeps a key of 129 and a value of 257 characters', () => {
  const check = checkTagRows([
    { key: 'aws:x', value: '' },
    { key: '', value: '' },
    { key: 'k'.repeat(129), value: '' },
    { key: 'big', value: 'v'.repeat(257) },
  ]);
  expect(check.errors).toEqual([undefined, undefined, undefined, undefined]);
  expect(check.valueErrors).toEqual([undefined, undefined, undefined, undefined]);
  expect(check.tags.map(({ key }) => key)).toEqual(['aws:x', 'k'.repeat(129), 'big']);
  expect(check.firstInvalid).toBeUndefined();
});

it('with the blank-row option on, refuses a row with both fields empty with "Enter a key."', () => {
  expect(checkTagRows([{ key: '', value: '' }], undefined, { blankRows: true })).toMatchObject({
    errors: ['Enter a key.'],
    firstInvalid: 0,
    tags: [],
  });
});

it('with the length options on, refuses a key over 128 characters and a value over 256 at its own field', () => {
  const at = (length: number) => 'k'.repeat(length);
  expect(checkTagRows([{ key: at(129), value: '' }], undefined, { lengths: true })).toMatchObject({
    errors: ['A key can have up to 128 characters.'],
    firstInvalid: 0,
  });
  expect(checkTagRows([{ key: at(128), value: '' }], undefined, { lengths: true })).toMatchObject({
    errors: [undefined],
    tags: [{ key: at(128), value: '' }],
  });
  expect(checkTagRows([{ key: 'big', value: 'v'.repeat(257) }], undefined, { lengths: true })).toEqual({
    errors: [undefined],
    valueErrors: ['A value can have up to 256 characters.'],
    firstInvalid: 0,
    tags: [],
  });
  expect(checkTagRows([{ key: 'big', value: 'v'.repeat(256) }], undefined, { lengths: true })).toMatchObject({
    valueErrors: [undefined],
    tags: [{ key: 'big', value: 'v'.repeat(256) }],
  });
});

it('with every option on, gives the length message alone to a key of 129 characters that begins "aws:" and is used twice', () => {
  const key = `aws:${'a'.repeat(125)}`;
  const check = checkTagRows(
    [
      { key, value: '' },
      { key, value: '' },
    ],
    undefined,
    {
      awsPrefix: true,
      blankRows: true,
      lengths: true,
    },
  );
  expect(check.errors).toEqual(['A key can have up to 128 characters.', 'A key can have up to 128 characters.']);
  expect(check.tags).toEqual([]);
});
