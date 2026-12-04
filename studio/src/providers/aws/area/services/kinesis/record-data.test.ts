import { expect, it } from 'vitest';

import { recordData } from './record-data';

const bytes = (value: string) => new TextEncoder().encode(value);

it.each(['hello ✓', '', '<b>\n\u0000', '\uFEFFtext'])('preserves UTF-8 text exactly: %j', (value) => {
  expect(recordData(bytes(value))).toMatchObject({ kind: 'text', value, preview: value });
});

it('shows non-UTF-8 bytes as base64', () => {
  expect(recordData(Uint8Array.of(255, 254, 0, 128))).toEqual({
    kind: 'base64',
    value: '//4AgA==',
    preview: '//4AgA==',
    length: 8,
    size: 4,
  });
});

it.each([256, 257])('shows up to 256 whole characters of %s', (length) => {
  const value = '🍏'.repeat(length);
  expect(recordData(bytes(value))).toMatchObject({ value, length, preview: '🍏'.repeat(256) });
});

it('cuts a long base64 preview by the represented length', () => {
  const data = recordData(new Uint8Array(193).fill(255));
  expect(data).toEqual({
    kind: 'base64',
    preview: '/'.repeat(256),
    value: `${'/'.repeat(257)}w==`,
    length: 260,
    size: 193,
  });
});

it('counts UTF-8 bytes separately from display characters', () => {
  expect(recordData(bytes('✓'))).toMatchObject({ size: 3, length: 1 });
});
