import { expect, it } from 'vitest';

import { previewActionText, previewStatusText, previewStorageClassText, previewSummaryLines } from './preview-format';

it.each([
  ['IN_PROGRESS', 'In progress'],
  ['COMPLETE', 'Complete'],
  ['EXPIRED', 'Expired'],
  ['FAILED', 'Failed'],
] as const)('formats the status %s', (value, text) => {
  expect(previewStatusText({ kind: 'known', value })).toBe(text);
});

it('keeps the given status', () => {
  expect(previewStatusText({ kind: 'given', value: 'PAUSED' })).toBe('PAUSED');
});

it('formats known actions and keeps the given type and class', () => {
  expect(previewActionText({ kind: 'known', value: 'EXPIRE' })).toBe('Expire');
  expect(previewActionText({ kind: 'known', value: 'TRANSITION' })).toBe('Transition to archive');
  expect(previewActionText({ kind: 'given', value: { type: 'DELETE' } })).toBe('DELETE');
  expect(
    previewActionText({
      kind: 'given',
      value: { type: 'TRANSITION', targetStorageClass: 'OTHER' },
    }),
  ).toBe('TRANSITION OTHER');
});

it('formats known storage classes and keeps the given class', () => {
  expect(previewStorageClassText({ kind: 'known', value: 'STANDARD' })).toBe('Standard');
  expect(previewStorageClassText({ kind: 'known', value: 'ARCHIVE' })).toBe('Archive');
  expect(previewStorageClassText({ kind: 'given', value: 'GLACIER' })).toBe('GLACIER');
});

it('reports expiry and each transition count with its storage class', () => {
  expect(
    previewSummaryLines({
      expiringImageTotalCount: 2,
      transitioningImageTotalCounts: [
        { targetStorageClass: { kind: 'known', value: 'ARCHIVE' }, imageTotalCount: 2 },
        { targetStorageClass: { kind: 'given', value: 'GLACIER' }, imageTotalCount: 3 },
      ],
    }),
  ).toEqual([
    'Images that would expire: 2',
    'Images that would move to Archive: 2',
    'Images that would move to GLACIER: 3',
  ]);
});
