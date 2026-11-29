import { describe, expect, it } from 'vitest';

import { activeFilter, filterExpression, type FilterAttribute } from './user-filter';

describe('the filter of ListUsers', () => {
  it.each([
    ['username', 'username ^= "carol"'],
    ['email', 'email ^= "carol"'],
    ['phone_number', 'phone_number ^= "carol"'],
    ['name', 'name ^= "carol"'],
    ['given_name', 'given_name ^= "carol"'],
    ['family_name', 'family_name ^= "carol"'],
    ['preferred_username', 'preferred_username ^= "carol"'],
    ['sub', 'sub ^= "carol"'],
  ] as const)('writes %s with the begins-with operator', (attribute, expected) => {
    expect(filterExpression({ attribute, value: 'carol' })).toBe(expected);
  });

  it('writes status as cognito:user_status and enabled as status, each matching exactly', () => {
    expect(filterExpression({ attribute: 'status', value: 'CONFIRMED' })).toBe('cognito:user_status = "CONFIRMED"');
    expect(filterExpression({ attribute: 'enabled', value: 'Enabled' })).toBe('status = "Enabled"');
    expect(filterExpression({ attribute: 'enabled', value: 'Disabled' })).toBe('status = "Disabled"');
  });

  it('escapes a quote and a backslash of the text with a backslash each', () => {
    expect(filterExpression({ attribute: 'name', value: 'a"b\\c' })).toBe('name ^= "a\\"b\\\\c"');
    expect(filterExpression({ attribute: 'username', value: '\\"' })).toBe('username ^= "\\\\\\""');
  });

  it.each(['username', 'status', 'enabled'] as FilterAttribute[])('gives no filter for an empty %s', (attribute) => {
    expect(filterExpression({ attribute, value: '' })).toBeUndefined();
    expect(filterExpression(undefined)).toBeUndefined();
    expect(activeFilter({ attribute, value: '' })).toBeUndefined();
  });

  it('keeps a filter with a value', () => {
    const filter = { attribute: 'email', value: 'a' } as const;
    expect(activeFilter(filter)).toBe(filter);
  });
});
