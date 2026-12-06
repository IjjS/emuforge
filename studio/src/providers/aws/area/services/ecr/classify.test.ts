import { expect, it } from 'vitest';

import { classify } from './classify';

it('recognizes exactly the listed values and preserves the other values it was given', () => {
  const values = ['ACTIVE', 'ARCHIVED'] as const;
  expect(classify(values, 'ACTIVE')).toEqual({ kind: 'known', value: 'ACTIVE' });
  for (const value of ['NEW', 'active', undefined]) {
    expect(classify(values, value)).toEqual({ kind: 'given', value });
  }
});
