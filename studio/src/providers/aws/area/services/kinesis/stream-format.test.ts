import { expect, it } from 'vitest';

import {
  encryptionDetails,
  hasEmptyTagKey,
  hashKeyRange,
  recordSizeText,
  retentionText,
  shardMetricsText,
  shardStatusText,
} from './stream-format';

it('labels open and closed shards and preserves the hash key endpoints', () => {
  expect(shardStatusText(false)).toBe('Open');
  expect(shardStatusText(true)).toBe('Closed');
  expect(hashKeyRange('0', '340282366920938463463374607431768211455')).toEqual([
    '0',
    '340282366920938463463374607431768211455',
  ]);
});

it('shows retention and record size with units when present', () => {
  expect(retentionText(24)).toBe('24 hours');
  expect(retentionText(undefined)).toBe('-');
  expect(recordSizeText(1024)).toBe('1024 KiB');
  expect(recordSizeText(undefined)).toBe('-');
});

it('labels known encryption types, preserves an unknown one, and marks absence', () => {
  expect(encryptionDetails('NONE', undefined)).toEqual({ label: 'None', key: undefined });
  expect(encryptionDetails('KMS', 'alias/orders')).toEqual({ label: 'KMS', key: 'alias/orders' });
  expect(encryptionDetails('NEW_TYPE', undefined)).toEqual({ label: 'NEW_TYPE', key: undefined });
  expect(encryptionDetails(undefined, undefined)).toEqual({ label: '-', key: undefined });
});

it('shows no metrics or lists their names in order', () => {
  expect(shardMetricsText(undefined)).toBe('None');
  expect(shardMetricsText([])).toBe('None');
  expect(shardMetricsText(['OutgoingBytes', 'IncomingBytes'])).toBe('OutgoingBytes, IncomingBytes');
});

it('identifies only the empty text as an empty key', () => {
  expect(hasEmptyTagKey({ key: '', value: 'tag' })).toBe(true);
  expect(hasEmptyTagKey({ key: ' ', value: 'tag' })).toBe(false);
});
