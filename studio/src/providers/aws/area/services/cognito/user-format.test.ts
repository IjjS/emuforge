import { describe, expect, it } from 'vitest';

import {
  attributeRowErrors,
  enabledIndicatorType,
  enabledText,
  LOWER_CASE_SENTENCE,
  passwordPolicyText,
  sentAttributes,
  signInKind,
  statusIndicatorType,
  statusText,
  usernameError,
  usernameField,
} from './user-format';

it.each([
  ['FORCE_CHANGE_PASSWORD', 'Force change password'],
  ['CONFIRMED', 'Confirmed'],
  ['UNCONFIRMED', 'Unconfirmed'],
  ['RESET_REQUIRED', 'Reset required'],
  ['EXTERNAL_PROVIDER', 'EXTERNAL_PROVIDER'],
  [undefined, '-'],
])('writes the status %s as "%s"', (status, text) => {
  expect(statusText(status)).toBe(text);
});

it('writes enabled as "Enabled" or "Disabled"', () => {
  expect(enabledText(true)).toBe('Enabled');
  expect(enabledText(false)).toBe('Disabled');
  expect(enabledText(undefined)).toBe('-');
});

describe("the username field by the pool's sign-in kind", () => {
  it.each([
    [[], 'username', 'Username', '1 to 128 characters. No spaces.'],
    [['email'], 'email', 'Email address', /sign in with an email address\. The emulator gives each user an ID/],
    [['phone_number'], 'phone', 'Phone number', /sign in with a phone number\./],
    [['email', 'phone_number'], 'both', 'Email address or phone number', /an email address or a phone number\./],
    [['something'], 'username', 'Username', '1 to 128 characters. No spaces.'],
  ] as const)('%j → %s', (attributes, kind, label, rule) => {
    expect(signInKind(attributes)).toBe(kind);
    const field = usernameField(attributes, true);
    expect(field.label).toBe(label);
    expect(field.constraint).toHaveLength(1);
    if (typeof rule === 'string') expect(field.constraint[0]).toBe(rule);
    else expect(field.constraint[0]).toMatch(rule);
  });

  it('adds the lower case sentence for a pool that is not case sensitive, and only then', () => {
    expect(usernameField([], false).constraint).toEqual(['1 to 128 characters. No spaces.', LOWER_CASE_SENTENCE]);
    expect(LOWER_CASE_SENTENCE).toBe('This pool stores usernames in lower case.');
    expect(usernameField([], undefined).constraint).toHaveLength(1);
  });
});

describe("the username's own rule", () => {
  it.each(['', 'a b', 'a\tb', 'a\nb', ' a', 'x'.repeat(129)])('refuses %j', (username) => {
    expect(usernameError(username)).toEqual(expect.any(String));
  });

  it.each(['a', 'x'.repeat(128), 'a/b', 'a?b', 'a#b', 'a%b', 'a..b', 'é', '한글'])('passes %j', (username) => {
    expect(usernameError(username)).toBeUndefined();
  });

  it('names the field in its message', () => {
    expect(usernameError('', 'Email address')).toBe('Enter an email address.');
    expect(usernameError('', 'Username')).toBe('Enter a username.');
  });

  it('writes "an" before a vowel and "a" before a consonant in every message', () => {
    expect(usernameError('x'.repeat(129), 'Email address')).toBe('Enter an email address of up to 128 characters.');
    expect(usernameError('x'.repeat(129), 'Phone number')).toBe('Enter a phone number of up to 128 characters.');
    expect(usernameError('a b', 'Email address')).toBe('An email address cannot hold a space.');
    expect(usernameError('a b', 'Phone number')).toBe('A phone number cannot hold a space.');
  });
});

describe('the attribute rows', () => {
  it('sends the rows with an attribute, in order, and none of an empty row', () => {
    expect(
      sentAttributes([
        { attribute: 'email', value: 'a@b.c' },
        { attribute: '', value: '' },
        { attribute: 'name', value: 'Ann' },
      ]),
    ).toEqual([
      { name: 'email', value: 'a@b.c' },
      { name: 'name', value: 'Ann' },
    ]);
  });

  it('says what is missing at the row', () => {
    expect(
      attributeRowErrors([
        { attribute: 'email', value: '' },
        { attribute: '', value: 'x' },
        { attribute: '', value: '' },
        { attribute: 'name', value: 'Ann' },
      ]),
    ).toEqual([{ value: 'Enter a value for email.' }, { attribute: 'Choose an attribute.' }, {}, {}]);
  });
});

describe("the pool's password policy", () => {
  it('is one sentence of its length and the kinds of character it requires', () => {
    expect(
      passwordPolicyText({
        minimumLength: 8,
        requireUppercase: true,
        requireLowercase: true,
        requireNumbers: true,
        requireSymbols: true,
      }),
    ).toBe('Minimum length 8. Requires upper case letters, lower case letters, numbers, symbols.');
    expect(passwordPolicyText({ minimumLength: 6, requireNumbers: true, requireSymbols: false })).toBe(
      'Minimum length 6. Requires numbers.',
    );
    expect(passwordPolicyText({ minimumLength: 6, requireNumbers: false })).toBe(
      'Minimum length 6. No character types are required.',
    );
  });

  it('leaves out what the read lacks', () => {
    expect(passwordPolicyText({})).toBe('');
    expect(passwordPolicyText({ minimumLength: 12 })).toBe('Minimum length 12.');
  });
});

it('gives each status and the enabled flag an indicator type, none when absent', () => {
  expect(
    [undefined, '', 'CONFIRMED', 'UNCONFIRMED', 'FORCE_CHANGE_PASSWORD', 'RESET_REQUIRED', 'X'].map(
      statusIndicatorType,
    ),
  ).toEqual([undefined, undefined, 'success', 'pending', 'pending', 'warning', 'warning']);
  expect([undefined, true, false].map(enabledIndicatorType)).toEqual([undefined, 'success', 'stopped']);
});
