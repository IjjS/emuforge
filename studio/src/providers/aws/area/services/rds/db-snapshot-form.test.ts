import { expect, it } from 'vitest';

import { snapshotNameError } from './db-snapshot-form';

it('a new DB snapshot name keeps the rules the emulator holds it to', () => {
  for (const name of ['a', 'Before-Upgrade', 'x1-2', 'a'.repeat(255)]) {
    expect(snapshotNameError(name, 'Name'), name).toBeUndefined();
  }
  expect(snapshotNameError('', 'Final name')).toBe('Enter a value for Final name.');
  for (const name of ['1abc', 'ab--cd', 'abc-', 'a_b', 'rds:x', ' a', 'a'.repeat(256)]) {
    expect(snapshotNameError(name, 'Name'), name).toMatch(/^A DB snapshot name /);
  }
});
