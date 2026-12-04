import { expect, it } from 'vitest';

import { isActive, isInBetween, isOnDemand, isReady, modeText, statusText } from './format';

it.each([
  ['CREATING', 'Creating', false, true, false],
  ['ACTIVE', 'Active', true, false, true],
  ['UPDATING', 'Updating', false, true, true],
  ['DELETING', 'Deleting', false, true, false],
  ['UNKNOWN', 'UNKNOWN', false, false, false],
  [undefined, '-', false, false, false],
] as const)('formats and interprets status %s', (status, label, active, inBetween, ready) => {
  expect(statusText(status)).toBe(label);
  expect(isActive(status)).toBe(active);
  expect(isInBetween(status)).toBe(inBetween);
  expect(isReady(status)).toBe(ready);
});

it.each([
  ['PROVISIONED', 'Provisioned', false],
  ['ON_DEMAND', 'On-demand', true],
  ['UNKNOWN', 'UNKNOWN', false],
  [undefined, '-', false],
] as const)('formats and interprets capacity mode %s', (mode, label, onDemand) => {
  expect(modeText(mode)).toBe(label);
  expect(isOnDemand(mode)).toBe(onDemand);
});
