import { expect, it } from 'vitest';

import { imageSizeText, imageStatusText, imageTagsText } from './image-format';

it.each([
  ['ACTIVE', 'Active'],
  ['ARCHIVED', 'Archived'],
  ['ACTIVATING', 'Activating'],
  ['OTHER', 'OTHER'],
  [undefined, '-'],
])('formats image status %s', (status, expected) => {
  expect(imageStatusText(status)).toBe(expected);
});

it.each([
  [0, '0 B'],
  [999, '999 B'],
  [1000, '1 KB'],
  [1500, '1.5 KB'],
  [1_000_000, '1 MB'],
  [2_500_000_000, '2.5 GB'],
  [undefined, '-'],
])('formats image size %s', (bytes, expected) => {
  expect(imageSizeText(bytes)).toBe(expected);
});

it('shows the untagged label or the tags in their original order', () => {
  expect(imageTagsText([])).toEqual(['Untagged']);
  expect(imageTagsText(['z', 'a', 'Bad Tag!'])).toEqual(['z', 'a', 'Bad Tag!']);
});
