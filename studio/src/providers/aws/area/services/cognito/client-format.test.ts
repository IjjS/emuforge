import { expect, it } from 'vitest';

import {
  defaultUnit,
  FLOW_VALUES,
  flowSentence,
  flowWord,
  rotationText,
  unitWord,
  validityText,
  VALIDITY_UNITS,
} from './client-format';

it('gives each flow of the enumeration its word and its one sentence', () => {
  expect(FLOW_VALUES).toHaveLength(10);
  for (const flow of FLOW_VALUES) {
    expect(flowWord(flow)).not.toBe(flow);
    expect(flowSentence(flow)).toMatch(/\.$/);
  }
  expect(flowWord('ALLOW_ADMIN_USER_PASSWORD_AUTH')).toBe('Admin user password');
});

it('says of a flow no probe signed in with only that the emulator stores it, and of the two password flows what they do', () => {
  expect(flowSentence('ALLOW_USER_PASSWORD_AUTH')).toBe('A user signs in by sending the username and the password.');
  expect(flowSentence('ALLOW_ADMIN_USER_PASSWORD_AUTH')).toBe(
    'An administrator signs a user in with the username and the password (AdminInitiateAuth).',
  );
  const others = FLOW_VALUES.filter(
    (flow) => flow !== 'ALLOW_USER_PASSWORD_AUTH' && flow !== 'ALLOW_ADMIN_USER_PASSWORD_AUTH',
  );
  expect(others).toHaveLength(8);
  for (const flow of others) expect(flowSentence(flow)).toBe('The emulator stores this flow.');
  expect(flowWord('ALLOW_USER_SRP_AUTH')).toBe('User SRP');
  expect(flowWord('ALLOW_REFRESH_TOKEN_AUTH')).toBe('Refresh token');
});

it('shows a flow outside the enumeration as given, with no sentence', () => {
  expect(flowWord('SOMETHING_NEW')).toBe('SOMETHING_NEW');
  expect(flowSentence('SOMETHING_NEW')).toBeUndefined();
});

it('words the four units, and shows a validity with its unit, or in hours (days for the refresh token) with none', () => {
  expect(VALIDITY_UNITS.map(unitWord)).toEqual(['seconds', 'minutes', 'hours', 'days']);
  expect(validityText(10, 'minutes', 'access')).toBe('10 minutes');
  expect(validityText(1, 'days', 'refresh')).toBe('1 day');
  expect(validityText(60, undefined, 'id')).toBe('60 hours');
  expect(validityText(30, undefined, 'refresh')).toBe('30 days');
  expect(defaultUnit('access')).toBe('hours');
  expect(defaultUnit('refresh')).toBe('days');
  expect(validityText(undefined, 'days', 'refresh')).toBe("Not set: the emulator's default");
  expect(validityText(undefined, undefined, 'id')).toBe("Not set: the emulator's default");
  expect(validityText(undefined, undefined, 'access')).toBe(
    "Not set: the emulator's default (tokens then expire in 1 hour)",
  );
});

it('words rotation "On" and "Off"', () => {
  expect(rotationText('ENABLED')).toBe('On');
  expect(rotationText('DISABLED')).toBe('Off');
  expect(rotationText(undefined)).toBe('-');
  expect(rotationText('OTHER')).toBe('OTHER');
});
