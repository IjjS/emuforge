import { expect, it } from 'vitest';

import { hostedZoneId, isHostedZoneId, zonePath } from './paths';

it('addresses a hosted zone by its ID', () => {
  expect(zonePath('Z0123456789ABCD')).toBe('/aws/route53/hosted-zones/zone/Z0123456789ABCD');
});

it.each([
  ['/hostedzone/Z0123456789ABCD', 'Z0123456789ABCD'],
  ['Z0123456789ABCD', 'Z0123456789ABCD'],
  [undefined, ''],
])('reads the bare ID of %s', (source, expected) => {
  expect(hostedZoneId(source)).toBe(expected);
});

it.each(['Z0123456789ABCD', 'Z1', `Z${'A'.repeat(31)}`])('accepts the ID %s', (id) => {
  expect(isHostedZoneId(id)).toBe(true);
});

it.each(['', 'create', 'z0123', 'Z012 3', 'Z01/2', `Z${'A'.repeat(32)}`, 'Z01é'])('refuses the ID %s', (id) => {
  expect(isHostedZoneId(id)).toBe(false);
});
