import { expect, it } from 'vitest';

import { caseSensitivityText, deletionProtectionText, mfaText, signInText, tierText } from './format';

it("writes deletion protection, MFA and a tier in the requirement's words", () => {
  expect([deletionProtectionText('ACTIVE'), deletionProtectionText('INACTIVE')]).toEqual(['On', 'Off']);
  expect([mfaText('OFF'), mfaText('OPTIONAL'), mfaText('ON')]).toEqual(['Off', 'Optional', 'Required']);
  expect([tierText('LITE'), tierText('ESSENTIALS'), tierText('PLUS')]).toEqual(['Lite', 'Essentials', 'Plus']);
});

it("writes the sign-in kind from the pool's username attributes", () => {
  expect(signInText(undefined)).toBe('Username');
  expect(signInText([])).toBe('Username');
  expect(signInText(['email'])).toBe('Email');
  expect(signInText(['phone_number'])).toBe('Phone number');
  expect(signInText(['email', 'phone_number'])).toBe('Email or phone number');
  expect(signInText(['phone_number', 'email'])).toBe('Email or phone number');
});

it('shows an unknown value as given and an absent one as "-"', () => {
  expect(deletionProtectionText('SOMETIMES')).toBe('SOMETIMES');
  expect(mfaText('LATER')).toBe('LATER');
  expect(tierText('GOLD')).toBe('GOLD');
  expect(tierText('toString')).toBe('toString');
  expect(signInText(['preferred_username'])).toBe('preferred_username');
  for (const format of [deletionProtectionText, mfaText, tierText]) {
    expect(format(undefined)).toBe('-');
    expect(format('')).toBe('-');
  }
});

it('writes case sensitivity with the default, "Case sensitive", for a pool whose read has no setting', () => {
  expect(caseSensitivityText(undefined)).toBe('Case sensitive');
  expect(caseSensitivityText(true)).toBe('Case sensitive');
  expect(caseSensitivityText(false)).toBe('Not case sensitive');
});
