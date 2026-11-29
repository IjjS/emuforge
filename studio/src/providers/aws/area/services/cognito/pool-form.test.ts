import { expect, it } from 'vitest';

import {
  hasErrors,
  initialPoolForm,
  isChanged,
  minimumLengthError,
  poolFormErrors,
  poolNameError,
  sentTags,
  temporaryDaysError,
} from './pool-form';

it('starts with an empty name, sign-in "username", case sensitive, the policy at 8 and the four requirements, 7 days, no protection, Essentials, no tags', () => {
  expect(initialPoolForm()).toEqual({
    name: '',
    signIn: 'username',
    caseSensitive: true,
    minimumLength: '8',
    requireUppercase: true,
    requireLowercase: true,
    requireNumbers: true,
    requireSymbols: true,
    temporaryPasswordDays: '7',
    deletionProtection: false,
    tier: 'ESSENTIALS',
    tags: [],
  });
});

it.each([
  'a',
  'Orders_1',
  'with space',
  'a+b=c,d.e@f-g',
  'Ünï-çödé',
  '日本語 pool',
  ' lead',
  'trail ',
  'x'.repeat(128),
])('passes the name %j, which is kept as typed', (name) => expect(poolNameError(name)).toBeUndefined());

it.each([
  ['', 'Enter a user pool name.'],
  ['x'.repeat(129), 'Enter a name of up to 128 characters.'],
  ['a/b', 'Use letters, digits, spaces and _ + = , . @ - only.'],
  ['a:b', 'Use letters, digits, spaces and _ + = , . @ - only.'],
  ['a#b', 'Use letters, digits, spaces and _ + = , . @ - only.'],
  ['rocket 🚀', 'Use letters, digits, spaces and _ + = , . @ - only.'],
  ['tab\tname', 'Use letters, digits, spaces and _ + = , . @ - only.'],
  ['line\nbreak', 'Use letters, digits, spaces and _ + = , . @ - only.'],
])("refuses the name %j with the rule's message", (name, message) => expect(poolNameError(name)).toBe(message));

it('counts a name by characters, not by code units', () => {
  expect(poolNameError('é'.repeat(128))).toBeUndefined();
  expect(poolNameError('é'.repeat(129))).toBeDefined();
});

it.each(['6', '8', '99'])('passes the minimum length %s', (text) => expect(minimumLengthError(text)).toBeUndefined());
it.each(['5', '100', '7.5', '', 'x', '-8'])('refuses the minimum length %j with its message', (text) =>
  expect(minimumLengthError(text)).toBe('Enter a whole number from 6 to 99.'),
);

it.each(['1', '7', '365'])('passes the temporary password days %s', (text) =>
  expect(temporaryDaysError(text)).toBeUndefined(),
);
it.each(['0', '366', '', '1.5'])('refuses the temporary password days %j', (text) =>
  expect(temporaryDaysError(text)).toBe('Enter a whole number from 1 to 365.'),
);

it("checks tags with the area's rules: a key of 129, aws:, a key twice, a value of 257, 51 tags", () => {
  const errors = (tags: { key: string; value: string }[]) =>
    poolFormErrors({ ...initialPoolForm(), name: 'p', tags }).tags;
  expect(errors([{ key: 'k'.repeat(129), value: '' }]).rows[0]?.key).toBeDefined();
  expect(errors([{ key: 'aws:x', value: '' }]).rows[0]?.key).toBeDefined();
  expect(
    errors([
      { key: 'a', value: '' },
      { key: 'a', value: '' },
    ]).rows[1]?.key,
  ).toBeDefined();
  expect(errors([{ key: 'a', value: 'v'.repeat(257) }]).rows[0]?.value).toBeDefined();
  const many = Array.from({ length: 51 }, (_, index) => ({ key: `k${String(index)}`, value: '' }));
  expect(errors(many).limit).toBe('You can add up to 50 tags.');
  expect(errors(many.slice(0, 50)).limit).toBeUndefined();
});

it('does not send, nor check, a row with an empty key and an empty value, and keeps the others at their place', () => {
  const tags = [
    { key: '', value: '' },
    { key: 'a', value: '1' },
    { key: '', value: 'orphan' },
  ];
  expect(sentTags(tags)).toEqual([tags[1], tags[2]]);
  const { rows } = poolFormErrors({ ...initialPoolForm(), name: 'p', tags }).tags;
  expect(rows[0]).toEqual({});
  expect(rows[1]).toEqual({});
  expect(rows[2]?.key).toBeDefined();
  const blanks = Array.from({ length: 60 }, () => ({ key: '', value: '' }));
  expect(hasErrors(poolFormErrors({ ...initialPoolForm(), name: 'p', tags: blanks }))).toBe(false);
});

it('says whether the form differs from the one it opened with', () => {
  const initial = initialPoolForm();
  expect(isChanged(initialPoolForm(), initial)).toBe(false);
  expect(isChanged({ ...initial, name: 'a' }, initial)).toBe(true);
  expect(isChanged({ ...initial, name: 'a' }, { ...initial, name: 'a' })).toBe(false);
  expect(isChanged({ ...initial, tags: [{ key: '', value: '' }] }, initial)).toBe(true);
  expect(hasErrors(poolFormErrors(initial))).toBe(true);
});
