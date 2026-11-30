import { describe, expect, it } from 'vitest';

import { NAME_RULE, nameError, REFUSED_CHARACTERS } from './name-rule';

describe('the name rule', () => {
  it.each([
    ['80 characters', 'a'.repeat(80)],
    ['letters, digits and . - _ + = @ ! ( )', 'Orders.v2-a_b+c=d@e!(f)'],
    ['é', 'é'],
    ['.', '.'],
    ['..', '..'],
  ])('lets %s through', (_, name) => {
    expect(nameError(name)).toBeUndefined();
  });

  it('asks for a name when it is empty, and lets an empty optional name through', () => {
    expect(nameError('')).toBe('Enter a name.');
    expect(nameError('', { required: false })).toBeUndefined();
  });

  it('refuses 81 characters as too long', () => {
    expect(nameError('a'.repeat(81))).toBe('Enter a name of up to 80 characters.');
  });

  it('refuses each of the 22 characters of the requirement', () => {
    expect(REFUSED_CHARACTERS).toEqual([
      '<',
      '>',
      '{',
      '}',
      '[',
      ']',
      '?',
      '*',
      '"',
      '#',
      '%',
      '\\',
      '^',
      '|',
      '~',
      '`',
      '$',
      '&',
      ',',
      ';',
      ':',
      '/',
    ]);
    for (const character of REFUSED_CHARACTERS) {
      expect(nameError(`a${character}b`)).toBe(`A name cannot hold ${character}.`);
    }
  });

  it.each([
    ['a space', 'a b'],
    ['a leading space', ' ab'],
    ['a tab', 'a\tb'],
    ['a line feed', 'a\nb'],
  ])('refuses %s', (_, name) => {
    expect(nameError(name)).toBe('A name cannot hold spaces, tabs or line breaks.');
  });

  it('is written as the constraint text: the length, then what it cannot hold', () => {
    expect(NAME_RULE).toBe(
      '1 to 80 characters. No spaces or line breaks, and none of < > { } [ ] ? * " # % \\ ^ | ~ ` $ & , ; : /',
    );
  });
});
