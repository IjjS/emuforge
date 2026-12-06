import { expect, it } from 'vitest';

import { commentText, recordCountText, typeText } from './format';

it.each([
  [true, 'Private'],
  [false, 'Public'],
] as const)('names the zone type with PrivateZone %s', (value, text) => {
  expect(typeText(value)).toBe(text);
});

it.each([
  ['A comment', 'A comment'],
  [undefined, '-'],
  ['', '-'],
])('shows the comment %s', (value, text) => {
  expect(commentText(value)).toBe(text);
});

it.each([
  [42, '42'],
  [0, '0'],
  [undefined, '-'],
] as const)('shows the record count %s', (value, text) => {
  expect(recordCountText(value)).toBe(text);
});
