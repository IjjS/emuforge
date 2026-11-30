import { describe, expect, it } from 'vitest';

import * as marker from './marker';
import { canMatch, NAME_MAX_LENGTH, readRun } from './marker';

// The filter of the function list (issue 84, requirement R4.7; issue 721, R1): which texts can match a name, and the
// run of names that start with a text in a list in the emulator's order.

describe('a text that can match a name', () => {
  it.each([['a'], ['ab'], ['A_b-0'], ['x'.repeat(NAME_MAX_LENGTH)]])('is %s', (text) => {
    expect(canMatch(text)).toBe(true);
  });

  it.each([['y'.repeat(65)], ['a b'], ['a.b'], ['a/b'], ['é'], ['café'], ['함수'], ['a한'], ['']])(
    'is not "%s"',
    (text) => {
      expect(canMatch(text)).toBe(false);
    },
  );
});

describe('the run of names that start with a text', () => {
  const LONG_B = `${'x'.repeat(63)}b`;
  const NAMES = [
    'Q84',
    '_a',
    '-z',
    'a',
    'a-',
    'a0',
    'aA',
    'a_',
    'aa',
    'ab-',
    'abb',
    'abc',
    'abc-',
    'abc-x',
    'abd',
    'b',
  ];
  // Code point order, as the emulator sorts: every name here is ASCII, so UTF-16 order is code point order.
  const sorted = [...NAMES, LONG_B].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const items = sorted.map((name) => ({ name }));

  it.each([['abc'], ['abc-'], ['ab'], ['a'], ['a0'], ['aA'], ['a_'], ['-']])(
    'passes over the names before %s, keeps its run and ends at the first name after it',
    (text) => {
      const { kept, ended } = readRun(items, text);

      expect(kept.map(({ name }) => name)).toEqual(sorted.filter((name) => name.startsWith(text)));
      expect(ended).toBe(sorted.some((name) => name > text && !name.startsWith(text)));
    },
  );

  it('ends at the first name after the run and keeps no match beyond it', () => {
    const { kept, ended } = readRun([{ name: 'aa' }, { name: 'ab' }, { name: 'ac' }, { name: 'ab-late' }], 'ab');

    expect(kept.map(({ name }) => name)).toEqual(['ab']);
    expect(ended).toBe(true);
  });

  it('does not end on names that all sort before the text', () => {
    expect(readRun([{ name: 'Q' }, { name: '_a' }, { name: 'aa' }], 'ab')).toEqual({ kept: [], ended: false });
  });
});

describe('the module', () => {
  it('returns no marker: it has no function that makes one', () => {
    expect(Object.keys(marker).sort()).toEqual(['NAME_MAX_LENGTH', 'canMatch', 'readRun']);
  });
});
