import { expect, it } from 'vitest';

import { encryptionText, scanOnPushText, tagMutabilityText } from './format';

it.each([
  ['MUTABLE', 'Mutable'],
  ['IMMUTABLE', 'Immutable'],
  ['MUTABLE_WITH_EXCLUSION', 'Mutable, with exclusions'],
  ['IMMUTABLE_WITH_EXCLUSION', 'Immutable, with exclusions'],
  ['NEW_VALUE', 'NEW_VALUE'],
  [undefined, '-'],
])('writes tag mutability %s as %s', (value, text) => expect(tagMutabilityText(value)).toBe(text));

it.each([
  ['AES256', 'AES-256'],
  ['KMS', 'KMS'],
  ['KMS_DSSE', 'KMS, dual-layer'],
  ['NEW_VALUE', 'NEW_VALUE'],
  [undefined, '-'],
])('writes encryption %s as %s', (value, text) => expect(encryptionText(value)).toBe(text));

it.each([
  [true, 'On'],
  [false, 'Off'],
  [undefined, '-'],
])('writes scan on push %s as %s', (value, text) => expect(scanOnPushText(value)).toBe(text));
