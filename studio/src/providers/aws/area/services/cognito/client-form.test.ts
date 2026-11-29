import { expect, it } from 'vitest';

import {
  clientFormErrors,
  clientNameError,
  hasErrors,
  initialClientForm,
  isChanged,
  validityError,
  type Validity,
} from './client-form';

it('starts with an empty name, no secret, the emulator\'s three flows and the three validities empty', () => {
  const form = initialClientForm();
  expect(form.name).toBe('');
  expect(form.generateSecret).toBe(false);
  expect(form.flows).toEqual(['ALLOW_REFRESH_TOKEN_AUTH', 'ALLOW_USER_SRP_AUTH', 'ALLOW_CUSTOM_AUTH']);
  expect([form.accessToken.amount, form.idToken.amount, form.refreshToken.amount]).toEqual(['', '', '']);
  expect(isChanged(form)).toBe(false);
  expect(isChanged({ ...form, name: 'x' })).toBe(true);
});

it("holds the name's rule as a pool's", () => {
  expect(clientNameError('')).toBe('Enter a user pool client name.');
  expect(clientNameError('x'.repeat(129))).toBe('Enter a name of up to 128 characters.');
  expect(clientNameError('a/b')).toBe('Use letters, digits, spaces and _ + = , . @ - only.');
  expect(clientNameError('a\tb')).toBeDefined();
  expect(clientNameError(' web app_1+2=3,4.5@x-y ')).toBeUndefined();
});

const v = (amount: string, unit: Validity['unit']): Validity => ({ amount, unit });

it.each([
  ['access', '299', 'seconds'],
  ['access', '4', 'minutes'],
  ['access', '25', 'hours'],
  ['access', '2', 'days'],
  ['id', '4', 'minutes'],
  ['refresh', '59', 'minutes'],
  ['refresh', '3651', 'days'],
  ['access', '0', 'hours'],
  ['access', '1.5', 'hours'],
  ['access', '-5', 'minutes'],
  ['refresh', 'ten', 'days'],
] as const)('refuses the %s validity %s %s with the range\'s message', (kind, amount, unit) => {
  const message = validityError(v(amount, unit), kind);
  expect(message).toContain(kind === 'refresh' ? '60 minutes to 3,650 days' : '5 minutes to 1 day');
});

it.each([
  ['access', '300', 'seconds'],
  ['access', '24', 'hours'],
  ['access', '1', 'days'],
  ['id', '5', 'minutes'],
  ['refresh', '60', 'minutes'],
  ['refresh', '3650', 'days'],
  ['access', '', 'hours'],
] as const)('passes the %s validity %j %s', (kind, amount, unit) => {
  expect(validityError(v(amount, unit), kind)).toBeUndefined();
});

it('gives each field its own message and none for a field that passes', () => {
  const form = { ...initialClientForm(), name: 'ok', accessToken: v('4', 'minutes') };
  const errors = clientFormErrors(form);
  expect(Object.keys(errors)).toEqual(['accessToken']);
  expect(hasErrors(errors)).toBe(true);
  expect(hasErrors(clientFormErrors({ ...form, accessToken: v('10', 'minutes') }))).toBe(false);
});
