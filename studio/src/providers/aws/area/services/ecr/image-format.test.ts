import { expect, it } from 'vitest';

import {
  imageSizeText,
  imageStatusText,
  imageTagsText,
  scanStatusText,
  severityText,
  signingStatusText,
  replicationStatusText,
  referrerStatusText,
} from './image-format';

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

it.each([
  ['PENDING', 'Pending'],
  ['IN_PROGRESS', 'In progress'],
  ['COMPLETE', 'Complete'],
  ['FAILED', 'Failed'],
  ['UNSUPPORTED_IMAGE', 'Unsupported image'],
  ['ACTIVE', 'Active'],
  ['SCAN_ELIGIBILITY_EXPIRED', 'Scan eligibility expired'],
  ['FINDINGS_UNAVAILABLE', 'Findings unavailable'],
  ['LIMIT_EXCEEDED', 'Limit exceeded'],
  ['IMAGE_ARCHIVED', 'Image archived'],
] as const)('formats known scan status %s as %s', (value, text) => {
  expect(scanStatusText({ kind: 'known', value })).toBe(text);
});

it.each([
  ['CRITICAL', 'Critical'],
  ['HIGH', 'High'],
  ['MEDIUM', 'Medium'],
  ['LOW', 'Low'],
  ['INFORMATIONAL', 'Informational'],
  ['UNDEFINED', 'Undefined'],
] as const)('formats known severity %s as %s', (value, text) => {
  expect(severityText({ kind: 'known', value })).toBe(text);
});

it.each([
  ['IN_PROGRESS', 'In progress'],
  ['COMPLETE', 'Complete'],
  ['FAILED', 'Failed'],
] as const)('formats known signing and replication status %s as %s', (value, text) => {
  expect(signingStatusText({ kind: 'known', value })).toBe(text);
  expect(replicationStatusText({ kind: 'known', value })).toBe(text);
});

it.each([
  ['ACTIVE', 'Active'],
  ['ARCHIVED', 'Archived'],
  ['ACTIVATING', 'Activating'],
] as const)('formats known referrer status %s as %s', (value, text) => {
  expect(referrerStatusText({ kind: 'known', value })).toBe(text);
});

it.each([scanStatusText, severityText, signingStatusText, replicationStatusText, referrerStatusText])(
  '%s keeps given values and uses a dash for an absent value',
  (format) => {
    expect(format({ kind: 'given', value: 'NEW' })).toBe('NEW');
    expect(format({ kind: 'given', value: undefined })).toBe('-');
  },
);
